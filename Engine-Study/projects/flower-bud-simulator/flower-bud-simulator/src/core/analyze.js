/** Measurements read back from the finite-thickness triangles. Nothing here copies the builder's inputs as results. */
import { buildTree, refit, crossBlocks, blockDistance, rayHits, pointTri } from './collide.js';

const norm3 = (x, y, z) => Math.sqrt(x * x + y * y + z * z);
const round = (v, d = 6) => Math.round(v * 10 ** d) / 10 ** d;

/** Bounding trees for any Result-like object, cached per position array. */
const cache = new WeakMap();
export function treesOf(result) {
  const { positions, indices, restPositions } = result.mesh;
  let c = cache.get(positions);
  if (c) return c;
  const src = restPositions && restPositions.length === positions.length ? restPositions : positions;
  c = { ids: [], trees: [], boxes: [] };
  for (const p of result.petals) {
    const t = buildTree(src, indices, p.indexStart / 3, p.indexCount / 3);
    c.ids.push(p.id); c.trees.push(t); c.boxes.push(refit(t, positions, indices));
  }
  if (result.base) { const b = buildTree(positions, indices, result.base.indexStart / 3, result.base.indexCount / 3); c.ids.push('base'); c.trees.push(b); c.boxes.push(refit(b, positions, indices)); }
  cache.set(positions, c);
  return c;
}

/**
 * Exact triangle test. `pairs` is an optional list of [idA, idB]; ids may be 'base'. Attachment strips are embedded in
 * the base by design and are excluded only from the petal-base test.
 */
export function checkCrossings(result, options = {}) {
  if (!result.mesh) return { status: 'unverified', count: 0, crossings: [], text: 'no mesh' };
  const { positions, indices, triangleMaterial: mat } = result.mesh;
  const c = treesOf(result);
  const limit = options.limit ?? 1000;
  const want = options.pairs ? new Set(options.pairs.map(([a, b]) => [a, b].sort().join('|'))) : null;
  const list = []; let count = 0; let tested = 0;
  for (let i = 0; i < c.ids.length; i++) for (let j = i; j < c.ids.length; j++) {
    if (count >= limit) break;
    if (i === j && c.ids[i] === 'base') continue;
    if (want && !want.has([c.ids[i], c.ids[j]].sort().join('|'))) continue;
    tested++;
    const from = list.length;
    const skip = c.ids[j] === 'base' ? (ta) => mat[ta] === 5 : null;
    count += crossBlocks(positions, indices, c.trees[i], c.boxes[i], c.trees[j], c.boxes[j], limit - count, skip, list);
    for (let k = from; k < list.length; k++) { list[k].a = c.ids[i]; list[k].b = c.ids[j]; }
  }
  return { status: count ? 'crossing' : 'clear', count, limited: count >= limit, pairsTested: tested, crossings: list, excluded: 'attachment triangles against the base' };
}

/** Exact smallest surface distance over petal pairs, with witness triangles and points. */
export function minimumGap(result, options = {}) {
  const { positions, indices } = result.mesh;
  const c = treesOf(result);
  let best = { distance: options.bound ?? Infinity, a: null, b: null };
  for (let i = 0; i < result.petals.length; i++) for (let j = i + 1; j < result.petals.length; j++) {
    if (options.of && c.ids[i] !== options.of && c.ids[j] !== options.of) continue;
    const r = blockDistance(positions, indices, c.trees[i], c.boxes[i], c.trees[j], c.boxes[j], best.distance);
    if (r.triA >= 0 && r.distance < best.distance) best = { distance: r.distance, a: c.ids[i], b: c.ids[j], pointA: r.pointA, pointB: r.pointB, triA: r.triA, triB: r.triB };
  }
  return best.a ? best : null;
}

const vec = (P, a, b) => [P[b * 3] - P[a * 3], P[b * 3 + 1] - P[a * 3 + 1], P[b * 3 + 2] - P[a * 3 + 2]];
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const unit = (a) => { const l = Math.hypot(...a) || 1; return [a[0] / l, a[1] / l, a[2] / l]; };

