// Segment/triangle and triangle/triangle tests plus a uniform grid for self-intersection.
/** Closed test: touching an edge or an end point within eps counts as a hit. Returns the segment parameter or null-ish false. */
export function segmentTriangle(p, q, a, b, c, eps = 1e-10) {
  const ux = b[0] - a[0], uy = b[1] - a[1], uz = b[2] - a[2], vx = c[0] - a[0], vy = c[1] - a[1], vz = c[2] - a[2], dx = q[0] - p[0], dy = q[1] - p[1], dz = q[2] - p[2];
  const hx = dy * vz - dz * vy, hy = dz * vx - dx * vz, hz = dx * vy - dy * vx, det = ux * hx + uy * hy + uz * hz, scale = Math.sqrt((ux * ux + uy * uy + uz * uz) * (vx * vx + vy * vy + vz * vz) * (dx * dx + dy * dy + dz * dz));
  if (Math.abs(det) <= 1e-13 * scale || scale === 0) return false;
  const f = 1 / det, sx = p[0] - a[0], sy = p[1] - a[1], sz = p[2] - a[2], u = f * (sx * hx + sy * hy + sz * hz); if (u < -eps || u > 1 + eps) return false;
  const gx = sy * uz - sz * uy, gy = sz * ux - sx * uz, gz = sx * uy - sy * ux, v = f * (dx * gx + dy * gy + dz * gz); if (v < -eps || u + v > 1 + eps) return false;
  const t = f * (vx * gx + vy * gy + vz * gz); return t >= -eps && t <= 1 + eps;
}
/**
 * Pairs of triangles that cross. Pairs sharing an edge are skipped (a fold there shows up as a dihedral);
 * pairs sharing one vertex are tested with the two opposite edges. Exactly coplanar overlap is not detected here.
 */
export function selfIntersections(P, T, limit = 20) {
  const nT = T.length / 3, box = new Float64Array(6 * nT); let sum = 0; const lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity];
  for (let t = 0; t < nT; t++) for (let k = 0; k < 3; k++) { const a = P[3 * T[3 * t] + k], b = P[3 * T[3 * t + 1] + k], c = P[3 * T[3 * t + 2] + k], l = Math.min(a, b, c), h = Math.max(a, b, c); box[6 * t + k] = l; box[6 * t + 3 + k] = h; sum += h - l; if (l < lo[k]) lo[k] = l; if (h > hi[k]) hi[k] = h; }
  const cell = Math.max((1.6 * sum) / (3 * nT), Math.max(hi[0] - lo[0], hi[1] - lo[1], hi[2] - lo[2]) / 160), nx = Math.floor((hi[0] - lo[0]) / cell) + 1, ny = Math.floor((hi[1] - lo[1]) / cell) + 1, nz = Math.floor((hi[2] - lo[2]) / cell) + 1;
  const range = (t, k) => [Math.floor((box[6 * t + k] - lo[k]) / cell), Math.floor((box[6 * t + 3 + k] - lo[k]) / cell)];
  const head = new Int32Array(nx * ny * nz).fill(-1), next = [], item = [], stamp = new Int32Array(nT).fill(-1), pairs = [];
  const V = (i) => [P[3 * i], P[3 * i + 1], P[3 * i + 2]];
  for (let t = 0; t < nT; t++) {
    const [x0, x1] = range(t, 0), [y0, y1] = range(t, 1), [z0, z1] = range(t, 2), a = T[3 * t], b = T[3 * t + 1], c = T[3 * t + 2]; let A = null;
    for (let z = z0; z <= z1; z++) for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) {
      const h = x + nx * (y + ny * z);
      for (let e = head[h]; e >= 0; e = next[e]) {
        const s = item[e]; if (stamp[s] === t) continue; stamp[s] = t;
        const i = 6 * s, j = 6 * t; if (box[i] > box[j + 3] || box[j] > box[i + 3] || box[i + 1] > box[j + 4] || box[j + 1] > box[i + 4] || box[i + 2] > box[j + 5] || box[j + 2] > box[i + 5]) continue;
        const p = T[3 * s], q = T[3 * s + 1], r = T[3 * s + 2], sa = a === p || a === q || a === r, sb = b === p || b === q || b === r, sc = c === p || c === q || c === r, shared = sa + sb + sc; if (shared >= 2) continue;
        A ??= [V(a), V(b), V(c)]; const B = [V(p), V(q), V(r)]; let hit = false;
        if (shared === 1) { const i0 = sa ? 0 : sb ? 1 : 2, w = [a, b, c][i0], j0 = p === w ? 0 : q === w ? 1 : 2; hit = segmentTriangle(A[(i0 + 1) % 3], A[(i0 + 2) % 3], ...B) || segmentTriangle(B[(j0 + 1) % 3], B[(j0 + 2) % 3], ...A); }
        else for (let k = 0; k < 3 && !hit; k++) hit = segmentTriangle(A[k], A[(k + 1) % 3], ...B) || segmentTriangle(B[k], B[(k + 1) % 3], ...A);
        if (hit) { pairs.push([s, t]); if (pairs.length >= limit) return pairs; }
      }
      next.push(head[h]); item.push(t); head[h] = next.length - 1;
    }
  }
  return pairs;
}
