// Measurements on exported positions. Shared vertex identity (topology) and the authored targets are the only
// inputs besides the triangles; solver-side frames, lengths and clearances are not trusted here.
import { MAT, PART_OF, LEAF, INNER } from '../core/leafspec.js';
import { wellRows } from '../core/well.js'; // only the row-to-station table
import { leafSize } from '../core/leaves.js'; // authored dimensions only
import { closestOnTriangle } from '../../vendor/src8/gasket/inspect/distance.js';
import { signedVolume } from '../../vendor/src8/soft/measure.js';

const G = (X, v) => [X[3 * v], X[3 * v + 1], X[3 * v + 2]], sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]], add = (a, b) => [a[0] + b[0], a[1] + b[1], a[2] + b[2]], mul = (a, k) => a.map((x) => x * k), dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2], len = (a) => Math.hypot(a[0], a[1], a[2]), cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]], unit = (a) => mul(a, 1 / (len(a) || 1)), mid = (a, b) => mul(add(a, b), 0.5);

/** Length of a sampled curve, each chord corrected to the arc through its neighbours. */
export function curveLength(P) {
  let L = 0; const turn = (i) => { if (i < 1 || i + 1 >= P.length) return null; const a = sub(P[i], P[i - 1]), b = sub(P[i + 1], P[i]), c = len(cross(a, b)) / (len(a) * len(b) || 1); return 2 * Math.asin(Math.min(1, c)) / (len(a) + len(b)); };
  for (let i = 0; i + 1 < P.length; i++) { const c = len(sub(P[i + 1], P[i])), k = [turn(i), turn(i + 1)].filter((x) => x !== null), q = k.length ? k.reduce((s, x) => s + x, 0) / k.length : 0; L += c * (1 + (q * c) ** 2 / 24); }
  return L;
}
/** Volume of one leaf, closed by a fan over its slit. */
function leafVolume(X, T, id) {
  const tri = []; for (let t = 0; t < T.materials.length; t++) if (T.materials[t] === MAT[id]) tri.push(T.triangles[3 * t], T.triangles[3 * t + 1], T.triangles[3 * t + 2]);
  const S = T.leaves[id].slit, n = S.front.length - 1, loop = [...S.front, ...S.back.slice(1, n).reverse()], base = G(X, S.front[n / 2]);
  // local copy keeps rounding small and lets the fan use its own apex
  const V = new Map(), P = [], idx = tri.map((v) => { if (!V.has(v)) { V.set(v, P.length / 3); P.push(...sub(G(X, v), base)); } return V.get(v); }); let c = [0, 0, 0]; for (const v of loop) c = add(c, mul(sub(G(X, v), base), 1 / loop.length)); const apex = P.length / 3; P.push(...c);
  const a = idx.slice(); for (let i = 0; i < loop.length; i++) a.push(V.get(loop[(i + 1) % loop.length]) ?? 0, V.get(loop[i]) ?? 0, apex);
  const b = idx.slice(); for (let i = 0; i < loop.length; i++) b.push(V.get(loop[i]) ?? 0, V.get(loop[(i + 1) % loop.length]) ?? 0, apex);
  const va = signedVolume(P, a), vb = signedVolume(P, b), edge = (I) => { const s = new Map(); for (let i = 0; i < I.length; i += 3) for (let k = 0; k < 3; k++) { const p = I[i + k], q = I[i + (k + 1) % 3]; s.set(`${p}|${q}`, 1); } let bad = 0; for (const k of s.keys()) { const [p, q] = k.split('|'); if (!s.has(`${q}|${p}`)) bad++; } return bad; };
  return Math.abs(edge(a) <= edge(b) ? va : vb);
}
/** Per leaf: centreline length, volume and least thickness against the authored flat leaf. */
export function retention(X, flat, T, recipe) {
  const out = {};
  for (const id of [...INNER, 'S-H']) {
    const A = T.leaves[id], line = (Y) => [mid(G(Y, A.slit.front[A.cols[0] / 2]), G(Y, A.slit.back[A.cols[0] / 2])), ...Array.from({ length: A.rows }, (_, r) => mid(G(Y, A.front[r + 1][A.cols[r + 1] / 2]), G(Y, A.back[r + 1][A.cols[r + 1] / 2])))];
    const L0 = curveLength(line(flat)), L = curveLength(line(X)), V0 = leafVolume(flat, T, id), V = leafVolume(X, T, id), t0 = recipe.leaves[id].thickness || LEAF[id].t;
    let least = Infinity, at = null; // local thickness = distance between paired points; the rounded edge is authored taper
    for (let r = Math.ceil(A.rows * 0.12); r < A.rows; r++) for (let j = 1; j < A.cols[r]; j++) { const d0 = len(sub(G(flat, A.front[r][j]), G(flat, A.back[r][j]))); if (d0 < 0.98 * t0) continue; const d = len(sub(G(X, A.front[r][j]), G(X, A.back[r][j]))) / d0; if (d < least) { least = d; at = [r / A.rows, (2 * j) / A.cols[r] - 1]; } }
    out[id] = { authored: leafSize(id, recipe).L, restLength: L0, length: L, lengthDrift: L / L0 - 1, authoredDrift: L / (leafSize(id, recipe).L) - 1, restVolume: V0, volume: V, volumeDrift: V / V0 - 1, leastThickness: least, thinnestAt: at };
  }
  return out;
}