function outerNormal(result, petal) {
  const { positions: P, indices: I, triangleMaterial: M } = result.mesh;
  const n = [0, 0, 0];
  for (let t = petal.indexStart / 3; t < (petal.indexStart + petal.indexCount) / 3; t++) {
    if (M[t] !== 2) continue;
    const c = cross(vec(P, I[t * 3], I[t * 3 + 1]), vec(P, I[t * 3], I[t * 3 + 2]));
    n[0] += c[0]; n[1] += c[1]; n[2] += c[2];
  }
  return unit(n);
}

/** Area shared by the projections of two petals along `axis`, estimated on a grid of `n` x `n` rays. */
function projectedOverlap(result, ia, ib, axis, n = 160) {
  const { positions: P, indices: I } = result.mesh;
  const w = unit(axis);
  const u = unit(cross(Math.abs(w[2]) > 0.9 ? [1, 0, 0] : [0, 0, 1], w)); const v = cross(w, u);
  const mark = [ia, ib].map((k) => {
    const p = result.petals[k];
    const pts = [];
    for (let i = p.indexStart; i < p.indexStart + p.indexCount; i++) { const q = I[i] * 3; const c = [P[q], P[q + 1], P[q + 2]]; pts.push([dot(c, u), dot(c, v)]); }
    return pts;
  });
  const box = mark.map((pts) => { let a = Infinity; let b = Infinity; let c = -Infinity; let d = -Infinity; for (const q of pts) { a = Math.min(a, q[0]); b = Math.min(b, q[1]); c = Math.max(c, q[0]); d = Math.max(d, q[1]); } return [a, b, c, d]; });
  const x0 = Math.max(box[0][0], box[1][0]); const y0 = Math.max(box[0][1], box[1][1]); const x1 = Math.min(box[0][2], box[1][2]); const y1 = Math.min(box[0][3], box[1][3]);
  if (x1 <= x0 || y1 <= y0) return 0;
  const hx = (x1 - x0) / n; const hy = (y1 - y0) / n;
  const grid = [new Uint8Array(n * n), new Uint8Array(n * n)];
  mark.forEach((pts, g) => {
    for (let i = 0; i < pts.length; i += 3) {
      const [a, b, c] = [pts[i], pts[i + 1], pts[i + 2]];
      const ar = (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]);
      if (Math.abs(ar) < 1e-14) continue;
      const i0 = Math.max(0, Math.ceil((Math.min(a[0], b[0], c[0]) - x0) / hx - 0.5)); const i1 = Math.min(n - 1, Math.floor((Math.max(a[0], b[0], c[0]) - x0) / hx - 0.5));
      const j0 = Math.max(0, Math.ceil((Math.min(a[1], b[1], c[1]) - y0) / hy - 0.5)); const j1 = Math.min(n - 1, Math.floor((Math.max(a[1], b[1], c[1]) - y0) / hy - 0.5));
      for (let j = j0; j <= j1; j++) for (let k = i0; k <= i1; k++) {
        const x = x0 + (k + 0.5) * hx; const y = y0 + (j + 0.5) * hy;
        const s = ((x - a[0]) * (c[1] - a[1]) - (y - a[1]) * (c[0] - a[0])) / ar; const t = ((b[0] - a[0]) * (y - a[1]) - (b[1] - a[1]) * (x - a[0])) / ar;
        if (s >= 0 && t >= 0 && s + t <= 1) grid[g][j * n + k] = 1;
      }
    }
  });
  let c = 0;
  for (let i = 0; i < n * n; i++) if (grid[0][i] && grid[1][i]) c++;
  return c * hx * hy;
}

export const TOUCH_TOLERANCE = 0.02;

