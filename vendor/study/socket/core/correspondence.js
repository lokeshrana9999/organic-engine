// Ordered correspondence between the aperture loop and the tube mount loop, both cut at their seam markers.
// Positions along a loop are arc-length fractions in [0,1], counter-clockwise from the seam.
import { dist, dot, sub } from './math.js';

const GRID = 144;                         // equal arc-length samples per loop
const STEPS = [[1, 1], [1, 2], [2, 1], [2, 3], [3, 2], [1, 3], [3, 1]]; // strictly increasing on both loops
const WEIGHT = { position: 0.6, stretch: 0.12 };

/** Arc-length fraction of every vertex of a closed loop, starting at 0. */
export function arcFractions(points) {
  const acc = [0]; for (let i = 0; i < points.length; i++) acc.push(acc[i] + dist(points[i], points[(i + 1) % points.length]));
  const L = acc[points.length]; return { fractions: acc.slice(0, points.length).map((s) => s / L), length: L };
}
/** Loop -> equal arc-length samples in the aperture plane: normalised position and heading. */
function profile(points, frame) {
  const { fractions } = arcFractions(points), n = points.length, xy = points.map((p) => { const r = sub(p, frame.origin); return [dot(r, frame.u), dot(r, frame.v)]; });
  const s = []; let k = 0; for (let i = 0; i < GRID; i++) { const f = i / GRID; while (k + 1 < n && fractions[k + 1] <= f) k++; const a = fractions[k], b = k + 1 < n ? fractions[k + 1] : 1, w = (f - a) / (b - a), p = xy[k], q = xy[(k + 1) % n]; s.push([p[0] + (q[0] - p[0]) * w, p[1] + (q[1] - p[1]) * w]); }
  const c = s.reduce((m, p) => [m[0] + p[0] / GRID, m[1] + p[1] / GRID], [0, 0]), size = Math.sqrt(s.reduce((m, p) => m + (p[0] - c[0]) ** 2 + (p[1] - c[1]) ** 2, 0) / GRID);
  const pos = s.map((p) => [(p[0] - c[0]) / size, (p[1] - c[1]) / size]), dir = pos.map((_, i) => { const a = pos[(i + GRID - 2) % GRID], b = pos[(i + 2) % GRID], l = Math.hypot(b[0] - a[0], b[1] - a[1]); return [(b[0] - a[0]) / l, (b[1] - a[1]) / l]; });
  pos.push(pos[0]); dir.push(dir[0]); return { pos, dir };
}
function costs(A, B) {
  const node = (i, j) => { const a = A.dir[i], b = B.dir[j], turn = Math.atan2(a[0] * b[1] - a[1] * b[0], a[0] * b[0] + a[1] * b[1]), p = A.pos[i], q = B.pos[j]; return turn * turn + WEIGHT.position * ((p[0] - q[0]) ** 2 + (p[1] - q[1]) ** 2); };
  const step = (n0, n1, di, dj) => ((n0 + n1) / 2 + WEIGHT.stretch * Math.log(dj / di) ** 2) * (di + dj) / (2 * GRID);
  return { node, step };
}
/** Distortion of any increasing map on the shared functional, sampled on the grid. */
function mapCost(A, B, phi) {
  let total = 0; const at = (X, k, f) => { const i = Math.min(GRID - 1, Math.floor(f * GRID)), w = f * GRID - i; return [0, 1].map((c) => X[k][i][c] * (1 - w) + X[k][i + 1][c] * w); };
  for (let i = 0; i < GRID; i++) { const f = (i + 0.5) / GRID, g0 = phi(i / GRID), g1 = phi((i + 1) / GRID), g = (g0 + g1) / 2, a = at(A, 'dir', f), b = at(B, 'dir', g), p = at(A, 'pos', f), q = at(B, 'pos', g), turn = Math.atan2(a[0] * b[1] - a[1] * b[0], a[0] * b[0] + a[1] * b[1]), rate = (g1 - g0) * GRID; total += (turn * turn + WEIGHT.position * ((p[0] - q[0]) ** 2 + (p[1] - q[1]) ** 2) + WEIGHT.stretch * Math.log(rate) ** 2) * (1 + rate) / (2 * GRID); }
  return total;
}
/** Dynamic programme over slope-bounded strictly increasing paths, then an odd-symmetric smoothing that keeps order and seam. */
function monotoneMatch(A, B) {
  const N = GRID, W = N + 1, best = new Float64Array(W * W).fill(Infinity), from = new Int8Array(W * W).fill(-1), { node, step } = costs(A, B), C = new Float64Array(W * W);
  for (let i = 0; i <= N; i++) for (let j = 0; j <= N; j++) C[i * W + j] = node(i, j);
  best[0] = 0;
  for (let i = 1; i <= N; i++) for (let j = Math.max(1, Math.ceil(i / 3)); j <= Math.min(N, 3 * i); j++) for (let s = 0; s < STEPS.length; s++) { const [di, dj] = STEPS[s], a = i - di, b = j - dj; if (a < 0 || b < 0) continue; const prev = best[a * W + b]; if (prev === Infinity) continue; const c = prev + step(C[a * W + b], C[i * W + j], di, dj); if (c < best[i * W + j]) { best[i * W + j] = c; from[i * W + j] = s; } }
  const path = [[N, N]]; for (let i = N, j = N; i || j;) { const [di, dj] = STEPS[from[i * W + j]]; i -= di; j -= dj; path.push([i, j]); } path.reverse();
  let g = new Float64Array(W); for (let i = 0, k = 0; i <= N; i++) { while (path[k + 1] && path[k + 1][0] < i) k++; const [a, b] = path[k], [c, d] = path[Math.min(k + 1, path.length - 1)]; g[i] = (c === a ? b : b + ((d - b) * (i - a)) / (c - a)) / N - i / N; }
  const R = 5; for (let pass = 0; pass < 3; pass++) { const h = new Float64Array(W); for (let i = 1; i < N; i++) { let s = 0; for (let r = -R; r <= R; r++) { const k = i + r; s += k < 0 ? -g[-k] : k > N ? -g[2 * N - k] : g[k]; } h[i] = s / (2 * R + 1); } g = h; }
  return Array.from(g, (x, i) => [i / N, i === 0 ? 0 : i === N ? 1 : i / N + x]);
}
/** Piecewise-linear evaluation; `col` picks the input column so the inverse uses the same pairs. */
export function evalPairs(pairs, x, col = 0) { let lo = 0, hi = pairs.length - 1; while (hi - lo > 1) { const m = (lo + hi) >> 1; if (pairs[m][col] <= x) lo = m; else hi = m; } const a = pairs[lo], b = pairs[hi], o = 1 - col; return a[o] + ((b[o] - a[o]) * (x - a[col])) / (b[col] - a[col]); }
export const isMonotone = (pairs) => pairs.every((p, i) => !i || (p[0] > pairs[i - 1][0] && p[1] > pairs[i - 1][1]));

