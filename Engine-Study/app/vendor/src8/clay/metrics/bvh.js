import { checkMesh, vertexFaces } from './mesh.js';

/**
 * Balanced bounding-volume tree over boxes. Primitives are ordered along a Morton curve and the sorted order is cut
 * into 2^k equal leaves, so the tree is implicit (children of i are 2i+1 and 2i+2) and builds in linear time.
 * Bounds stay Float64: rounding to Float32 would need outward rounding to remain conservative.
 */
export class BoxTree {
  /** boxes: Float64Array(6n) as minx,miny,minz,maxx,maxy,maxz. */
  constructor(boxes, n) {
    this.n = n;
    const order = mortonOrder(boxes, n);
    this.order = order;
    let L = 1;
    while (L * 4 < n) L *= 2;
    this.firstLeaf = L - 1;
    this.leafCount = L;
    const start = new Uint32Array(L + 1);
    for (let i = 0; i <= L; i++) start[i] = Math.floor((i * n) / L);
    this.start = start;
    const B = new Float64Array(6 * (2 * L - 1));
    this.bounds = B;
    for (let l = 0; l < L; l++) {
      let x0 = Infinity, y0 = Infinity, z0 = Infinity, x1 = -Infinity, y1 = -Infinity, z1 = -Infinity;
      for (let i = start[l]; i < start[l + 1]; i++) {
        const o = 6 * order[i];
        if (boxes[o] < x0) x0 = boxes[o];
        if (boxes[o + 1] < y0) y0 = boxes[o + 1];
        if (boxes[o + 2] < z0) z0 = boxes[o + 2];
        if (boxes[o + 3] > x1) x1 = boxes[o + 3];
        if (boxes[o + 4] > y1) y1 = boxes[o + 4];
        if (boxes[o + 5] > z1) z1 = boxes[o + 5];
      }
      const q = 6 * (L - 1 + l);
      B[q] = x0; B[q + 1] = y0; B[q + 2] = z0; B[q + 3] = x1; B[q + 4] = y1; B[q + 5] = z1;
    }
    for (let i = L - 2; i >= 0; i--) {
      const q = 6 * i, a = 6 * (2 * i + 1), b = a + 6;
      for (let k = 0; k < 3; k++) {
        B[q + k] = B[a + k] < B[b + k] ? B[a + k] : B[b + k];
        B[q + 3 + k] = B[a + 3 + k] > B[b + 3 + k] ? B[a + 3 + k] : B[b + 3 + k];
      }
    }
  }

  /** Calls visit(primitive) for every primitive whose leaf box contains the point (superset of true hits). */
  stab(x, y, z, visit) {
    if (!this.n) return;
    const B = this.bounds, stack = [0];
    while (stack.length) {
      const i = stack.pop(), o = 6 * i;
      if (x < B[o] || y < B[o + 1] || z < B[o + 2] || x > B[o + 3] || y > B[o + 4] || z > B[o + 5]) continue;
      if (i >= this.firstLeaf) {
        const l = i - this.firstLeaf;
        for (let k = this.start[l]; k < this.start[l + 1]; k++) visit(this.order[k]);
      } else stack.push(2 * i + 2, 2 * i + 1);
    }
  }
}

function spread10(x) {
  x = (x | (x << 16)) & 0x030000ff;
  x = (x | (x << 8)) & 0x0300f00f;
  x = (x | (x << 4)) & 0x030c30c3;
  return (x | (x << 2)) & 0x09249249;
}

