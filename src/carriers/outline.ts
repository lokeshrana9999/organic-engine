// The outline of a sheet through the widths it was given: a line through the widths alone, and a rounding that only starts after
// the last of them. The other way, one curve through widths that are already divided by the rounding of the whole outline, swings
// in and out where widths stay large close to an end, because there it has to climb steeply.
import type { Fn, Jet } from '../math/interpolate.ts';

const inside = (v: number, a: number, b: number): number => Math.max(Math.min(a, b), Math.min(Math.max(a, b), v));
const product = (a: Jet, b: Jet): Jet => [a[0] * b[0], a[1] * b[0] + a[0] * b[1], a[2] * b[0] + 2 * a[1] * b[1] + a[0] * b[2]];

/** How far a line may leave the range of two neighbouring stations, as a share of the sum of the two. */
const SPARE = 0.05;

interface Knot { y: number; m: number; q: number }
/** The polynomial of degree 5 that has these values, slopes and second derivatives at the ends of a piece of width w. */
function piece(a: Knot, b: Knot, w: number): Fn {
  const rise = b.y - a.y, am = a.m * w, bm = b.m * w, aq = (a.q * w * w) / 2, bq = (b.q * w * w) / 2;
  const c3 = 10 * rise - 6 * am - 4 * bm - 3 * aq + bq, c4 = -15 * rise + 8 * am + 7 * bm + 3 * aq - 2 * bq, c5 = 6 * rise - 3 * am - 3 * bm - aq + bq;
  return (t) => [
    a.y + t * (am + t * (aq + t * (c3 + t * (c4 + t * c5)))),
    (am + t * (2 * aq + t * (3 * c3 + t * (4 * c4 + 5 * t * c5)))) / w,
    (2 * aq + t * (6 * c3 + t * (12 * c4 + 20 * t * c5))) / (w * w),
  ];
}

/** Second derivatives at the stations of the cubic spline whose first and last piece are parabolas. */
function bends(w: readonly number[], d: readonly number[]): number[] {
  const n = d.length - 1;
  if (!n) return [0, 0];
  const c: number[] = [], r: number[] = [];
  for (let i = 0; i < n; i++) {
    const below = i ? w[i] : 0, above = i < n - 1 ? w[i + 1] : 0;
    const pivot = 2 * (w[i] + w[i + 1]) + (i ? 0 : w[0]) + (i < n - 1 ? 0 : w[n]) - (i ? below * c[i - 1] : 0);
    c.push(above / pivot);
    r.push((6 * (d[i + 1] - d[i]) - (i ? below * r[i - 1] : 0)) / pivot);
  }
  for (let i = n - 2; i >= 0; i--) r[i] -= c[i] * r[i + 1];
  return [r[0], ...r, r[n - 1]];
}

/**
 * A line through (x, y) that goes on to `ends` at 0 and 1, with a continuous second derivative. It is the cubic spline through the
 * stations, held back only where that would leave the range of the two stations it is between by more than a little: a piece lies
 * between the least and the largest of its six control values, and slope and second derivative are limited so that these do.
 * With `positive` it stays above 0 past the outer stations too.
 */
