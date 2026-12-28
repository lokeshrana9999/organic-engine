// How a soft shape gives way. The control points of a grid around it are moved until a sum is least: what changing its shape costs,
// what changing its volume costs, and what it costs to stand inside a part that is rigid. Soft shapes that press each other are
// moved together, each by its own grid, and what it costs that two of them overlap pushes both sides by the same amount.
//
// Newton's method, with conjugate gradients for each step. Every count is fixed and nothing is random, so the same shape gives the
// same answer.
import type { Vec3 } from '../../contract/types.ts';
import { ACTING, ControlGrid } from './grid.ts';

/** What the inside is made of: places at rest, the volume round each, and how stiff it is there. */
export interface Inside { places: Float64Array; volumes: Float64Array; stiffness: Float64Array }
/** Places on its surface and the area round each. */
export interface Outside { places: Float64Array; areas: Float64Array }
/** How far a place lies outside a rigid part, less what it has to keep, and the way out. */
export type Wall = (p: Vec3) => { over: number; out: Vec3 };

/** What a change of volume costs, beside a change of shape. */
const FIRM = 30;
/** What standing inside a rigid part costs, beside a change of shape, for a cell of the grid. */
const HARD = 60;
/** What sliding along a rigid part costs, beside standing in it. It counts from where the surface lay when a run began, so a step at a time it does slide. */
const DRAG = 0.03;
/** What just moving about costs, so that nothing drifts. */
const STAY = 1e-4;
/** What it costs that a control point moves otherwise than the next one, beside a change of shape: those outside the shape, which hardly act on it, then follow it. */
const EVEN = 0.02;
/** Most steps of conjugate gradients for each step of Newton's method. */
const INNER = 80;

export class Solver {
  readonly grid: ControlGrid;
  private readonly inside: Inside;
  private readonly outside: Outside;
  private readonly at: Int32Array; private readonly slopes: Float64Array;
  private readonly on: Int32Array; private readonly w: Float64Array;
  /** What stays of the volume at each place, 1 unless the whole has to make up for something. */
  target = 1;
  walls: readonly Wall[] = [];
  private readonly size: number;
  /** At the present place: the nine numbers F, the nine of its cofactors, and J, for each inner place. */
  private readonly F: Float64Array; private readonly C: Float64Array; private readonly J: Float64Array;
  /** What each place of the surface stands in: cost and way out, for each wall. */
  private touching: { i: number; over: number; out: Vec3; wall: number }[] = [];
  /** Where the surface lay against something when this run began. */
  private held: { i: number; at: Vec3; out: Vec3 }[] = [];

  constructor(grid: ControlGrid, inside: Inside, outside: Outside) {
    this.grid = grid; this.inside = inside; this.outside = outside;
    const n = inside.volumes.length, m = outside.areas.length, no = new Float64Array(ACTING);
    this.at = new Int32Array(n * ACTING); this.slopes = new Float64Array(3 * n * ACTING);
    for (let i = 0; i < n; i++) { grid.weights(inside.places.subarray(3 * i, 3 * i + 3), here, no, slope); this.at.set(here, i * ACTING); this.slopes.set(slope, 3 * i * ACTING); }
    this.on = new Int32Array(m * ACTING); this.w = new Float64Array(m * ACTING);
    for (let i = 0; i < m; i++) grid.weights(outside.places.subarray(3 * i, 3 * i + 3), this.on, this.w, undefined, i * ACTING);
    this.F = new Float64Array(9 * n); this.C = new Float64Array(9 * n); this.J = new Float64Array(n);
    this.size = grid.cell * Math.max(...grid.count);
  }

  /** Where a place of the surface stands with these moves. */
  placeOf(i: number, x: Float64Array): Vec3 {
    const { places } = this.outside, p: [number, number, number] = [places[3 * i], places[3 * i + 1], places[3 * i + 2]];
    for (let n = i * ACTING, e = n + ACTING; n < e; n++) { const k = 3 * this.on[n], w = this.w[n]; p[0] += w * x[k]; p[1] += w * x[k + 1]; p[2] += w * x[k + 2]; }
    return p;
  }

