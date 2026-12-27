// A spine described by how fast it turns, not by points. Its tangent is a unit vector integrated
// along arc length, so no amount of bending or curling can change its length.
//
// Frame and idea come from vendor/study/leaf/core/spine.js: T runs from root to tip, N out of the
// front, B = N x T, and
//   T' = bend N + sway B,   B' = twist N - sway T,   N' = -bend T - twist B.
// The study used pieces of constant rate. Here the rates are smooth functions, so curvature is
// continuous, and each step is a fourth-order Magnus step (always an exact rotation).
import type { Vec3 } from '../contract/types.ts';
import { combine, len, mad, mul } from './vec.ts';
import { cellOf, gaussLegendre } from './quadrature.ts';
import { between, type Fn } from './interpolate.ts';

export interface Frame {
  P: Vec3;
  T: Vec3;
  B: Vec3;
  N: Vec3;
}

/** Turning rates in radians per mm, by arc length in mm. */
export interface Rates {
  bend: Fn;
  twist: Fn;
  sway: Fn;
}

const CELLS = 160;
/** Cells between two stations of the rates, however close together they are. */
const CELLS_PER_STATION = 8;
const RULE = gaussLegendre(4);
const NODE = Math.sqrt(3) / 6;

export class TurningSpine {
  readonly length: number;
  readonly rates: Rates;
  private readonly nodes: Frame[];
  private readonly cuts: number[];

  /** `stations`: arc lengths at which the rates change their course, so that no change is stepped over. */
  constructor(length: number, start: Frame, rates: Rates, stations: readonly number[] = []) {
    this.length = length;
    this.rates = rates;
    this.nodes = [start];
    const even = Array.from({ length: CELLS + 1 }, (_, i) => (length * i) / CELLS);
    this.cuts = [...new Set([...even, ...between([0, ...stations, length], CELLS_PER_STATION)])].sort((a, b) => a - b);
    for (let i = 1; i < this.cuts.length; i++) this.nodes.push(this.step(this.nodes[i - 1], this.cuts[i - 1], this.cuts[i] - this.cuts[i - 1]));
  }

  /** Frame at arc length s, which the caller keeps within [0, length]. */
  at(s: number): Frame {
    const i = cellOf(this.cuts, s);
    return this.step(this.nodes[i], this.cuts[i], s - this.cuts[i]);
  }

  /** Frame before the start or past the end, for a shape that reaches there. The rates have to say what they are there. */
  beyond(s: number): Frame {
    const end = s < 0 ? 0 : this.length, steps = Math.max(1, Math.ceil((Math.abs(s - end) * CELLS) / this.length)), h = (s - end) / steps;
    let at = this.nodes[s < 0 ? 0 : this.nodes.length - 1];
    for (let i = 0; i < steps; i++) at = this.step(at, end + i * h, h);
    return at;
  }

  private step(from: Frame, s: number, h: number): Frame {
    if (h === 0) return from;
    let P = from.P;
    for (let i = 0; i < RULE.x.length; i++) P = mad(P, this.turn(from, s, h * RULE.x[i]).T, h * RULE.w[i]);
    return { ...this.turn(from, s, h), P };
  }

  /** The frame turned from s to s + h; its position is left alone. */
  private turn(f: Frame, s: number, h: number): Frame {
    // Rotation rate in the frame's own axes (T, B, N).
    const rate = (x: number): Vec3 => [this.rates.twist(x)[0], -this.rates.bend(x)[0], this.rates.sway(x)[0]];
    const a = rate(s + h * (0.5 - NODE)), b = rate(s + h * (0.5 + NODE)), k = (NODE / 2) * h * h;
    // Mean rate, plus the commutator of the two samples.
    const w: Vec3 = [
      (h * (a[0] + b[0])) / 2 + k * (a[1] * b[2] - a[2] * b[1]),
      (h * (a[1] + b[1])) / 2 + k * (a[2] * b[0] - a[0] * b[2]),
      (h * (a[2] + b[2])) / 2 + k * (a[0] * b[1] - a[1] * b[0]),
    ];
    const turn = len(w);
    if (turn === 0) return f;
    const x = mul(w, 1 / turn), c = Math.cos(turn), n = Math.sin(turn), v = 2 * Math.sin(turn / 2) ** 2;
    const mix = (p: number, q: number, r: number) => combine(p, f.T, q, f.B, r, f.N);
    return {
      P: f.P,
      T: mix(c + v * x[0] * x[0], v * x[0] * x[1] + n * x[2], v * x[0] * x[2] - n * x[1]),
      B: mix(v * x[0] * x[1] - n * x[2], c + v * x[1] * x[1], v * x[1] * x[2] + n * x[0]),
      N: mix(v * x[0] * x[2] + n * x[1], v * x[1] * x[2] - n * x[0], c + v * x[2] * x[2]),
    };
  }
}
