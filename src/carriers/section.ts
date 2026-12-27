// Sections beyond an oval: a rectangle with rounded corners, pushed out on up to four sides, changing along a route.
//
// The section and how it becomes one smooth closed curve are those of vendor/study/duct/core/section.js (roundedRectangle,
// sectorWeight, stationControls, scaleTo). Its points become the controls of a closed cubic B-spline, controls are carried
// from station to station, and the finished section is scaled when its outline length or its area is to be held. Here the points
// are spread by length and by turn in equal shares, so that sharp corners get enough of them, and the scale has exact derivatives.
import { K, integrate, roundedRectangle, sampleRing, sectorWeight, selfCrossing } from '../../vendor/study/duct/core/section.js';
import { pchipSlopes } from '../../vendor/study/duct/core/math.js';
import { hermite, type Fn, type Jet } from '../math/interpolate.ts';
import { gaussLegendre } from '../math/quadrature.ts';

/** Points a section is described by. */
export const POINTS: number = K;
const RULE = gaussLegendre(3);

/** What a section is at one station, in shares of its radius. */
export interface Outline2 {
  /** Extent square to the front, as a multiple of the one towards it. */
  oval: number;
  /** 1: the short sides are half circles. Towards 0: a rectangle. */
  roundness: number;
  /** How far each side is pushed out, a share of the radius: front, left, back, right. */
  bulge: readonly [number, number, number, number];
}

const weights = (t: number): [number[], number[], number[]] => {
  const r = 1 - t;
  return [
    [(r * r * r) / 6, (3 * t * t * t - 6 * t * t + 4) / 6, (-3 * t * t * t + 3 * t * t + 3 * t + 1) / 6, (t * t * t) / 6],
    [(-r * r) / 2, (3 * t * t - 4 * t) / 2, (-3 * t * t + 2 * t + 1) / 2, (t * t) / 2], [r, 3 * t - 2, 1 - 3 * t, t],
  ];
};
const QUAD = RULE.x.map(weights);
const mix = (c: ArrayLike<number>, i: number, w: readonly number[], axis: 0 | 1): number => {
  let sum = 0;
  for (let k = 0; k < 4; k++) sum += w[k] * c[2 * ((i - 1 + k + K) % K) + axis];
  return sum;
};

/** The curve that controls describe: its place at u, 0 to 1 once around, and two derivatives, each as [towards the front, to the left]. */
export function curveAt(c: ArrayLike<number>, u: number): [number, number][] {
  const x = (u === 1 ? 0 : u) * K, i = Math.min(K - 1, Math.floor(x));
  return weights(x - i).map((w, d) => [mix(c, i, w, 0) * K ** d, mix(c, i, w, 1) * K ** d]);
}

/** Controls of one section with half extent 1 towards the front, x towards the front and y to the left, front first and left next. */
export function controlsOf({ oval, roundness, bulge }: Outline2): Float64Array {
  const shape = roundedRectangle(oval, roundness), high = 1, corner = (roundness * Math.min(high, oval)) / 2, arc = (Math.PI / 2) * corner, L: number = shape.perimeter;
  const flat = [oval / 2 - corner, high / 2 - corner], c = new Float64Array(2 * K);
  // Pieces of a quarter: half of the front, the corner, half of the side. Each gets u by its share of the length and of the turn.
  const pieces = [flat[0], arc, flat[1]], share = pieces.map((p, i) => p / (2 * L) + (i === 1 ? 1 / 8 : 0));
  const place = (u: number): number => {
    const turn = Math.floor(u * 4 + 1e-12), odd = turn % 2 === 1, order = odd ? [2, 1, 0] : [0, 1, 2];
    let left = Math.max(0, u - turn / 4), s = 0;
    for (const i of order) { if (left <= share[i]) return turn / 4 + (s + (share[i] ? (left / share[i]) * pieces[i] : 0)) / L; left -= share[i]; s += pieces[i]; }
    return (turn + 1) / 4;
  };
  for (let j = 0; j < K; j++) { const [x, y] = shape.at(place(j / K)); c[2 * j] = 2 * x; c[2 * j + 1] = 2 * y; }
  // Taking the points for controls rounds the curve inwards a little: bring both extents back.
  const kx = 1 / curveAt(c, 0)[0][0], ky = oval / curveAt(c, 0.25)[0][1];
  for (let j = 0; j < K; j++) { c[2 * j] *= kx; c[2 * j + 1] *= ky; }
  if (bulge.every((b) => b === 0)) return c;
  const out = c.slice();
  for (let j = 0; j < K; j++) {
    const [, [tx, ty]] = curveAt(c, j / K), l = Math.hypot(tx, ty), push = bulge.reduce((sum, b, side) => sum + b * sectorWeight(side, j / K), 0);
    out[2 * j] += (push * ty) / l;
    out[2 * j + 1] -= (push * tx) / l;
  }
  return out;
}