  /** The area round a place of the surface. */
  areaAt(i: number): number { return this.outside.areas[i]; }
  get places(): number { return this.outside.areas.length; }
  restAt(i: number): Vec3 { const { places: p } = this.outside; return [p[3 * i], p[3 * i + 1], p[3 * i + 2]]; }
  /** How far moves `x` take a place of the surface along `way`. */
  along(i: number, way: Vec3, x: Float64Array): number { let s = 0; for (let n = i * ACTING, e = n + ACTING; n < e; n++) { const q = 3 * this.on[n]; s += this.w[n] * (way[0] * x[q] + way[1] * x[q + 1] + way[2] * x[q + 2]); } return s; }
  /** A push of size `f` at a place of the surface, shared out to the control points. */
  spread(i: number, f: number, way: Vec3, out: Float64Array): void { for (let n = i * ACTING, e = n + ACTING; n < e; n++) { const q = 3 * this.on[n], w = f * this.w[n]; out[q] += w * way[0]; out[q + 1] += w * way[1]; out[q + 2] += w * way[2]; } }
  /** What a push along `way` that grows by `hard` for each mm adds to the diagonal. */
  stiffen(i: number, hard: number, way: Vec3, out: Float64Array): void { for (let n = i * ACTING, e = n + ACTING; n < e; n++) for (let d = 0; d < 3; d++) out[3 * this.on[n] + d] += hard * (this.w[n] * way[d]) ** 2; }

  /** The sum for these moves, infinite where something is turned inside out. Leaves what the gradient needs. */
  cost(x: Float64Array): number {
    const { F, C, J, at, slopes, inside: { volumes, stiffness }, target } = this;
    let sum = 0;
    for (let i = 0; i < volumes.length; i++) {
      let a = 1, b = 0, c = 0, d = 0, e = 1, f = 0, g = 0, h = 0, k = 1;
      for (let n = i * ACTING, end = n + ACTING; n < end; n++) {
        const q = 3 * at[n], X = x[q], Y = x[q + 1], Z = x[q + 2], s = slopes[3 * n], t = slopes[3 * n + 1], r = slopes[3 * n + 2];
        a += X * s; b += X * t; c += X * r; d += Y * s; e += Y * t; f += Y * r; g += Z * s; h += Z * t; k += Z * r;
      }
      const o = 9 * i, ca = e * k - f * h, cb = f * g - d * k, cc = d * h - e * g, det = a * ca + b * cb + c * cc;
      if (!(det > 0.02)) return Infinity;
      F[o] = a; F[o + 1] = b; F[o + 2] = c; F[o + 3] = d; F[o + 4] = e; F[o + 5] = f; F[o + 6] = g; F[o + 7] = h; F[o + 8] = k;
      C[o] = ca; C[o + 1] = cb; C[o + 2] = cc; C[o + 3] = c * h - b * k; C[o + 4] = a * k - c * g; C[o + 5] = b * g - a * h; C[o + 6] = b * f - c * e; C[o + 7] = c * d - a * f; C[o + 8] = a * e - b * d;
      J[i] = det;
      sum += volumes[i] * stiffness[i] * ((a * a + b * b + c * c + d * d + e * e + f * f + g * g + h * h + k * k - 3) / 2 - Math.log(det) + (FIRM / 2) * (det - target) ** 2);
    }
    this.touching = [];
    const hard = HARD / this.grid.cell, { areas } = this.outside;
    for (let i = 0; i < areas.length; i++) {
      const p = this.placeOf(i, x);
      for (let k = 0; k < this.walls.length; k++) { const { over, out } = this.walls[k](p); if (over < 0) { this.touching.push({ i, over, out, wall: k }); sum += (hard / 2) * areas[i] * over * over; } }
    }
    for (const h of this.held) sum += ((DRAG * hard) / 2) * areas[h.i] * this.slid(h, this.placeOf(h.i, x)).reduce((s, y) => s + y * y, 0);
    let still = 0;
    for (let i = 0; i < x.length; i++) still += x[i] * x[i];
    return sum + (this.stay / 2) * still + this.uneven(x) / 2;
  }
  /** What uneven moves cost, twice over. With `out`, how that changes is added to it. */
  private uneven(x: Float64Array, out?: Float64Array): number {
    const [a, b, c] = this.grid.count, even = EVEN * this.grid.cell, step = [3, 3 * a, 3 * a * b];
    let sum = 0;
    for (let k = 0, i = 0; k < c; k++) for (let j = 0; j < b; j++) for (let h = 0; h < a; h++, i += 3) for (let w = 0; w < 3; w++) {
      if ((w === 0 ? h + 1 === a : w === 1 ? j + 1 === b : k + 1 === c)) continue;
      for (let d = i; d < i + 3; d++) { const e = d + step[w], by = x[e] - x[d]; sum += even * by * by; if (out) { out[e] += even * by; out[d] -= even * by; } }
    }
    return sum;
  }
  /** How far a held place has slid along what it lay on. */
  private slid({ at, out }: { at: Vec3; out: Vec3 }, p: Vec3): Vec3 { const d = [p[0] - at[0], p[1] - at[1], p[2] - at[2]], up = d[0] * out[0] + d[1] * out[1] + d[2] * out[2]; return [d[0] - up * out[0], d[1] - up * out[1], d[2] - up * out[2]]; }
  private get stay(): number { return STAY * this.grid.cell ** 3 / this.size ** 2; }

