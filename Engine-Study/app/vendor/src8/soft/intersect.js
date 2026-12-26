// Self-intersection search on a triangle mesh with a uniform grid.
//
// Orientation signs use one rule for zero (counted as positive), so an edge that passes exactly
// through a vertex or another edge is still seen by one of the neighbouring pairs. Flat regions
// give signs made of rounding noise; those pairs are settled by a two-dimensional overlap test.

const FLAT = 1e-9; // mm, distance below which two triangles count as lying in one plane

/**
 * Returns {count, pairs, complete}; pairs are [triangleA, triangleB], at most `limit` of them.
 * With `limit` reached the search stops and `complete` is false.
 */
export function selfIntersections(positions, indices, { limit = 16 } = {}) {
  const m = indices.length / 3;
  const lo = new Float64Array(3 * m), hi = new Float64Array(3 * m), plane = new Float64Array(4 * m);
  const min = [Infinity, Infinity, Infinity], max = [-Infinity, -Infinity, -Infinity];
  let sizeSum = 0;
  for (let t = 0; t < m; t++) {
    const a = 3 * indices[3 * t], b = 3 * indices[3 * t + 1], c = 3 * indices[3 * t + 2];
    for (let k = 0; k < 3; k++) {
      const l = Math.min(positions[a + k], positions[b + k], positions[c + k]), h = Math.max(positions[a + k], positions[b + k], positions[c + k]);
      lo[3 * t + k] = l; hi[3 * t + k] = h;
      if (l < min[k]) min[k] = l;
      if (h > max[k]) max[k] = h;
      sizeSum += h - l;
    }
    unitPlane(positions, a, b, c, plane, 4 * t);
  }
  const cell = Math.max((1.5 * sizeSum) / (3 * m), Math.cbrt((max[0] - min[0]) * (max[1] - min[1]) * (max[2] - min[2]) / 4e6), 1e-6);
  const dims = [0, 1, 2].map((k) => Math.floor((max[k] - min[k]) / cell) + 1);
  const cellOf = (value, k) => Math.floor((value - min[k]) / cell);

  // Compressed cell lists: count, prefix sum, fill.
  const start = new Int32Array(dims[0] * dims[1] * dims[2] + 1);
  const forCells = (t, visit) => {
    const i1 = cellOf(hi[3 * t], 0), j1 = cellOf(hi[3 * t + 1], 1), k1 = cellOf(hi[3 * t + 2], 2);
    for (let i = cellOf(lo[3 * t], 0); i <= i1; i++) for (let j = cellOf(lo[3 * t + 1], 1); j <= j1; j++) {
      for (let k = cellOf(lo[3 * t + 2], 2); k <= k1; k++) visit((i * dims[1] + j) * dims[2] + k);
    }
  };
  for (let t = 0; t < m; t++) forCells(t, (c) => { start[c + 1]++; });
  for (let c = 0; c < start.length - 1; c++) start[c + 1] += start[c];
  const fill = start.slice(), members = new Int32Array(start[start.length - 1]);
  for (let t = 0; t < m; t++) forCells(t, (c) => { members[fill[c]++] = t; });

  const pairs = [];
  const seen = new Int32Array(m).fill(-1);
  for (let t = 0; t < m; t++) {
    let stop = false;
    forCells(t, (c) => {
      if (stop) return;
      for (let q = start[c]; q < start[c + 1]; q++) {
        const u = members[q];
        if (u <= t || seen[u] === t) continue;
        seen[u] = t;
        if (lo[3 * u] > hi[3 * t] || hi[3 * u] < lo[3 * t] || lo[3 * u + 1] > hi[3 * t + 1] || hi[3 * u + 1] < lo[3 * t + 1]
          || lo[3 * u + 2] > hi[3 * t + 2] || hi[3 * u + 2] < lo[3 * t + 2]) continue;
        if (!trianglesCross(positions, indices, plane, t, u)) continue;
        pairs.push([t, u]);
        if (pairs.length >= limit) { stop = true; return; }
      }
    });
    if (stop) return { count: pairs.length, pairs, complete: false };
  }
  return { count: pairs.length, pairs, complete: true };
}

function unitPlane(p, a, b, c, out, at) {
  const ux = p[b] - p[a], uy = p[b + 1] - p[a + 1], uz = p[b + 2] - p[a + 2];
  const vx = p[c] - p[a], vy = p[c + 1] - p[a + 1], vz = p[c + 2] - p[a + 2];
  const nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
  const s = 1 / (Math.sqrt(nx * nx + ny * ny + nz * nz) || 1);
  out[at] = nx * s; out[at + 1] = ny * s; out[at + 2] = nz * s;
  out[at + 3] = -(nx * p[a] + ny * p[a + 1] + nz * p[a + 2]) * s;
}

const distances = new Float64Array(6);

