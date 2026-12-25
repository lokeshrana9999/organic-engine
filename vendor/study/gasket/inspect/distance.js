// Floating-point distance between triangles that are already known (exactly)
// to be disjoint. Only the size of a gap is measured here, never contact.

const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const along = (a, d, t) => [a[0] + t * d[0], a[1] + t * d[1], a[2] + t * d[2]];
const clamp = (x) => (x > 0 ? (x < 1 ? x : 1) : 0); // NaN becomes 0

/** Closest point to p on triangle abc (Ericson, Real-Time Collision Detection 5.1.5). */
export function closestOnTriangle(p, a, b, c) {
  const ab = sub(b, a), ac = sub(c, a), ap = sub(p, a);
  const d1 = dot(ab, ap), d2 = dot(ac, ap);
  if (d1 <= 0 && d2 <= 0) return a;
  const bp = sub(p, b), d3 = dot(ab, bp), d4 = dot(ac, bp);
  if (d3 >= 0 && d4 <= d3) return b;
  const vc = d1 * d4 - d3 * d2;
  if (vc <= 0 && d1 >= 0 && d3 <= 0) return along(a, ab, clamp(d1 / (d1 - d3)));
  const cp = sub(p, c), d5 = dot(ab, cp), d6 = dot(ac, cp);
  if (d6 >= 0 && d5 <= d6) return c;
  const vb = d5 * d2 - d1 * d6;
  if (vb <= 0 && d2 >= 0 && d6 <= 0) return along(a, ac, clamp(d2 / (d2 - d6)));
  const va = d3 * d6 - d5 * d4;
  if (va <= 0 && d4 - d3 >= 0 && d5 - d6 >= 0) return along(b, sub(c, b), clamp((d4 - d3) / (d4 - d3 + d5 - d6)));
  const s = va + vb + vc;
  if (!(s > 0)) return a;
  return [a[0] + (ab[0] * vb + ac[0] * vc) / s, a[1] + (ab[1] * vb + ac[1] * vc) / s, a[2] + (ab[2] * vb + ac[2] * vc) / s];
}

function closestSegments(p1, q1, p2, q2) {
  const d1 = sub(q1, p1), d2 = sub(q2, p2), r = sub(p1, p2);
  const a = dot(d1, d1), e = dot(d2, d2), f = dot(d2, r), c = dot(d1, r), b = dot(d1, d2);
  const den = a * e - b * b;
  let s = den > 0 ? clamp((b * f - c * e) / den) : 0;
  let t = (b * s + f) / e;
  if (!(t >= 0)) { t = 0; s = clamp(-c / a); } else if (t > 1) { t = 1; s = clamp((b - c) / a); }
  return [along(p1, d1, s), along(p2, d2, t)];
}

/** { distance, p, q } with p on the first and q on the second triangle. */
export function triangleDistance(A, B) {
  let best = Infinity, p = A[0], q = B[0];
  const consider = (x, y) => { const d = Math.hypot(x[0] - y[0], x[1] - y[1], x[2] - y[2]); if (d < best) { best = d; p = x; q = y; } };
  for (let i = 0; i < 3; i++) {
    consider(A[i], closestOnTriangle(A[i], B[0], B[1], B[2]));
    consider(closestOnTriangle(B[i], A[0], A[1], A[2]), B[i]);
    for (let j = 0; j < 3; j++) { const [x, y] = closestSegments(A[i], A[(i + 1) % 3], B[j], B[(j + 1) % 3]); consider(x, y); }
  }
  return { distance: best, p, q };
}
