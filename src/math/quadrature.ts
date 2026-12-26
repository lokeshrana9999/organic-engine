// Gauss-Legendre quadrature and an invertible arc-length table built on it.
import { GAUSS5 } from '../../vendor/study/duct/core/math.js';

export interface Rule {
  /** Nodes and weights on [0, 1]. */
  x: readonly number[];
  w: readonly number[];
}

/** n-point Gauss-Legendre rule on [0, 1], by Newton iteration on the Legendre polynomial. */
export function gaussLegendre(n: number): Rule {
  const x: number[] = [], w: number[] = [];
  for (let i = 0; i < n; i++) {
    let z = -Math.cos((Math.PI * (i + 0.75)) / (n + 0.5)), slope = 1;
    for (let it = 0; it < 50; it++) {
      let p = 1, q = 0;
      for (let k = 1; k <= n; k++) [p, q] = [((2 * k - 1) * z * p - (k - 1) * q) / k, p];
      slope = (n * (z * p - q)) / (z * z - 1);
      const step = p / slope;
      z -= step;
      if (Math.abs(step) < 1e-15) break;
    }
    x.push((1 + z) / 2);
    w.push(1 / ((1 - z * z) * slope * slope));
  }
  return { x, w };
}

const RULE5: Rule = GAUSS5;

/** Index i of the cell nodes[i] <= t < nodes[i + 1]; the end cells take whatever lies beyond. */
export function cellOf(nodes: ArrayLike<number>, t: number): number {
  let lo = 0, hi = nodes.length - 1;
  while (hi - lo > 1) {
    const mid = (lo + hi) >> 1;
    if (nodes[mid] <= t) lo = mid; else hi = mid;
  }
  return lo;
}

/**
 * Running integral of a positive speed over [nodes[0], nodes[last]], invertible to near full
 * precision. Put a node wherever the speed has a kink. The method is makeArc in
 * vendor/study/duct/core/curve.js, which is fixed to three spans; this one takes any nodes.
 */
export class ArcTable {
  readonly nodes: readonly number[];
  readonly total: number;
  private readonly speed: (t: number) => number;
  /** Running length at each node. */
  readonly sums: Float64Array;

  constructor(nodes: readonly number[], speed: (t: number) => number) {
    this.nodes = nodes;
    this.speed = speed;
    this.sums = new Float64Array(nodes.length);
    for (let i = 1; i < nodes.length; i++) this.sums[i] = this.sums[i - 1] + this.integral(nodes[i - 1], nodes[i]);
    this.total = this.sums[nodes.length - 1];
  }

  private integral(a: number, b: number): number {
    let sum = 0;
    for (let i = 0; i < 5; i++) sum += RULE5.w[i] * this.speed(a + (b - a) * RULE5.x[i]);
    return sum * (b - a);
  }

  /** Running length at a parameter within the table. */
  upTo(t: number): number {
    const i = cellOf(this.nodes, t);
    return t === this.nodes[i + 1] ? this.sums[i + 1] : this.sums[i] + this.integral(this.nodes[i], t);
  }

  /** Parameter at which the running length equals `arc`. The caller keeps arc within [0, total]. */
  invert(arc: number): number {
    const i = cellOf(this.sums, arc), a = this.nodes[i], b = this.nodes[i + 1];
    const want = arc - this.sums[i], cell = this.sums[i + 1] - this.sums[i];
    let t = a + ((b - a) * want) / cell;
    for (let it = 0; it < 8; it++) {
      const step = (this.integral(a, t) - want) / this.speed(t);
      t -= step;
      if (Math.abs(step) <= 1e-15 * (b - a)) break;
    }
    // Only roundoff can land outside the cell.
    return Math.min(Math.max(t, a), b);
  }
}
