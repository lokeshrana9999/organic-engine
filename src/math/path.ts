// Middle lines beyond a plain route through points: one held at both ends, one that has to have a set length, one that wanders,
// and one that is turned further on its way. All give what a Route gives.
import { fade } from '../fields/regions.ts';
import { noise } from '../fields/kinds.ts';
import type { Spot } from '../fields/field.ts';
import type { RestShape, Vec3 } from '../contract/types.ts';
import { Route, type RoutePoint } from './curve.ts';
import { naturalSlopes, type Fn } from './interpolate.ts';
import { TurningSpine } from './spine.ts';
import { add, combine, cross, dist, dot, leastAligned, len, mad, mul, reject, sub, unit } from './vec.ts';

/** A middle line by arc length. Its curvature is 0 at both ends, where it goes on straight. */
export interface Path {
  readonly length: number;
  /** Arc lengths close enough together that no bend hides between two. */
  readonly stations: readonly number[];
  /** Arc lengths at which its pieces meet. */
  readonly knots: readonly number[];
  at(s: number): RoutePoint;
}

/**
 * A route through points that also sets off and arrives in given directions. `lead` is the length over which its curvature rises
 * from 0 at either end: one more knot lies there, and its place is what makes the end run the right way.
 */
export function clamped(points: readonly Vec3[], start: Vec3, end: Vec3, lead: readonly [number, number], up?: Vec3): Route {
  const chord = [0];
  for (let i = 1; i < points.length; i++) chord.push(chord[i - 1] + dist(points[i - 1], points[i]));
  const whole = chord[chord.length - 1], last = points.length - 1, near = Math.min(lead[0], (chord.length > 2 ? 0.5 : 0.3) * chord[1]), far = Math.min(lead[1], (chord.length > 2 ? 0.5 : 0.3) * (whole - chord[last - 1]));
  const knots = [0, near, ...chord.slice(1, -1), whole - far, whole], blank = knots.map(() => 0);
  /** Slopes at both ends of the natural spline through values, which follow from them in a straight way. */
  const ends = (y: readonly number[]): [number, number] => { const m = naturalSlopes(knots, y); return [m[0], m[m.length - 1]]; };
  const one = (i: number): number[] => blank.map((_, k) => (k === i ? 1 : 0)), a = ends(one(1)), b = ends(one(knots.length - 2)), det = a[0] * b[1] - b[0] * a[1];
  const near3: number[] = [], far3: number[] = [], t0 = unit(start), t1 = unit(end);
  for (let d = 0; d < 3; d++) {
    const y = [points[0][d], 0, ...points.slice(1, -1).map((p) => p[d]), 0, points[last][d]], got = ends(y), r0 = t0[d] - got[0], r1 = t1[d] - got[1];
    near3.push((r0 * b[1] - b[0] * r1) / det);
    far3.push((a[0] * r1 - r0 * a[1]) / det);
  }
  return new Route([points[0], near3 as unknown as Vec3, ...points.slice(1, -1), far3 as unknown as Vec3, points[last]], up, knots);
}

export interface EndPoint { position: Vec3; /** Which way the line runs there. */ direction: Vec3; /** How far it follows that direction, as a share of the straight way between the ends. */ follow: number }

/** A line held at both ends. `shift` moves its middle part to one side. */
function heldLine(from: EndPoint, to: EndPoint, lead: readonly [number, number], up: Vec3 | undefined, shift: Vec3): Route {
  const chord = dist(from.position, to.position), t0 = unit(from.direction), t1 = unit(to.direction);
  const handles = [mad(from.position, t0, from.follow * chord), mad(to.position, t1, -to.follow * chord)].map((p) => add(p, shift));
  return clamped([from.position, handles[0], handles[1], to.position], t0, t1, lead, up);
}

export type Held = { route: Route; least?: undefined } | { route?: undefined; least: number };

/**
 * A line held at both ends, and with `length` one that is exactly that long: its middle part slides sideways until it is, on the
 * side where it already lies. The method is solveLength in vendor/study/duct/core/curve.js. A length that cannot be reached this
 * way comes back as the least one that can.
 */
