import { D } from './anchors.js';
import { buildPath, dabsAlong, unfoldSources, segmentSource } from './support.js';
import { profile, wavelength, S5 } from './profiles.js';

const COVER = 1 / (2 * Math.sqrt(3)); // corners + midpoints cover a triangle to within longest/(2 sqrt 3)
const MARGIN = 0.31; // support cells of slack beyond the radius, so leaves up to a cell in size can be classified
const NONE = Infinity;

function cached(support, key, make, cap = 96) {
  const c = support.cache;
  if (c.has(key)) { const v = c.get(key); c.delete(key); c.set(key, v); return v; }
  const v = make();
  c.set(key, v);
  if (c.size > cap) c.delete(c.keys().next().value);
  return v;
}

// Everything about a stroke that depends on where it runs, not on strength or falloff.
function strokeGeometry(support, s) {
  const round = s.kind !== 'stamp' || s.cornerRadius !== undefined;
  const key = JSON.stringify([s.kind, s.points, s.radius, s.spacing, s.cornerRadius]);
  return cached(support, key, () => {
    const path = buildPath(support, s.points, { spacing: s.kind === 'stamp' ? 1e-9 : s.spacing, cornerRadius: s.cornerRadius ?? s.radius, rounded: round });
    const sources = s.kind === 'stamp' ? dabsAlong(path, s.spacing) : path.sources;
    const slack = MARGIN * support.maxEdge, field = unfoldSources(support, sources, s.radius + slack);
    let turns = null; // only refinement and measurement need these, a drag preview does not
    return {
      key, path, sources, field: region(support, field, s.radius),
      get turns() { return (turns ??= s.kind === 'stamp' ? [] : path.turns.map((t, k) => ({ ...t, field: region(support, unfoldSources(support, sources.filter((q) => q.turn === k), s.radius + slack), s.radius) }))); },
    };
  });
}

// Adds per-root lists of the support cells that actually come within `radius`.
function region(support, field, radius) {
  const roots = new Map();
  for (const c of field.cells) if (field.bound[c] < radius) { const r = Math.floor(c / support.cellsPerRoot); if (!roots.has(r)) roots.set(r, []); roots.get(r).push(c); }
  field.roots = roots; field.radius = radius;
  return field;
}

/**
 * Displaced surface P = S + N * h * mask as an in-place evaluator, plus the feature size requirement and its
 * measurement. Throws CoreError when a stroke path cannot be laid on the surface.
 */