/** Whether a section runs through itself. */
export const crossesItself = (c: Float64Array): boolean => selfCrossing(sampleRing(c, 2 * K)) !== null;
/** How much faster than evenly a section turns or runs at its fastest place, by u. */
export function crowding(c: Float64Array): number {
  let turn = 0, speed = 0, whole = 0;
  for (let j = 0; j < 2 * K; j++) {
    const [, d, dd] = curveAt(c, j / (2 * K)), v = Math.hypot(...d);
    turn = Math.max(turn, Math.abs(d[0] * dd[1] - d[1] * dd[0]) / (v * v) / (2 * Math.PI));
    speed = Math.max(speed, v);
    whole += v / (2 * K);
  }
  return Math.max(turn, speed / whole);
}
export const measured = (c: Float64Array): { perimeter: number; area: number } => integrate(c);

/** Controls and their first two derivatives by place along. */
export type Controls = readonly [Float64Array, Float64Array, Float64Array];
export type Keep = 'outline' | 'area';

/** Sections carried along a route, by place 0 to 1 and by share of the radius. Level at both ends. */
export function sectionsAlong(at: readonly number[], keys: readonly Float64Array[], keep?: Keep): (t: number) => Controls {
  const slopes = keys.map(() => new Float64Array(2 * K));
  if (at.length > 1) for (let j = 0; j < 2 * K; j++) (pchipSlopes(at, keys.map((c) => c[j])) as number[]).forEach((m, k) => { slopes[k][j] = m; });
  // The four curves that carry a value and a slope at either end of a piece.
  const carry = (t: number): Controls => {
    const out = [new Float64Array(2 * K), new Float64Array(2 * K), new Float64Array(2 * K)] as const;
    if (at.length === 1) { out[0].set(keys[0]); return out; }
    let k = 0;
    while (k < at.length - 2 && t > at[k + 1]) k++;
    const ends = [at[k], at[k + 1]], w = [[1, 0, 0, 0], [0, 1, 0, 0], [0, 0, 1, 0], [0, 0, 0, 1]].map(([a, b, m, n]) => hermite(ends, [a, b], [m, n])(t));
    for (let d = 0; d < 3; d++) for (let j = 0; j < 2 * K; j++) out[d][j] = w[0][d] * keys[k][j] + w[1][d] * keys[k + 1][j] + w[2][d] * slopes[k][j] + w[3][d] * slopes[k + 1][j];
    return out;
  };
  if (!keep) return carry;
  return (t) => scaledBy(carry(t), keep === 'outline' ? outlineScale : areaScale);
}

const outlineScale = (c: Controls): Jet => {
  let p = 0, p1 = 0, p2 = 0;
  for (let i = 0; i < K; i++) QUAD.forEach(([, w], g) => {
    const [x, x1, x2] = c.map((q) => mix(q, i, w, 0)), [y, y1, y2] = c.map((q) => mix(q, i, w, 1)), l = Math.hypot(x, y), a = (x * x1 + y * y1) / l;
    p += RULE.w[g] * l;
    p1 += RULE.w[g] * a;
    p2 += RULE.w[g] * ((x1 * x1 + y1 * y1 + x * x2 + y * y2 - a * a) / l);
  });
  const k = (2 * Math.PI) / p, r = p1 / p;
  return [k, -k * r, k * (2 * r * r - p2 / p)];
};
const areaScale = (c: Controls): Jet => {
  let a = 0, a1 = 0, a2 = 0;
  for (let i = 0; i < K; i++) QUAD.forEach(([v, w], g) => {
    const x = c.map((q) => mix(q, i, v, 0)), y = c.map((q) => mix(q, i, v, 1)), dx = c.map((q) => mix(q, i, w, 0)), dy = c.map((q) => mix(q, i, w, 1));
    const part = (n: number, m: number): number => (x[n] * dy[m] - y[n] * dx[m]) / 2;
    a += RULE.w[g] * part(0, 0);
    a1 += RULE.w[g] * (part(0, 1) + part(1, 0));
    a2 += RULE.w[g] * (part(0, 2) + 2 * part(1, 1) + part(2, 0));
  });
  const k = Math.sqrt(Math.PI / a), r = a1 / a;
  return [k, (-k * r) / 2, k * (0.75 * r * r - a2 / (2 * a))];
};
const scaledBy = (c: Controls, scale: (c: Controls) => Jet): Controls => { const k = scale(c); return times(c, k); };
const times = (c: Controls, [k, k1, k2]: Jet): Controls => [
  c[0].map((v) => v * k), c[1].map((v, j) => v * k + c[0][j] * k1), c[2].map((v, j) => v * k + 2 * c[1][j] * k1 + c[0][j] * k2),
];

