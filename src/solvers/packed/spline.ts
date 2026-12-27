// The splines that turn a sheet's grid of nodes into a surface (petal.ts), and into the samples on
// which the solver measures its gaps (clearance.ts). Both must see the same surface.

/** Second derivatives of a natural cubic spline through n knots, as a matrix on the values; with `slope`, the first end is clamped to that combination of values. */
export function secondDerivatives(x: readonly number[], slope?: { width: number; row: Float64Array }): Float64Array[] {
  const n = x.length, width = slope?.width ?? n, shift = width - n;
  const lower = new Float64Array(n), diag = new Float64Array(n).fill(1), upper = new Float64Array(n);
  const right = Array.from({ length: n }, () => new Float64Array(width));
  for (let i = 0; i < n; i++) {
    const before = i > 0 ? x[i] - x[i - 1] : 0, after = i < n - 1 ? x[i + 1] - x[i] : 0, r = right[i], c = shift + i;
    if (i > 0 && i < n - 1) {
      lower[i] = before / 6; diag[i] = (before + after) / 3; upper[i] = after / 6;
      r[c - 1] += 1 / before; r[c] -= 1 / before + 1 / after; r[c + 1] += 1 / after;
    } else if (i === 0 && slope) {
      diag[i] = after / 3; upper[i] = after / 6;
      r[c] -= 1 / after; r[c + 1] += 1 / after;
      for (let k = 0; k < width; k++) r[k] -= slope.row[k];
    }
  }
  for (let i = 1; i < n; i++) {
    const f = lower[i] / diag[i - 1];
    diag[i] -= f * upper[i - 1];
    for (let k = 0; k < width; k++) right[i][k] -= f * right[i - 1][k];
  }
  for (let i = n - 1; i >= 0; i--) for (let k = 0; k < width; k++) right[i][k] = (right[i][k] - (i < n - 1 ? upper[i] * right[i + 1][k] : 0)) / diag[i];
  return right;
}

export interface Weights { w: Float64Array; d: Float64Array; dd: Float64Array }

/** Spline along the sheet: how much each row counts at arc length s, with first and second derivative. */
export class Lengthwise {
  private readonly x: readonly number[];
  private readonly strip: number;
  private readonly low: Float64Array[];
  private readonly high: Float64Array[];
  private last = NaN;
  private kept: Weights = { w: new Float64Array(0), d: new Float64Array(0), dd: new Float64Array(0) };

  constructor(x: readonly number[], strip: number) {
    const n = x.length;
    this.x = x;
    this.strip = strip;
    this.low = secondDerivatives(x.slice(0, strip + 1)).map((r) => { const wide = new Float64Array(n); wide.set(r); return wide; });
    // The free part leaves the strip in the strip's own direction.
    const h = x[strip] - x[strip - 1], row = new Float64Array(n);
    row[strip] += 1 / h; row[strip - 1] -= 1 / h;
    for (let k = 0; k < n; k++) row[k] += (h / 6) * (this.low[strip - 1][k] + 2 * this.low[strip][k]);
    this.high = secondDerivatives(x.slice(strip), { width: n, row });
  }

  at(s: number): Weights {
    if (s === this.last) return this.kept;
    const { x, strip } = this, n = x.length;
    let j = 0;
    while (j < n - 2 && s > x[j + 1]) j++;
    const inStrip = j < strip, M = inStrip ? this.low : this.high, o = inStrip ? j : j - strip;
    const h = x[j + 1] - x[j], b = (s - x[j]) / h, a = 1 - b, A = M[o], C = M[o + 1];
    const w = new Float64Array(n), d = new Float64Array(n), dd = new Float64Array(n);
    const p = ((a * a * a - a) * h * h) / 6, q = ((b * b * b - b) * h * h) / 6, p1 = (-(3 * a * a - 1) * h) / 6, q1 = ((3 * b * b - 1) * h) / 6;
    for (let k = 0; k < n; k++) {
      w[k] = p * A[k] + q * C[k];
      d[k] = p1 * A[k] + q1 * C[k];
      dd[k] = a * A[k] + b * C[k];
    }
    w[j] += a; w[j + 1] += b;
    d[j] -= 1 / h; d[j + 1] += 1 / h;
    this.last = s;
    return (this.kept = { w, d, dd });
  }
}
