// The well: one variable-section blind passage. The route, arc length, twist-free frames and
// perimeter-exact sections come from the duct core; this module adds the six-station recipe, pose
// re-evaluation from material anchors, a distributed end patch and the joined rim.
import { makeSpline, solveLength, makeArc, transportFrames } from '../../vendor/src8/duct/curve.js';
import { stationControls, scaleTo, perimeterOf, roundedRectangle, sampleRing, boundsOf, selfCrossing, K } from '../../vendor/src8/duct/section.js';
import { pchipSlopes, hermiteWeights } from '../../vendor/src8/duct/math.js';
import { matchLoops, evalPairs } from '../../vendor/src8/socket/correspondence.js';
import { solveColumn, columnPoint } from '../../vendor/src8/socket/shape.js';
import { responseWeight } from '../../vendor/src8/socket/shape.js';
import { embed, spine } from './body.js';
import { place, turnAt } from './pose.js';
import { DEG, add, sub, mul, mad, dot, unit, dist, matVec, smooth, clamp } from './vec.js';

export const FULL = [0, 0.2, 0.45, 0.7, 0.9];       // stations that carry a full section
export const RIM = { z: 141.5, fillet: 4.2, depth: 10 };  // rim height, fillet radius, drop from rim to first section
const ROUND = 0.96;
// Entrance tilt toward the left root, two bend handles and the inner end, all at rest (x, z).
// One set per total length, found by tools/welltune.mjs against bend room, bed, underside and flank in five stances.
const FAMILY = [
  [75, 0.32, [-12.33, 115.17], [-35.21, 117.03], [-65.94, 118.16]], [85, 0.44, [-10.86, 117.57], [-44.88, 119.49], [-76.71, 119.87]], [95, 0.44, [-14.74, 108.54], [-56.12, 110.69], [-88.13, 119.99]],
  [105, 0.42, [-13.4, 113.2], [-59.4, 120.4], [-95.2, 114]], [115, 0.45, [-12.6, 114.59], [-66.07, 118.55], [-107.44, 113.98]], [125, 0.45, [-11.96, 121.22], [-61.08, 129.2], [-110.35, 101.23]], [135, 0.3, [-10.48, 107.93], [-56.1, 121.72], [-113.26, 98.31]],
];
let forced = null; export const setWellRest = (o) => { forced = o; }; // used by the tuning tool only
function restShape(length) { if (forced) return forced; const i = Math.min(FAMILY.length - 2, Math.max(0, FAMILY.findIndex((k) => k[0] >= length) - 1)), a = FAMILY[i], b = FAMILY[i + 1], t = clamp((length - a[0]) / (b[0] - a[0]), 0, 1), m = (p, q) => (t === 0 ? p : t === 1 ? q : p + t * (q - p)), v = (k) => a[k].map((x, d) => m(x, b[k][d])); return { tilt: m(a[1], b[1]), h1: v(2), h2: v(3), p1: v(4) }; }

/** Section specs in recipe order become perimeter + aspect; spans are the request, perimeter is what is held. */
export function stationSpecs(well) {
  return well.stations.map((s, i) => {
    const w = i === 0 ? well.entry : s.w * (i === 4 ? well.terminal : 1), h = s.h * (i === 4 ? well.terminal : 1), aspect = w / h;
    return { perimeter: h * roundedRectangle(aspect, ROUND).perimeter, aspect, roundness: ROUND, offsets: s.offsets, w, h };
  });
}
/** Rest anchors: five points and three directions stored as addresses on the arch. */
export function restAnchors(well) {
  const [x1, z1] = well.handle1, [x2, z2] = well.handle2, REST = restShape(well.length);
  const at = { p0: [0, 0, RIM.z - RIM.depth], h1: [REST.h1[0] + x1, 0, REST.h1[1] + z1], h2: [REST.h2[0] + x2, 0, REST.h2[1] + z2], p1: [REST.p1[0], 0, REST.p1[1]] };
  return { points: Object.fromEntries(Object.entries(at).map(([k, p]) => [k, { rest: p, address: embed(p) }])), t0: [-Math.sin(REST.tilt), 0, -Math.cos(REST.tilt)], t1: unit([-0.8, 0, -0.6]), slack: [0, 0, 1], tilt: REST.tilt };
}

