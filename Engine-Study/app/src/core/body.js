// Rest body: one swept arch, sole to sole. Every point of the plant gets a material address on this
// carrier: (station along the arch, offsets in that station's frame). Pose only moves the frames.
import { cubic, unit, sub, dot, len, clamp, smooth } from './vec.js';

// Left half of the sweep, sole to bridge centre: x, z, outer height, inner height, half depth, squareness.
const HALF = [
  [-105, 0, 43, 42, 38, 2.2], [-105, 5, 50.5, 48, 45.5, 2.2], [-104.4, 15, 51.5, 47, 46, 2.15], [-103, 30, 41.5, 37.5, 38, 2.1], [-100.4, 47, 29.5, 27.5, 30, 2.05],
  [-96.5, 66, 25, 24, 27.5, 2.05], [-91.5, 86, 29, 25, 32.5, 2.1], [-83, 106, 41, 28, 42, 2.2], [-68, 121, 47, 32, 49, 2.3], [-45, 129, 36, 34, 52, 2.35],
  [-22, 131.5, 22, 34, 53, 2.4], [0, 131.8, 16.5, 33.5, 53, 2.4],
];
export const PIVOT = [66.2, 0, 145];
export const PAD_X = 105;
export const LOOP = { reach: 78, theta: 0.4375 * Math.PI }; // shelter base: half extent along the arch, half angle around it

function buildSpine() {
  const pts = [...HALF, ...HALF.slice(0, -1).reverse().map(([x, ...r]) => [-x, ...r])], u = [0];
  for (let i = 1; i < pts.length; i++) u.push(u[i - 1] + Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]));
  const col = (k) => cubic(u, pts.map((p) => p[k])), X = col(0), Z = col(1), N = 1600, U = u[u.length - 1];
  const raw = [], out = {}; let s = 0, prev = null;
  for (let i = 0; i <= N; i++) { const q = (U * i) / N, x = X(q, out), dx = out.d, z = Z(q, out), dz = out.d; if (prev) s += Math.hypot(x - prev[0], z - prev[1]); prev = [x, z]; raw.push([s, q, x, z, dx, dz]); }
  const S = s, size = [2, 3, 4, 5].map(col);
  const at = (t) => { // exact spline evaluation at arc length t
    const k = clamp(t, 0, S); let lo = 0, hi = N; while (hi - lo > 1) { const m = (lo + hi) >> 1; if (raw[m][0] <= k) lo = m; else hi = m; }
    const w = (k - raw[lo][0]) / (raw[hi][0] - raw[lo][0] || 1), q = raw[lo][1] + w * (raw[hi][1] - raw[lo][1]);
    const x = X(q, out), dx = out.d, z = Z(q, out), dz = out.d, l = Math.hypot(dx, dz);
    return { s: k, C: [x, 0, z], T: [dx / l, 0, dz / l], n: [-dz / l, 0, dx / l], a: size[0](q), i: size[1](q), b: size[2](q), p: size[3](q) };
  };
  return { S, at };
}
export const spine = buildSpine();
export const CENTRE = spine.S / 2;

/** Offsets (along n, along y) of the outer skin at station frame f and angle th, th = 0 on the ridge. */
export function sectionAt(f, th) {
  const c = Math.cos(th), s = Math.sin(th), e = 2 / f.p;
  return [(c >= 0 ? f.a : -f.i) * Math.abs(c) ** e, Math.sign(s) * f.b * Math.abs(s) ** e];
}
export const restPoint = (f, on, oy) => [f.C[0] + f.n[0] * on, oy, f.C[2] + f.n[2] * on];
export const skinPoint = (s, th) => { const f = spine.at(s); return restPoint(f, ...sectionAt(f, th)); };

/** Address of an arbitrary rest point near the bridge: station whose cross plane contains it, plus offsets. */
const TABLE = Array.from({ length: 401 }, (_, i) => spine.at((spine.S * i) / 400));
export function embed(p) {
  let best = null;
  const g = (f) => (p[0] - f.C[0]) * f.T[0] + (p[2] - f.C[2]) * f.T[2];
  for (let i = 0; i < 400; i++) {
    const a = g(TABLE[i]), b = g(TABLE[i + 1]); if (!(a >= 0 && b < 0)) continue;
    let lo = TABLE[i].s, hi = TABLE[i + 1].s;
    for (let k = 0; k < 40; k++) { const m = (lo + hi) / 2; if (g(spine.at(m)) >= 0) lo = m; else hi = m; }
    const f = spine.at((lo + hi) / 2), on = (p[0] - f.C[0]) * f.n[0] + (p[2] - f.C[2]) * f.n[2];
    if (!best || Math.abs(on) < Math.abs(best[1])) best = [f.s, on, p[1]];
  }
  if (!best) throw new Error(`point ${p.map((x) => x.toFixed(1))} has no station on the arch`);
  return best;
}

/** Square-shell to round-shell map of the chart, so the shelter base is a smooth loop of grid vertices. */
export function warp(p, q) {
  const r = Math.max(Math.abs(p), Math.abs(q)); if (r < 1e-12) return [p, q];
  const h = Math.hypot(p, q), w = 1 - smooth(1, 1.95, r), k = 1 + w * (r / h - 1);
  return [p * k, q * k];
}
/** Chart grid: rows along the arch, columns around it. Returns [station, angle] for grid node (i, j). */
export function gridSizes(f) {
  const nTheta = Math.round(64 * f), ni = Math.round(40 * f), nj = Math.round(28 * f), leg = Math.round(38 * f);
  return { nTheta, ni, nj, leg, rows: 2 * leg + ni, iA: leg, iB: leg + ni, jLo: nTheta / 2 - nj / 2, jHi: nTheta / 2 + nj / 2, M: 2 * (ni + nj) };
}
export function gridAddress(G, i, j) {
  const inside = i >= G.iA && i <= G.iB, half = spine.S / 2 / LOOP.reach;
  let p;
  if (inside) p = (2 * (i - G.iA)) / G.ni - 1;
  else {
    const t = i < G.iA ? (G.iA - i) / G.leg : (i - G.iB) / G.leg; // 0 at the loop, 1 at the sole
    p = (1 + (half - 1) * (t + 0.18 * t * (1 - t))) * (i < G.iA ? -1 : 1); // slightly finer near the sole edge
  }
  const q = (j - G.nTheta / 2) / (G.nj / 2), [a, b] = warp(p, q);
  return [clamp(CENTRE + a * LOOP.reach, 0, spine.S), b * LOOP.theta];
}
export { unit, sub, dot, len };