export function createClay({ surface, support, strokes, protectWidth, requirements }) {
  const topo = surface.topology, { O, X, Y } = support;
  const items = strokes.map((s) => {
    const g = strokeGeometry(support, s), lambda = wavelength(s);
    return { s, g, lambda, f: profile(s), r: s.radius, size: lambda / requirements.intervalsPerWavelength };
  });
  let zoneList = null, minSize = Infinity;
  const zonesOf = () => {
    if (!zoneList) {
      zoneList = items.flatMap((it) => [{ field: it.g.field, size: it.size }, ...it.g.turns.map((t) => ({ field: t.field, size: t.arc / requirements.intervalsPerTurn }))]);
      minSize = Math.min(Infinity, ...zoneList.map((z) => z.size));
    }
    return zoneList;
  };
  const mask = items.length && support.protectedSides.length ? cached(support, `mask ${protectWidth}`, () => unfoldSources(support, support.protectedSides.map(([f, e]) => {
    const L = support.L2, a = 6 * f + 2 * e, b = 6 * f + 2 * ((e + 1) % 3);
    return { cell: f, src: segmentSource(L[a], L[a + 1], L[b], L[b + 1]) };
  }), protectWidth)) : null;

  // which strokes can reach each cell, so untouched clay costs nothing
  const live = new Uint8Array(support.nF);
  for (const it of items) for (const c of it.g.field.cells) if (it.g.field.bound[c] < it.r) live[c] = 1;

  const onProtected = (face, b0, b1, b2) => {
    if (b0 !== 0 && b1 !== 0 && b2 !== 0) return false;
    if (b0 === D || b1 === D || b2 === D) return support.vertProtected[topo.tri[3 * face + (b0 === D ? 0 : b1 === D ? 1 : 2)]] === 1;
    return topo.edgeProtected[topo.edgeOf[3 * face + (b2 === 0 ? 0 : b0 === 0 ? 1 : 2)]] === 1;
  };

  // Height at the rest point S (offset o) that belongs to canonical anchor (face, b). Gradient left in gx, gy.
  let gx = 0, gy = 0, lastMask = 1;
  function heightIn(cell, face, b0, b1, b2, S, o) {
    const c = 3 * cell, dx = S[o] - O[c], dy = S[o + 1] - O[c + 1], dz = S[o + 2] - O[c + 2];
    const x = dx * X[c] + dy * X[c + 1] + dz * X[c + 2], y = dx * Y[c] + dy * Y[c + 1] + dz * Y[c + 2];
    let h = 0; gx = 0; gy = 0; lastMask = 1;
    let touched = false;
    for (let i = 0; i < items.length; i++) {
      const it = items[i], F = it.g.field;
      if (F.head[cell] < 0) continue;
      const d = F.at(cell, x, y);
      if (d >= it.r) continue;
      touched = true;
      h += it.f(d);
      if (d > 0) { const k = it.f.slope / d; gx += k * (x - F.nx); gy += k * (y - F.ny); }
    }
    if (!touched || mask === null) return h;
    if (onProtected(face, b0, b1, b2)) { gx = gy = 0; lastMask = 0; return 0; }
    if (mask.head[cell] < 0) return h;
    const d = mask.at(cell, x, y);
    if (d >= protectWidth) return h;
    const t = d / protectWidth, m = S5(t), dm = (30 * t * t * (1 - t) * (1 - t)) / protectWidth;
    lastMask = m;
    gx = gx * m + (d > 0 ? (h * dm * (x - mask.nx)) / d : 0); gy = gy * m + (d > 0 ? (h * dm * (y - mask.ny)) / d : 0);
    return h * m;
  }

  function evalPoint(face, b0, b1, b2, s, i) {
    const o = 3 * i, { S, N, P, n } = s;
    let ok = surface.evalInto(face, b0, b1, b2, S, N, o);
    const cell = items.length ? support.cellAt(face, b1, b2) : -1;
    if (cell < 0 || live[cell] === 0) {
      P[o] = S[o]; P[o + 1] = S[o + 1]; P[o + 2] = S[o + 2]; n[o] = N[o]; n[o + 1] = N[o + 1]; n[o + 2] = N[o + 2]; s.h[i] = 0;
      return ok;
    }
    const h = heightIn(cell, face, b0, b1, b2, S, o);
    s.h[i] = h;
    if (h === 0) { P[o] = S[o]; P[o + 1] = S[o + 1]; P[o + 2] = S[o + 2]; } else { P[o] = S[o] + N[o] * h; P[o + 1] = S[o + 1] + N[o + 1] * h; P[o + 2] = S[o + 2] + N[o + 2] * h; }
    // Displaced normal to first order in height; used by the normal-variation indicator only.
    const c = 3 * cell;
    let vx = N[o] - gx * X[c] - gy * Y[c], vy = N[o + 1] - gx * X[c + 1] - gy * Y[c + 1], vz = N[o + 2] - gx * X[c + 2] - gy * Y[c + 2];
    const l = Math.sqrt(vx * vx + vy * vy + vz * vz);
    n[o] = vx / l; n[o + 1] = vy / l; n[o + 2] = vz / l;
    ok &&= Number.isFinite(h) && l > 0;
    return ok;
  }

  // distance of a mesh/forest vertex to one field, through the same cell and projection as its height
  const vertexDistance = (F, face, b1, b2, S, o) => {
    const cell = support.cellAt(face, b1, b2);
    if (F.head[cell] < 0) return NONE;
    const c = 3 * cell, dx = S[o] - O[c], dy = S[o + 1] - O[c + 1], dz = S[o + 2] - O[c + 2];
    return F.at(cell, dx * X[c] + dy * X[c + 1] + dz * X[c + 2], dx * Y[c] + dy * Y[c + 1] + dz * Y[c + 2]);
  };

  // Does a triangle larger than the support cells overlap one that the stroke touches? Exact on dyadic cells: all
  // bisection edges run along root edges or through cell centroids, so testing centroids both ways suffices.
  const overlapsTouched = (list, B, i) => {
    for (const cell of list) {
      const T = support.cellCorners(cell);
      if (inTriangle(B, i, T[0] + T[3] + T[6], T[1] + T[4] + T[7]) || inTriangle(T, 0, B[i] + B[i + 3] + B[i + 6], B[i + 1] + B[i + 4] + B[i + 7])) return true;
    }
    return false;
  };

  const leafSize = items.length === 0 ? () => Infinity : (forest, f) => {
    const L = forest.longest(f), zones = zonesOf();
    if (L <= minSize) return Infinity;
    const root = forest.lRoot[f], B = forest.lB, i = 9 * f;
    let need = Infinity;
    for (const z of zones) {
      if (z.size >= need || L <= z.size) continue;
      const F = z.field, list = F.roots.get(root);
      if (!list) continue;
      if (L > support.maxEdge) { if (overlapsTouched(list, B, i)) need = z.size; continue; }
      const reach = F.radius + COVER * L * 1.001;
      const cell = support.cellAt(root, (B[i + 1] + B[i + 4] + B[i + 7]) / 3, (B[i + 2] + B[i + 5] + B[i + 8]) / 3);
      if (F.bound[cell] >= F.radius + L) continue;
      for (let k = 0; k < 6; k++) {
        const v = k < 3 ? forest.lV[3 * f + k] : forest.midpoint(f, k - 3);
        if (v >= 0 && vertexDistance(F, forest.aFace[v], forest.aBary[3 * v + 1], forest.aBary[3 * v + 2], forest.store.S, 3 * v) < reach) { need = z.size; break; }
      }
    }
    return need;
  };

  // Longest rest edge over all triangles of a finished mesh that enter a region, found by testing points of each
  // triangle (corners exactly as displaced; edge midpoints, centroid and a grid finer than radius/2 inside).
  function longestInside(mesh, F) {
    let max = 0, at = -1, count = 0;
    const R = mesh.rest, I = mesh.indices, B = mesh.cornerBary, r = F.radius;
    const probe = (root, b0, b1, b2) => { const q = support.locate(root, [b0, b1, b2]); return F.head[q.cell] >= 0 && F.at(q.cell, q.x, q.y) < r; };
    for (let f = 0; f < I.length / 3; f++) {
      const root = mesh.faceRoot[f], list = F.roots.get(root);
      if (!list) continue;
      const a = 3 * I[3 * f], b = 3 * I[3 * f + 1], c = 3 * I[3 * f + 2], i = 9 * f;
      const L = Math.max(Math.hypot(R[a] - R[b], R[a + 1] - R[b + 1], R[a + 2] - R[b + 2]), Math.hypot(R[c] - R[b], R[c + 1] - R[b + 1], R[c + 2] - R[b + 2]), Math.hypot(R[a] - R[c], R[a + 1] - R[c + 1], R[a + 2] - R[c + 2]));
      const small = L <= support.maxEdge;
      if (small) { const cell = support.cellAt(root, (B[i + 1] + B[i + 4] + B[i + 7]) / 3, (B[i + 2] + B[i + 5] + B[i + 8]) / 3); if (F.bound[cell] >= r + L) continue; }
      let inside = false;
      for (let k = 0; k < 3 && !inside; k++) { const v = I[3 * f + k]; inside = vertexDistance(F, mesh.anchorFace[v], mesh.anchorBary[3 * v + 1], mesh.anchorBary[3 * v + 2], R, 3 * v) < r; }
      if (!inside) {
        const n = Math.max(2, Math.ceil((2 * L) / r));
        for (let p = 0; p <= n && !inside; p++) for (let q = 0; p + q <= n && !inside; q++) { const w = [(n - p - q) / n, p / n, q / n]; inside = probe(root, w[0] * B[i] + w[1] * B[i + 3] + w[2] * B[i + 6], w[0] * B[i + 1] + w[1] * B[i + 4] + w[2] * B[i + 7], w[0] * B[i + 2] + w[1] * B[i + 5] + w[2] * B[i + 8]); }
        inside ||= probe(root, (B[i] + B[i + 3] + B[i + 6]) / 3, (B[i + 1] + B[i + 4] + B[i + 7]) / 3, (B[i + 2] + B[i + 5] + B[i + 8]) / 3);
      }
      if (!inside) continue;
      count++;
      if (L > max) { max = L; at = f; }
    }
    return { maxEdge: max, triangles: count, witness: at < 0 ? null : { faceId: mesh.faceId[at], triangle: at, edge: max } };
  }

  // Smallest leaf that error alone may split: an eighth of the finest mandatory interval (1/64 of a wavelength by default).
  const errorFloor = () => { const z = Math.min(Infinity, ...zonesOf().map((q) => q.size)); return Number.isFinite(z) ? z / 8 : 0; };

  const measure = (mesh) => items.map((it) => ({
    id: it.s.id, lambda: it.lambda, ...longestInside(mesh, it.g.field),
    turns: it.g.turns.map((t) => ({ angleDeg: t.angleDeg, arc: t.arc, radius: t.radius, ...longestInside(mesh, t.field) })),
  }));

  // Vertex counts per stroke on a finished mesh: touched, and held back by the protected-loop mask.
  function vertexStats(mesh) {
    const out = items.map(() => ({ affectedVertices: 0, attenuatedVertices: 0, minMask: 1 })), R = mesh.rest;
    if (!items.length) return out;
    for (let v = 0; v < mesh.anchorId.length; v++) {
      const face = mesh.anchorFace[v], b0 = mesh.anchorBary[3 * v], b1 = mesh.anchorBary[3 * v + 1], b2 = mesh.anchorBary[3 * v + 2], cell = support.cellAt(face, b1, b2);
      if (!live[cell]) continue;
      heightIn(cell, face, b0, b1, b2, R, 3 * v);
      const m = lastMask;
      items.forEach((it, i) => {
        if (vertexDistance(it.g.field, face, b1, b2, R, 3 * v) >= it.r) return;
        out[i].affectedVertices++;
        if (m < 1) { out[i].attenuatedVertices++; out[i].minMask = Math.min(out[i].minMask, m); }
      });
    }
    return out;
  }

  // Heights for all vertices of a mesh with rest positions; untouched vertices keep the exact bits of the rest surface.
  // Contributions are cached per stroke and mesh, so dragging one stroke does not recompute the others. They are summed
  // in stroke order and then masked, exactly as heightIn does, so cached and direct heights agree bit for bit.
  function displace(mesh) {
    const nV = mesh.anchorId.length, R = mesh.rest, N = mesh.restNormals, positions = R.slice(), height = new Float64Array(nV);
    const mark = new Uint8Array(nV);
    for (const it of items) {
      const { list, h } = contribution(mesh, it);
      for (let q = 0; q < list.length; q++) { mark[list[q]] = 1; height[list[q]] += h[q]; }
    }
    const touchedVertices = [], fade = mask === null ? null : meshCache(mesh).memo(`mask ${protectWidth}`, () => new Float64Array(nV).fill(-1));
    for (let v = 0; v < nV; v++) {
      if (mark[v] === 0) continue;
      if (fade !== null) { if (fade[v] < 0) fade[v] = maskAt(mesh, v); height[v] *= fade[v]; }
      const h = height[v], o = 3 * v;
      if (h === 0) { height[v] = 0; continue; }
      touchedVertices.push(v);
      positions[o] = R[o] + N[o] * h; positions[o + 1] = R[o + 1] + N[o + 1] * h; positions[o + 2] = R[o + 2] + N[o + 2] * h;
    }
    return { positions, height, touchedVertices };
  }
  function maskAt(mesh, v) {
    const o = 3 * v, face = mesh.anchorFace[v], B = mesh.anchorBary;
    if (onProtected(face, B[o], B[o + 1], B[o + 2])) return 0;
    const d = vertexDistance(mask, face, B[o + 1], B[o + 2], mesh.rest, o);
    return d >= protectWidth ? 1 : S5(d / protectWidth);
  }
  function contribution(mesh, it) {
    const s = it.s;
    return meshCache(mesh).memo(JSON.stringify([support.level, it.g.key, s.strength, s.falloff]), () => {
      const near = meshCache(mesh).memo(`d ${support.level} ${it.g.key}`, () => {
        const { start, list } = verticesByCell(support, mesh), F = it.g.field, vs = [], ds = [], R = mesh.rest;
        for (const cell of F.cells) {
          if (F.bound[cell] >= it.r) continue;
          for (let q = start[cell]; q < start[cell + 1]; q++) {
            const v = list[q], o = 3 * v, c = 3 * cell, dx = R[o] - O[c], dy = R[o + 1] - O[c + 1], dz = R[o + 2] - O[c + 2];
            const d = F.at(cell, dx * X[c] + dy * X[c + 1] + dz * X[c + 2], dx * Y[c] + dy * Y[c + 1] + dz * Y[c + 2]);
            if (d < it.r) { vs.push(v); ds.push(d); }
          }
        }
        return { list: Uint32Array.from(vs), d: Float64Array.from(ds) };
      });
      const h = new Float64Array(near.d.length);
      for (let q = 0; q < h.length; q++) h[q] = it.f(near.d[q]);
      return { list: near.list, h };
    });
  }

  return {
    topology: topo, support, evalPoint, leafSize, errorFloor, measure, vertexStats, displace,
    strokes: items.map((it) => ({
      report: () => ({
        id: it.s.id, kind: it.s.kind, ...(it.s.stamp ? { stamp: it.s.stamp } : {}), lambda: it.lambda, reach: it.r, requestedInterval: it.size, unit: 'du',
        pathLength: it.g.path.length, points: { input: it.g.path.input, kept: it.g.path.kept }, corners: it.g.path.corners, dabs: it.s.kind === 'stamp' ? it.g.sources.length : null,
        cornerRadius: it.s.cornerRadius === undefined ? null : { requested: it.s.cornerRadius, achieved: it.g.path.corners.length ? Math.min(...it.g.path.corners.map((c) => c.radius)) : null },
      }),
    })),
  };
}