/** Triangle soup with a uniform cell grid: exact nearest distance, independent of the solver's tree. */
export class Soup {
  constructor(X, I, pick, cell = 6) { this.X = X; this.I = I; this.cell = cell; this.map = new Map(); this.count = 0; for (let t = 0; t < I.length / 3; t++) { if (!pick(t)) continue; this.count++; const v = [0, 1, 2].map((k) => G(X, I[3 * t + k])), lo = [0, 1, 2].map((d) => Math.floor(Math.min(v[0][d], v[1][d], v[2][d]) / cell)), hi = [0, 1, 2].map((d) => Math.floor(Math.max(v[0][d], v[1][d], v[2][d]) / cell)); for (let i = lo[0]; i <= hi[0]; i++) for (let j = lo[1]; j <= hi[1]; j++) for (let k = lo[2]; k <= hi[2]; k++) { const q = (i + 512) * 1048576 + (j + 512) * 1024 + (k + 512), a = this.map.get(q); if (a) a.push(t); else this.map.set(q, [t]); } } }
  nearest(p, max) { const c = this.cell, b = p.map((x) => Math.floor(x / c)); let best = max, hit = null; const seen = new Set(); for (let ring = 0; ring * c - c < best + c && ring <= Math.ceil(max / c) + 1; ring++) { if ((ring - 1) * c > best) break; for (let i = -ring; i <= ring; i++) for (let j = -ring; j <= ring; j++) for (let k = -ring; k <= ring; k++) { if (Math.max(Math.abs(i), Math.abs(j), Math.abs(k)) !== ring) continue; const a = this.map.get((b[0] + i + 512) * 1048576 + (b[1] + j + 512) * 1024 + (b[2] + k + 512)); if (!a) continue; for (const t of a) { if (seen.has(t)) continue; seen.add(t); const q = closestOnTriangle(p, G(this.X, this.I[3 * t]), G(this.X, this.I[3 * t + 1]), G(this.X, this.I[3 * t + 2])), pt = q.point ?? q, d = len(sub(pt, p)); if (d < best) { best = d; hit = { d, point: pt, t }; } } } } return hit; }
}
/** Row of the passage grid that carries each edited section. */
const sectionRows = (T) => { const rows = wellRows(T.nW); return [0, 0.2, 0.45, 0.7, 0.9].map((s) => rows.findIndex((x) => Math.abs(x - s) < 1e-9)); };
const wallLike = new Set([MAT.well, MAT.end, MAT.rim]);
/** Section centres from the exported rings themselves. */
export const ringCentres = (X, T) => T.wall.map((R) => mul(R.reduce((s, v) => add(s, G(X, v)), [0, 0, 0]), 1 / R.length));