  gradient(x: Float64Array): Float64Array {
    const { F, C, J, at, slopes, inside: { volumes, stiffness }, target } = this, out = new Float64Array(x.length);
    for (let i = 0; i < volumes.length; i++) {
      const o = 9 * i, m = volumes[i] * stiffness[i], c = m * (FIRM * (J[i] - target) - 1 / J[i]);
      for (let n = i * ACTING, end = n + ACTING; n < end; n++) {
        const q = 3 * at[n], s = slopes[3 * n], t = slopes[3 * n + 1], r = slopes[3 * n + 2];
        for (let d = 0; d < 3; d++) { const y = o + 3 * d; out[q + d] += (m * F[y] + c * C[y]) * s + (m * F[y + 1] + c * C[y + 1]) * t + (m * F[y + 2] + c * C[y + 2]) * r; }
      }
    }
    const hard = HARD / this.grid.cell;
    for (const { i, over, out: [a, b, c] } of this.touching) { const f = hard * this.outside.areas[i] * over; for (let n = i * ACTING, e = n + ACTING; n < e; n++) { const q = 3 * this.on[n], w = f * this.w[n]; out[q] += w * a; out[q + 1] += w * b; out[q + 2] += w * c; } }
    for (const h of this.held) { const f = DRAG * hard * this.outside.areas[h.i], d = this.slid(h, this.placeOf(h.i, x)); for (let n = h.i * ACTING, e = n + ACTING; n < e; n++) for (let k = 0; k < 3; k++) out[3 * this.on[n] + k] += f * this.w[n] * d[k]; }
    for (let i = 0; i < x.length; i++) out[i] += this.stay * x[i];
    this.uneven(x, out);
    return out;
  }