function mortonOrder(boxes, n) {
  const lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity];
  for (let i = 0; i < n; i++) for (let k = 0; k < 3; k++) {
    const c = boxes[6 * i + k] + boxes[6 * i + 3 + k];
    if (c < lo[k]) lo[k] = c;
    if (c > hi[k]) hi[k] = c;
  }
  // One scale for all axes keeps cells cubic, which matters for flat sheets.
  const ext = Math.max(hi[0] - lo[0], hi[1] - lo[1], hi[2] - lo[2]);
  const s = ext > 0 && ext < Infinity ? 1023 / ext : 0;
  let codes = new Uint32Array(n), next = new Uint32Array(n), ord = new Uint32Array(n), nord = new Uint32Array(n);
  for (let i = 0; i < n; i++) {
    const o = 6 * i;
    codes[i] = (spread10((boxes[o] + boxes[o + 3] - lo[0]) * s) << 2) |
      (spread10((boxes[o + 1] + boxes[o + 4] - lo[1]) * s) << 1) | spread10((boxes[o + 2] + boxes[o + 5] - lo[2]) * s);
    ord[i] = i;
  }
  const count = new Uint32Array(1025);
  for (let shift = 0; shift < 30; shift += 10) {
    count.fill(0);
    for (let i = 0; i < n; i++) count[((codes[i] >>> shift) & 1023) + 1]++;
    for (let i = 0; i < 1024; i++) count[i + 1] += count[i];
    for (let i = 0; i < n; i++) {
      const j = count[(codes[i] >>> shift) & 1023]++;
      next[j] = codes[i]; nord[j] = ord[i];
    }
    [codes, next, ord, nord] = [next, codes, nord, ord];
  }
  return ord;
}

const boxDist2 = (B, o, x, y, z) => {
  const dx = x < B[o] ? B[o] - x : x > B[o + 3] ? x - B[o + 3] : 0;
  const dy = y < B[o + 1] ? B[o + 1] - y : y > B[o + 4] ? y - B[o + 4] : 0;
  const dz = z < B[o + 2] ? B[o + 2] - z : z > B[o + 5] ? z - B[o + 5] : 0;
  return dx * dx + dy * dy + dz * dz;
};

/** Which part of a triangle is closest: 0 interior, 1..3 edges ab,bc,ca, 4..6 vertices a,b,c. */
export const FEATURE = { FACE: 0, AB: 1, BC: 2, CA: 3, A: 4, B: 5, C: 6 };

/** Closest point on triangle v[o..o+8]; writes out[0..2] = point, out[3] = feature; returns squared distance. */
export function pointTriangle(px, py, pz, v, o, out) {
  const ax = v[o], ay = v[o + 1], az = v[o + 2];
  const abx = v[o + 3] - ax, aby = v[o + 4] - ay, abz = v[o + 5] - az;
  const acx = v[o + 6] - ax, acy = v[o + 7] - ay, acz = v[o + 8] - az;
  const apx = px - ax, apy = py - ay, apz = pz - az;
  const d1 = abx * apx + aby * apy + abz * apz, d2 = acx * apx + acy * apy + acz * apz;
  let s = 0, t = 0, f = 0;
  if (d1 <= 0 && d2 <= 0) f = 4;
  else {
    const ab2 = abx * abx + aby * aby + abz * abz, ac2 = acx * acx + acy * acy + acz * acz;
    const abac = abx * acx + aby * acy + abz * acz;
    const d3 = d1 - ab2, d4 = d2 - abac;
    if (d3 >= 0 && d4 <= d3) { s = 1; f = 5; } else {
      const vc = d1 * d4 - d3 * d2;
      if (vc <= 0 && d1 >= 0 && d3 <= 0) { s = d1 / (d1 - d3); f = 1; } else {
        const d5 = d1 - abac, d6 = d2 - ac2;
        if (d6 >= 0 && d5 <= d6) { t = 1; f = 6; } else {
          const vb = d5 * d2 - d1 * d6;
          if (vb <= 0 && d2 >= 0 && d6 <= 0) { t = d2 / (d2 - d6); f = 3; } else {
            const va = d3 * d6 - d5 * d4, sum = va + vb + vc;
            if (va <= 0 && d4 - d3 >= 0 && d5 - d6 >= 0) {
              t = (d4 - d3) / (d4 - d3 + (d5 - d6)); s = 1 - t; f = 2;
            } else if (!(sum > 1e-26 * ab2 * ac2)) {
              // Collinear corners: the barycentric division is meaningless, but the longest edge covers the triangle.
              const bc2 = ab2 + ac2 - 2 * abac;
              if (ab2 >= ac2 && ab2 >= bc2) { s = Math.min(1, Math.max(0, d1 / ab2)); f = 1; }
              else if (ac2 >= bc2) { t = Math.min(1, Math.max(0, d2 / ac2)); f = 3; }
              else { t = Math.min(1, Math.max(0, (d4 - d3) / bc2)); s = 1 - t; f = 2; }
            } else { s = vb / sum; t = vc / sum; }
          }
        }
      }
    }
  }
  // s weights ab and t weights ac on every branch above.
  const x = f === 5 ? v[o + 3] : f === 6 ? v[o + 6] : ax + abx * s + acx * t;
  const y = f === 5 ? v[o + 4] : f === 6 ? v[o + 7] : ay + aby * s + acy * t;
  const z = f === 5 ? v[o + 5] : f === 6 ? v[o + 8] : az + abz * s + acz * t;
  out[0] = x; out[1] = y; out[2] = z; out[3] = f;
  const dx = px - x, dy = py - y, dz = pz - z;
  return dx * dx + dy * dy + dz * dz;
}

