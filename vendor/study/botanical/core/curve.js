// One-dimensional interpolation and easing used by outlines, warps and masks.

/**
 * Monotone cubic interpolation of a knot table [[x, y], ...].
 * Slopes come from the C2 natural spline and are then limited (Hyman filter), so the curve
 * never overshoots a knot: a table maximum stays the maximum. It is C2 except where the
 * limiter acts, and C1 everywhere. Outside the table it continues as a straight line.
 */
export class Curve {
  constructor(knots) {
    const n = knots.length;
    this.x = Float64Array.from(knots, (k) => k[0]);
    this.y = Float64Array.from(knots, (k) => k[1]);
    this.m = n > 1 ? limitedSplineSlopes(this.x, this.y) : new Float64Array(n);
    this.n = n;
    this.hint = 0;
    this.value = 0; // result of the last eval
    this.slope = 0; // derivative at the last eval
  }

  eval(q) {
    const { x, y, m, n } = this;
    if (n === 1) { this.value = y[0]; this.slope = 0; return this.value; }
    if (q <= x[0]) { this.slope = m[0]; this.value = y[0] + (q - x[0]) * m[0]; return this.value; }
    if (q >= x[n - 1]) { this.slope = m[n - 1]; this.value = y[n - 1] + (q - x[n - 1]) * m[n - 1]; return this.value; }
    let i = this.hint;
    if (!(q >= x[i] && q < x[i + 1])) {
      let lo = 0, hi = n - 1;
      while (hi - lo > 1) { const mid = (lo + hi) >> 1; if (x[mid] <= q) lo = mid; else hi = mid; }
      i = this.hint = lo;
    }
    const h = x[i + 1] - x[i], t = (q - x[i]) / h, d = (y[i + 1] - y[i]) / h;
    // Newton form of the cubic Hermite segment.
    const c2 = 3 * d - 2 * m[i] - m[i + 1], c3 = m[i] + m[i + 1] - 2 * d;
    this.value = y[i] + h * t * (m[i] + t * (c2 + t * c3));
    this.slope = m[i] + t * (2 * c2 + 3 * t * c3);
    return this.value;
  }
}

function limitedSplineSlopes(x, y) {
  const n = x.length, d = new Float64Array(n - 1), h = new Float64Array(n - 1);
  for (let i = 0; i < n - 1; i++) { h[i] = x[i + 1] - x[i]; d[i] = (y[i + 1] - y[i]) / h[i]; }
  if (n === 2) return Float64Array.of(d[0], d[0]);
  // Natural cubic spline in slope form, solved with the Thomas algorithm.
  const b = new Float64Array(n), c = new Float64Array(n), r = new Float64Array(n);
  b[0] = 2; c[0] = 1; r[0] = 3 * d[0];
  for (let i = 1; i < n - 1; i++) {
    const lower = h[i], diag = 2 * (h[i - 1] + h[i]), upper = h[i - 1];
    const f = lower / b[i - 1];
    b[i] = diag - f * c[i - 1]; c[i] = upper;
    r[i] = 3 * (h[i] * d[i - 1] + h[i - 1] * d[i]) - f * r[i - 1];
  }
  const f = 1 / b[n - 2];
  b[n - 1] = 2 - f * c[n - 2]; r[n - 1] = 3 * d[n - 2] - f * r[n - 2];
  const m = new Float64Array(n);
  m[n - 1] = r[n - 1] / b[n - 1];
  for (let i = n - 2; i >= 0; i--) m[i] = (r[i] - c[i] * m[i + 1]) / b[i];
  // Hyman filter.
  for (let i = 0; i < n; i++) {
    const left = i > 0 ? d[i - 1] : d[0], right = i < n - 1 ? d[i] : d[n - 2];
    if (left * right <= 0) m[i] = 0;
    else {
      const cap = 3 * Math.min(Math.abs(left), Math.abs(right)), s = Math.sign(left);
      m[i] = s * Math.min(Math.max(0, s * m[i]), cap);
    }
  }
  return m;
}

/** Quintic smoothstep: 0 for t <= 0, 1 for t >= 1, C2. */
export function ease(t) {
  return t <= 0 ? 0 : t >= 1 ? 1 : t * t * t * (t * (6 * t - 15) + 10);
}
/** Derivative of {@link ease}. */
export function easeSlope(t) {
  return t <= 0 || t >= 1 ? 0 : 30 * t * t * (1 - t) * (1 - t);
}