export function solveWell(well, P) {
  const A = restAnchors(well), q = {}, turn = {};
  for (const [k, a] of Object.entries(A.points)) { q[k] = place(P, a.address); turn[k] = turnAt(P, a.address[0]); }
  const t0 = unit(matVec(turn.p0, A.t0)), t1 = unit(matVec(turn.p1, A.t1)), dir = unit(matVec(turn.h2, A.slack)), arms = [6.5, 9];
  const route = solveLength({ p0: q.p0, p1: q.p1, t0, t1 }, [q.h1, q.h2], arms, well.length, dir);
  const arc = makeArc(route.spline), rmf = transportFrames(arc, unit(matVec(turn.p0, [-Math.cos(A.tilt), 0, Math.sin(A.tilt)])));
  const specs = stationSpecs(well), made = specs.map(stationControls), keys = made.map((m) => m.controls), n = 2 * K;
  const columns = Array.from({ length: n }, (_, j) => keys.map((c) => c[j])), slopes = columns.map((y) => pchipSlopes(FULL, y)), per = specs.map((s) => s.perimeter), perSlopes = pchipSlopes(FULL, per);
  const mixAt = (w, y, m) => w.a * y[w.k] + w.b * y[w.k + 1] + w.c * m[w.k] + w.d * m[w.k + 1];
  const goal = (s) => mixAt(hermiteWeights(FULL, Math.min(s, 0.9)), per, perSlopes);
  const controlsAt = (s) => {
    const w = hermiteWeights(FULL, Math.min(s, 0.9)), out = new Float64Array(n);
    for (let j = 0; j < n; j++) out[j] = mixAt(w, columns[j], slopes[j]);
    if (well.lockPerimeter) scaleTo(out, goal(s));
    return out;
  };
  // Twist enters after the rim, so the entrance loop never turns when a deep station is edited.
  const twistAt = (s) => well.twist * DEG * smooth(0.12, 0.9, s);
  const frameAt = (s) => { const f = rmf.at(clamp(s, 0, 1)), a = twistAt(s), c = Math.cos(a), d = Math.sin(a); return { C: f.position, T: f.tangent, N: mad(mul(f.normal, c), f.binormal, d), B: mad(mul(f.binormal, c), f.normal, -d), curvature: f.curvature }; };
  const achieved = FULL.map((s, i) => { const c = controlsAt(s), ring = sampleRing(c, 384), b = boundsOf(ring); return { s, w: b.width, h: b.height, requestedW: specs[i].w, requestedH: specs[i].h, perimeter: perimeterOf(c), requestedPerimeter: per[i], crossing: selfCrossing(sampleRing(c, 192)) }; });
  return { route, arc, frameAt, controlsAt, length: arc.length, achieved, anchors: q, specs };
}

/** Bulge of the closed end: scale of the section at station s in the last tenth, elliptical. */
export const CAP_START = 0.9, CAP_RING = 0.972;
const capScale = (s) => (s <= CAP_START ? 1 : Math.sqrt(Math.max(0, 1 - ((s - CAP_START) / (1 - CAP_START)) ** 2)));

/** Stations of the wall rows: exact at every edited section, denser below the rim and over the end. */
export function wellRows(n) {
  const cap = Math.max(4, Math.round(n * 0.13)), out = [];
  const m = n - cap, share = [0, 0.29, 0.55, 0.79, 1].map((q) => Math.round(q * m));
  for (let i = 0; i <= m; i++) { let k = 0; while (k < 3 && share[k + 1] < i) k++; const t = (i - share[k]) / (share[k + 1] - share[k]); out.push(FULL[k] + (FULL[k + 1] - FULL[k]) * (k ? t : t * (0.6 + 0.4 * t))); }
  for (let i = 1; i <= cap; i++) { const a = (i / cap) * Math.asin((CAP_RING - CAP_START) / (1 - CAP_START)); out.push(CAP_START + (1 - CAP_START) * Math.sin(a)); }
  return out;
}