/** BoxTree over (a subset of) a triangle mesh with allocation-free queries. Results are left in fields. */
export class TriangleTree {
  constructor(positions, indices, faces = null) {
    const n = faces ? faces.length : indices.length / 3;
    this.positions = positions; this.indices = indices; this.faces = faces; this.n = n;
    const boxes = new Float64Array(6 * n);
    for (let i = 0; i < n; i++) {
      const o = 3 * (faces ? faces[i] : i), q = 6 * i;
      const a = 3 * indices[o], b = 3 * indices[o + 1], c = 3 * indices[o + 2];
      for (let k = 0; k < 3; k++) {
        const p = positions[a + k], r = positions[b + k], s = positions[c + k];
        boxes[q + k] = p < r ? (p < s ? p : s) : r < s ? r : s;
        boxes[q + 3 + k] = p > r ? (p > s ? p : s) : r > s ? r : s;
      }
    }
    const tree = new BoxTree(boxes, n);
    this.tree = tree; this.bounds = tree.bounds; this.start = tree.start; this.firstLeaf = tree.firstLeaf;
    // Triangles copied in leaf order: queries then read memory sequentially instead of chasing indices.
    const v = new Float64Array(9 * n), tri = new Uint32Array(n);
    for (let i = 0; i < n; i++) {
      const f = faces ? faces[tree.order[i]] : tree.order[i];
      tri[i] = f;
      for (let c = 0; c < 3; c++) {
        const p = 3 * indices[3 * f + c], q = 9 * i + 3 * c;
        v[q] = positions[p]; v[q + 1] = positions[p + 1]; v[q + 2] = positions[p + 2];
      }
    }
    this.v = v; this.tri = tri;
    this.stack = new Int32Array(128); this.stackD = new Float64Array(128);
    this.tmp = new Float64Array(4);
    this.d2 = Infinity; this.slot = -1; this.x = 0; this.y = 0; this.z = 0; this.feature = 0;
    this.adj = null; this.border = false;
    this.hitCount = 0; this.hitT = new Float64Array(16); this.hitSlot = new Uint32Array(16); this.hitFront = new Uint8Array(16);
  }