/** Sweeps a ball along the passage from above the rim to the last full section. */
export function sweepProbe(X, T, { diameter = 12, step = 0.75 } = {}) {
  const stations = wellRows(T.nW), C = ringCentres(X, T), last = T.nW - Math.max(4, Math.round(T.nW * 0.13)), soup = new Soup(X, T.triangles, (t) => wallLike.has(T.materials[t]) || T.materials[t] === MAT.bed), up = unit(sub(C[0], C[1])), path = [add(C[0], mul(up, 8)), ...C.slice(0, last + 1)];
  // Prefer the point of each section that is furthest from the wall: a few ascent steps inside the ring plane.
  const S = [0]; for (let i = 1; i < path.length; i++) S.push(S[i - 1] + len(sub(path[i], path[i - 1])));
  let least = { d: Infinity }, first = null, n = 0; const profile = [];
  for (let s = 0; s <= S.at(-1); s += step) { let i = 0; while (i < S.length - 2 && S[i + 1] < s) i++; const w = (s - S[i]) / (S[i + 1] - S[i]), p = add(mul(path[i], 1 - w), mul(path[i + 1], w)), h = soup.nearest(p, 30), d = h ? h.d : 30; n++; const station = i ? stations[i - 1] + w * (stations[i] - stations[i - 1]) : 0; profile.push([station, 2 * d]); if (d < least.d) least = { d, station, point: h?.point, triangle: h?.t, centre: p }; if (!first && d < diameter / 2) { first = { station, clearDiameter: 2 * d, point: h.point, triangle: h.t, centre: p }; const row = Math.max(0, Math.min(last, i - 1 + Math.round(w))), near = Array.from({ length: T.nW + 1 }, (_, q) => q).filter((q) => Math.abs(stations[q] - station) < 0.06), R = near.map((q) => { const W = T.wall[q], c = C[q]; return Math.max(...W.map((v) => len(sub(G(X, v), c)))); }); first.kind = Math.min(...R) < diameter / 2 ? 'lid: the whole section closes in' : 'wall: one side reaches in'; } }
  return { passes: !first, diameter, narrowest: 2 * least.d, narrowestAt: least.station, first, samples: n, step, profile };
}
/** Least material between the passage and the outside skin. */
export function shell(X, T) {
  const soup = new Soup(X, T.triangles, (t) => T.materials[t] === MAT.skin, 8); let best = { d: Infinity }; T.wall.forEach((R, r) => R.forEach((v, k) => { if (k % 2) return; const p = G(X, v), h = soup.nearest(p, Math.min(40, best.d + 0.01)); if (h && h.d < best.d) best = { d: h.d, station: wellRows(T.nW)[r], point: p, other: h.point, t: h.t }; }));
  return { least: best.d, at: best.station, point: best.point, other: best.other };
}
/** Profiles, join angle and fans around the passage. */
export function passage(X, T, target) {
  const ring = (R) => R.map((v) => G(X, v)), per = (P) => P.reduce((s, p, i) => s + len(sub(P[(i + 1) % P.length], p)), 0), last = T.nW - Math.max(4, Math.round(T.nW * 0.13)), rows = sectionRows(T), poly = (n, L) => L; const profiles = [];
  rows.forEach((r, i) => { const P = ring(T.wall[r]), c = mul(P.reduce(add), 1 / P.length); let N = [0, 0, 0]; P.forEach((p, k) => { N = add(N, cross(sub(p, c), sub(P[(k + 1) % P.length], c))); }); let L = 0; for (let k = 0; k < P.length; k++) { const c0 = len(sub(P[(k + 1) % P.length], P[k])), a = sub(P[k], P[(k + P.length - 1) % P.length]), b = sub(P[(k + 1) % P.length], P[k]), kap = (2 * Math.asin(Math.min(1, len(cross(a, b)) / (len(a) * len(b))))) / (len(a) + len(b)); L += c0 * (1 + (kap * c0) ** 2 / 24); } const want = target[i]; profiles.push({ station: [0, 0.2, 0.45, 0.7, 0.9][i], perimeter: L, polyline: per(P), requested: want.perimeter, error: L / want.perimeter - 1, area: len(N) / 2 }); });
  // Join: direction of each column just above and just below the shared ring.
  let worst = 0, column = -1; const nR = T.rim.length - 1, slope = (a, b, c) => { const u = sub(b, a), v = sub(c, b), lu = len(u), lv = len(v); return add(mul(u, 1 / lu), mul(sub(mul(v, 1 / lv), mul(u, 1 / lu)), lu / (lu + lv))); };
  for (let k = 0; k < T.M; k++) { const g = (R, r) => G(X, R[r][k]), up = [g(T.rim, nR - 2), g(T.rim, nR - 1), g(T.rim, nR)], dn = [g(T.wall, 0), g(T.wall, 1), g(T.wall, 2)], a = add(mul(sub(up[2], up[1]), 1.5 / len(sub(up[2], up[1]))), mul(sub(up[1], up[0]), -0.5 / len(sub(up[1], up[0])))), b = add(mul(sub(dn[1], dn[0]), 1.5 / len(sub(dn[1], dn[0]))), mul(sub(dn[2], dn[1]), -0.5 / len(sub(dn[2], dn[1])))), ang = (Math.acos(Math.min(1, dot(unit(a), unit(b)))) * 180) / Math.PI; if (ang > worst) { worst = ang; column = k; } } void slope; void poly;
  return { profiles, joinAngle: worst, joinColumn: column };
}
/** Manifold audit restricted to counts used by the report. */
export function fans(T) { const e = new Map(), I = T.triangles; for (let t = 0; t < I.length; t += 3) for (let k = 0; k < 3; k++) { const a = I[t + k], b = I[t + ((k + 1) % 3)], q = a < b ? a * T.nV + b : b * T.nV + a; e.set(q, (e.get(q) ?? 0) + 1); } let bad = 0; for (const n of e.values()) if (n !== 2) bad++; return { edges: e.size, notTwo: bad }; }

