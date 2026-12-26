// Flat bounding volume hierarchy over triangles. Boxes are exact minima and
// maxima of Float64 coordinates, so a pair rejected here is certainly further
// apart than the query margin along some axis.

const LEAF = 4;

/** Exact axis-aligned boxes, 6 numbers per triangle: min xyz, max xyz. */
export function triangleBoxes(positions, indices) {
  const nt = indices.length / 3;
  const boxes = new Float64Array(nt * 6);
  for (let t = 0; t < nt; t++) {
    const a = indices[3 * t] * 3, b = indices[3 * t + 1] * 3, c = indices[3 * t + 2] * 3;
    for (let k = 0; k < 3; k++) {
      const x = positions[a + k], y = positions[b + k], z = positions[c + k];
      boxes[6 * t + k] = Math.min(x, y, z);
      boxes[6 * t + 3 + k] = Math.max(x, y, z);
    }
  }
  return boxes;
}

export function buildBvh(boxes) {
  const nt = boxes.length / 6;
  const order = new Int32Array(nt);
  const centre = new Float64Array(nt * 3);
  for (let t = 0; t < nt; t++) {
    order[t] = t;
    for (let k = 0; k < 3; k++) centre[3 * t + k] = 0.5 * boxes[6 * t + k] + 0.5 * boxes[6 * t + 3 + k];
  }
  const maxNodes = Math.max(1, 2 * nt);
  const bounds = new Float64Array(maxNodes * 6);
  const left = new Int32Array(maxNodes).fill(-1); // right child is left + 1
  const first = new Int32Array(maxNodes);
  const count = new Int32Array(maxNodes);
  let nodes = 1;
  const stack = [[0, 0, nt]];
  while (stack.length) {
    const [node, lo, hi] = stack.pop();
    first[node] = lo;
    count[node] = hi - lo;
    const o = node * 6;
    for (let k = 0; k < 3; k++) {
      let mn = Infinity, mx = -Infinity;
      for (let i = lo; i < hi; i++) {
        const t = order[i] * 6;
        if (boxes[t + k] < mn) mn = boxes[t + k];
        if (boxes[t + 3 + k] > mx) mx = boxes[t + 3 + k];
      }
      bounds[o + k] = mn;
      bounds[o + 3 + k] = mx;
    }
    if (hi - lo <= LEAF) continue;
    // Split at the middle of the centroid range; fall back to halving the list.
    let axis = 0, best = -1, mid = 0;
    for (let k = 0; k < 3; k++) {
      let mn = Infinity, mx = -Infinity;
      for (let i = lo; i < hi; i++) { const c = centre[3 * order[i] + k]; if (c < mn) mn = c; if (c > mx) mx = c; }
      if (mx - mn > best) { best = mx - mn; axis = k; mid = 0.5 * mn + 0.5 * mx; }
    }
    let i = lo, j = hi - 1;
    while (i <= j) {
      if (centre[3 * order[i] + axis] < mid) i++;
      else { const x = order[i]; order[i] = order[j]; order[j] = x; j--; }
    }
    // A lopsided split would make the tree deep, so guard its balance.
    const least = Math.max(1, (hi - lo) >> 4);
    if (i - lo < least || hi - i < least) {
      order.subarray(lo, hi).sort((p, q) => centre[3 * p + axis] - centre[3 * q + axis] || p - q);
      i = (lo + hi) >> 1;
    }
    left[node] = nodes;
    nodes += 2;
    stack.push([left[node], lo, i], [left[node] + 1, i, hi]);
  }
  return { nt, boxes, order, bounds, left, first, count };
}

/** All pairs i < j whose boxes come within `margin` on every axis. Returns { pairs: Int32Array, count }. */
export function selfPairs(bvh, margin) {
  const { boxes, order, bounds, left, first, count } = bvh;
  let out = new Int32Array(1 << 16), n = 0;
  const near = (B, a, C, b) =>
    B[a] <= C[b + 3] + margin && C[b] <= B[a + 3] + margin &&
    B[a + 1] <= C[b + 4] + margin && C[b + 1] <= B[a + 4] + margin &&
    B[a + 2] <= C[b + 5] + margin && C[b + 2] <= B[a + 5] + margin;
  const emit = (p, q) => {
    if (!near(boxes, p * 6, boxes, q * 6)) return;
    if (n + 2 > out.length) { const bigger = new Int32Array(out.length * 2); bigger.set(out); out = bigger; }
    if (p < q) { out[n++] = p; out[n++] = q; } else { out[n++] = q; out[n++] = p; }
  };
  const stack = [0, 0];
  while (stack.length) {
    const b = stack.pop(), a = stack.pop();
    if (a === b) {
      if (left[a] < 0) {
        for (let i = first[a], e = first[a] + count[a]; i < e; i++) for (let j = i + 1; j < e; j++) emit(order[i], order[j]);
      } else {
        const l = left[a];
        stack.push(l, l, l + 1, l + 1, l, l + 1);
      }
      continue;
    }
    if (!near(bounds, a * 6, bounds, b * 6)) continue;
    const la = left[a], lb = left[b];
    if (la < 0 && lb < 0) {
      for (let i = first[a], e = first[a] + count[a]; i < e; i++) {
        for (let j = first[b], f = first[b] + count[b]; j < f; j++) emit(order[i], order[j]);
      }
    } else if (lb < 0 || (la >= 0 && count[a] >= count[b])) stack.push(la, b, la + 1, b);
    else stack.push(a, lb, a, lb + 1);
  }
  return { pairs: out, count: n / 2 };
}