  /** Nearest triangle strictly closer than sqrt(max2). Returns true and fills d2, slot, x, y, z, feature. */
  nearest(px, py, pz, max2 = Infinity) {
    this.d2 = max2; this.slot = -1;
    if (!this.n) return false;
    const B = this.bounds, st = this.stack, sd = this.stackD, first = this.firstLeaf, tmp = this.tmp;
    let sp = 0, node = 0, nd = boxDist2(B, 0, px, py, pz);
    for (;;) {
      if (nd < this.d2) {
        if (node >= first) {
          const l = node - first;
          for (let i = this.start[l]; i < this.start[l + 1]; i++) {
            const d = pointTriangle(px, py, pz, this.v, 9 * i, tmp);
            if (d < this.d2) { this.d2 = d; this.slot = i; this.x = tmp[0]; this.y = tmp[1]; this.z = tmp[2]; this.feature = tmp[3]; }
          }
        } else {
          let a = 2 * node + 1, b = a + 1;
          let da = boxDist2(B, 6 * a, px, py, pz), db = boxDist2(B, 6 * b, px, py, pz);
          if (db < da) { const t = a; a = b; b = t; const u = da; da = db; db = u; }
          if (db < this.d2) { st[sp] = b; sd[sp++] = db; }
          node = a; nd = da;
          continue;
        }
      }
      if (sp === 0) break;
      node = st[--sp]; nd = sd[sp];
    }
    return this.slot >= 0;
  }

  /**
   * Side of the last nearest() result: +1 in front, -1 behind, 0 on the surface. Uses the face normal in the
   * interior and the angle-weighted normal of the incident faces on edges and vertices, where a single face normal
   * can give the wrong side. Sets `border` when the closest point is on an open border; the side is then not
   * meaningful for an open sheet.
   */
  side(px, py, pz) {
    const o = 9 * this.slot, v = this.v, dx = px - this.x, dy = py - this.y, dz = pz - this.z;
    this.border = false;
    let nx = 0, ny = 0, nz = 0;
    if (this.feature === 0) {
      const ux = v[o + 3] - v[o], uy = v[o + 4] - v[o + 1], uz = v[o + 5] - v[o + 2];
      const wx = v[o + 6] - v[o], wy = v[o + 7] - v[o + 1], wz = v[o + 8] - v[o + 2];
      nx = uy * wz - uz * wy; ny = uz * wx - ux * wz; nz = ux * wy - uy * wx;
    } else {
      const adj = this.adj ??= vertexFaces(this.indices, this.positions.length / 3, this.faces);
      const I = this.indices, P = this.positions, f = this.tri[this.slot], isEdge = this.feature < 4;
      const c = isEdge ? this.feature - 1 : this.feature - 4;
      const a = I[3 * f + c], b = isEdge ? I[3 * f + (c + 1) % 3] : -1;
      let shared = 0;
      for (let i = adj.start[a]; i < adj.start[a + 1]; i++) {
        const g = 3 * adj.list[i], k = I[g] === a ? 0 : I[g + 1] === a ? 1 : 2;
        const p = I[g + (k + 1) % 3], q = I[g + (k + 2) % 3];
        if (isEdge && p !== b && q !== b) continue;
        shared++;
        const ux = P[3 * p] - P[3 * a], uy = P[3 * p + 1] - P[3 * a + 1], uz = P[3 * p + 2] - P[3 * a + 2];
        const wx = P[3 * q] - P[3 * a], wy = P[3 * q + 1] - P[3 * a + 1], wz = P[3 * q + 2] - P[3 * a + 2];
        const cx = uy * wz - uz * wy, cy = uz * wx - ux * wz, cz = ux * wy - uy * wx, cl = Math.hypot(cx, cy, cz);
        if (!(cl > 0)) continue;
        const w = (isEdge ? 1 : Math.atan2(cl, ux * wx + uy * wy + uz * wz)) / cl;
        nx += cx * w; ny += cy * w; nz += cz * w;
        if (!isEdge && !this.border) this.border = this.#open(adj, a, p) || this.#open(adj, a, q);
      }
      if (isEdge) this.border = shared < 2;
    }
    const s = nx * dx + ny * dy + nz * dz;
    return s > 0 ? 1 : s < 0 ? -1 : 0;
  }