/** Passive landmarks: addresses on the skin of bridge, shoulders and beds that no active control moves. */
export function markers(T) {
  const f = T.f, sk = new Map(T.skin.map(([v, i, j]) => [`${i},${j}`, v])), { iA, iB, nTheta, jLo, jHi } = T.G, at = (i, j) => sk.get(`${i},${((j % nTheta) + nTheta) % nTheta}`), c = (iA + iB) / 2, out = {}, up = nTheta / 2, name = (n, i, j) => { const v = at(i, j); if (v !== undefined) out[n] = v; };
  name('bridge front', c, jLo - 4 * f); name('bridge rear', c, jHi + 4 * f); name('left bank front', iA + 6 * f, jLo - 2 * f); name('right bank front', iB - 6 * f, jLo - 2 * f); name('left bank rear', iA + 6 * f, jHi + 2 * f); name('right bank rear', iB - 6 * f, jHi + 2 * f); name('left shoulder', iA - 4 * f, up); name('right shoulder', iB + 4 * f, up); name('bridge under', c, 0); out['left bed'] = T.bed[9 * f][T.M / 2]; out['right bed'] = T.bed[9 * f][0];
  return out;
}
/** Relative change of distance for every marker pair between two poses. */
export function pairStrain(X0, X1, m0, m1 = m0) { const K = Object.keys(m0).filter((k) => k in m1), out = []; for (let i = 0; i < K.length; i++) for (let j = i + 1; j < K.length; j++) { const a = len(sub(G(X0, m0[K[i]]), G(X0, m0[K[j]]))), b = len(sub(G(X1, m1[K[i]]), G(X1, m1[K[j]]))); out.push({ pair: [K[i], K[j]], rest: a, moved: b, change: b / a - 1 }); } return out.sort((p, q) => Math.abs(q.change) - Math.abs(p.change)); }
/** Ground contact read from the soles: deepest point, footprints, and where an even-density body would balance. */
export function support(X, T) {
  let deepest = Infinity; for (let i = 2; i < X.length; i += 3) deepest = Math.min(deepest, X[i]);
  const pads = T.soles.map((s) => s.rings.flat().filter((v) => X[3 * v + 2] < 0.05).map((v) => [X[3 * v], X[3 * v + 1]])), hull = (P) => { const p = P.slice().sort((a, b) => a[0] - b[0] || a[1] - b[1]), c = (o, a, b) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]), half = (q) => { const h = []; for (const x of q) { while (h.length > 1 && c(h.at(-2), h.at(-1), x) <= 0) h.pop(); h.push(x); } h.pop(); return h; }; return p.length < 3 ? p : [...half(p), ...half(p.slice().reverse())]; }, area = (H) => Math.abs(H.reduce((s, p, i) => { const q = H[(i + 1) % H.length]; return s + p[0] * q[1] - q[0] * p[1]; }, 0)) / 2;
  let vol = 0; const c = [0, 0, 0], I = T.triangles; for (let t = 0; t < I.length; t += 3) { const a = G(X, I[t]), b = G(X, I[t + 1]), d = G(X, I[t + 2]), v = dot(a, cross(b, d)) / 6; vol += v; for (let k = 0; k < 3; k++) c[k] += (v * (a[k] + b[k] + d[k])) / 4; }
  const centre = c.map((x) => x / vol), H = hull(pads.flat()); let margin = H.length < 3 ? -Infinity : Infinity; H.forEach((p, i) => { const q = H[(i + 1) % H.length], l = Math.hypot(q[0] - p[0], q[1] - p[1]) || 1; margin = Math.min(margin, ((q[0] - p[0]) * (centre[1] - p[1]) - (q[1] - p[1]) * (centre[0] - p[0])) / l); });
  return { deepest, footprints: pads.map((p) => (p.length > 2 ? area(hull(p)) : 0)), centre, margin, hull: H, balanced: margin > 0 };
}
/** Best rigid motion from A to B (Horn's quaternion method by power iteration), and the residual it leaves. */
export function rigidFit(A, B) {
  const n = A.length, ca = mul(A.reduce(add), 1 / n), cb = mul(B.reduce(add), 1 / n), S = Array.from({ length: 3 }, () => [0, 0, 0]); A.forEach((a, i) => { const p = sub(a, ca), q = sub(B[i], cb); for (let r = 0; r < 3; r++) for (let c = 0; c < 3; c++) S[r][c] += p[r] * q[c]; });
  const [[xx, xy, xz], [yx, yy, yz], [zx, zy, zz]] = S, N = [[xx + yy + zz, yz - zy, zx - xz, xy - yx], [yz - zy, xx - yy - zz, xy + yx, zx + xz], [zx - xz, xy + yx, -xx + yy - zz, yz + zy], [xy - yx, zx + xz, yz + zy, -xx - yy + zz]], shift = Math.max(...N.map((r) => r.reduce((s, x) => s + Math.abs(x), 0))); let q = [1, 0.01, 0.02, 0.03];
  for (let it = 0; it < 4000; it++) { const w = N.map((r, i) => r.reduce((s, x, j) => s + x * q[j], 0) + shift * q[i]), l = Math.hypot(...w); q = w.map((x) => x / l); }
  const [w, x, y, z] = q, R = [[1 - 2 * (y * y + z * z), 2 * (x * y - w * z), 2 * (x * z + w * y)], [2 * (x * y + w * z), 1 - 2 * (x * x + z * z), 2 * (y * z - w * x)], [2 * (x * z - w * y), 2 * (y * z + w * x), 1 - 2 * (x * x + y * y)]], map = (p) => { const d = sub(p, ca); return add(cb, R.map((r) => dot(r, d))); };
  return { map, residual: A.map((a, i) => len(sub(map(a), B[i]))) };
}
/** Winding of the ribbon centreline about the left root, its travel past the crest, and where the tip ends. */
export function wrapOf(X, T, axis) {
  const A = T.leaves['R-1'], P = Array.from({ length: A.rows }, (_, r) => mid(G(X, A.front[r + 1][A.cols[r + 1] / 2]), G(X, A.back[r + 1][A.cols[r + 1] / 2]))), u = unit(axis.dir), e = unit(sub(axis.ref, mul(u, dot(axis.ref, u)))), w = cross(u, e); let turn = 0, prev = null, past = 0; let crest = 0; P.forEach((p, i) => { if (p[2] > P[crest][2]) crest = i; });
  for (let i = crest; i < P.length; i++) { const d = sub(P[i], axis.at), a = Math.atan2(dot(d, w), dot(d, e)); if (prev !== null) { let k = a - prev; k -= 2 * Math.PI * Math.round(k / (2 * Math.PI)); turn += k; } prev = a; if (i > crest) past += len(sub(P[i], P[i - 1])); }
  return { winding: Math.abs((turn * 180) / Math.PI), travelPastCrest: past, tip: P.at(-1), crest: P[crest] };
}
export { G, PART_OF };