  /** How the gradient changes along `x`. */
  bend(x: Float64Array, out: Float64Array): void {
    const { F, C, J, at, slopes, inside: { volumes, stiffness }, target } = this;
    out.fill(0);
    for (let i = 0; i < volumes.length; i++) {
      let a = 0, b = 0, c = 0, d = 0, e = 0, f = 0, g = 0, h = 0, k = 0;
      const from = i * ACTING, end = from + ACTING;
      for (let n = from; n < end; n++) {
        const q = 3 * at[n], X = x[q], Y = x[q + 1], Z = x[q + 2], s = slopes[3 * n], t = slopes[3 * n + 1], r = slopes[3 * n + 2];
        a += X * s; b += X * t; c += X * r; d += Y * s; e += Y * t; f += Y * r; g += Z * s; h += Z * t; k += Z * r;
      }
      const o = 9 * i, m = volumes[i] * stiffness[i], A = F[o], B = F[o + 1], D = F[o + 2], E = F[o + 3], G = F[o + 4], H = F[o + 5], K = F[o + 6], L = F[o + 7], M = F[o + 8];
      const along = m * (FIRM + 1 / J[i] ** 2) * (a * C[o] + b * C[o + 1] + c * C[o + 2] + d * C[o + 3] + e * C[o + 4] + f * C[o + 5] + g * C[o + 6] + h * C[o + 7] + k * C[o + 8]), turn = m * (FIRM * (J[i] - target) - 1 / J[i]);
      const p0 = m * a + along * C[o] + turn * (e * M + G * k - f * L - H * h), p1 = m * b + along * C[o + 1] + turn * (f * K + H * g - d * M - E * k), p2 = m * c + along * C[o + 2] + turn * (d * L + E * h - e * K - G * g);
      const p3 = m * d + along * C[o + 3] + turn * (c * L + D * h - b * M - B * k), p4 = m * e + along * C[o + 4] + turn * (a * M + A * k - c * K - D * g), p5 = m * f + along * C[o + 5] + turn * (b * K + B * g - a * L - A * h);
      const p6 = m * g + along * C[o + 6] + turn * (b * H + B * f - c * G - D * e), p7 = m * h + along * C[o + 7] + turn * (c * E + D * d - a * H - A * f), p8 = m * k + along * C[o + 8] + turn * (a * G + A * e - b * E - B * d);
      for (let n = from; n < end; n++) {
        const q = 3 * at[n], s = slopes[3 * n], t = slopes[3 * n + 1], r = slopes[3 * n + 2];
        out[q] += p0 * s + p1 * t + p2 * r; out[q + 1] += p3 * s + p4 * t + p5 * r; out[q + 2] += p6 * s + p7 * t + p8 * r;
      }
    }
    const hard = HARD / this.grid.cell;
    for (const { i, out: [a, b, c] } of this.touching) {
      let s = 0;
      const from = i * ACTING, end = from + ACTING;
      for (let n = from; n < end; n++) { const q = 3 * this.on[n]; s += this.w[n] * (a * x[q] + b * x[q + 1] + c * x[q + 2]); }
      s *= hard * this.outside.areas[i];
      for (let n = from; n < end; n++) { const q = 3 * this.on[n], w = s * this.w[n]; out[q] += w * a; out[q + 1] += w * b; out[q + 2] += w * c; }
    }
    for (const { i, out: way } of this.held) {
      const from = i * ACTING, end = from + ACTING, d = [0, 0, 0], f = DRAG * hard * this.outside.areas[i];
      for (let n = from; n < end; n++) for (let k = 0; k < 3; k++) d[k] += this.w[n] * x[3 * this.on[n] + k];
      const up = d[0] * way[0] + d[1] * way[1] + d[2] * way[2];
      for (let n = from; n < end; n++) for (let k = 0; k < 3; k++) out[3 * this.on[n] + k] += f * this.w[n] * (d[k] - up * way[k]);
    }
    for (let i = 0; i < x.length; i++) out[i] += this.stay * x[i];
    this.uneven(x, out);
  }

  /** What stands on the diagonal of that, near enough to start each step evenly. */
  diagonal(): Float64Array {
    const { C, at, slopes, inside: { volumes, stiffness } } = this, out = new Float64Array(this.grid.moves.length).fill(this.stay + 6 * EVEN * this.grid.cell);
    for (let i = 0; i < volumes.length; i++) for (let n = i * ACTING, end = n + ACTING; n < end; n++) {
      const q = 3 * at[n], m = volumes[i] * stiffness[i], s = slopes[3 * n], t = slopes[3 * n + 1], r = slopes[3 * n + 2], plain = s * s + t * t + r * r;
      for (let d = 0; d < 3; d++) { const y = 9 * i + 3 * d; out[q + d] += m * (plain + (FIRM + 1) * (C[y] * s + C[y + 1] * t + C[y + 2] * r) ** 2); }
    }
    const hard = HARD / this.grid.cell;
    for (const { i, out: way } of this.touching) for (let n = i * ACTING, e = n + ACTING; n < e; n++) for (let d = 0; d < 3; d++) out[3 * this.on[n] + d] += hard * this.outside.areas[i] * (this.w[n] * way[d]) ** 2;
    return out;
  }

