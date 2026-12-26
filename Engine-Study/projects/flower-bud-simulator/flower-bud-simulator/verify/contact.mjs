// Pair verdicts between different petals, and petal against base.
import { overlapPairs, triTriCross, triTriDistance2, minDistance, winding, triCentroid, triNormal, triArea, clipArea, basis, norm, dot } from './geom.mjs';
import { TOL } from './tolerances.mjs';

const range = (b) => [b.indexStart / 3, (b.indexStart + b.indexCount) / 3];

/** How deep a point is inside block b: positive inside, 0 outside. */
function depthInside(snap, b, tree, p) {
  const B = tree.bounds; for (let k = 0; k < 3; k++) if (p[k] < B[k] || p[k] > B[k + 3]) return 0;
  return winding(snap.P, snap.I, ...range(b), p[0], p[1], p[2]) > 0.5 ? tree.nearest(...p).d : 0;
}

/**
 * Exact pair test. `accept(tri)` may exclude triangles of a (used for the attachment strip against the base).
 * Order of tests: strict triangle crossing; then, for solids in contact or nested, sampled points inside the other solid.
 */
export function pairContact(snap, a, ta, b, tb, accept = null) {
  const { P, I } = snap;
  let crossings = 0, length = 0, witness = null; const crossingTris = new Set(), touching = [];
  overlapPairs(ta, tb, TOL.touch, (x, y) => {
    if (accept && !accept(x)) return;
    const c = triTriCross(P, I, x, P, I, y, TOL.cross);
    if (c) { crossings++; length += c.length; if (!witness || c.length > witness.length) witness = { triangles: [x, y], point: c.point, length: c.length }; crossingTris.add(x); crossingTris.add(y); return; }
    if (crossings || touching.length >= 400) return;
    const wa = [0, 0, 0], wb = [0, 0, 0], d = triTriDistance2(P, I, x, P, I, y, TOL.touch * TOL.touch * 1.0001, wa, wb);
    if (d <= TOL.touch * TOL.touch) touching.push([x, y, wa]);
  });
  let depth = 0, how = crossings ? 'triangles' : null;
  const tryPoint = (p, other, tree, tri) => { const d = depthInside(snap, other, tree, p); if (d > depth) { depth = d; if (!crossings && d > TOL.depth) { how = 'contained-sample'; witness = { triangles: [tri], point: p }; } } };
  if (crossings) {
    // Depth estimate: deepest vertex of a crossing triangle inside the other petal.
    const [a0, a1] = range(a); let n = 0;
    for (const t of crossingTris) { if (n++ > 200) break; const inA = t >= a0 && t < a1; for (let k = 0; k < 3; k++) { const v = 3 * I[3 * t + k]; tryPoint([P[v], P[v + 1], P[v + 2]], inA ? b : a, inA ? tb : ta, t); } }
  } else if (!accept) {
    for (const [x, y, m] of touching) for (const [t, other, tree] of [[x, b, tb], [y, a, ta]]) {
      const c = triCentroid(P, I, t), n = triNormal(P, I, t);
      tryPoint(c.map((v, k) => v - TOL.nudge * n[k]), other, tree, t);
      for (const f of [1e-3, 1e-2, 0.1, 0.5]) tryPoint(m.map((v, k) => v + f * (c[k] - v)), other, tree, t);
      if (how) break;
    }
    // A petal swallowed whole touches nothing: one vertex each way settles it.
    if (!how) for (const [p, other, tree] of [[a, b, tb], [b, a, ta]]) { const v = 3 * I[p.indexStart]; tryPoint([P[v], P[v + 1], P[v + 2]], other, tree, p.indexStart / 3); }
  }
  const crossing = crossings > 0 || how === 'contained-sample';
  const dist = crossing ? null : minDistance(ta, tb);
  return { crossing, how, crossingPairs: crossings, crossingLength: length, depth: crossing ? depth : 0, witness: crossing ? witness : { triangles: [dist.triA, dist.triB], pointA: [...dist.pointA], pointB: [...dist.pointB] }, distance: crossing ? 0 : dist.distance, touchingPairs: touching.length };
}