  #open(adj, a, b) {
    let n = 0;
    for (let i = adj.start[a]; i < adj.start[a + 1]; i++) {
      const g = 3 * adj.list[i], I = this.indices;
      if (I[g] === b || I[g + 1] === b || I[g + 2] === b) n++;
    }
    return n < 2;
  }

  /**
   * All crossings with t >= 0 (t in units of |d|), sorted. Uses the Woop shear test: edge functions of a shared edge
   * are exact negatives, so a ray can hit both neighbours but never slip between them. Doubles from hitting exactly
   * on a shared edge or vertex are then merged by connectivity and facing, never by position, so touching sheets
   * keep separate hits. Fills hitT, hitSlot, hitFront; returns the count.
   */
  cast(ox, oy, oz, dx, dy, dz) {
    this.hitCount = 0;
    if (!this.n) return 0;
    const ax = Math.abs(dx), ay = Math.abs(dy), az = Math.abs(dz);
    const kz = ax > ay ? (ax > az ? 0 : 2) : ay > az ? 1 : 2;
    const D = [dx, dy, dz], O = [ox, oy, oz];
    let kx = (kz + 1) % 3, ky = (kx + 1) % 3;
    if (!(Math.abs(D[kz]) > 0)) return 0;
    if (D[kz] < 0) { const t = kx; kx = ky; ky = t; }
    const sx = D[kx] / D[kz], sy = D[ky] / D[kz], sz = 1 / D[kz], Ox = O[kx], Oy = O[ky], Oz = O[kz];
    const ix = 1 / dx, iy = 1 / dy, iz = 1 / dz;
    const B = this.bounds, st = this.stack, v = this.v, first = this.firstLeaf;
    let sp = 0;
    st[sp++] = 0;
    while (sp) {
      const node = st[--sp], o = 6 * node;
      let t0 = 0, t1 = Infinity;
      // A zero direction component must not make NaN when the origin lies on the slab plane.
      if (dx !== 0) { const a = (B[o] - ox) * ix, b = (B[o + 3] - ox) * ix; t0 = Math.max(t0, Math.min(a, b)); t1 = Math.min(t1, Math.max(a, b)); }
      else if (ox < B[o] || ox > B[o + 3]) continue;
      if (dy !== 0) { const a = (B[o + 1] - oy) * iy, b = (B[o + 4] - oy) * iy; t0 = Math.max(t0, Math.min(a, b)); t1 = Math.min(t1, Math.max(a, b)); }
      else if (oy < B[o + 1] || oy > B[o + 4]) continue;
      if (dz !== 0) { const a = (B[o + 2] - oz) * iz, b = (B[o + 5] - oz) * iz; t0 = Math.max(t0, Math.min(a, b)); t1 = Math.min(t1, Math.max(a, b)); }
      else if (oz < B[o + 2] || oz > B[o + 5]) continue;
      if (t0 > t1 * (1 + 1e-12) + 1e-300) continue;
      if (node < first) { st[sp++] = 2 * node + 2; st[sp++] = 2 * node + 1; continue; }
      const l = node - first;
      for (let i = this.start[l]; i < this.start[l + 1]; i++) {
        const q = 9 * i;
        const az_ = v[q + kz] - Oz, bz_ = v[q + 3 + kz] - Oz, cz_ = v[q + 6 + kz] - Oz;
        const ax_ = v[q + kx] - Ox - sx * az_, ay_ = v[q + ky] - Oy - sy * az_;
        const bx_ = v[q + 3 + kx] - Ox - sx * bz_, by_ = v[q + 3 + ky] - Oy - sy * bz_;
        const cx_ = v[q + 6 + kx] - Ox - sx * cz_, cy_ = v[q + 6 + ky] - Oy - sy * cz_;
        const U = cx_ * by_ - cy_ * bx_, V = ax_ * cy_ - ay_ * cx_, W = bx_ * ay_ - by_ * ax_;
        if ((U < 0 || V < 0 || W < 0) && (U > 0 || V > 0 || W > 0)) continue;
        const det = U + V + W;
        if (det === 0) continue;
        const t = (U * az_ + V * bz_ + W * cz_) * sz / det;
        if (!(t >= 0)) continue;
        this.#push(t, i, det > 0 ? 1 : 0);
      }
    }
    return this.#tidy();
  }

  #push(t, slot, front) {
    let n = this.hitCount++;
    if (n === this.hitT.length) {
      const grow = (a) => { const b = new a.constructor(2 * a.length); b.set(a); return b; };
      this.hitT = grow(this.hitT); this.hitSlot = grow(this.hitSlot); this.hitFront = grow(this.hitFront);
    }
    const T = this.hitT, S = this.hitSlot, F = this.hitFront, id = this.tri[slot];
    while (n > 0 && (T[n - 1] > t || (T[n - 1] === t && this.tri[S[n - 1]] > id))) { T[n] = T[n - 1]; S[n] = S[n - 1]; F[n] = F[n - 1]; n--; }
    T[n] = t; S[n] = slot; F[n] = front;
  }

  #tidy() {
    const T = this.hitT, S = this.hitSlot, F = this.hitFront, I = this.indices;
    let m = 0;
    for (let i = 0; i < this.hitCount; i++) {
      let dup = false;
      for (let j = m - 1; j >= 0 && T[i] - T[j] <= 1e-10 * (1 + T[i]); j--) {
        if (F[j] !== F[i]) continue;
        const a = 3 * this.tri[S[i]], b = 3 * this.tri[S[j]];
        for (let x = 0; x < 3 && !dup; x++) for (let y = 0; y < 3; y++) if (I[a + x] === I[b + y]) { dup = true; break; }
        if (dup) break;
      }
      if (!dup) { T[m] = T[i]; S[m] = S[i]; F[m] = F[i]; m++; }
    }
    return (this.hitCount = m);
  }
}