  /** From here on what lies against a rigid part is held back where it lies now. */
  hold(): void {
    const x = this.grid.moves;
    this.held = [];
    this.cost(x);
    this.held = this.touching.map(({ i, out }) => ({ i, at: this.placeOf(i, x), out }));
  }

  /** Steps of Newton's method from where the grid stands. Says how large the last step was, mm. */
  run(steps: number, enough: number, down: number): number { return settle([this], undefined, steps, enough, down).last; }

  /** What pushes at it from outside, added up as arrows and as amounts. */
  pushed(): { sum: Vec3; amount: number; by: { sum: Vec3; amount: number; moved: Vec3 }[] } {
    const hard = HARD / this.grid.cell, x = this.grid.moves, by = this.walls.map(() => ({ sum: [0, 0, 0] as [number, number, number], amount: 0, moved: [0, 0, 0] as [number, number, number] }));
    for (const { i, over, out, wall } of this.touching) {
      const f = -hard * this.outside.areas[i] * over, p = this.placeOf(i, x), own = by[wall];
      own.amount += f;
      for (let d = 0; d < 3; d++) { own.sum[d] += f * out[d]; own.moved[d] += f * (p[d] - this.outside.places[3 * i + d]); }
    }
    const sum: [number, number, number] = [0, 0, 0];
    for (const w of by) for (let d = 0; d < 3; d++) sum[d] += w.sum[d];
    for (const h of this.held) { const f = DRAG * hard * this.outside.areas[h.i], d = this.slid(h, this.placeOf(h.i, x)); for (let k = 0; k < 3; k++) sum[k] -= f * d[k]; }
    return { sum, amount: by.reduce((s, w) => s + w.amount, 0), by };
  }

  /** The most that any inner place is squeezed one way, as a share, and where that is at rest. */
  squeezed(): { share: number; i: number } {
    let least = Infinity, i = 0;
    for (let k = 0; k < this.J.length; k++) { const s = shortest(this.F.subarray(9 * k, 9 * k + 9)); if (s < least) { least = s; i = k; } }
    return { share: 1 - least, i };
  }
}

/** A place `i` on the surface of `a` that lies near the surface of `b`: the control points and weights of the place there, where that lies when `b` is at rest, and the way out of `b`. */
export interface Meeting { a: Solver; i: number; b: Solver; ids: Int32Array; w: Float64Array; at: Vec3; out: Vec3; /** How far it has to stay off, mm. */ off: number }
/** What overlaps, seen from both sides, counts half for each. */
const HALF = 0.5;
const hardOf = ({ a, i, b }: Meeting): number => (HALF * HARD * a.areaAt(i)) / Math.min(a.grid.cell, b.grid.cell);

/** How far the place lies off the other surface, less what it has to keep. */
export function apart(m: Meeting, xa: Float64Array, xb: Float64Array): number {
  const p = m.a.placeOf(m.i, xa), q = [m.at[0], m.at[1], m.at[2]];
  for (let n = 0; n < ACTING; n++) { const k = 3 * m.ids[n], w = m.w[n]; q[0] += w * xb[k]; q[1] += w * xb[k + 1]; q[2] += w * xb[k + 2]; }
  return (p[0] - q[0]) * m.out[0] + (p[1] - q[1]) * m.out[1] + (p[2] - q[2]) * m.out[2] - m.off;
}
/** Adds a push of size `f` along the way out to what acts on `a`, and the same the other way to what acts on `b`. */
function push({ a, i, ids, w, out }: Meeting, f: number, onA: Float64Array, onB: Float64Array): void {
  a.spread(i, f, out, onA);
  for (let n = 0; n < ACTING; n++) { const k = 3 * ids[n], g = f * w[n]; onB[k] -= g * out[0]; onB[k + 1] -= g * out[1]; onB[k + 2] -= g * out[2]; }
}
/** How far moves of both take the two places of a meeting apart. */
function moved({ a, i, ids, w }: Meeting, xa: Float64Array, xb: Float64Array): Vec3 {
  const d: [number, number, number] = [a.along(i, [1, 0, 0], xa), a.along(i, [0, 1, 0], xa), a.along(i, [0, 0, 1], xa)];
  for (let n = 0; n < ACTING; n++) for (let k = 0; k < 3; k++) d[k] -= w[n] * xb[3 * ids[n] + k];
  return d;
}
/** What of a way runs along a surface. */
const along = (out: Vec3, d: Vec3): Vec3 => { const up = d[0] * out[0] + d[1] * out[1] + d[2] * out[2]; return [d[0] - up * out[0], d[1] - up * out[1], d[2] - up * out[2]]; };
/** What presses between two soft shapes: how hard, by how much, and for each meeting that does. */
export const pressingAt = (met: readonly Meeting[]): { m: Meeting; force: number }[] => met.flatMap((m) => { const over = apart(m, m.a.grid.moves, m.b.grid.moves); return over < 0 ? [{ m, force: -hardOf(m) * over }] : []; });