function line(x: readonly number[], y: readonly number[], ends: readonly [number, number], positive: boolean): Fn {
  const n = x.length - 1, w = x.slice(1).map((v, i) => v - x[i]), d = w.map((v, i) => (y[i + 1] - y[i]) / v), bend = bends(w, d);
  const knots = y.map((v, i): Knot => {
    const wanted = i < n ? d[i] - (w[i] * (2 * bend[i] + bend[i + 1])) / 6 : d[i - 1] + (w[i - 1] * (2 * bend[i] + bend[i - 1])) / 6;
    // For each piece beside it: how far down and up its control values may lie from here.
    const near = [i - 1, i + 1].filter((k) => k >= 0 && k <= n).map((k) => { const e = SPARE * (Math.abs(v) + Math.abs(y[k])); return { way: k - i, w: w[Math.min(i, k)], down: Math.min(0, y[k] - v) - e, up: Math.max(0, y[k] - v) + e }; });
    const out = i === 0 ? { way: -1, room: x[0] } : i === n ? { way: 1, room: 1 - x[n] } : undefined;
    // The slope takes up at most half of that, so that a second derivative of 0 always fits.
    let m = wanted, q = bend[i];
    for (const { way, w: wide, down, up } of near) m = inside(m, (2.5 * way * down) / wide, (2.5 * way * up) / wide);
    if (positive && out) m = out.way * Math.max(out.way * m, (-1.25 * v) / out.room);
    for (const { way, w: wide, down, up } of near) q = inside(q, (20 * down - 8 * way * m * wide) / wide ** 2, (20 * up - 8 * way * m * wide) / wide ** 2);
    if (positive && out) q = Math.max(q, (-5 * v) / out.room ** 2);
    return { y: v, m, q };
  });
  // Past the outer stations a cubic goes on from what the line does there.
  const last = (from: Knot, to: number, room: number, way: 1 | -1): Knot => {
    const m = way * from.m, c = (to - from.y - m * room - (from.q * room * room) / 2) / room ** 3;
    const slope = m + from.q * room + 3 * c * room * room, second = from.q + 6 * c * room, s = 1.25 * to / room, b = (5 * to) / room ** 2;
    return { y: to, m: way * (positive ? inside(slope, -s, s) : slope), q: positive ? inside(second, -b, b) : second };
  };
  const all = [last(knots[0], ends[0], x[0], -1), ...knots, last(knots[n], ends[1], 1 - x[n], 1)], at = [0, ...x, 1];
  const pieces = all.slice(1).map((k, i) => piece(all[i], k, at[i + 1] - at[i]));
  return (t) => {
    let k = 0;
    while (k < pieces.length - 1 && t > at[k + 1]) k++;
    return pieces[k]((t - at[k]) / (at[k + 1] - at[k]));
  };
}

/**
 * What closes the outline, C, squared and over 4t(1-t), the square of the closing scale of a sheet. C^2 is 1 between the outer
 * stations a and b and 1 - (1 - x)^3 past them, where x goes from 1 at the station to 0 at the end. So C has a continuous second
 * derivative and its end is round.
 */
function closing(a: number, b: number): Fn {
  /** For the end at 0, and mirrored for the other. */
  const end = (t: number, reach: number): Jet => {
    const x = t / reach, k = 1 / (4 * reach), r = 1 / (1 - t);
    return product([k * (3 - 3 * x + x * x), (k * (2 * x - 3)) / reach, (2 * k) / (reach * reach)], [r, r * r, 2 * r ** 3]);
  };
  return (t) => {
    if (t < a) return end(t, a);
    if (t > b) { const [y, y1, y2] = end(1 - t, 1 - b); return [y, -y1, y2]; }
    const z = 4 * t * (1 - t), z1 = 4 - 8 * t;
    return [1 / z, -z1 / (z * z), (8 + (2 * z1 * z1) / z) / (z * z)];
  };
}
const root = ([y, y1, y2]: Jet): Jet => { const r = Math.sqrt(y); return [r, y1 / (2 * r), y2 / (2 * r) - (y1 * y1) / (4 * r ** 3)]; };

/**
 * Half widths y at the places x, at least two, over the closing scale 2 sqrt(t(1-t)) of a sheet. `ends` are the values of the result
 * at 0 and 1, which make the roundness there.
 */
export function smoothSpan(x: readonly number[], y: readonly number[], ends: readonly [number, number]): Fn {
  const scale = (e: number, room: number): number => 2 * e * Math.sqrt(room / 3), b = x[x.length - 1];
  const through = line(x, y, [scale(ends[0], x[0]), scale(ends[1], 1 - b)], true), closed = closing(x[0], b);
  return (t) => product(through(t), root(closed(t)));
}
/** The same for how far rows are set back, which goes with the square of the closing scale. */
export function smoothSlant(x: readonly number[], y: readonly number[], ends: readonly [number, number]): Fn {
  const scale = (e: number, room: number): number => (4 * e * room) / 3, b = x[x.length - 1];
  const through = line(x, y, [scale(ends[0], x[0]), scale(ends[1], 1 - b)], false), closed = closing(x[0], b);
  return (t) => product(through(t), closed(t));
}