function inTriangle(T, i, p0, p1) {
  // p is three times a barycentric point; signs of the exact integer determinants, borders inclusive
  const s = (a, b) => { const ax = 3 * T[i + a], ay = 3 * T[i + a + 1], bx = 3 * T[i + b], by = 3 * T[i + b + 1]; return (bx - ax) * (p1 - ay) - (by - ay) * (p0 - ax); };
  const u = s(0, 3), v = s(3, 6), w = s(6, 0);
  return (u >= 0 && v >= 0 && w >= 0) || (u <= 0 && v <= 0 && w <= 0);
}

const meshCaches = new WeakMap(); // per connectivity, bounded
function meshCache(mesh) {
  let c = meshCaches.get(mesh.anchorId);
  if (!c) {
    const m = new Map();
    c = { memo(key, make) { if (m.has(key)) { const v = m.get(key); m.delete(key); m.set(key, v); return v; } const v = make(); m.set(key, v); if (m.size > 48) m.delete(m.keys().next().value); return v; } };
    meshCaches.set(mesh.anchorId, c);
  }
  return c;
}

const byCell = new WeakMap(); // keyed by the mesh's anchor array, which never changes for a given connectivity
export function verticesByCell(support, mesh) {
  let m = byCell.get(mesh.anchorId);
  if (m && m.support === support) return m;
  const nV = mesh.anchorId.length, cellOf = new Int32Array(nV), start = new Uint32Array(support.nF + 1);
  for (let v = 0; v < nV; v++) { const c = support.cellAt(mesh.anchorFace[v], mesh.anchorBary[3 * v + 1], mesh.anchorBary[3 * v + 2]); cellOf[v] = c; start[c + 1]++; }
  for (let c = 0; c < support.nF; c++) start[c + 1] += start[c];
  const at = start.slice(), list = new Uint32Array(nV);
  for (let v = 0; v < nV; v++) list[at[cellOf[v]]++] = v;
  m = { support, start, list };
  byCell.set(mesh.anchorId, m);
  return m;
}
