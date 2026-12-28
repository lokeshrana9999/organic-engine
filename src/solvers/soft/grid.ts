// A smooth map of space: a grid of control points around a shape, each with a way it moves, and cubic B-splines between them.
import type { Vec3 } from '../../contract/types.ts';

/** Control points that act on one place, each way and in all. */
const EACH = 4;
export const ACTING = EACH ** 3;

export class ControlGrid {
  readonly low: Vec3;
  readonly high: Vec3;
  readonly cell: number;
  /** Control points each way. */
  readonly count: readonly [number, number, number];
  /** How far each control point moves, three numbers for each, x fastest. */
  readonly moves: Float64Array;

  constructor(low: Vec3, high: Vec3, cell: number) {
    this.low = low; this.high = high; this.cell = cell;
    this.count = [0, 1, 2].map((d) => Math.max(1, Math.ceil((high[d] - low[d]) / cell - 1e-9)) + EACH - 1) as unknown as [number, number, number];
    this.moves = new Float64Array(3 * this.count[0] * this.count[1] * this.count[2]);
  }

  /** The control points that act on a place, their weights, and with `slopes` how the weights change by x, y and z. Written from `o` on. */
  weights(p: ArrayLike<number>, at: Int32Array, w: Float64Array, slopes: Float64Array | undefined, o = 0): void {
    const { low, cell, count } = this;
    for (let d = 0; d < 3; d++) {
      const x = (p[d] - low[d]) / cell, i = Math.min(count[d] - EACH, Math.max(0, Math.floor(x))), t = x - i, s = 1 - t;
      first[d] = i;
      B[8 * d] = (s * s * s) / 6; B[8 * d + 1] = (3 * t * t * t - 6 * t * t + 4) / 6; B[8 * d + 2] = (3 * s * s * s - 6 * s * s + 4) / 6; B[8 * d + 3] = (t * t * t) / 6;
      B[8 * d + 4] = (-s * s) / 2 / cell; B[8 * d + 5] = (1.5 * t * t - 2 * t) / cell; B[8 * d + 6] = (2 * s - 1.5 * s * s) / cell; B[8 * d + 7] = (t * t) / 2 / cell;
    }
    let n = o;
    for (let c = 0; c < EACH; c++) for (let b = 0; b < EACH; b++) for (let a = 0; a < EACH; a++, n++) {
      at[n] = first[0] + a + count[0] * (first[1] + b + count[1] * (first[2] + c));
      w[n] = B[a] * B[8 + b] * B[16 + c];
      if (slopes) { slopes[3 * n] = B[4 + a] * B[8 + b] * B[16 + c]; slopes[3 * n + 1] = B[a] * B[12 + b] * B[16 + c]; slopes[3 * n + 2] = B[a] * B[8 + b] * B[20 + c]; }
    }
  }

  /** Where a place goes, and the nine numbers that carry a direction at it, row by row. */
  map(p: Vec3): { point: Vec3; by: Float64Array } {
    this.weights(p, ids, ws, ss);
    const point: [number, number, number] = [p[0], p[1], p[2]], by = Float64Array.of(1, 0, 0, 0, 1, 0, 0, 0, 1);
    for (let n = 0; n < ACTING; n++) for (let d = 0; d < 3; d++) {
      const m = this.moves[3 * ids[n] + d];
      point[d] += ws[n] * m;
      by[3 * d] += ss[3 * n] * m; by[3 * d + 1] += ss[3 * n + 1] * m; by[3 * d + 2] += ss[3 * n + 2] * m;
    }
    return { point, by };
  }
}
const first = [0, 0, 0], B = new Float64Array(24), ids = new Int32Array(ACTING), ws = new Float64Array(ACTING), ss = new Float64Array(3 * ACTING);