/** The same sections in mm by arc length, on a route of a length and with a radius by arc length. */
export const sized = (sections: (t: number) => Controls, radius: Fn, length: number) => (s: number): Controls => {
  const c = sections(s / length);
  return times([c[0], c[1].map((v) => v / length), c[2].map((v) => v / (length * length))], radius(s));
};

/** Fewest and most points of an outline to meet, and how far the finished section may miss one, mm. */
export const OUTLINE_POINTS = [6, 64] as const, MISS = 0.01;

/**
 * Controls of the smoothest section through the points of a closed outline, each [towards the front, to the left], in mm, once
 * around from front to left. The points get their places around by length alone: where the pace changed between two of them, the curve would swing
 * out. `mark`: the point that lies at place 0; without one the places keep as close as they can to the way each point lies in.
 */
export function controlsThrough(points: readonly (readonly [number, number])[], mark?: number): { controls: Float64Array; miss: number } {
  const n = points.length, long = points.map((p, i) => { const q = points[(i + 1) % n]; return Math.hypot(q[0] - p[0], q[1] - p[1]); }), all = long.reduce((a, b) => a + b, 0);
  const u = [0];
  for (let i = 0; i + 1 < n; i++) u.push(u[i] + long[i] / all);
  let off = mark === undefined ? 0 : -u[mark];
  if (mark === undefined) {
    let c = 0, d = 0;
    points.forEach(([x, y], i) => { const gap = Math.atan2(y, x) - 2 * Math.PI * u[i]; c += Math.cos(gap); d += Math.sin(gap); });
    off = Math.atan2(d, c) / (2 * Math.PI);
  }
  const places = u.map((x) => { const y = (x + off) % 1; return y < 0 ? y + 1 : y; });
  // Least change of slope from control to control, with every point on the curve: one set of linear equations for both axes.
  const size = K + n, rows = Array.from({ length: size }, () => new Float64Array(size + 2));
  for (let j = 0; j < K; j++) [1, -4, 6, -4, 1].forEach((w, d) => { rows[j][(j + d - 2 + K) % K] += w; });
  places.forEach((at, i) => {
    const x = at * K, k = Math.min(K - 1, Math.floor(x));
    weights(x - k)[0].forEach((w, d) => { const j = (k - 1 + d + K) % K; rows[K + i][j] += w; rows[j][K + i] += w; });
    [rows[K + i][size], rows[K + i][size + 1]] = points[i];
  });
  for (let i = 0; i < size; i++) {
    let best = i;
    for (let r = i + 1; r < size; r++) if (Math.abs(rows[r][i]) > Math.abs(rows[best][i])) best = r;
    [rows[i], rows[best]] = [rows[best], rows[i]];
    if (Math.abs(rows[i][i]) < 1e-12) return { controls: new Float64Array(2 * K), miss: Infinity };
    for (let r = 0; r < size; r++) if (r !== i && rows[r][i]) { const f = rows[r][i] / rows[i][i]; for (let c = i; c < size + 2; c++) rows[r][c] -= f * rows[i][c]; }
  }
  const controls = new Float64Array(2 * K);
  for (let j = 0; j < K; j++) for (const d of [0, 1]) controls[2 * j + d] = rows[j][size + d] / rows[j][j];
  return { controls, miss: Math.max(...points.map((p, i) => { const [q] = curveAt(controls, places[i]); return Math.hypot(q[0] - p[0], q[1] - p[1]); })) };
}