/** Verdict for one pair: separate | edge-touching | overlapping-in-projection | crossing. */
export function pairReport(result, idA, idB, options = {}) {
  const ia = result.petals.findIndex((p) => p.id === idA); const ib = result.petals.findIndex((p) => p.id === idB);
  if (ia < 0 || ib < 0) throw new RangeError(`unknown petal: ${ia < 0 ? idA : idB}`);
  const c = treesOf(result);
  const { positions, indices } = result.mesh;
  const tolerance = options.touchTolerance ?? TOUCH_TOLERANCE;
  const na = outerNormal(result, result.petals[ia]); const nb = outerNormal(result, result.petals[ib]);
  let axis = options.axis;
  if (!axis) { const s = [na[0] + nb[0], na[1] + nb[1], na[2] + nb[2]]; axis = Math.hypot(...s) > 0.3 ? unit(s) : [0, 0, 1]; }
  const list = [];
  const crossings = crossBlocks(positions, indices, c.trees[ia], c.boxes[ia], c.trees[ib], c.boxes[ib], 1000, null, list);
  const d = blockDistance(positions, indices, c.trees[ia], c.boxes[ia], c.trees[ib], c.boxes[ib]);
  const overlap = projectedOverlap(result, ia, ib, axis);
  const area = Math.max(overlap, 0);
  const verdict = crossings > 0 ? 'crossing' : area > (options.areaTolerance ?? 0.05) ? 'overlapping-in-projection' : d.distance <= tolerance ? 'edge-touching' : 'separate';
  return { a: idA, b: idB, verdict, minDistance: crossings ? 0 : d.distance, pointA: d.pointA, pointB: d.pointB, triA: d.triA, triB: d.triB, crossingTriangles: crossings, firstCrossing: list[0] || null,
    projectionAxis: axis, projectedOverlapArea: round(area), touchTolerance: tolerance, units: 'mm' };
}

/**
 * Sheet thickness read off the triangles: from the centre of every face triangle the distance to the nearest point of the
 * opposite face. Facets that meet at a sharp fold are closer together than the authored thickness, and this shows it.
 */
function thickness(P, I, first, rows, columns) {
  const cells = columns - 1; let min = Infinity; let max = 0; let sum = 0; let area = 0;
  let x = 0; let y = 0; let z = 0;
  const near = (r, q, side) => {
    const u = 3 * (first + 4 * (r * cells + q) + 2 * (1 - side));   // each cell holds two outer triangles, then two inner ones
    return Math.min(pointTri(x, y, z, P, 3 * I[u], 3 * I[u + 1], 3 * I[u + 2]), pointTri(x, y, z, P, 3 * I[u + 3], 3 * I[u + 4], 3 * I[u + 5]));
  };
  for (let side = 0; side < 2; side++) for (let j = 0; j < rows - 1; j++) for (let m = 0; m < cells; m++) for (let h = 0; h < 2; h++) {
    const t = 3 * (first + 4 * (j * cells + m) + 2 * side + h);
    const a = 3 * I[t]; const b = 3 * I[t + 1]; const c = 3 * I[t + 2];
    x = (P[a] + P[b] + P[c]) / 3; y = (P[a + 1] + P[b + 1] + P[c + 1]) / 3; z = (P[a + 2] + P[b + 2] + P[c + 2]) / 3;
    // walk over the cells of the opposite face as long as it comes closer
    let r = j; let q = m; let best = near(r, q, side);
    for (let moved = true; moved;) {
      moved = false; const r0 = r; const q0 = q;
      for (let k = 0; k < 4; k++) {
        const rr = r0 + (k === 0 ? 1 : k === 1 ? -1 : 0); const qq = q0 + (k === 2 ? 1 : k === 3 ? -1 : 0);
        if (rr < 0 || qq < 0 || rr >= rows - 1 || qq >= cells) continue;
        const d = near(rr, qq, side);
        if (d < best - 1e-12) { best = d; r = rr; q = qq; moved = true; }
      }
    }
    const ux = P[b] - P[a]; const uy = P[b + 1] - P[a + 1]; const uz = P[b + 2] - P[a + 2];
    const vx = P[c] - P[a]; const vy = P[c + 1] - P[a + 1]; const vz = P[c + 2] - P[a + 2];
    const w = Math.sqrt((uy * vz - uz * vy) ** 2 + (uz * vx - ux * vz) ** 2 + (ux * vy - uy * vx) ** 2);
    const d = Math.sqrt(best);
    if (d < min) min = d; if (d > max) max = d; sum += d * w; area += w;
  }
  return { min, max, mean: sum / area };
}

