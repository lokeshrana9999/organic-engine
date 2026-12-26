// Small vector helpers. Millimetres, right-handed, +Z up. Plain arrays, no dependencies.
export const DEG = Math.PI / 180;
export const add = (a, b) => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
export const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
export const mul = (a, k) => [a[0] * k, a[1] * k, a[2] * k];
export const mad = (a, b, k) => [a[0] + b[0] * k, a[1] + b[1] * k, a[2] + b[2] * k];
export const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
export const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
export const len = (a) => Math.hypot(a[0], a[1], a[2]);
export const dist = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
export const unit = (a) => { const l = len(a) || 1; return [a[0] / l, a[1] / l, a[2] / l]; };
export const lerp = (a, b, t) => a + (b - a) * t;
export const mix = (a, b, t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
export const clamp = (x, lo, hi) => (x < lo ? lo : x > hi ? hi : x);
/** C2 step, 0 at a and 1 at b. */
export const smooth = (a, b, x) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * t * (t * (t * 6 - 15) + 10); };
export const perp = (a, n) => unit(mad(a, n, -dot(a, n)));
export const rotate = (v, k, a) => {
  const c = Math.cos(a), s = Math.sin(a), d = dot(k, v) * (1 - c), x = cross(k, v);
  return [v[0] * c + x[0] * s + k[0] * d, v[1] * c + x[1] * s + k[1] * d, v[2] * c + x[2] * s + k[2] * d];
};
// 3x3 matrices, row-major arrays of 9.
export const ID3 = [1, 0, 0, 0, 1, 0, 0, 0, 1];
export const matMul = (A, B) => { const o = new Array(9); for (let i = 0; i < 3; i++) for (let j = 0; j < 3; j++) o[3 * i + j] = A[3 * i] * B[j] + A[3 * i + 1] * B[3 + j] + A[3 * i + 2] * B[6 + j]; return o; };
export const matVec = (A, v) => [A[0] * v[0] + A[1] * v[1] + A[2] * v[2], A[3] * v[0] + A[4] * v[1] + A[5] * v[2], A[6] * v[0] + A[7] * v[1] + A[8] * v[2]];
export const transpose = (A) => [A[0], A[3], A[6], A[1], A[4], A[7], A[2], A[5], A[8]];
/** Rotation matrix from a rotation vector (axis times angle). */
export const expRot = (w) => {
  const a = len(w); if (a < 1e-14) return ID3.slice();
  const [x, y, z] = mul(w, 1 / a), c = Math.cos(a), s = Math.sin(a), v = 1 - c;
  return [c + x * x * v, x * y * v - z * s, x * z * v + y * s, y * x * v + z * s, c + y * y * v, y * z * v - x * s, z * x * v - y * s, z * y * v + x * s, c + z * z * v];
};
/** Rotation vector of a rotation matrix, |angle| < pi. */
export const logRot = (R) => {
  const c = clamp((R[0] + R[4] + R[8] - 1) / 2, -1, 1), a = Math.acos(c), v = [R[7] - R[5], R[2] - R[6], R[3] - R[1]];
  if (a < 1e-7) return mul(v, 0.5);
  const s = Math.sin(a);
  if (s > 1e-6) return mul(v, a / (2 * s));
  const k = [Math.sqrt(Math.max(0, (R[0] + 1) / 2)), Math.sqrt(Math.max(0, (R[4] + 1) / 2)), Math.sqrt(Math.max(0, (R[8] + 1) / 2))];
  if (R[1] < 0) k[1] = -k[1]; if (R[2] < 0) k[2] = -k[2];
  return mul(k, a);
};
export const rotX = (a) => expRot([a, 0, 0]);
export const rotY = (a) => expRot([0, a, 0]);
export const rotZ = (a) => expRot([0, 0, a]);

/** Natural-ended or clamped-free cubic spline through y(x), evaluated with slope. */
export function cubic(x, y) {
  const n = x.length, m = new Float64Array(n), h = [], d = [];
  for (let i = 0; i + 1 < n; i++) { h.push(x[i + 1] - x[i]); d.push((y[i + 1] - y[i]) / h[i]); }
  const a = new Float64Array(n), b = new Float64Array(n), c = new Float64Array(n), r = new Float64Array(n);
  b[0] = 2; c[0] = 1; r[0] = 3 * d[0]; a[n - 1] = 1; b[n - 1] = 2; r[n - 1] = 3 * d[n - 2];
  for (let i = 1; i + 1 < n; i++) { a[i] = h[i]; b[i] = 2 * (h[i - 1] + h[i]); c[i] = h[i - 1]; r[i] = 3 * (h[i] * d[i - 1] + h[i - 1] * d[i]); }
  for (let i = 1; i < n; i++) { const w = a[i] / b[i - 1]; b[i] -= w * c[i - 1]; r[i] -= w * r[i - 1]; }
  m[n - 1] = r[n - 1] / b[n - 1]; for (let i = n - 2; i >= 0; i--) m[i] = (r[i] - c[i] * m[i + 1]) / b[i];
  return (q, out) => {
    let lo = 0, hi = n - 1; while (hi - lo > 1) { const k = (lo + hi) >> 1; if (x[k] <= q) lo = k; else hi = k; }
    const H = h[lo], t = (q - x[lo]) / H, t2 = t * t, t3 = t2 * t;
    if (out) out.d = (6 * t2 - 6 * t) * (y[lo] - y[lo + 1]) / H + (3 * t2 - 4 * t + 1) * m[lo] + (3 * t2 - 2 * t) * m[lo + 1];
    return (2 * t3 - 3 * t2 + 1) * y[lo] + (t3 - 2 * t2 + t) * H * m[lo] + (3 * t2 - 2 * t3) * y[lo + 1] + (t3 - t2) * H * m[lo + 1];
  };
}
export const solve3 = (A, b) => {
  const [a, c, d, e, f, g, h, i, j] = A, x = f * j - g * i, y = e * j - g * h, z = e * i - f * h, det = a * x - c * y + d * z;
  if (Math.abs(det) < 1e-300) return null;
  return [(b[0] * x - c * (b[1] * j - g * b[2]) + d * (b[1] * i - f * b[2])) / det, (a * (b[1] * j - g * b[2]) - b[0] * y + d * (e * b[2] - b[1] * h)) / det, (a * (f * b[2] - b[1] * i) - c * (e * b[2] - b[1] * h) + b[0] * z) / det];
};
