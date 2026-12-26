import { checkMesh, quantile } from './mesh.js';
import { TriangleTree } from './bvh.js';

/**
 * Cut a mesh with a plane. Returns
 *   polylines: [{closed, points: Float64Array(3n), faces: Uint32Array}]  one face per segment. A closed polyline does
 *     not repeat its first point: it has n segments, the last running from point n-1 to point 0. An open one has n-1.
 *   segmentCount, coplanarFaces (faces lying wholly in the plane; they add no segments of their own),
 *   degenerateChains (chains that collapse to one point, e.g. the plane just touching an apex; not emitted).
 *
 * Sign rule: signed distance >= 0 is positive. The result is therefore the border of the region {d >= 0} on the
 * surface, so each crossed face yields exactly one segment even when the plane runs through vertices or edges.
 * The rule is one-sided by design: an edge lying in the plane appears only if a face on its negative side exists.
 * Chaining follows shared mesh edges, never positions, so touching surfaces stay separate polylines. At a
 * non-manifold edge chains end instead of guessing a continuation.
 */
export function sectionMesh(mesh, { point, normal }) {
  checkMesh(mesh, 'sectionMesh');
  const { positions: P, indices: I } = mesh, V = P.length / 3, F = I.length / 3;
  const nl = Math.hypot(normal[0], normal[1], normal[2]);
  if (!(nl > 0 && nl < Infinity)) throw new RangeError('sectionMesh: normal must be finite and non-zero');
  const nx = normal[0] / nl, ny = normal[1] / nl, nz = normal[2] / nl;
  const px = point[0], py = point[1], pz = point[2];
  const d = new Float64Array(V), pos = new Uint8Array(V);
  for (let v = 0, o = 0; v < V; v++, o += 3) {
    const s = (P[o] - px) * nx + (P[o + 1] - py) * ny + (P[o + 2] - pz) * nz;
    d[v] = s; pos[v] = s >= 0 ? 1 : 0;
  }
  let coplanarFaces = 0;
  const cut = [];
  for (let f = 0, o = 0; f < F; f++, o += 3) {
    const a = I[o], b = I[o + 1], c = I[o + 2], s = pos[a] + pos[b] + pos[c];
    if (s === 0) continue;
    if (s !== 3) cut.push(f);
    else if (d[a] === 0 && d[b] === 0 && d[c] === 0) coplanarFaces++;
  }

  // Nodes are crossed mesh edges; links are crossed faces.
  const nodeOf = new Map(), nodePoint = [], nodeSegs = [], segA = [], segB = [];
  const node = (i, j) => {
    const a = i < j ? i : j, b = i < j ? j : i, key = a * V + b;
    let n = nodeOf.get(key);
    if (n === undefined) {
      n = nodeSegs.length; nodeOf.set(key, n); nodeSegs.push([]);
      // Always interpolated from the lower index so both neighbours get the identical point.
      const t = d[a] / (d[a] - d[b]);
      for (let k = 0; k < 3; k++) {
        const p = P[3 * a + k], q = P[3 * b + k];
        nodePoint.push(t === 0 ? p : t === 1 ? q : p + (q - p) * t);
      }
    }
    return n;
  };
  for (let s = 0; s < cut.length; s++) {
    const o = 3 * cut[s];
    let down = -1, upn = -1;
    for (let k = 0; k < 3; k++) {
      const i = I[o + k], j = I[o + (k + 1) % 3];
      if (pos[i] === pos[j]) continue;
      if (pos[i]) down = node(i, j); else upn = node(i, j);
    }
    // Entering through the falling edge gives neighbours of consistent winding the same travel direction.
    segA.push(down); segB.push(upn);
    nodeSegs[down].push(s); nodeSegs[upn].push(s);
  }

  const used = new Uint8Array(cut.length), polylines = [];
  let segmentCount = 0, degenerateChains = 0;
  const emit = (nodes, segs, closed) => {
    const pts = [], faces = [];
    const same = (i, q) => nodePoint[3 * i] === pts[q] && nodePoint[3 * i + 1] === pts[q + 1] && nodePoint[3 * i + 2] === pts[q + 2];
    const push = (i) => pts.push(nodePoint[3 * i], nodePoint[3 * i + 1], nodePoint[3 * i + 2]);
    push(nodes[0]);
    for (let i = 0; i < segs.length; i++) {
      const n = nodes[i + 1];
      // A plane through a vertex gives zero-length segments in the fan around it; they carry no geometry.
      if (same(n, pts.length - 3)) continue;
      faces.push(cut[segs[i]]);
      push(n);
    }
    if (!faces.length) { degenerateChains++; return; }
    if (closed) pts.length -= 3;
    segmentCount += faces.length;
    polylines.push({ closed, points: Float64Array.from(pts), faces: Uint32Array.from(faces) });
  };
  const walk = (s0, from) => {
    const nodes = [from], segs = [];
    let s = s0, at = from;
    for (;;) {
      used[s] = 1; segs.push(s);
      at = segA[s] === at ? segB[s] : segA[s];
      nodes.push(at);
      const inc = nodeSegs[at];
      if (inc.length !== 2) break;
      const next = inc[0] === s ? inc[1] : inc[0];
      if (used[next]) break;
      s = next;
    }
    return { nodes, segs, closed: at === from && nodeSegs[from].length === 2 };
  };
  // Open chains first, forward direction preferred, then whatever remains is a loop.
  for (let pass = 0; pass < 3; pass++) for (let s = 0; s < cut.length; s++) {
    if (used[s]) continue;
    let from = segA[s];
    if (pass === 0 && nodeSegs[segA[s]].length === 2) continue;
    if (pass === 1) { if (nodeSegs[segB[s]].length === 2) continue; from = segB[s]; }
    const c = walk(s, from);
    emit(c.nodes, c.segs, c.closed);
  }
  return { polylines, segmentCount, coplanarFaces, degenerateChains };
}