/** `last`: how large the last step was, mm. `drag`: what holds two soft shapes back along each other, as it acts on the `a` of each meeting. */
export interface Settled { last: number; drag: { m: Meeting; force: Vec3 }[] }
/**
 * Steps of Newton's method for all bodies at once, from where their grids stand. `meet` lists the
 * places where two of them are close, and is asked again after every step: within one, the way out of a surface is taken as it was.
 */
export function settle(bodies: readonly Solver[], meet: (() => Meeting[]) | undefined, steps: number, enough: number, /** How far the conjugate gradients go down, as a share. */ down: number): Settled {
  const xs = bodies.map((b) => b.grid.moves), index = new Map(bodies.map((b, k) => [b, k])), all = (of: (k: number) => number): number => { let s = 0; for (let k = 0; k < bodies.length; k++) s += of(k); return s; };
  for (const b of bodies) b.hold();
  let met = meet?.() ?? [];
  // What lies against another soft shape is held back too, by how far the two slide along each other.
  const held = pressingAt(met).map(({ m }) => ({ m, from: moved(m, m.a.grid.moves, m.b.grid.moves) })), slides = ({ m, from }: { m: Meeting; from: Vec3 }): Vec3 => { const d = moved(m, xs[index.get(m.a)!], xs[index.get(m.b)!]); return along(m.out, [d[0] - from[0], d[1] - from[1], d[2] - from[2]]); };
  const costOf = (): number => {
    let sum = all((k) => bodies[k].cost(xs[k]));
    for (const m of met) { const over = apart(m, xs[index.get(m.a)!], xs[index.get(m.b)!]); if (over < 0) sum += (hardOf(m) / 2) * over * over; }
    for (const h of held) sum += ((DRAG * hardOf(h.m)) / 2) * slides(h).reduce((s, y) => s + y * y, 0);
    return sum;
  };
  const settled = (last: number): Settled => ({ last, drag: held.map((h) => { const d = slides(h), f = -DRAG * hardOf(h.m); return { m: h.m, force: [f * d[0], f * d[1], f * d[2]] }; }) });
  let cost = costOf(), last = 0;
  for (let n = 0; n < steps; n++) {
    const g = bodies.map((b, k) => b.gradient(xs[k])), D = bodies.map((b) => b.diagonal()), on = met.filter((m) => apart(m, xs[index.get(m.a)!], xs[index.get(m.b)!]) < 0);
    for (const m of on) {
      const [a, b] = [index.get(m.a)!, index.get(m.b)!], hard = hardOf(m);
      push(m, hard * apart(m, xs[a], xs[b]), g[a], g[b]);
      m.a.stiffen(m.i, hard, m.out, D[a]);
      for (let j = 0; j < ACTING; j++) for (let d = 0; d < 3; d++) D[b][3 * m.ids[j] + d] += hard * (m.w[j] * m.out[d]) ** 2;
    }
    for (const h of held) push({ ...h.m, out: slides(h) }, DRAG * hardOf(h.m), g[index.get(h.m.a)!], g[index.get(h.m.b)!]);
    const step = xs.map((x) => new Float64Array(x.length)), r = g.map((y) => y.map((q) => -q)), z = r.map((y, k) => y.map((q, i) => q / D[k][i])), p = z.map((y) => y.slice()), Ap = xs.map((x) => new Float64Array(x.length));
    let rz = all((k) => dotOf(r[k], z[k]));
    const goal = rz * down * down;
    if (!(rz > 0)) return settled(0);
    for (let c = 0; c < INNER; c++) {
      for (let k = 0; k < bodies.length; k++) bodies[k].bend(p[k], Ap[k]);
      for (const m of on) {
        const [a, b] = [index.get(m.a)!, index.get(m.b)!];
        let s = m.a.along(m.i, m.out, p[a]);
        for (let j = 0; j < ACTING; j++) { const q = 3 * m.ids[j]; s -= m.w[j] * (m.out[0] * p[b][q] + m.out[1] * p[b][q + 1] + m.out[2] * p[b][q + 2]); }
        push(m, hardOf(m) * s, Ap[a], Ap[b]);
      }
      for (const { m } of held) { const [a, b] = [index.get(m.a)!, index.get(m.b)!], d = moved(m, p[a], p[b]); push({ ...m, out: along(m.out, d) }, DRAG * hardOf(m), Ap[a], Ap[b]); }
      const pAp = all((k) => dotOf(p[k], Ap[k]));
      // Along a way that gets no steeper only the way down so far counts.
      if (!(pAp > 0)) { if (!c) step.forEach((s, k) => s.set(p[k])); break; }
      const a = rz / pAp;
      for (let k = 0; k < bodies.length; k++) for (let i = 0; i < step[k].length; i++) { step[k][i] += a * p[k][i]; r[k][i] -= a * Ap[k][i]; z[k][i] = r[k][i] / D[k][i]; }
      const next = all((k) => dotOf(r[k], z[k]));
      if (next < goal) break;
      for (let k = 0; k < bodies.length; k++) for (let i = 0; i < p[k].length; i++) p[k][i] = z[k][i] + (next / rz) * p[k][i];
      rz = next;
    }
    const falls = all((k) => dotOf(g[k], step[k])), was = xs.map((x) => x.slice());
    let share = 1, better = false;
    for (let c = 0; c < 14; c++, share /= 2) {
      for (let k = 0; k < bodies.length; k++) for (let i = 0; i < xs[k].length; i++) xs[k][i] = was[k][i] + share * step[k][i];
      const now = costOf();
      if (now <= cost + 1e-4 * share * falls) { cost = now; better = true; break; }
    }
    if (!better) { xs.forEach((x, k) => x.set(was[k])); costOf(); return settled(last); }
    last = 0;
    for (const s of step) for (let i = 0; i < s.length; i++) last = Math.max(last, Math.abs(share * s[i]));
    if (last < enough) return settled(last);
    if (meet) { met = meet(); cost = costOf(); }
  }
  return settled(last);
}
const here = new Int32Array(ACTING), slope = new Float64Array(3 * ACTING);
const dotOf = (a: Float64Array, b: Float64Array): number => { let s = 0; for (let i = 0; i < a.length; i++) s += a[i] * b[i]; return s; };

/** The least that a length becomes under nine numbers that carry directions, as a share of it. */
function shortest(f: ArrayLike<number>): number {
  const c = (i: number, j: number): number => f[i] * f[j] + f[3 + i] * f[3 + j] + f[6 + i] * f[6 + j], [a, b, d, e, g, h] = [c(0, 0), c(1, 1), c(2, 2), c(0, 1), c(0, 2), c(1, 2)];
  const mean = (a + b + d) / 3, p = Math.sqrt(((a - mean) ** 2 + (b - mean) ** 2 + (d - mean) ** 2 + 2 * (e * e + g * g + h * h)) / 6);
  if (p < 1e-12) return Math.sqrt(mean);
  const [A, B2, D] = [(a - mean) / p, (b - mean) / p, (d - mean) / p], [E, G, H] = [e / p, g / p, h / p], half = (A * (B2 * D - H * H) - E * (E * D - H * G) + G * (E * H - B2 * G)) / 2;
  return Math.sqrt(Math.max(0, mean + 2 * p * Math.cos(Math.acos(Math.min(1, Math.max(-1, half))) / 3 + (2 * Math.PI) / 3)));
}
