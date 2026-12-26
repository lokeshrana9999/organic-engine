// Bounding volumes for triangles in linear motion.
//
// Every volume keeps, for a few fixed directions, the projection interval at the
// start and at the end of the motion. If two volumes are apart along one direction,
// in the same order, at both ends, they are apart all the time: the gap along a
// fixed direction is a minimum of functions linear in time, so it is concave and
// not smaller than its smaller end value. This is much sharper than a swept box
// for fast motion, and it already is the separation certificate.

const LEAF = 3;

/** Coordinate axes plus the most common face directions of both frames (area weighted). */
export function commonDirections(positions0, positions1, indices, extra = 4) {
  const bins = new Map();
  for (const pos of positions0 === positions1 ? [positions0] : [positions0, positions1]) {
    for (let t = 0; t < indices.length; t += 3) {
      const a = indices[t] * 3, b = indices[t + 1] * 3, c = indices[t + 2] * 3;
      const ux = pos[b] - pos[a], uy = pos[b + 1] - pos[a + 1], uz = pos[b + 2] - pos[a + 2];
      const vx = pos[c] - pos[a], vy = pos[c + 1] - pos[a + 1], vz = pos[c + 2] - pos[a + 2];
      let x = uy * vz - uz * vy, y = uz * vx - ux * vz, z = ux * vy - uy * vx;
      const len = Math.hypot(x, y, z);
      if (!(len > 0)) continue;
      const m = Math.max(Math.abs(x), Math.abs(y), Math.abs(z));
      const lead = Math.abs(x) === m ? x : Math.abs(y) === m ? y : z;
      const s = lead < 0 ? -1 / len : 1 / len;
      x *= s; y *= s; z *= s;
      const key = `${Math.round(x * 64)},${Math.round(y * 64)},${Math.round(z * 64)}`;
      const bin = bins.get(key);
      if (bin) { bin.weight += len; if (len > bin.len) { bin.len = len; bin.n = [x, y, z]; } }
      else bins.set(key, { weight: len, len, n: [x, y, z] });
    }
  }
  const out = [[1, 0, 0], [0, 1, 0], [0, 0, 1]];
  // Ties are broken by the direction itself, so the choice does not depend on triangle order.
  const ranked = [...bins.values()].sort((p, q) => q.weight - p.weight || q.n[0] - p.n[0] || q.n[1] - p.n[1] || q.n[2] - p.n[2]);
  for (const { n } of ranked) {
    if (out.length >= 3 + extra) break;
    if (out.every((d) => Math.abs(d[0] * n[0] + d[1] * n[1] + d[2] * n[2]) < 0.995)) out.push(n);
  }
  return out;
}

export class MovingBvh {
  constructor(positions0, positions1, indices, directions) {
    const nt = indices.length / 3, K = directions.length;
    this.K = K; this.stride = 4 * K; this.nt = nt;
    const st = this.stride;
    const tb = this.triBounds = new Float64Array(nt * st); // [lo0, hi0, lo1, hi1] per direction
    const centre = new Float64Array(nt * 3);
    for (let t = 0; t < nt; t++) {
      for (let k = 0; k < K; k++) {
        const n = directions[k], o = t * st + 4 * k;
        tb[o] = tb[o + 2] = Infinity; tb[o + 1] = tb[o + 3] = -Infinity;
        for (let c = 0; c < 3; c++) {
          const v = indices[t * 3 + c] * 3;
          for (let f = 0; f < 2; f++) {
            const pos = f ? positions1 : positions0;
            const s = k < 3 ? pos[v + k] : n[0] * pos[v] + n[1] * pos[v + 1] + n[2] * pos[v + 2];
            if (s < tb[o + 2 * f]) tb[o + 2 * f] = s;
            if (s > tb[o + 2 * f + 1]) tb[o + 2 * f + 1] = s;
          }
        }
      }
      for (let k = 0; k < 3; k++) { const o = t * st + 4 * k; centre[t * 3 + k] = tb[o] + tb[o + 1] + tb[o + 2] + tb[o + 3]; }
    }
    this.order = Uint32Array.from({ length: nt }, (_, i) => i);
    this.first = []; this.last = []; this.left = []; this.right = [];
    const bounds = [];
    const build = (lo, hi) => {
      const id = this.first.length;
      this.first.push(lo); this.last.push(hi); this.left.push(-1); this.right.push(-1);
      const b = new Float64Array(st);
      for (let k = 0; k < 2 * K; k++) { b[2 * k] = Infinity; b[2 * k + 1] = -Infinity; }
      const min = [Infinity, Infinity, Infinity], max = [-Infinity, -Infinity, -Infinity];
      for (let i = lo; i < hi; i++) {
        const t = this.order[i], o = t * st;
        for (let k = 0; k < 2 * K; k++) {
          if (tb[o + 2 * k] < b[2 * k]) b[2 * k] = tb[o + 2 * k];
          if (tb[o + 2 * k + 1] > b[2 * k + 1]) b[2 * k + 1] = tb[o + 2 * k + 1];
        }
        for (let k = 0; k < 3; k++) { const c = centre[t * 3 + k]; if (c < min[k]) min[k] = c; if (c > max[k]) max[k] = c; }
      }
      bounds.push(b);
      if (hi - lo > LEAF) {
        let axis = 0;
        for (let k = 1; k < 3; k++) if (max[k] - min[k] > max[axis] - min[axis]) axis = k;
        this.order.subarray(lo, hi).sort((p, q) => centre[p * 3 + axis] - centre[q * 3 + axis] || p - q);
        const mid = (lo + hi) >> 1;
        this.left[id] = build(lo, mid);
        this.right[id] = build(mid, hi);
      }
      return id;
    };
    build(0, nt);
    this.nodeBounds = new Float64Array(bounds.length * st);
    bounds.forEach((b, i) => this.nodeBounds.set(b, i * st));
  }

  /** Calls visit(i, j), i < j, for every triangle pair not certified apart by more than `margin`. */
  forEachPair(margin, visit) {
    const { K, stride, nodeBounds, triBounds, order, first, last, left, right } = this;
    const apart = (A, a, B, b) => {
      for (let k = 0; k < K; k++, a += 4, b += 4) {
        if (A[a] - B[b + 1] > margin && A[a + 2] - B[b + 3] > margin) return true;
        if (B[b] - A[a + 1] > margin && B[b + 2] - A[a + 3] > margin) return true;
      }
      return false;
    };
    let tested = 0;
    const pair = (p, q) => {
      const i = order[p], j = order[q];
      tested++;
      if (!apart(triBounds, i * stride, triBounds, j * stride)) visit(Math.min(i, j), Math.max(i, j));
    };
    const stack = [0, 0];
    while (stack.length) {
      const m = stack.pop(), n = stack.pop();
      if (m === n) {
        if (left[n] < 0) { for (let p = first[n]; p < last[n]; p++) for (let q = p + 1; q < last[n]; q++) pair(p, q); }
        else stack.push(left[n], left[n], right[n], right[n], left[n], right[n]);
        continue;
      }
      if (apart(nodeBounds, m * stride, nodeBounds, n * stride)) continue;
      if (left[m] < 0 && left[n] < 0) {
        for (let p = first[m]; p < last[m]; p++) for (let q = first[n]; q < last[n]; q++) pair(p, q);
      } else if (left[n] < 0 || (left[m] >= 0 && last[m] - first[m] >= last[n] - first[n])) stack.push(left[m], n, right[m], n);
      else stack.push(m, left[n], m, right[n]);
    }
    return tested;
  }
}
