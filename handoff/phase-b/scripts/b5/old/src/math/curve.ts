// A smooth route through control points, measured by arc length, with a twist-free moving frame.
import type { Vec3 } from '../contract/types.ts';
import { add, cross, dist, dot, leastAligned, len, mad, mul, reject, unit } from './vec.ts';
import { hermite, naturalSlopes, type Fn } from './interpolate.ts';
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
const ZERO: Vec3 = [0, 0, 0];

/**
 * Cubic spline through every point, continuous in curvature. Curvature is zero at both ends, so
 * the route can go on as a straight line without a jump: closed ends rely on that.
 */
export class Route {
  readonly length: number;
  /** Lowest speed against the chord-length parameter. Near 0 the route has a cusp. */
  readonly slowest: number;
  /** Arc lengths at even steps of the spline's own parameter, knots included. Bends sit at the knots. */
  readonly stations: readonly number[];
  private readonly axes: readonly [Fn, Fn, Fn];
  private readonly arc: ArcTable;
  private readonly sides: Vec3[];

  /** `up` picks where the frame starts around the tangent. */
  constructor(points: readonly Vec3[], up?: Vec3) {
    const knots = [0];
    for (let i = 1; i < points.length; i++) knots.push(knots[i - 1] + dist(points[i - 1], points[i]));
    const axis = (d: 0 | 1 | 2): Fn => {
      const y = points.map((p) => p[d]);
      return hermite(knots, y, naturalSlopes(knots, y));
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

    const start = this.local(0).tangent;
    this.sides = [unit(reject(up ?? leastAligned(start), start))];
    for (let i = 1; i < nodes.length; i++) this.sides.push(this.transport(this.sides[i - 1], nodes[i - 1], nodes[i]));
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

  /** Point and frame at an arc length. Beyond either end the route goes on straight. */
  at(s: number): RoutePoint {
    const inside = Math.min(Math.max(s, 0), this.length);
    const t = this.arc.invert(inside), p = this.local(t), cell = cellOf(this.arc.nodes, t);
    const side = this.transport(this.sides[cell], this.arc.nodes[cell], t), other = cross(p.tangent, side);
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
