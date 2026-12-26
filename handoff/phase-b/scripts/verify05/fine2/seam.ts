// The curve where two exact shapes cross, starting from the rough one where their meshes do.
import type { Vec3 } from 'file:///E:/projects/personal/engine/src/contract/types.ts';
import { add, angle, cross, dist, dot, mad, mul, sub, unit } from 'file:///E:/projects/personal/engine/src/math/vec.ts';
import type { Shape, Spot } from './shape.ts';

/** A place on both surfaces at once. */
export interface Crossing {
  p: Vec3;
  a: Spot;
  b: Spot;
}

/** Columns between two distances along the curve may be at most `step` mm apart. */
export interface Limit {
  from: number;
  to: number;
  step: number;
}

/** Surfaces that meet at less than this, as a sine squared, graze each other: the curve is not well placed. */
const GRAZING = 0.01;
/** The table is made this fine: turn in radians and length in local radii per step. */
const TABLE_TURN = 0.08, TABLE_STEP = 0.1, TABLE_DEPTH = 12;
/** Neighbouring steps along the curve may differ by this share of the way between them. */
const GRADING = 0.35;

export class Seam {
  /** Closed: the last one is followed by the first. */
  private readonly table: Crossing[];
  /** Distance along the curve to each of them, and all the way round at the end. */
  private readonly along: number[] = [0];
  private readonly shapes: readonly [Shape, Shape];
  /** Holds the whole curve. */
  private readonly ball: { middle: Vec3; radius: number };

  private constructor(table: Crossing[], shapes: readonly [Shape, Shape]) {
    this.table = table;
    this.shapes = shapes;
    for (let i = 0; i < table.length; i++) this.along.push(this.along[i] + dist(table[i].p, table[(i + 1) % table.length].p));
    const middle = mul(table.reduce((s, c) => add(s, c.p), [0, 0, 0] as Vec3), 1 / table.length);
    this.ball = { middle, radius: Math.max(...table.map((c) => dist(c.p, middle))) };
  }

  get length(): number {
    return this.along[this.table.length];
  }

  /** Mean distance of the curve from its middle. */
  get radius(): number {
    const { table, along, ball } = this;
    return table.reduce((s, c, i) => s + dist(c.p, ball.middle) * (along[i + 1] - along[i]), 0) / this.length;
  }

  /** Undefined where the exact shapes do not cross in one clean curve near the loop. `slack` is how far off the loop may be. */
  static from(loop: readonly Vec3[], shapes: readonly [Shape, Shape], radius: number, slack: number): Seam | undefined {
    let raw: Crossing[] = [];
    for (const p of loop) {
      const c = crossingNear(p, shapes);
      if (!c || dist(c.p, p) > slack) return undefined;
      raw.push(c);
    }
    // Canonical: the direction comes from the surfaces, the start from the place.
    let forward = 0;
    raw.forEach((c, i) => { forward += dot(sub(raw[(i + 1) % raw.length].p, c.p), direction(c)); });
    if (forward < 0) raw.reverse();
    const first = raw.reduce((x, c, i) => (before(c.p, raw[x].p) ? i : x), 0);
    raw = [...raw.slice(first), ...raw.slice(0, first)];
    const table: Crossing[] = [];
    for (const c of raw) {
      const last = table.at(-1);
      if (!last || (dist(last.p, c.p) > 0.02 * radius && dot(sub(c.p, last.p), direction(last)) > 0)) table.push(c);
    }
    while (table.length > 1 && dist(table[table.length - 1].p, table[0].p) <= 0.02 * radius) table.pop();
    if (table.length < 3) return undefined;

    const fine: Crossing[] = [];
    let lost = false;
    const put = (x: Crossing, y: Crossing, depth: number): void => {
      const turn = Math.max(angle(direction(x), direction(y)), angle(x.a.s.normal, y.a.s.normal), angle(x.b.s.normal, y.b.s.normal));
      if (depth && (turn > TABLE_TURN || dist(x.p, y.p) > TABLE_STEP * radius) && dist(x.p, y.p) > 1e-4 * radius) {
        const m = crossingNear(mul(add(x.p, y.p), 0.5), shapes, x);
        if (m) {
          put(x, m, depth - 1);
          put(m, y, depth - 1);
          return;
        }
        lost = true;
      }
      fine.push(x);
    };
    table.forEach((c, i) => put(c, table[(i + 1) % table.length], TABLE_DEPTH));
    return lost ? undefined : new Seam(fine, shapes);
  }