/** Compare both maps, pick one (or obey `method`), and repeat the match with both loops travelled the other way. */
export function matchLoops(apPoints, moPoints, frame, method) {
  const A = profile(apPoints, frame), B = profile(moPoints, frame), arcPairs = Array.from({ length: GRID + 1 }, (_, i) => [i / GRID, i / GRID]), monoPairs = monotoneMatch(A, B);
  const flip = (p) => [p[0], ...p.slice(1).reverse()], Ar = profile(flip(apPoints), frame), Br = profile(flip(moPoints), frame), back = monotoneMatch(Ar, Br);
  let maxDisagreement = 0; for (let i = 0; i <= GRID; i++) maxDisagreement = Math.max(maxDisagreement, Math.abs(monoPairs[i][1] - (1 - back[GRID - i][1])));
  const describe = (pairs) => { const rate = pairs.slice(1).map((p, i) => (p[1] - pairs[i][1]) / (p[0] - pairs[i][0])); return { cost: mapCost(A, B, (x) => evalPairs(pairs, x)), monotonic: isMonotone(pairs), minStretch: Math.min(...rate), maxStretch: Math.max(...rate), pairs }; };
  const arc = describe(arcPairs), monotone = describe(monoPairs);
  const selected = method === 'auto' ? (monotone.cost < 0.98 * arc.cost ? 'monotone' : 'arc') : method, chosen = selected === 'arc' ? arc : monotone;
  return { requested: method, selected, pairs: chosen.pairs, arc, monotone, monotonic: chosen.monotonic, reverse: { monotonic: selected === 'arc' ? true : isMonotone(back), maxDisagreement: selected === 'arc' ? 0 : maxDisagreement, cost: selected === 'arc' ? arc.cost : mapCost(Ar, Br, (x) => evalPairs(back, x)) } };
}
