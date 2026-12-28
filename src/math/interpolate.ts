// One-dimensional profiles with exact first and second derivatives.
import { pchipSlopes, smoother } from '../../vendor/study/duct/core/math.js';

/** Value, first and second derivative. */
export type Jet = readonly [number, number, number];
export type Fn = (x: number) => Jet;

export const constant = (value: number): Fn => () => [value, 0, 0];

/** Piecewise cubic through (x, y) with slopes m. Beyond the range the end pieces continue. */
export function hermite(x: readonly number[], y: readonly number[], m: readonly number[]): Fn {
  return (at) => {
    let k = 0;
    while (k < x.length - 2 && at > x[k + 1]) k++;
    const h = x[k + 1] - x[k], t = at - x[k], d = (y[k + 1] - y[k]) / h;
    const c2 = (3 * d - 2 * m[k] - m[k + 1]) / h, c3 = (m[k] + m[k + 1] - 2 * d) / (h * h);
    return [y[k] + t * (m[k] + t * (c2 + t * c3)), m[k] + t * (2 * c2 + 3 * t * c3), 2 * c2 + 6 * t * c3];
  };
}

/**
 * Monotone interpolation: no overshoot, continuous slope. The second derivative may jump at the
 * stations. 'zero' ends leave both ends level; 'free' ends keep the taper.
 */
export function monotone(x: readonly number[], y: readonly number[], ends: 'free' | 'zero'): Fn {
  if (x.length === 1) return constant(y[0]);
  const m: number[] = pchipSlopes(x, y);
  if (ends === 'free') {
    const n = x.length, h = (k: number) => x[k + 1] - x[k], d = (k: number) => (y[k + 1] - y[k]) / h(k);
    m[0] = n === 2 ? d(0) : endSlope(h(0), h(1), d(0), d(1));
    m[n - 1] = n === 2 ? d(0) : endSlope(h(n - 2), h(n - 3), d(n - 2), d(n - 3));
  }
  return hermite(x, y, m);
}

/** Three-point end slope, limited so the end piece stays monotone (the usual pchip end rule). */
function endSlope(h0: number, h1: number, d0: number, d1: number): number {
  const m = ((2 * h0 + h1) * d0 - h0 * d1) / (h0 + h1);
  if (m * d0 <= 0) return 0;
  return d0 * d1 <= 0 && Math.abs(m) > 3 * Math.abs(d0) ? 3 * d0 : m;
}

/** Slopes of the natural cubic spline: second derivative continuous inside, zero at both ends. */
export function naturalSlopes(x: readonly number[], y: readonly number[]): number[] {
  const n = x.length, d = (k: number) => (y[k + 1] - y[k]) / (x[k + 1] - x[k]);
  const c = [0.5], r = [1.5 * d(0)];
  for (let k = 1; k < n; k++) {
    const last = k === n - 1;
    const a = last ? 1 : 1 / (x[k] - x[k - 1]), b = last ? 0 : 1 / (x[k + 1] - x[k]);
    const rhs = 3 * a * d(k - 1) + (last ? 0 : 3 * b * d(k)), pivot = 2 * (a + b) - a * c[k - 1];
    c.push(b / pivot);
    r.push((rhs - a * r[k - 1]) / pivot);
  }
  for (let k = n - 2; k >= 0; k--) r[k] -= c[k] * r[k + 1];
  return r;
}