  /** The place at distance t along the curve; t may run past either end. */
  at(t: number): Crossing | undefined {
    const { table, along, length } = this;
    t -= length * Math.floor(t / length);
    let lo = 0, hi = table.length;
    while (hi - lo > 1) {
      const m = (lo + hi) >> 1;
      if (along[m] <= t) lo = m; else hi = m;
    }
    const x = table[lo], y = table[(lo + 1) % table.length], gone = along[lo + 1] - along[lo];
    return crossingNear(mad(x.p, sub(y.p, x.p), gone > 0 ? (t - along[lo]) / gone : 0), this.shapes, x);
  }

  /** Distances along the curve for the columns of the blend: at most `step` mm and `turn` radians apart, and within the limits. */
  columns(step: number, turn: number, limits: readonly Limit[] = []): number[] {
    const { table, along, length } = this, n = table.length;
    const h = table.map((x, i) => {
      const y = table[(i + 1) % n], most = Math.max(angle(direction(x), direction(y)), angle(x.a.s.normal, y.a.s.normal), angle(x.b.s.normal, y.b.s.normal));
      return Math.min(step, ((along[i + 1] - along[i]) * turn) / Math.max(most, 1e-9));
    });
    for (const l of limits) for (let i = 0; i < n; i++) for (const past of [0, length]) if (along[i + 1] + past > l.from && along[i] + past < l.to) h[i] = Math.min(h[i], l.step);
    for (let round = 0; round < 2; round++) {
      for (let i = 0; i < n; i++) h[(i + 1) % n] = Math.min(h[(i + 1) % n], h[i] + GRADING * (along[i + 1] - along[i]));
      for (let i = n - 1; i >= 0; i--) h[i] = Math.min(h[i], h[(i + 1) % n] + GRADING * (along[i + 1] - along[i]));
    }
    const sum = [0];
    for (let i = 0; i < n; i++) sum.push(sum[i] + ((along[i + 1] - along[i]) * (1 / h[i] + 1 / h[(i + 1) % n])) / 2);
    const count = Math.max(8, Math.ceil(sum[n])), out: number[] = [];
    for (let k = 0, i = 0; k < count; k++) {
      const want = (sum[n] * k) / count;
      while (sum[i + 1] <= want) i++;
      out.push(Math.min(length, along[i] + ((want - sum[i]) / (sum[i + 1] - sum[i])) * (along[i + 1] - along[i])));
    }
    return out;
  }

  /** Distance from p to the curve, or any larger number than `far` when it is more than that. */
  distance(p: Vec3, far = Infinity): number {
    if (dist(p, this.ball.middle) - this.ball.radius > far) return Infinity;
    let least = Infinity;
    for (let i = 0; i < this.table.length; i++) least = Math.min(least, toSegment(p, this.table[i].p, this.table[(i + 1) % this.table.length].p).distance);
    return least;
  }
}

/** Which way the curve runs: with side a on the left of someone who stands on it, seen from outside. */
export const direction = (c: Crossing): Vec3 => unit(cross(c.b.s.normal, c.a.s.normal));

const before = (p: Vec3, q: Vec3): boolean => (p[0] !== q[0] ? p[0] < q[0] : p[1] !== q[1] ? p[1] < q[1] : p[2] < q[2]);

/** Steps to the nearest place on both tangent planes until it lies on both surfaces. */
function crossingNear(start: Vec3, [sa, sb]: readonly [Shape, Shape], near?: Crossing): Crossing | undefined {
  let p = start, a = near?.a, b = near?.b;
  for (let i = 0; i < 20; i++) {
    a = sa.foot(p, a);
    b = sb.foot(p, b);
    if (!a || !b) return undefined;
    const m = a.s.normal, n = b.s.normal, c = dot(m, n), w = 1 - c * c;
    const da = dot(sub(a.s.point, p), m), db = dot(sub(b.s.point, p), n);
    if (Math.max(Math.abs(da), Math.abs(db)) < 1e-11) return { p, a, b };
    if (w < GRAZING) return undefined;
    p = add(p, add(mul(m, (da - c * db) / w), mul(n, (db - c * da) / w)));
  }
  return a && b && Math.max(dist(a.s.point, p), dist(b.s.point, p)) < 1e-8 ? { p, a, b } : undefined;
}

export function toSegment(p: Vec3, a: Vec3, b: Vec3): { distance: number; share: number } {
  const ab = sub(b, a), l = dot(ab, ab), share = l > 0 ? Math.min(1, Math.max(0, dot(sub(p, a), ab) / l)) : 0;
  return { distance: dist(p, mad(a, ab, share)), share };
}