/** Surface area and enclosed volume of one solid. */
function solidSize(P, I, start, count) {
  let area = 0; let volume = 0;
  for (let i = start; i < start + count; i += 3) {
    const a = 3 * I[i]; const b = 3 * I[i + 1]; const c = 3 * I[i + 2];
    const ux = P[b] - P[a]; const uy = P[b + 1] - P[a + 1]; const uz = P[b + 2] - P[a + 2];
    const vx = P[c] - P[a]; const vy = P[c + 1] - P[a + 1]; const vz = P[c + 2] - P[a + 2];
    const nx = uy * vz - uz * vy; const ny = uz * vx - ux * vz; const nz = ux * vy - uy * vx;
    area += 0.5 * norm3(nx, ny, nz); volume += (P[a] * nx + P[a + 1] * ny + P[a + 2] * nz) / 6;
  }
  return { area, volume };
}

/** Area of the surface halfway between the two faces, without the rim. */
function midSurface(X, v0, rows, columns) {
  const G = 3 * rows * columns; const M = new Float64Array(G);
  for (let i = 0; i < G; i++) M[i] = 0.5 * (X[3 * v0 + i] + X[3 * v0 + G + i]);
  let s = 0;
  const half = (a, b, d) => {
    const ux = M[b] - M[a]; const uy = M[b + 1] - M[a + 1]; const uz = M[b + 2] - M[a + 2];
    const vx = M[d] - M[a]; const vy = M[d + 1] - M[a + 1]; const vz = M[d + 2] - M[a + 2];
    s += 0.5 * norm3(uy * vz - uz * vy, uz * vx - ux * vz, ux * vy - uy * vx);
  };
  for (let j = 0; j < rows - 1; j++) for (let m = 0; m < columns - 1; m++) {
    const a = 3 * (j * columns + m); const b = a + 3; const c = a + 3 * columns; const d = c + 3;
    half(a, b, d); half(a, d, c);
  }
  return s;
}

