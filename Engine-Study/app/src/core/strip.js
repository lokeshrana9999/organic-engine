// Strips: a leaf spine is a chain of constant-rate arcs. With no sideways rate each step is exactly the
// leaf core's advance(); the general step adds in-plane bend and is exact for the same reason. Because a
// step's length is its material length, no pose, route or deployment can stretch or shorten a leaf.
import { advance } from '../../vendor/src8/leaf/spine.js';
import { add, sub, mul, mad, dot, cross, unit, clamp, matVec, logRot, len } from './vec.js';

/** Frame {P, T, B, N}, N = T x B. bend turns T to N, side turns T to B, twist turns B to N. */
export function step(F, bend, twist, side, h) {
  if (side === 0) return advance(F, bend, twist, h);
  const w = Math.hypot(bend, twist, side), a = w * h;
  const ax = [0, 1, 2].map((d) => (twist * F.T[d] - bend * F.B[d] + side * F.N[d]) / w), c = Math.cos(a), s = Math.sin(a), v = 1 - c;
  const turn = (q) => { const k = dot(ax, q) * v, x = cross(ax, q); return [q[0] * c + x[0] * s + ax[0] * k, q[1] * c + x[1] * s + ax[1] * k, q[2] * c + x[2] * s + ax[2] * k]; };
  const x = cross(ax, F.T), k = dot(ax, F.T), P = [0, 1, 2].map((d) => F.P[d] + F.T[d] * (s / w) + x[d] * (v / w) + ax[d] * k * (h - s / w));
  return { P, T: turn(F.T), B: turn(F.B), N: turn(F.N) };
}
/** Integrates rates (3 per piece: bend, twist, side) from a base frame. */
export function chain(rates, base, ds) {
  const n = rates.length / 3, out = new Array(n + 1); out[0] = base;
  for (let i = 0; i < n; i++) { let f = step(out[i], rates[3 * i], rates[3 * i + 1], rates[3 * i + 2], ds); if (i % 16 === 15) { const T = unit(f.T), B = unit(mad(f.B, T, -dot(f.B, T))); f = { P: f.P, T, B, N: cross(T, B) }; } out[i + 1] = f; }
  return out;
}
/** Rates that carry each sampled frame to the next. */
export function ratesOf(frames, ds) {
  const n = frames.length - 1, r = new Float64Array(3 * n);
  for (let i = 0; i < n; i++) {
    const a = frames[i], b = frames[i + 1], A = [a.T, a.B, a.N], Bm = [b.T, b.B, b.N], R = new Array(9);
    for (let p = 0; p < 3; p++) for (let q = 0; q < 3; q++) R[3 * p + q] = dot(A[p], Bm[q]);
    const w = logRot(R); r[3 * i] = -w[1] / ds; r[3 * i + 1] = w[0] / ds; r[3 * i + 2] = w[2] / ds;
  }
  return r;
}
/** Pure pursuit along a target polyline with bounded curvature. want(j) is the preferred front normal there. */
export function pursue(base, path, want, L, n, { kMax = 0.19, look = 9, sideMax = 0.006, twistMax = 0.045, start = 0 } = {}) {
  const ds = L / n, r = new Float64Array(3 * n), cum = [0]; for (let i = 1; i < path.length; i++) cum.push(cum[i - 1] + len(sub(path[i], path[i - 1])));
  const at = (u) => { const last = path.length - 1; if (u >= cum[last]) return { p: mad(path[last], unit(sub(path[last], path[last - 1])), u - cum[last]), j: last }; let lo = 0, hi = last; while (hi - lo > 1) { const m = (lo + hi) >> 1; if (cum[m] <= u) lo = m; else hi = m; } return { p: add(path[lo], mul(sub(path[hi], path[lo]), (u - cum[lo]) / (cum[hi] - cum[lo]))), j: lo }; };
  let F = base, u = start; const end = cum[cum.length - 1];
  for (let i = 0; i < n; i++) {
    let best = Infinity, bu = u; for (let k = 0; k <= 10; k++) { const q = u + (k / 10) * 2.5 * ds, d = len(sub(at(q).p, F.P)); if (d < best) { best = d; bu = q; } } u = bu;
    const ahead = at(u + look), d = sub(ahead.p, F.P), l = len(d) || 1; let kb = (2 * dot(d, F.N)) / (l * l), ks = (2 * dot(d, F.B)) / (l * l);
    if (dot(d, F.T) < 0) kb = kMax * (Math.sign(dot(d, F.N)) || 1);
    const w = want(Math.min(ahead.j, path.length - 1)), tw = clamp(-1.6 * dot(w, F.B) / look, -twistMax, twistMax);
    r[3 * i] = clamp(kb, -kMax, kMax); r[3 * i + 1] = tw; r[3 * i + 2] = clamp(ks, -sideMax, sideMax);
    F = step(F, r[3 * i], r[3 * i + 1], r[3 * i + 2], ds);
  }
  // One light smoothing pass keeps curvature continuous without moving the path noticeably.
  const o = r.slice(); for (let i = 1; i + 1 < n; i++) for (let k = 0; k < 3; k++) o[3 * i + k] = 0.25 * r[3 * i - 3 + k] + 0.5 * r[3 * i + k] + 0.25 * r[3 * i + 3 + k];
  return { rates: o, end, reached: u };
}
export { matVec };
