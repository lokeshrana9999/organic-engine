// Self-intersection of a triangle mesh with a bounding-volume hierarchy.
// The hierarchy order comes from the rest plane once per topology; boxes are refitted per form.

const LEAF = 4;
/** Overlaps shallower than this (mm) count as touching, not crossing. */
export const CROSS_TOLERANCE = 1e-9;

/** Triangles sorted along a Morton curve over the rest plane. */
export function makeOrder(tri, points) {
  const T = tri.length / 3, { x, y, n } = points;
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (let i = 0; i < n; i++) { x0 = Math.min(x0, x[i]); x1 = Math.max(x1, x[i]); y0 = Math.min(y0, y[i]); y1 = Math.max(y1, y[i]); }
  const k = 32767 / Math.max(x1 - x0, y1 - y0, 1e-9), keys = new Float64Array(T);
  const spread = (v) => { v = (v | (v << 8)) & 0xff00ff; v = (v | (v << 4)) & 0xf0f0f0f; v = (v | (v << 2)) & 0x33333333; return (v | (v << 1)) & 0x55555555; };
  for (let t = 0; t < T; t++) {
    const a = tri[3 * t], b = tri[3 * t + 1], c = tri[3 * t + 2];
    const mx = ((x[a] + x[b] + x[c]) / 3 - x0) * k, my = ((y[a] + y[b] + y[c]) / 3 - y0) * k;
    keys[t] = (spread(mx) + 2 * spread(my)) * 4194304 + t; // code above, index below: one sortable number
  }
  keys.sort();
  return Uint32Array.from(keys, (q) => q % 4194304);
}

/** @returns {{pairs:number[][], count:number, tested:number}} */
export function findSelfIntersections(tri, P, order, limit = 256) {
  const T = order.length, pairs = [];
  let leaves = 1; while (leaves * LEAF < T) leaves *= 2;
  const box = new Float64Array(12 * leaves).fill(0), one = new Float64Array(6 * T);
  const nodes = 2 * leaves; // heap layout, node 1 is the root
  for (let i = 0; i < T; i++) {
    const t = 3 * order[i];
    for (let k = 0; k < 3; k++) {
      const a = P[3 * tri[t] + k], b = P[3 * tri[t + 1] + k], c = P[3 * tri[t + 2] + k];
      one[6 * i + k] = a < b ? (a < c ? a : c) : b < c ? b : c;
      one[6 * i + 3 + k] = a > b ? (a > c ? a : c) : b > c ? b : c;
    }
  }
  const from = (leaf) => Math.floor((leaf * T) / leaves);
  for (let node = nodes - 1; node > 0; node--) {
    const o = 6 * node; for (let k = 0; k < 3; k++) { box[o + k] = Infinity; box[o + 3 + k] = -Infinity; }
    const merge = (src, q) => { for (let k = 0; k < 3; k++) { if (src[q + k] < box[o + k]) box[o + k] = src[q + k]; if (src[q + 3 + k] > box[o + 3 + k]) box[o + 3 + k] = src[q + 3 + k]; } };
    if (node >= leaves) for (let i = from(node - leaves), e = from(node - leaves + 1); i < e; i++) merge(one, 6 * i);
    else { merge(box, 12 * node); merge(box, 12 * node + 6); }
  }
  const apart = (A, a, B, b) => A[a] > B[b + 3] || B[b] > A[a + 3] || A[a + 1] > B[b + 4] || B[b + 1] > A[a + 4] || A[a + 2] > B[b + 5] || B[b + 2] > A[a + 5];
  let count = 0, tested = 0;
  const test = (i, j) => {
    if (apart(one, 6 * i, one, 6 * j)) return;
    const s = 3 * order[i], t = 3 * order[j];
    const a = tri[s], b = tri[s + 1], c = tri[s + 2], d = tri[t], e = tri[t + 1], f = tri[t + 2];
    if (a === d || a === e || a === f || b === d || b === e || b === f || c === d || c === e || c === f) return;
    tested++;
    if (!trianglesCross(P, 3 * a, 3 * b, 3 * c, 3 * d, 3 * e, 3 * f)) return;
    count++;
    if (pairs.length < limit) pairs.push([order[i], order[j]]);
  };
  const stack = [1, 1];
  while (stack.length) {
    const b = stack.pop(), a = stack.pop();
    if (a === b) {
      if (a >= leaves) { for (let i = from(a - leaves), e = from(a - leaves + 1); i < e; i++) for (let j = i + 1; j < e; j++) test(i, j); }
      else stack.push(2 * a, 2 * a, 2 * a + 1, 2 * a + 1, 2 * a, 2 * a + 1);
      continue;
    }
    if (apart(box, 6 * a, box, 6 * b)) continue;
    if (a >= leaves) { // both nodes are always on the same level
      for (let i = from(a - leaves), e = from(a - leaves + 1); i < e; i++) for (let j = from(b - leaves), g = from(b - leaves + 1); j < g; j++) test(i, j);
    } else stack.push(2 * a, 2 * b, 2 * a, 2 * b + 1, 2 * a + 1, 2 * b, 2 * a + 1, 2 * b + 1);
  }
  return { pairs, count, tested };
}