/** Material coordinate of column k at station s: matched to the rim loop at the top, uniform below. */
export const materialMap = (mat) => (s, k) => { let d = mat[k] + k / mat.length - mat[0]; d -= Math.round(d); return mat[0] - k / mat.length + d * responseWeight(s, 0.35, 1); };

/** Fills positions of wall rows and end patch. mat[j] is the material coordinate of column j at the rim. */
export function wellPositions(W, rows, mat, m, write, writeCap) {
  const M = mat.length, material = materialMap(mat); // columns run against the duct's material direction
  const curve = (c, x) => { const v = (x - Math.floor(x)) * K, i = Math.min(K - 1, Math.floor(v)), u = v - i, w = 1 - u, b = [w * w * w / 6, (3 * u * u * u - 6 * u * u + 4) / 6, (-3 * u * u * u + 3 * u * u + 3 * u + 1) / 6, u * u * u / 6]; let p = 0, q = 0; for (let k = 0; k < 4; k++) { const j = 2 * ((i - 1 + k + K) % K); p += b[k] * c[j]; q += b[k] * c[j + 1]; } return [p, q]; };
  rows.forEach((s, r) => {
    const c = W.controlsAt(s), f = W.frameAt(s), k = capScale(s);
    for (let j = 0; j < M; j++) {
      const [p, q] = curve(c, material(s, j)); // correspondence shift fades to the uniform pattern
      write(r, j, [f.C[0] + k * (p * f.N[0] + q * f.B[0]), f.C[1] + k * (p * f.N[1] + q * f.B[1]), f.C[2] + k * (p * f.N[2] + q * f.B[2])]);
    }
  });
  // End patch: a square grid bent onto the ellipsoidal cap, so no vertex collects more than a normal fan.
  const c = W.controlsAt(CAP_START), rim = capScale(CAP_RING);
  for (let a = 1; a < m; a++) for (let b = 1; b < m; b++) {
    const x = (2 * a) / m - 1, y = (2 * b) / m - 1, r = Math.max(Math.abs(x), Math.abs(y)), h = Math.hypot(x, y);
    let idx; // boundary column that this direction points at
    if (r < 1e-12) idx = 0;
    else { const u = x / r, v = y / r; idx = v <= -1 + 1e-12 ? (u + 1) / 2 * m : u >= 1 - 1e-12 ? m + (v + 1) / 2 * m : v >= 1 - 1e-12 ? 2 * m + (1 - u) / 2 * m : 3 * m + (1 - v) / 2 * m; }
    const [p, q] = curve(c, mat[0] - idx / M), k = rim * r, s = CAP_START + (1 - CAP_START) * Math.sqrt(Math.max(0, 1 - k * k)), f = W.frameAt(s);
    writeCap(a, b, [0, 1, 2].map((d) => f.C[d] + k * (p * f.N[d] + q * f.B[d])));
  }
}
/** Column index of patch boundary node (a, b). */
export function patchEdge(a, b, m) { return b === 0 ? a : a === m ? m + b : b === m ? 2 * m + (m - a) : 3 * m + (m - b); }

/** Correspondence of the rim loop with the first full section, both starting at the material crown. */
export function matchRim(rim, ring, frame) {
  const r = matchLoops(rim, ring, { origin: frame.C, u: frame.N, v: frame.B }, 'auto');
  return { at: (f) => evalPairs(r.pairs, f), monotonic: r.monotonic, selected: r.selected };
}
/** One joined column from the bed into the passage: circular fillet, then a tangent-matched cubic. */
export function rimColumn(p, inward, q, down, back, radius) {
  for (let r = radius; r > 0.4; r *= 0.8) { const c = solveColumn(p, inward, q, down, back, r); if (c.ok) return { col: c, radius: r }; }
  return { col: null, radius: 0 };
}
export { columnPoint, add, sub, dot, dist, spine };