/** The same for values that run on from the last into the first, which are equal: the slope and the second derivative there agree as well. */
export function roundSlopes(x: readonly number[], y: readonly number[]): number[] {
  const n = x.length - 1, w = (k: number): number => 1 / (x[((k + n) % n) + 1] - x[(k + n) % n]), d = (k: number): number => (y[((k + n) % n) + 1] - y[(k + n) % n]) * w(k);
  if (n === 2) { const m = [0, 1].map((k) => (w(k - 1) * d(k - 1) + w(k) * d(k)) / (w(k - 1) + w(k))), [p, q] = [3 * m[0], 3 * m[1]]; return [(2 * p - q) / 3, (2 * q - p) / 3, (2 * p - q) / 3]; }
  // Each slope is tied to both of its neighbours, the first to the last as well: a row of three with two corners, taken out as one product.
  const diagonal = Array.from({ length: n }, (_, k) => 2 * (w(k - 1) + w(k))), corner = w(n - 1), g = -diagonal[0], own = diagonal.map((v, k) => (k === 0 ? v - g : k === n - 1 ? v - (corner * corner) / g : v));
  const solve = (r: readonly number[]): number[] => {
    const c: number[] = [], z: number[] = [];
    for (let k = 0; k < n; k++) { const a = k ? w(k - 1) : 0, pivot = own[k] - (k ? a * c[k - 1] : 0); c.push(w(k) / pivot); z.push((r[k] - (k ? a * z[k - 1] : 0)) / pivot); }
    for (let k = n - 2; k >= 0; k--) z[k] -= c[k] * z[k + 1];
    return z;
  };
  const a = solve(diagonal.map((_, k) => 3 * (w(k - 1) * d(k - 1) + w(k) * d(k)))), b = solve(diagonal.map((_, k) => (k === 0 ? g : k === n - 1 ? corner : 0)));
  const share = (a[0] + (corner / g) * a[n - 1]) / (1 + b[0] + (corner / g) * b[n - 1]), m = a.map((v, k) => v - share * b[k]);
  return [...m, m[0]];
}

/** Interpolation with a continuous second derivative. It can overshoot, so callers check its range. */
export function smooth(x: readonly number[], y: readonly number[]): Fn {
  return x.length === 1 ? constant(y[0]) : hermite(x, y, naturalSlopes(x, y));
}

/**
 * Interpolation with a continuous second derivative that never leaves the range of the two stations
 * it is between. Quintic pieces that are straight (second derivative 0) at every station: with both
 * slopes at most 1.25 times the slope of the chord, their control values rise or fall steadily.
 */
export function steady(x: readonly number[], y: readonly number[]): Fn {
  if (x.length === 1) return constant(y[0]);
  const n = x.length, h = (k: number) => x[k + 1] - x[k], d = (k: number) => (y[k + 1] - y[k]) / h(k);
  const m: number[] = pchipSlopes(x, y);
  m[0] = n === 2 ? d(0) : endSlope(h(0), h(1), d(0), d(1));
  m[n - 1] = n === 2 ? d(0) : endSlope(h(n - 2), h(n - 3), d(n - 2), d(n - 3));
  for (let k = 0; k < n; k++) {
    const most = 1.25 * Math.min(k > 0 ? Math.abs(d(k - 1)) : Infinity, k < n - 1 ? Math.abs(d(k)) : Infinity);
    m[k] = Math.min(most, Math.max(-most, m[k]));
  }
  return (at) => {
    let k = 0;
    while (k < n - 2 && at > x[k + 1]) k++;
    const w = h(k), t = (at - x[k]) / w, rise = y[k + 1] - y[k], a = m[k] * w, b = m[k + 1] * w;
    const c3 = 10 * rise - 6 * a - 4 * b, c4 = -15 * rise + 8 * a + 7 * b, c5 = 6 * rise - 3 * a - 3 * b;
    return [
      y[k] + t * (a + t * t * (c3 + t * (c4 + t * c5))),
      (a + t * t * (3 * c3 + t * (4 * c4 + 5 * t * c5))) / w,
      (t * (6 * c3 + t * (12 * c4 + 20 * t * c5))) / (w * w),
    ];
  };
}

/** Places to sample a profile: `per` steps between any two stations, so no piece is stepped over. */
export function between(stations: readonly number[], per: number): number[] {
  const x = [...new Set(stations)].sort((a, b) => a - b), out = [x[0]];
  for (let k = 1; k < x.length; k++) for (let i = 1; i <= per; i++) out.push(i === per ? x[k] : x[k - 1] + ((x[k] - x[k - 1]) * i) / per);
  return out;
}

/** 1 up to `hold`, then down to 0 over `fade`, with continuous second derivative. */
export function falloff(distance: number, hold: number, fade: number): number {
  // Counted from the far end, so rounding cannot take it below 0.
  return Math.min(1, smoother((hold + fade - distance) / fade) as number);
}