/** Separating-axis test: true when the triangles overlap by more than CROSS_TOLERANCE on every axis. */
export function trianglesCross(P, a, b, c, d, e, f) {
  // Work relative to corner a to keep precision.
  const ox = P[a], oy = P[a + 1], oz = P[a + 2];
  const bx = P[b] - ox, by = P[b + 1] - oy, bz = P[b + 2] - oz, cx = P[c] - ox, cy = P[c + 1] - oy, cz = P[c + 2] - oz;
  const dx = P[d] - ox, dy = P[d + 1] - oy, dz = P[d + 2] - oz, ex = P[e] - ox, ey = P[e + 1] - oy, ez = P[e + 2] - oz, fx = P[f] - ox, fy = P[f + 1] - oy, fz = P[f + 2] - oz;
  const separated = (x, y, z) => {
    const len = Math.sqrt(x * x + y * y + z * z);
    if (len < 1e-14) return false; // parallel edges give no axis
    const p1 = bx * x + by * y + bz * z, p2 = cx * x + cy * y + cz * z;
    const q0 = dx * x + dy * y + dz * z, q1 = ex * x + ey * y + ez * z, q2 = fx * x + fy * y + fz * z;
    const lo = Math.min(0, p1, p2), hi = Math.max(0, p1, p2), Lo = Math.min(q0, q1, q2), Hi = Math.max(q0, q1, q2), tol = CROSS_TOLERANCE * len;
    return Lo >= hi - tol || lo >= Hi - tol;
  };
  const nx = by * cz - bz * cy, ny = bz * cx - bx * cz, nz = bx * cy - by * cx;
  const gx = ex - dx, gy = ey - dy, gz = ez - dz, kx = fx - dx, ky = fy - dy, kz = fz - dz;
  const mx = gy * kz - gz * ky, my = gz * kx - gx * kz, mz = gx * ky - gy * kx;
  const nn = Math.sqrt(nx * nx + ny * ny + nz * nz), mm = Math.sqrt(mx * mx + my * my + mz * mz);
  const flat = (x, y, z) => Math.abs(x * nx + y * ny + z * nz) <= CROSS_TOLERANCE * nn;
  const A = [[bx, by, bz], [cx - bx, cy - by, cz - bz], [-cx, -cy, -cz]], B = [[gx, gy, gz], [fx - ex, fy - ey, fz - ez], [-kx, -ky, -kz]];
  if (nn === 0 || mm === 0) return false; // zero-area triangles are reported by the fold check
  // In-plane edge normals: they settle most neighbours, and are the only axes for coplanar pairs.
  for (const [x, y, z] of A) if (separated(y * nz - z * ny, z * nx - x * nz, x * ny - y * nx)) return false;
  for (const [x, y, z] of B) if (separated(y * mz - z * my, z * mx - x * mz, x * my - y * mx)) return false;
  if (flat(dx, dy, dz) && flat(ex, ey, ez) && flat(fx, fy, fz)) return true;
  if (separated(nx, ny, nz) || separated(mx, my, mz)) return false;
  for (const [x, y, z] of A) for (const [p, q, r] of B) if (separated(y * r - z * q, z * p - x * r, x * q - y * p)) return false;
  return true;
}
