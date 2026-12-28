// A smooth route through control points, measured by arc length, with a twist-free moving frame.
import type { Vec3 } from '../contract/types.ts';
import { add, cross, dist, dot, leastAligned, len, mad, mul, reject, unit } from './vec.ts';
import { hermite, naturalSlopes, roundSlopes, type Fn } from './interpolate.ts';
import { ArcTable, cellOf } from './quadrature.ts';

export interface RoutePoint {
  point: Vec3;
  tangent: Vec3;
  /** Change of the tangent per mm (the curvature vector), and the change of that per mm. */
  bend: Vec3;
  bendRate: Vec3;
  /** Unit, perpendicular to the tangent, and never spinning about it. */
  side: Vec3;
  /** tangent x side */
  other: Vec3;
}

const CELLS = 48;
/** Terms of the row that gives parameter and side by arc length within a cell. The speed is smooth there, so they fall off to rounding. */
const TERMS = 9;
const ZERO: Vec3 = [0, 0, 0];

/**
 * Cubic spline through every point, continuous in curvature. Curvature is zero at both ends, so
 * the route can go on as a straight line without a jump: closed ends rely on that.
 *
 * A round one runs on from its last point into its first, with one curvature there. Its frame comes back turned by `turned`.
 */
export class Route {
  readonly length: number;
  /** Lowest speed against the chord-length parameter. Near 0 the route has a cusp. */
  readonly slowest: number;
  /** Arc lengths at even steps of the spline's own parameter, knots included. Bends sit at the knots. */
  readonly stations: readonly number[];
  /** Arc lengths of the points themselves. */
  readonly knots: readonly number[];
  /** By how much the frame at the end is turned about the line from that at the start, radians. Only of a round route, where both are one place. */
  readonly turned: number = 0;
  private readonly points: readonly Vec3[];
  private readonly spacing: readonly number[];
  private readonly axes: readonly [Fn, Fn, Fn];
  private readonly arc: ArcTable;
  private readonly sides: Vec3[];

  /** `up` picks where the frame starts around the tangent. `given`: the parameter at each point, in place of the straight way between them. */
  constructor(places: readonly Vec3[], up?: Vec3, given?: readonly number[], round = false) {
    const points = round ? [...places, places[0]] : places;
    const knots = given ? [...given] : [0];
    for (let i = knots.length; i < points.length; i++) knots.push(knots[i - 1] + dist(points[i - 1], points[i]));
    this.points = points;
    this.spacing = knots;
    const axis = (d: 0 | 1 | 2): Fn => {
      const y = points.map((p) => p[d]);
      return hermite(knots, y, (round ? roundSlopes : naturalSlopes)(knots, y));
    };
    this.axes = [axis(0), axis(1), axis(2)];
    const nodes = [0];
    for (let k = 1; k < knots.length; k++) {
      const a = knots[k - 1], w = knots[k] - a;
      for (let i = 1; i <= CELLS; i++) nodes.push(i === CELLS ? knots[k] : a + (w * i) / CELLS);
    }
    const speed = (t: number) => len(this.derivatives(t).d1);
    this.slowest = nodes.reduce((least, t) => Math.min(least, speed(t)), Infinity);
    this.arc = new ArcTable(nodes, speed);
    this.length = this.arc.total;
    this.stations = nodes.map((t) => this.arc.upTo(t));
    this.knots = this.stations.filter((_, i) => i % CELLS === 0);

    const start = this.local(0).tangent;
    this.sides = [unit(reject(up ?? leastAligned(start), start))];
    for (let i = 1; i < nodes.length; i++) this.sides.push(this.transport(this.sides[i - 1], nodes[i - 1], nodes[i]));
    if (round) { const [a] = this.sides, b = this.sides[this.sides.length - 1]; this.turned = Math.atan2(dot(b, cross(start, a)), dot(b, a)); }
  }

  /** The same route larger or smaller, about its start. */
  resized(k: number, up?: Vec3): Route {
    const [o] = this.points;
    return new Route(this.points.map((p) => mad(o, mad(p, o, -1), k)), up, this.spacing.map((t) => t * k));
  }

  private derivatives(t: number): { point: Vec3; d1: Vec3; d2: Vec3 } {
    const x = this.axes[0](t), y = this.axes[1](t), z = this.axes[2](t);
    return { point: [x[0], y[0], z[0]], d1: [x[1], y[1], z[1]], d2: [x[2], y[2], z[2]] };
  }

  private local(t: number) {
    const { point, d1, d2 } = this.derivatives(t), speed = len(d1), tangent = mul(d1, 1 / speed);
    return { point, tangent, speed, d2, bend: mul(reject(d2, tangent), 1 / (speed * speed)) };
  }