function trianglesCross(p, indices, plane, t, u) {
  const T = 3 * t, U = 3 * u;
  let shared = 0;
  for (let i = 0; i < 3; i++) for (let j = 0; j < 3; j++) if (indices[T + i] === indices[U + j]) shared++;
  if (shared === 3) return true;

  // Corners of each triangle against the plane of the other. Shared corners lie on both planes.
  let farU = 0, upU = 0, downU = 0, farT = 0, upT = 0, downT = 0;
  for (let i = 0; i < 3; i++) {
    const du = isIn(indices, U + i, T) ? 0 : distance(plane, 4 * t, p, 3 * indices[U + i]);
    const dt = isIn(indices, T + i, U) ? 0 : distance(plane, 4 * u, p, 3 * indices[T + i]);
    distances[i] = du; distances[3 + i] = dt;
    farU = Math.max(farU, Math.abs(du)); farT = Math.max(farT, Math.abs(dt));
    if (du > 0) upU++; else if (du < 0) downU++;
    if (dt > 0) upT++; else if (dt < 0) downT++;
  }
  if (farU < FLAT && farT < FLAT) return flatOverlap(p, indices, plane, T, U, 4 * t);
  if (upU === 3 || downU === 3 || upT === 3 || downT === 3) return false;
  if (shared === 2) return false; // two planes meet in the shared edge only
  return edgesPierce(p, indices, U, T, 0) || edgesPierce(p, indices, T, U, 3);
}

function isIn(indices, corner, triangle) {
  const v = indices[corner];
  return v === indices[triangle] || v === indices[triangle + 1] || v === indices[triangle + 2];
}

function distance(plane, at, p, v) {
  return plane[at] * p[v] + plane[at + 1] * p[v + 1] + plane[at + 2] * p[v + 2] + plane[at + 3];
}

/** Does any edge of triangle A (not touching a shared corner) pass through triangle B? */
function edgesPierce(p, indices, A, B, offset) {
  for (let e = 0; e < 3; e++) {
    const f = (e + 1) % 3;
    if (isIn(indices, A + e, B) || isIn(indices, A + f, B)) continue;
    const de = distances[offset + e], df = distances[offset + f];
    if ((de >= 0) === (df >= 0)) continue;
    const s = de / (de - df);
    const a = 3 * indices[A + e], b = 3 * indices[A + f];
    if (contains(p, 3 * indices[B], 3 * indices[B + 1], 3 * indices[B + 2],
      p[a] + s * (p[b] - p[a]), p[a + 1] + s * (p[b + 1] - p[a + 1]), p[a + 2] + s * (p[b + 2] - p[a + 2]))) return true;
  }
  return false;
}

/** Point-in-triangle for a point on its plane; the border belongs to the triangle. */
function contains(p, a, b, c, x, y, z) {
  const ux = p[b] - p[a], uy = p[b + 1] - p[a + 1], uz = p[b + 2] - p[a + 2];
  const vx = p[c] - p[a], vy = p[c + 1] - p[a + 1], vz = p[c + 2] - p[a + 2];
  const wx = x - p[a], wy = y - p[a + 1], wz = z - p[a + 2];
  const uu = ux * ux + uy * uy + uz * uz, uv = ux * vx + uy * vy + uz * vz, vv = vx * vx + vy * vy + vz * vz;
  const wu = wx * ux + wy * uy + wz * uz, wv = wx * vx + wy * vy + wz * vz;
  const det = uu * vv - uv * uv;
  const s = (vv * wu - uv * wv) / det, t = (uu * wv - uv * wu) / det;
  return s >= -1e-12 && t >= -1e-12 && s + t <= 1 + 1e-12;
}

/** Overlap of two triangles in one plane by separating edges. Touching along a border is not overlap. */
function flatOverlap(p, indices, plane, T, U, at) {
  const ax = Math.abs(plane[at]), ay = Math.abs(plane[at + 1]), az = Math.abs(plane[at + 2]);
  const drop = ax > ay && ax > az ? 0 : ay > az ? 1 : 2;
  const i = (drop + 1) % 3, j = (drop + 2) % 3;
  for (const [A, B] of [[T, U], [U, T]]) {
    for (let e = 0; e < 3; e++) {
      const a = 3 * indices[A + e], b = 3 * indices[A + ((e + 1) % 3)], c = 3 * indices[A + ((e + 2) % 3)];
      const nx = p[b + j] - p[a + j], ny = p[a + i] - p[b + i];
      const side = (v) => nx * (p[v + i] - p[a + i]) + ny * (p[v + j] - p[a + j]);
      const own = Math.sign(side(c)), slack = 1e-9 * Math.hypot(nx, ny);
      if ([0, 1, 2].every((k) => own * side(3 * indices[B + k]) <= slack)) return false;
    }
  }
  return true;
}