/** Calls visit(t) for every triangle whose box comes within `margin` of the box lo..hi. */
export function forEachNear(bvh, lo, hi, margin, visit) {
  const { boxes, order, bounds, left, first, count } = bvh, stack = [0];
  const apart = (b, o) => b[o] > hi[0] + margin || b[o + 1] > hi[1] + margin || b[o + 2] > hi[2] + margin || b[o + 3] < lo[0] - margin || b[o + 4] < lo[1] - margin || b[o + 5] < lo[2] - margin;
  while (stack.length) {
    const node = stack.pop();
    if (apart(bounds, 6 * node)) continue;
    if (left[node] > 0) { stack.push(left[node], left[node] + 1); continue; }
    for (let q = first[node]; q < first[node] + count[node]; q++) if (!apart(boxes, 6 * order[q])) visit(order[q]);
  }
}

/**
 * First triangle hit by origin + t * dir with t > tMin, restricted to triangles
 * with group[tri] & mask. Floating point: used for clearances and for locating
 * passed-through surfaces, never to certify contact.
 */
export function castRay(bvh, mesh, o, d, tMin, tMax, group, mask, hit) {
  const { order, bounds, left, first, count } = bvh;
  const { P, idx } = mesh;
  let best = tMax, tri = -1;
  const ix = 1 / d[0], iy = 1 / d[1], iz = 1 / d[2];
  const stack = [0];
  while (stack.length) {
    const node = stack.pop(), b = node * 6;
    let lo = tMin, hi = best;
    for (let k = 0; k < 3; k++) {
      const inv = k === 0 ? ix : k === 1 ? iy : iz;
      if (d[k] === 0) { if (o[k] < bounds[b + k] || o[k] > bounds[b + 3 + k]) { lo = 1; hi = 0; break; } continue; }
      let t0 = (bounds[b + k] - o[k]) * inv, t1 = (bounds[b + 3 + k] - o[k]) * inv;
      if (t0 > t1) { const x = t0; t0 = t1; t1 = x; }
      const pad = 1e-12 * (Math.abs(t0) + Math.abs(t1));
      if (t0 - pad > lo) lo = t0 - pad;
      if (t1 + pad < hi) hi = t1 + pad;
    }
    if (lo > hi) continue;
    if (left[node] >= 0) { stack.push(left[node], left[node] + 1); continue; }
    for (let i = first[node], e = i + count[node]; i < e; i++) {
      const t = order[i];
      if (!(group[t] & mask)) continue;
      const A = P[idx[3 * t]], B = P[idx[3 * t + 1]], C = P[idx[3 * t + 2]];
      const e1x = B[0] - A[0], e1y = B[1] - A[1], e1z = B[2] - A[2];
      const e2x = C[0] - A[0], e2y = C[1] - A[1], e2z = C[2] - A[2];
      const px = d[1] * e2z - d[2] * e2y, py = d[2] * e2x - d[0] * e2z, pz = d[0] * e2y - d[1] * e2x;
      const det = e1x * px + e1y * py + e1z * pz;
      if (det === 0) continue;
      const tx = o[0] - A[0], ty = o[1] - A[1], tz = o[2] - A[2];
      const u = (tx * px + ty * py + tz * pz) / det;
      if (!(u >= -1e-12 && u <= 1 + 1e-12)) continue;
      const qx = ty * e1z - tz * e1y, qy = tz * e1x - tx * e1z, qz = tx * e1y - ty * e1x;
      const v = (d[0] * qx + d[1] * qy + d[2] * qz) / det;
      if (!(v >= -1e-12 && u + v <= 1 + 1e-12)) continue;
      const w = (e2x * qx + e2y * qy + e2z * qz) / det;
      if (w > tMin && w < best) { best = w; tri = t; }
    }
  }
  hit.tri = tri;
  hit.distance = tri < 0 ? null : best;
  return tri >= 0;
}