  /** Third derivative: constant on each piece, read off the linear second derivative. */
  private jerk(cell: number): Vec3 {
    const a = this.arc.nodes[cell], w = this.arc.nodes[cell + 1] - a;
    const p = this.derivatives(a + w / 4).d2, q = this.derivatives(a + (3 * w) / 4).d2;
    return mul(mad(q, p, -1), 2 / w);
  }

  /**
   * Runge-Kutta step of side' = -(side . bend) tangent, the equation of a frame that never spins.
   * The study's double reflection (duct/core/curve.js) gives the frame but not its derivative to
   * the same accuracy, and curvature needs the derivative.
   */
  private transport(side: Vec3, a: number, b: number): Vec3 {
    const h = b - a;
    if (h === 0) return side;
    const p0 = this.local(a), p1 = this.local((a + b) / 2), p2 = this.local(b);
    const rate = (s: Vec3, p: typeof p0) => mul(p.tangent, -dot(s, p.bend) * p.speed);
    const k1 = rate(side, p0), k2 = rate(mad(side, k1, h / 2), p1), k3 = rate(mad(side, k2, h / 2), p1);
    const k4 = rate(mad(side, k3, h), p2);
    const next = mad(side, add(add(k1, k4), mul(add(k2, k3), 2)), h / 6);
    // Take out roundoff so the frame stays orthonormal along the whole route.
    return unit(reject(next, p2.tangent));
  }

  /** For each cell, parameter and side by arc length as rows of Chebyshev terms, four numbers a term. Made when first asked for. */
  private readonly rows: (Float64Array | undefined)[] = [];
  private row(cell: number): Float64Array {
    const { sums, nodes } = this.arc, lo = sums[cell], hi = sums[cell + 1], out = new Float64Array(4 * TERMS);
    for (let i = 0; i < TERMS; i++) {
      const angle = (Math.PI * (i + 0.5)) / TERMS, t = this.arc.invert((lo + hi) / 2 + ((hi - lo) / 2) * Math.cos(angle)), side = this.transport(this.sides[cell], nodes[cell], t);
      for (let k = 0; k < TERMS; k++) {
        const w = (Math.cos(k * angle) * (k ? 2 : 1)) / TERMS;
        out[4 * k] += w * t;
        for (let d = 0; d < 3; d++) out[4 * k + 1 + d] += w * side[d];
      }
    }
    return (this.rows[cell] = out);
  }

  /** Point and frame at an arc length. Beyond either end the route goes on straight. */
  at(s: number): RoutePoint {
    const { sums } = this.arc, inside = Math.min(Math.max(s, 0), this.length), cell = cellOf(sums, inside), row = this.rows[cell] ?? this.row(cell);
    // Clenshaw's sum of all four rows at once.
    const x = (2 * inside - sums[cell] - sums[cell + 1]) / (sums[cell + 1] - sums[cell]);
    let a0 = 0, a1 = 0, a2 = 0, a3 = 0, b0 = 0, b1 = 0, b2 = 0, b3 = 0;
    for (let k = 4 * (TERMS - 1); k > 0; k -= 4) {
      const c0 = 2 * x * a0 - b0 + row[k], c1 = 2 * x * a1 - b1 + row[k + 1], c2 = 2 * x * a2 - b2 + row[k + 2], c3 = 2 * x * a3 - b3 + row[k + 3];
      b0 = a0; b1 = a1; b2 = a2; b3 = a3;
      a0 = c0; a1 = c1; a2 = c2; a3 = c3;
    }
    const p = this.local(x * a0 - b0 + row[0]);
    const side = unit(reject([x * a1 - b1 + row[1], x * a2 - b2 + row[2], x * a3 - b3 + row[3]], p.tangent)), other = cross(p.tangent, side);
    if (s !== inside) {
      return { point: mad(p.point, p.tangent, s - inside), tangent: p.tangent, bend: ZERO, bendRate: ZERO, side, other };
    }
    // Differentiate bend = (d2 - (d2 . T) T) / v^2 by t, then divide by v for the rate per mm.
    const v = p.speed, d3 = this.jerk(cell), g = dot(p.d2, p.tangent);
    const gRate = dot(d3, p.tangent) + v * dot(p.d2, p.bend);
    const inner = mad(mad(d3, p.tangent, -gRate), p.bend, -g * v);
    const bendRate = mul(mad(mul(inner, 1 / (v * v)), p.bend, (-2 * g) / v), 1 / v);
    return { point: p.point, tangent: p.tangent, bend: p.bend, bendRate, side, other };
  }
}
