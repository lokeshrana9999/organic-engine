// Direction search. Given vectors v_0..v_m-1, look for a unit direction n with
// n . v_i as large as possible for the worst i. That is the direction of the
// point of conv{v_i} closest to the origin, found here with the GJK iteration.
//
// The result is only a candidate: callers re-check n against every vector with a
// rigorous error bound, so nothing here needs to be exact.

const S = new Float64Array(12); // simplex points
const T = new Float64Array(12);
const best = { size: 0, idx: [0, 0, 0, 0], v: [0, 0, 0], norm: 0 };

const dot3 = (s, a, b) => s[a] * s[b] + s[a + 1] * s[b + 1] + s[a + 2] * s[b + 2];

// Record the closest point (x,y,z) of a sub-simplex. The points come from cross
// products, not from barycentric sums: the sums cancel when the hull passes very close
// to the origin, and then the direction would be noise.
function consider(x, y, z, i, j, k, size) {
  const norm = x * x + y * y + z * z;
  if (norm < best.norm) {
    best.norm = norm; best.size = size;
    best.idx[0] = i; best.idx[1] = j; best.idx[2] = k;
    best.v[0] = x; best.v[1] = y; best.v[2] = z;
  }
}

// Closest point to the origin over the sub-simplices that contain the newest point.
// Returns false when the origin is inside the tetrahedron.
function reduce(size) {
  const q = size - 1, Q = q * 3;
  best.norm = Infinity;
  consider(S[Q], S[Q + 1], S[Q + 2], q, 0, 0, 1);
  for (let i = 0; i < q; i++) {
    const I = i * 3;
    const qq = dot3(S, Q, Q), ii = dot3(S, I, I), qi = dot3(S, Q, I);
    const den = qq + ii - 2 * qi;
    if (!(den > 0)) continue;
    const l = (qq - qi) / den; // weight of i
    if (!(l > 0 && l < 1)) continue;
    // d x (q x d) / |d|^2 with d = i - q
    const dx = S[I] - S[Q], dy = S[I + 1] - S[Q + 1], dz = S[I + 2] - S[Q + 2];
    const cx = S[Q + 1] * S[I + 2] - S[Q + 2] * S[I + 1], cy = S[Q + 2] * S[I] - S[Q] * S[I + 2], cz = S[Q] * S[I + 1] - S[Q + 1] * S[I];
    const dd = dx * dx + dy * dy + dz * dz;
    consider((dy * cz - dz * cy) / dd, (dz * cx - dx * cz) / dd, (dx * cy - dy * cx) / dd, q, i, 0, 2);
  }
  for (let i = 0; i < q; i++) for (let j = i + 1; j < q; j++) {
    const I = i * 3, J = j * 3;
    const ux = S[I] - S[Q], uy = S[I + 1] - S[Q + 1], uz = S[I + 2] - S[Q + 2];
    const vx = S[J] - S[Q], vy = S[J + 1] - S[Q + 1], vz = S[J + 2] - S[Q + 2];
    const uu = ux * ux + uy * uy + uz * uz, vv = vx * vx + vy * vy + vz * vz, uv = ux * vx + uy * vy + uz * vz;
    const uq = -(ux * S[Q] + uy * S[Q + 1] + uz * S[Q + 2]), vq = -(vx * S[Q] + vy * S[Q + 1] + vz * S[Q + 2]);
    const den = uu * vv - uv * uv;
    if (!(den > 0)) continue;
    const l = (uq * vv - vq * uv) / den, k = (vq * uu - uq * uv) / den;
    if (!(l > 0 && k > 0 && l + k < 1)) continue;
    const nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
    const f = (nx * S[Q] + ny * S[Q + 1] + nz * S[Q + 2]) / (nx * nx + ny * ny + nz * nz);
    consider(f * nx, f * ny, f * nz, q, i, j, 3);
  }
  if (size === 4) {
    // Same-side tests: origin inside when it is on the inner side of all faces.
    let inside = true;
    for (let f = 0; f < 4 && inside; f++) {
      const o = [0, 1, 2, 3].filter((x) => x !== f).map((x) => x * 3), F = f * 3;
      const ux = S[o[1]] - S[o[0]], uy = S[o[1] + 1] - S[o[0] + 1], uz = S[o[1] + 2] - S[o[0] + 2];
      const vx = S[o[2]] - S[o[0]], vy = S[o[2] + 1] - S[o[0] + 1], vz = S[o[2] + 2] - S[o[0] + 2];
      const nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
      const h = nx * S[o[0]] + ny * S[o[0] + 1] + nz * S[o[0] + 2];
      const g = nx * S[F] + ny * S[F + 1] + nz * S[F + 2];
      if (!((g - h) * -h > 0)) inside = false;
    }
    if (inside) return false;
  }
  return true;
}

/**
 * Search a direction with n . v_i > target for all i.
 * `V` holds m vectors. Writes the best unit direction to `out` and returns its
 * smallest dot product, or -Infinity when the origin is in the hull.
 */
export function separatingDirection(V, m, target, out, hint) {
  let bestMargin = -Infinity;
  const tryDirection = (x, y, z) => {
    const len = Math.sqrt(x * x + y * y + z * z);
    if (!(len > 0)) return -1;
    let min = Infinity, arg = -1;
    for (let i = 0, o = 0; i < m; i++, o += 3) {
      const s = x * V[o] + y * V[o + 1] + z * V[o + 2];
      if (s < min) { min = s; arg = i; }
    }
    if (min / len > bestMargin) { bestMargin = min / len; out[0] = x / len; out[1] = y / len; out[2] = z / len; }
    return arg;
  };
  if (hint && tryDirection(hint[0], hint[1], hint[2]) >= 0 && bestMargin > target) return bestMargin;
  let mx = 0, my = 0, mz = 0;
  for (let i = 0, o = 0; i < m; i++, o += 3) { mx += V[o]; my += V[o + 1]; mz += V[o + 2]; }
  let arg = tryDirection(mx, my, mz);
  if (bestMargin > target) return bestMargin;
  if (arg < 0) arg = 0;
  let size = 0, last = Infinity;
  for (let iter = 0; iter < 40; iter++) {
    S[size * 3] = V[arg * 3]; S[size * 3 + 1] = V[arg * 3 + 1]; S[size * 3 + 2] = V[arg * 3 + 2];
    size++;
    if (!reduce(size)) return bestMargin > 0 ? bestMargin : -Infinity;
    if (!(best.norm < last * (1 - 1e-15)) || best.norm === 0) return bestMargin;
    // The hull comes at least this close to the origin, so the target is out of reach.
    if (target > 0 && best.norm <= target * target) return bestMargin;
    last = best.norm;
    for (let i = 0; i < best.size; i++) for (let k = 0; k < 3; k++) T[i * 3 + k] = S[best.idx[i] * 3 + k];
    S.set(T);
    size = best.size;
    arg = tryDirection(best.v[0], best.v[1], best.v[2]);
    if (bestMargin > target) return bestMargin;
  }
  return bestMargin;
}