/**
 * Spatial index over a triangle mesh, optionally restricted by filter(face) -> boolean.
 * closest(p, maxDistance?) -> {distance, point, triangle, signed, border} | null (null: empty index or none in range).
 *   `signed` is positive on the front (CCW) side. When `border` is true the closest point lies on an open border and
 *   the sign must not be read as penetration.
 * raycast(origin, direction) -> [{t, triangle, front, point}] sorted by t, both facings, t >= 0 in units of |direction|.
 */
export function createTriangleIndex(mesh, { filter } = {}) {
  checkMesh(mesh, 'createTriangleIndex');
  const { positions, indices } = mesh, F = indices.length / 3;
  let faces = null;
  if (filter) {
    faces = [];
    for (let f = 0; f < F; f++) if (filter(f)) faces.push(f);
    faces = Uint32Array.from(faces);
  }
  const tree = new TriangleTree(positions, indices, faces);
  return {
    tree,
    size: tree.n,
    closest(p, maxDistance = Infinity) {
      // Slightly widened so that a point exactly at maxDistance is still found.
      if (!tree.nearest(p[0], p[1], p[2], maxDistance * maxDistance * (1 + 1e-12))) return null;
      const s = tree.side(p[0], p[1], p[2]), distance = Math.sqrt(tree.d2);
      return { distance, point: [tree.x, tree.y, tree.z], triangle: tree.tri[tree.slot], signed: s < 0 ? -distance : distance, border: tree.border };
    },
    raycast(o, d) {
      const n = tree.cast(o[0], o[1], o[2], d[0], d[1], d[2]), out = new Array(n);
      for (let i = 0; i < n; i++) {
        const t = tree.hitT[i];
        out[i] = { t, triangle: tree.tri[tree.hitSlot[i]], front: tree.hitFront[i] === 1, point: [o[0] + d[0] * t, o[1] + d[1] * t, o[2] + d[2] * t] };
      }
      return out;
    },
  };
}