function segmentsOf(section, labels, wanted) {
  const segs = [];
  section.polylines.forEach((pl, polyline) => {
    const n = pl.points.length / 3;
    for (let i = 0; i < pl.faces.length; i++) {
      if (labels && labels[pl.faces[i]] !== wanted) continue;
      segs.push([polyline, i, i, (i + 1) % n, pl.faces[i]]);
    }
  });
  return segs;
}

function segmentTree(section, segs) {
  // A segment is stored as a triangle with a repeated corner; the closest-point routine handles that exactly.
  const positions = new Float64Array(6 * segs.length), indices = new Uint32Array(3 * segs.length);
  segs.forEach(([pl, , a, b], i) => {
    const p = section.polylines[pl].points;
    for (let k = 0; k < 3; k++) { positions[6 * i + k] = p[3 * a + k]; positions[6 * i + 3 + k] = p[3 * b + k]; }
    indices[3 * i] = 2 * i; indices[3 * i + 1] = 2 * i + 1; indices[3 * i + 2] = 2 * i + 1;
  });
  return new TriangleTree(positions, indices);
}

function directed(A, B, spacing, labelsA, labelsB) {
  const dist = [];
  let max = -1, w = null, arcSamples = 0, unmatched = 0;
  const probe = (tree, segsB, x, y, z, face, polyline, counted) => {
    let dd = Infinity;
    if (tree && tree.nearest(x, y, z)) dd = Math.sqrt(tree.d2);
    if (counted) { arcSamples++; dist.push(dd); if (dd === Infinity) unmatched++; }
    if (dd > max) {
      max = dd;
      w = { point: [x, y, z], face, polyline, distance: dd, nearest: null, nearestFace: null };
      if (dd < Infinity) { w.nearest = [tree.x, tree.y, tree.z]; w.nearestFace = segsB[tree.tri[tree.slot]][4]; }
    }
  };
  const groups = labelsA
    ? [...new Set(A.polylines.flatMap((p) => Array.from(p.faces, (f) => labelsA[f])))].sort((a, b) => a - b)
    : [null];
  for (const g of groups) {
    const segsB = segmentsOf(B, g === null ? null : labelsB, g);
    const tree = segsB.length ? segmentTree(B, segsB) : null;
    A.polylines.forEach((pl, polyline) => {
      const n = pl.points.length / 3, p = pl.points, S = pl.faces.length;
      const at = new Float64Array(S + 1);
      for (let i = 0; i < S; i++) {
        const a = 3 * i, b = 3 * ((i + 1) % n);
        at[i + 1] = at[i] + Math.hypot(p[b] - p[a], p[b + 1] - p[a + 1], p[b + 2] - p[a + 2]);
      }
      const inGroup = (i) => g === null || labelsA[pl.faces[i]] === g;
      const steps = Math.max(1, Math.ceil(at[S] / spacing - 1e-9)), last = pl.closed ? steps - 1 : steps;
      for (let k = 0, i = 0; k <= last; k++) {
        const s = at[S] * k / steps;
        while (i < S - 1 && at[i + 1] < s) i++;
        if (!inGroup(i)) continue;
        const a = 3 * i, b = 3 * ((i + 1) % n), len = at[i + 1] - at[i], t = len > 0 ? Math.min(1, (s - at[i]) / len) : 0;
        probe(tree, segsB, p[a] + (p[b] - p[a]) * t, p[a + 1] + (p[b + 1] - p[a + 1]) * t, p[a + 2] + (p[b + 2] - p[a + 2]) * t, pl.faces[i], polyline, true);
      }
      // Vertices feed the maximum only: peaks sit on corners, but counting them would skew the percentiles
      // towards finely meshed stretches.
      for (let i = 0; i < n; i++) {
        const f = Math.min(i, S - 1);
        if (inGroup(f)) probe(tree, segsB, p[3 * i], p[3 * i + 1], p[3 * i + 2], pl.faces[f], polyline, false);
      }
    });
  }
  const sorted = Float64Array.from(dist).sort();
  return { p50: quantile(sorted, 0.5), p95: quantile(sorted, 0.95), max: max < 0 ? NaN : max, witness: w, samples: arcSamples, unmatched };
}