export function held(from: EndPoint, to: EndPoint, lead: readonly [number, number], up?: Vec3, length?: number, finish: (r: Route) => Route = (r) => r): Held {
  const chord = dist(from.position, to.position), way = unit(sub(to.position, from.position));
  if (length === undefined) return { route: finish(heldLine(from, to, lead, up, [0, 0, 0])) };
  const middle = mul(sub(mul(unit(from.direction), from.follow * chord), mul(unit(to.direction), to.follow * chord)), 0.5), off = reject(middle, way);
  const spare = up && len(cross(unit(up), way)) > 1e-3 ? up : leastAligned(way);
  const slack = len(off) > 1e-3 * chord ? unit(off) : unit(reject(spare, way));
  const made = (x: number): Route => finish(heldLine(from, to, lead, up, mul(slack, x))), L = (x: number): number => made(x).length;
  const L0 = L(0), tol = 1e-10 * length;
  if (Math.abs(L0 - length) <= tol) return { route: made(0) };
  // The shortest of these lines near the one asked for.
  const step = 0.05 * chord, down = L(1e-4 * chord) < L(-1e-4 * chord) ? 1 : -1;
  let a = -down * step, b = 0, c = down * step, fb = L0, fc = L(c);
  for (let n = 0; fc < fb && n < 80; n++) { a = b; b = c; fb = fc; c += down * step; fc = L(c); }
  let lo = Math.min(a, c), hi = Math.max(a, c);
  const G = (Math.sqrt(5) - 1) / 2;
  let p = hi - G * (hi - lo), q = lo + G * (hi - lo), fp = L(p), fq = L(q);
  for (let n = 0; hi - lo > 1e-7 * chord && n < 60; n++) {
    if (fp < fq) { hi = q; q = p; fq = fp; p = hi - G * (hi - lo); fp = L(p); } else { lo = p; p = q; fp = fq; q = lo + G * (hi - lo); fq = L(q); }
  }
  const low = (lo + hi) / 2, least = L(low);
  if (length < least * (1 - 1e-9)) return { least };
  if (length <= least + tol) return { route: made(low) };
  // Outwards from there, on the side the line already lies on; a tie goes the way of the slack.
  const side = Math.abs(low) < 1e-4 * chord ? 1 : -Math.sign(low);
  let near = low, far = low + side * step;
  while (L(far) < length) { near = far; far = low + 2 * (far - low); if (Math.abs(far) > 1e4 * chord) return { least }; }
  let fn = L(near) - length, ff = L(far) - length, x = far;
  // Regula falsi with halving where one end stays put, which takes few of these costly lengths.
  for (let n = 0; n < 100; n++) {
    x = (near * ff - far * fn) / (ff - fn);
    const f = L(x) - length;
    if (Math.abs(f) <= tol || Math.abs(far - near) < 1e-14 * chord) break;
    if (f * ff > 0) { far = x; ff = f; fn /= 2; } else { near = x; fn = f; ff /= 2; }
  }
  return { route: made(x) };
}

export interface Wander { /** Farthest it strays to each side, mm, near enough. */ by: number; /** From one bend to the next, mm. */ spacing: number; seed: number; name: string }

/** A path that strays to both sides, seeded. Both ends stay where they are and run the same way. */
export function wandering(path: Path, { by, spacing, seed, name }: Wander, lead: readonly [number, number], up?: Vec3): Route {
  const L = path.length, line: RestShape = { part: name, sheet: true, length: L, wide: L, at: () => { throw new Error('A line has no addresses.'); } };
  const strays = ['side', 'other'].map((way) => noise(line, { seed, name: `${name}:${way}`, spacing })), step = Math.min(spacing / 8, L / 12), calm = Math.min(spacing, L / 3);
  const points: Vec3[] = [path.at(0).point];
  // At fixed distances from the start, so that a little more length moves none of them. New ones come in at the far end, where it is calm.
  for (let s = step; s < L - step / 2; s += step) {
    const { point, side, other } = path.at(s), k = by * fade(s / calm)[0] * fade((L - s) / calm)[0];
    const [x, y] = strays.map((n) => k * n.at({ rest: { along: [s / L, 0, 0, 0, 0, 0], across: [0, 0, 0, 0, 0, 0] } } as unknown as Spot)[0]);
    points.push(mad(mad(point, side, x), other, y));
  }
  points.push(path.at(L).point);
  return clamped(points, path.at(0).tangent, path.at(L).tangent, lead, up);
}

