// Small vector helpers on plain [x,y,z] arrays, plus indexed access into flat position arrays.
export const DEG = 180 / Math.PI;
export const add = (a, b) => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
export const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
export const mul = (a, s) => [a[0] * s, a[1] * s, a[2] * s];
export const mad = (a, b, s) => [a[0] + b[0] * s, a[1] + b[1] * s, a[2] + b[2] * s];
export const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
export const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
export const len = (a) => Math.hypot(a[0], a[1], a[2]);
export const dist = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
export const unit = (a) => { const l = len(a); return l > 0 ? [a[0] / l, a[1] / l, a[2] / l] : [0, 0, 0]; };
export const lerp = (a, b, t) => a + (b - a) * t;
export const at = (P, i) => [P[3 * i], P[3 * i + 1], P[3 * i + 2]];
export const put = (P, i, p) => { P[3 * i] = p[0]; P[3 * i + 1] = p[1]; P[3 * i + 2] = p[2]; };
/** Rotate a about the unit axis k (right-handed). */
export function rotate(a, k, angle) {
  if (angle === 0) return [a[0], a[1], a[2]];
  const c = Math.cos(angle), s = Math.sin(angle), d = dot(k, a) * (1 - c), x = cross(k, a);
  return [a[0] * c + x[0] * s + k[0] * d, a[1] * c + x[1] * s + k[1] * d, a[2] * c + x[2] * s + k[2] * d];
}
export const angleDeg = (a, b) => Math.atan2(len(cross(a, b)), dot(a, b)) * DEG;
/** Quintic smoothstep: value, first and second derivative vanish at 0 and reach (1,0,0) at 1. */
export const smooth = (x) => (x <= 0 ? 0 : x >= 1 ? 1 : x * x * x * (10 - 15 * x + 6 * x * x));

/** Newell normal, signed area projected along `axis`, and arc-length-weighted centroid of a closed loop of points. */
export function loopMetrics(points, axis = null) {
  const n = points.length, o = points[0]; let N = [0, 0, 0], C = [0, 0, 0], perimeter = 0;
  for (let i = 0; i < n; i++) { const a = points[i], b = points[(i + 1) % n], l = dist(a, b); N = add(N, cross(sub(a, o), sub(b, o))); C = mad(C, add(a, b), l / 2); perimeter += l; }
  const normal = unit(N), area = len(N) / 2;
  return { normal, area, signedArea: axis ? dot(N, axis) / 2 : area, centroid: mul(C, 1 / perimeter), perimeter };
}
export const loopPoints = (P, indices) => Array.from(indices, (i) => at(P, i));