/**
 * Bidirectional distance between two sections. Samples every polyline at equal arc length (at most `spacing` apart)
 * for the percentiles, adds the polyline vertices for the maximum, and measures to the other section's segments.
 * Distances are exact at the samples; between samples the true value can exceed the reported maximum by at most
 * spacing/2.
 *
 * With per-face labelsA and labelsB, points are only matched to segments of the same label, so a missing sheet
 * cannot hide behind its neighbour.
 *
 * status: 'ok' | 'empty-a' | 'empty-b' | 'empty' | 'unmatched'. One empty side gives max = Infinity; two empty sides
 * give NaN, so neither can pass a `<= limit` test by accident.
 */
export function compareSections(secA, secB, { spacing, labelsA = null, labelsB = null } = {}) {
  if (!(spacing > 0)) throw new RangeError('compareSections: spacing must be positive');
  if ((labelsA == null) !== (labelsB == null)) throw new TypeError('compareSections: give both labelsA and labelsB, or neither');
  const aToB = directed(secA, secB, spacing, labelsA, labelsB), bToA = directed(secB, secA, spacing, labelsB, labelsA);
  const ea = !secA.polylines.length, eb = !secB.polylines.length;
  const worst = (k) => (ea && eb ? NaN : Math.max(ea ? 0 : aToB[k], eb ? 0 : bToA[k]));
  const status = ea && eb ? 'empty' : ea ? 'empty-a' : eb ? 'empty-b' : aToB.unmatched + bToA.unmatched ? 'unmatched' : 'ok';
  return { status, aToB, bToA, p95: worst('p95'), max: worst('max'), samples: aToB.samples + bToA.samples, spacing };
}
