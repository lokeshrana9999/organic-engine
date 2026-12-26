// Small vector and quadrature helpers. Plain arrays, no DOM, no dependencies.
export const add = (a, b) => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
export const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
export const mul = (a, k) => [a[0] * k, a[1] * k, a[2] * k];
export const mad = (a, b, k) => [a[0] + b[0] * k, a[1] + b[1] * k, a[2] + b[2] * k];
export const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
export const cross = (a, b) => [
  a[1] * b[2] - a[2] * b[1],
  a[2] * b[0] - a[0] * b[2],
  a[0] * b[1] - a[1] * b[0],
];
export const len = (a) => Math.hypot(a[0], a[1], a[2]);
export const dist = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
export const unit = (a) => {
  const l = len(a);
  return [a[0] / l, a[1] / l, a[2] / l];
};
/** Rotate v about unit axis k by angle a (Rodrigues). */
export const rotate = (v, k, a) => {
  const c = Math.cos(a), s = Math.sin(a), d = dot(k, v) * (1 - c), x = cross(k, v);
  return [v[0] * c + x[0] * s + k[0] * d, v[1] * c + x[1] * s + k[1] * d, v[2] * c + x[2] * s + k[2] * d];
};
export const isVec3 = (v) => Array.isArray(v) && v.length === 3 && v.every(Number.isFinite);
export const DEG = Math.PI / 180;

// Gauss-Legendre on [0, 1].
export const GAUSS3 = {
  x: [0.5 - Math.sqrt(0.15), 0.5, 0.5 + Math.sqrt(0.15)],
  w: [5 / 18, 8 / 18, 5 / 18],
};
const g5a = Math.sqrt(5 - 2 * Math.sqrt(10 / 7)) / 6, g5b = Math.sqrt(5 + 2 * Math.sqrt(10 / 7)) / 6;
const w5a = (322 + 13 * Math.sqrt(70)) / 1800, w5b = (322 - 13 * Math.sqrt(70)) / 1800;
export const GAUSS5 = {
  x: [0.5 - g5b, 0.5 - g5a, 0.5, 0.5 + g5a, 0.5 + g5b],
  w: [w5b, w5a, 64 / 225, w5a, w5b],
};

/** Quintic step: 0 at t<=0, 1 at t>=1, C2 at both ends. */
export const smoother = (t) => (t <= 0 ? 0 : t >= 1 ? 1 : t * t * t * (t * (t * 6 - 15) + 10));

/**
 * Shape-preserving cubic (Fritsch-Carlson/Butland) through (x[k], y[k]).
 * Constant data stays exactly constant and monotone data does not overshoot.
 * Returns Hermite slopes; evaluate with hermite().
 */
export function pchipSlopes(x, y) {
  const n = x.length, h = [], d = [], m = new Array(n).fill(0);
  for (let k = 0; k < n - 1; k++) {
    h.push(x[k + 1] - x[k]);
    d.push((y[k + 1] - y[k]) / h[k]);
  }
  for (let k = 1; k < n - 1; k++) {
    if (d[k - 1] * d[k] > 0) {
      const w1 = 2 * h[k] + h[k - 1], w2 = h[k] + 2 * h[k - 1];
      m[k] = (w1 + w2) / (w1 / d[k - 1] + w2 / d[k]);
    }
  }
  // Zero end slopes: every section leaves its flange without an axial kink.
  return m;
}
export function hermiteWeights(x, s) {
  let k = 0;
  while (k < x.length - 2 && s > x[k + 1]) k++;
  const h = x[k + 1] - x[k], t = (s - x[k]) / h, t2 = t * t, t3 = t2 * t;
  return { k, a: 1 - 3 * t2 + 2 * t3, b: 3 * t2 - 2 * t3, c: h * (t - 2 * t2 + t3), d: h * (t3 - t2) };
}
export const hermite = (w, y, m) => w.a * y[w.k] + w.b * y[w.k + 1] + w.c * m[w.k] + w.d * m[w.k + 1];

/** Cyclic tridiagonal solve: lower[i] x[i-1] + diag[i] x[i] + upper[i] x[i+1] = rhs[i], indices mod n. */
export function solveCyclicTridiagonal(lower, diag, upper, rhs) {
  const n = rhs.length, g = -diag[0], u = new Float64Array(n);
  u[0] = g; u[n - 1] = upper[n - 1];
  const tri = (r) => {
    const cp = new Float64Array(n), x = new Float64Array(n);
    let beta = diag[0] - g;
    x[0] = r[0] / beta;
    for (let i = 1; i < n; i++) {
      cp[i] = upper[i - 1] / beta;
      const d = i === n - 1 ? diag[i] - (lower[0] * upper[n - 1]) / g : diag[i];
      beta = d - lower[i] * cp[i];
      x[i] = (r[i] - lower[i] * x[i - 1]) / beta;
    }
    for (let i = n - 2; i >= 0; i--) x[i] -= cp[i + 1] * x[i + 1];
    return x;
  };
  const y = tri(rhs), z = tri(u), v = lower[0] / g;
  const f = (y[0] + v * y[n - 1]) / (1 + z[0] + v * z[n - 1]);
  return y.map((q, i) => q - f * z[i]);
}