/** Lengths, area and thickness of every petal, read from the exported solid. */
export function measure(result, options = {}) {
  const { positions: P, restPositions: Q, indices: I, triangleMaterial: M } = result.mesh;
  const gaps = options.gaps !== false;
  const out = [];
  for (const p of result.petals) {
    const { rows, columns, spineColumn } = p.regions.grid;
    const G = rows * columns; const v0 = p.vertexStart;
    const mid = (X, j, m) => { const a = (v0 + j * columns + m) * 3; const b = a + 3 * G; return [(X[a] + X[b]) / 2, (X[a + 1] + X[b + 1]) / 2, (X[a + 2] + X[b + 2]) / 2]; };
    const dist = (a, b) => norm3(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
    const at = (X, v) => [X[v * 3], X[v * 3 + 1], X[v * 3 + 2]];
    const spine = (X) => { let l = 0; for (let j = 1; j < rows; j++) l += dist(mid(X, j, spineColumn), mid(X, j - 1, spineColumn)); return l + dist(mid(X, rows - 1, spineColumn), at(X, p.tipVertices[spineColumn])); };
    const rowWidth = (X, j) => { let l = dist(mid(X, j, 0), at(X, p.leftMargin[j])) + dist(mid(X, j, columns - 1), at(X, p.rightMargin[j])); for (let m = 1; m < columns; m++) l += dist(mid(X, j, m), mid(X, j, m - 1)); return l; };
    const width = (X) => { let w = 0; for (let j = 0; j < rows; j++) w = Math.max(w, rowWidth(X, j)); return w; };
    const { area, volume } = solidSize(P, I, p.indexStart, p.indexCount);
    const thin = thickness(P, I, p.indexStart / 3, rows, columns);
    const length = spine(P); const rest = spine(Q); const wa = width(P); const wr = width(Q); const aa = midSurface(P, v0, rows, columns); const ar = midSurface(Q, v0, rows, columns);
    const req = result.requested && result.requested.petals ? result.requested.petals[p.id] : null;
    const gap = gaps ? minimumGap(result, { of: p.id, bound: 1e6 }) : null;
    const tip = at(P, p.tipVertices[spineColumn]);
    out.push({
      id: p.id, ring: p.ring, units: 'mm',
      requested: req ? { spineLength: req.spineLength, width: req.width, thickness: req.thickness } : null,
      achieved: { spineLength: round(length), width: round(wa), midArea: round(aa, 4), surfaceArea: round(area, 4), volume: round(volume, 4), thicknessMin: round(thin.min), thicknessMean: round(thin.mean), thicknessMax: round(thin.max) },
      rest: { spineLength: round(rest), width: round(wr), midArea: round(ar, 4) },
      spineDriftPercent: round((100 * (length - (req ? req.spineLength : rest))) / (req ? req.spineLength : rest), 5),
      widthDriftPercent: round((100 * (wa - (req ? req.width : wr))) / (req ? req.width : wr), 5),
      areaChangePercent: round((100 * (aa - ar)) / ar, 5),
      minGap: gap ? round(gap.distance) : null, nearest: gap ? (gap.a === p.id ? gap.b : gap.a) : null,
      tip: tip.map((x) => round(x)),
    });
  }
  return { units: { length: 'mm', area: 'mm^2', volume: 'mm^3' }, opening: result.opening ?? null, petals: out };
}

export function coverageDirections(elevationDeg = 40) {
  const e = (elevationDeg * Math.PI) / 180;
  const list = [{ name: 'above', direction: [0, 0, 1] }];
  for (let k = 0; k < 6; k++) { const a = (k * Math.PI) / 3; list.push({ name: `oblique-${k * 60}`, direction: [Math.cos(e) * Math.cos(a), Math.cos(e) * Math.sin(a), Math.sin(e)] }); }
  return list;
}

/**
 * Visible share of a small disc centred on the axis, seen from above and from six oblique directions. The disc faces
 * each viewer. Contact plays no part in this number.
 */
export function coverage(result, options = {}) {
  const radius = options.targetRadius ?? 1.5;
  const n = options.samples ?? 200;
  const top = result.request ? result.request.base.height : Math.max(...Array.from({ length: result.base.vertexCount }, (_, i) => result.mesh.positions[(result.base.vertexStart + i) * 3 + 2]));
  const height = options.targetHeight ?? top + radius + 1;
  const { positions, indices } = result.mesh;
  const c = treesOf(result);
  const dirs = options.directions ?? coverageDirections(options.elevationDeg);
  const golden = Math.PI * (3 - Math.sqrt(5));
  const views = dirs.map(({ name, direction }) => {
    const w = unit(direction).map((x) => (Math.abs(x) < 1e-12 ? 1e-12 : x));
    const u = unit(cross(Math.abs(w[2]) > 0.9 ? [1, 0, 0] : [0, 0, 1], w)); const v = cross(w, u);
    let seen = 0;
    for (let i = 0; i < n; i++) {
      const r = radius * Math.sqrt((i + 0.5) / n); const a = i * golden;
      const o = [r * (Math.cos(a) * u[0] + Math.sin(a) * v[0]), r * (Math.cos(a) * u[1] + Math.sin(a) * v[1]), height + r * (Math.cos(a) * u[2] + Math.sin(a) * v[2])];
      let hit = false;
      for (let k = 0; k < c.ids.length && !hit; k++) if (c.ids[k] !== 'base') hit = rayHits(positions, indices, c.trees[k], c.boxes[k], o, w);
      if (!hit) seen++;
    }
    return { name, direction: direction.map((x) => round(x)), visibleFraction: seen / n, coveredFraction: 1 - seen / n };
  });
  return { target: { shape: 'disc facing the viewer', center: [0, 0, height], radius, units: 'mm' }, samplesPerView: n, kind: 'sampled observation', views,
    worst: views.reduce((a, b) => (b.visibleFraction > a.visibleFraction ? b : a)), covered: views.every((x) => x.visibleFraction === 0) };
}