/** What turns a path further, by arc length: radians per mm towards its front and sideways, and how far its front has turned about it. */
export interface Turns { bend: Fn; sway: Fn; roll: Fn; stations: readonly number[] }

/**
 * A path with more turning on top of its own. Both are read in the frame that never spins about the path, added up and
 * integrated, so the length stays what it was. `front` is what a bend above 0 turns towards; a sway turns to tangent x front.
 */
export class TurnedPath implements Path {
  readonly length: number;
  readonly stations: readonly number[];
  readonly knots: readonly number[];
  private readonly base: Path;
  private readonly turns: Turns;
  private readonly straight: boolean;
  /** Where the front lies in the frame at the start. */
  readonly start: number;
  private readonly spine: TurningSpine;
  private known?: { s: number; k: [number, number, number, number] };

  constructor(base: Path, front: Vec3, turns: Turns) {
    this.base = base;
    this.turns = turns;
    this.length = base.length;
    this.straight = base.stations.every((s) => len(base.at(s).bend) < 1e-14);
    const { point, tangent, side, other } = base.at(0);
    this.start = Math.atan2(dot(front, other), dot(front, side));
    this.knots = [...new Set([...base.knots, ...turns.stations])].sort((a, b) => a - b);
    this.spine = new TurningSpine(base.length, { P: point, T: tangent, B: mul(other, -1), N: side }, {
      bend: (s) => [this.rates(s)[0], 0, 0], sway: (s) => [-this.rates(s)[1], 0, 0], twist: () => [0, 0, 0],
      // A route turns within its pieces too, and the spine puts more cells between stations of its own.
    }, this.straight ? this.knots : [...this.knots, ...base.stations.filter((_, i) => i % 8 === 0)]);
    this.stations = [...new Set([...base.stations, ...this.knots.flatMap((k, i) => (i ? Array.from({ length: 16 }, (_, j) => this.knots[i - 1] + ((k - this.knots[i - 1]) * (j + 1)) / 16) : [k]))])].sort((a, b) => a - b);
  }

  /** Turning towards the frame's side and other direction, and how both change per mm. */
  private rates(s: number): [number, number, number, number] {
    if (this.known?.s === s) return this.known.k;
    const [b, b1] = this.turns.bend(s), [w, w1] = this.turns.sway(s), [r, r1] = this.turns.roll(s), c = Math.cos(this.start + r), n = Math.sin(this.start + r);
    const x = b * c - w * n, y = b * n + w * c, k: [number, number, number, number] = [x, y, b1 * c - w1 * n - y * r1, b1 * n + w1 * c + x * r1];
    if (!this.straight) {
      const { bend, bendRate, side, other } = this.base.at(s);
      k[0] += dot(bend, side); k[1] += dot(bend, other); k[2] += dot(bendRate, side); k[3] += dot(bendRate, other);
    }
    this.known = { s, k };
    return k;
  }

  at(s: number): RoutePoint {
    const inside = Math.min(Math.max(s, 0), this.length), { P, T, N } = this.spine.at(inside), other = cross(T, N);
    if (s !== inside) return { point: mad(P, T, s - inside), tangent: T, bend: [0, 0, 0], bendRate: [0, 0, 0], side: N, other };
    const [x, y, x1, y1] = this.rates(s);
    return { point: P, tangent: T, bend: combine(x, N, y, other, 0, T), bendRate: combine(x1, N, y1, other, -(x * x + y * y), T), side: N, other };
  }
}