/** Area-weighted mean normal of a petal's outer face; smallest-extent direction when there is no such material. */
function faceNormal(snap, p) {
  const id = snap.materials.find((m) => m.name === 'outer-face')?.id, s = [0, 0, 0], [t0, t1] = range(p);
  for (let t = t0; t < t1; t++) if (snap.mat[t] === id) { const w = triArea(snap.P, snap.I, t), n = triNormal(snap.P, snap.I, t); for (let k = 0; k < 3; k++) s[k] += w * n[k]; }
  return Math.hypot(...s) > 0 ? norm(s) : null;
}

/** View direction used for "in projection": the mean of the two outer-face normals, or straight down when they oppose each other. Fixed rule, never tuned per pair. */
export function projectionAxis(snap, a, b) {
  const x = faceNormal(snap, a), y = faceNormal(snap, b);
  if (!x || !y) return x ?? y ?? [0, 0, 1];
  const s = [x[0] + y[0], x[1] + y[1], x[2] + y[2]];
  return Math.hypot(...s) > 0.3 ? norm(s) : [0, 0, 1];
}

/** Area shared by the two silhouettes, from the triangles that face the viewer. A petal that folds over itself in this view counts each layer. */
export function projectedOverlap(snap, ta, tb, axis) {
  const { P, I } = snap, [u, w] = basis(axis);
  const project = (tree) => { const out = []; for (const t of tree.order) { const o = []; for (let k = 0; k < 3; k++) { const v = 3 * I[3 * t + k], q = [P[v], P[v + 1], P[v + 2]]; o.push(dot(q, u), dot(q, w)); } if ((o[2] - o[0]) * (o[5] - o[1]) - (o[3] - o[1]) * (o[4] - o[0]) <= 0) continue; o.x0 = Math.min(o[0], o[2], o[4]); o.x1 = Math.max(o[0], o[2], o[4]); o.y0 = Math.min(o[1], o[3], o[5]); o.y1 = Math.max(o[1], o[3], o[5]); out.push(o); } return out; };
  const A = project(ta), B = project(tb).sort((p, q) => p.x0 - q.x0); let wide = 0, area = 0; for (const t of B) wide = Math.max(wide, t.x1 - t.x0);
  for (const s of A) {
    let lo = 0, hi = B.length; while (lo < hi) { const m = (lo + hi) >> 1; if (B[m].x0 < s.x0 - wide) lo = m + 1; else hi = m; }
    for (let i = lo; i < B.length && B[i].x0 < s.x1; i++) { const c = B[i]; if (c.x1 > s.x0 && c.y1 > s.y0 && c.y0 < s.y1) area += clipArea(s, c); }
  }
  return area;
}

/** crossing, else overlapping-in-projection, else edge-touching (contact without overlap in view), else separate. Contact is also reported on its own. */
export function verdictOf(snap, a, ta, b, tb, c, contact = TOL.contact) {
  const axis = projectionAxis(snap, a, b), projectedArea = projectedOverlap(snap, ta, tb, axis), inContact = c.crossing || c.distance <= contact;
  return { verdict: c.crossing ? 'crossing' : projectedArea > TOL.projArea ? 'overlapping-in-projection' : inContact ? 'edge-touching' : 'separate', inContact, axis, projectedArea };
}

export function allPairs(snap, trees, contact) {
  const out = [], n = snap.petals.length;
  for (let i = 0; i < n; i++) for (let j = i + 1; j < n; j++) {
    const a = snap.petals[i], b = snap.petals[j], c = pairContact(snap, a, trees[i], b, trees[j]);
    out.push({ a: a.id, b: b.id, ...c, ...verdictOf(snap, a, trees[i], b, trees[j], c, contact) });
  }
  return out;
}

/** Petals against the base. Contact is by design on the attachment strip only: attachment material, or all three corners anchored. */
export function baseContact(snap, trees, baseTree) {
  if (!baseTree) return [];
  const m = snap.materials.find((x) => x.name === 'attachment')?.id;
  return snap.petals.map((p, i) => {
    const anchors = new Set(p.anchorVertices), strip = (t) => snap.mat[t] === m || [0, 1, 2].every((k) => anchors.has(snap.I[3 * t + k]));
    const all = pairContact(snap, p, trees[i], snap.base, baseTree, () => true);
    const free = all.crossing ? pairContact(snap, p, trees[i], snap.base, baseTree, (t) => !strip(t)) : all;
    return { id: p.id, distance: all.distance, crossingPairs: all.crossingPairs, crossingOutsideStrip: free.crossingPairs, depthOutsideStrip: free.depth, witness: free.crossingPairs ? free.witness : null };
  });
}
