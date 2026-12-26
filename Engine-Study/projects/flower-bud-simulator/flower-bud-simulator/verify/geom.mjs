// Geometry kernel of the verifier. Written separately from src/; imports nothing.
// Triangles are read from (P: xyz array, I: index array) by triangle number.

const EPS_DEN = 1e-300;

/** Closest points of segments p1q1 and p2q2. Writes s,t into out and returns squared distance. */
function segSeg2(p1x, p1y, p1z, q1x, q1y, q1z, p2x, p2y, p2z, q2x, q2y, q2z, out) {
  const d1x = q1x - p1x, d1y = q1y - p1y, d1z = q1z - p1z;
  const d2x = q2x - p2x, d2y = q2y - p2y, d2z = q2z - p2z;
  const rx = p1x - p2x, ry = p1y - p2y, rz = p1z - p2z;
  const a = d1x * d1x + d1y * d1y + d1z * d1z, e = d2x * d2x + d2y * d2y + d2z * d2z;
  const f = d2x * rx + d2y * ry + d2z * rz;
  let s, t;
  if (a <= EPS_DEN && e <= EPS_DEN) { s = 0; t = 0; } else if (a <= EPS_DEN) { s = 0; t = clamp01(f / e); } else {
    const c = d1x * rx + d1y * ry + d1z * rz;
    if (e <= EPS_DEN) { t = 0; s = clamp01(-c / a); } else {
      const b = d1x * d2x + d1y * d2y + d1z * d2z, den = a * e - b * b;
      s = den > 1e-14 * a * e ? clamp01((b * f - c * e) / den) : 0;
      t = (b * s + f) / e;
      if (t < 0) { t = 0; s = clamp01(-c / a); } else if (t > 1) { t = 1; s = clamp01((b - c) / a); }
    }
  }
  out.s = s; out.t = t;
  const x = rx + d1x * s - d2x * t, y = ry + d1y * s - d2y * t, z = rz + d1z * s - d2z * t;
  return x * x + y * y + z * z;
}
const clamp01 = (x) => (x < 0 ? 0 : x > 1 ? 1 : x);

const cp = [0, 0, 0];
/** Squared distance from point to triangle; the closest point is left in `cp`. */
function pointTri2(px, py, pz, ax, ay, az, bx, by, bz, cx, cy, cz) {
  const abx = bx - ax, aby = by - ay, abz = bz - az, acx = cx - ax, acy = cy - ay, acz = cz - az;
  const apx = px - ax, apy = py - ay, apz = pz - az;
  const d1 = abx * apx + aby * apy + abz * apz, d2 = acx * apx + acy * apy + acz * apz;
  let v = 0, w = 0;
  if (!(d1 <= 0 && d2 <= 0)) {
    const bpx = px - bx, bpy = py - by, bpz = pz - bz;
    const d3 = abx * bpx + aby * bpy + abz * bpz, d4 = acx * bpx + acy * bpy + acz * bpz;
    if (d3 >= 0 && d4 <= d3) v = 1; else {
      const vc = d1 * d4 - d3 * d2;
      if (vc <= 0 && d1 >= 0 && d3 <= 0) v = d1 / (d1 - d3 || 1); else {
        const cpx = px - cx, cpy = py - cy, cpz = pz - cz;
        const d5 = abx * cpx + aby * cpy + abz * cpz, d6 = acx * cpx + acy * cpy + acz * cpz;
        if (d6 >= 0 && d5 <= d6) w = 1; else {
          const vb = d5 * d2 - d1 * d6;
          if (vb <= 0 && d2 >= 0 && d6 <= 0) w = d2 / (d2 - d6 || 1); else {
            const va = d3 * d6 - d5 * d4;
            if (va <= 0 && d4 - d3 >= 0 && d5 - d6 >= 0) { w = (d4 - d3) / (d4 - d3 + (d5 - d6) || 1); v = 1 - w; } else {
              const den = va + vb + vc || 1; v = vb / den; w = vc / den;
            }
          }
        }
      }
    }
  }
  const x = ax + abx * v + acx * w, y = ay + aby * v + acy * w, z = az + abz * v + acz * w;
  cp[0] = x; cp[1] = y; cp[2] = z;
  const dx = px - x, dy = py - y, dz = pz - z;
  return dx * dx + dy * dy + dz * dz;
}

export function pointTriangleDistance(P, I, tri, x, y, z) {
  const a = 3 * I[3 * tri], b = 3 * I[3 * tri + 1], c = 3 * I[3 * tri + 2];
  const d2 = pointTri2(x, y, z, P[a], P[a + 1], P[a + 2], P[b], P[b + 1], P[b + 2], P[c], P[c + 1], P[c + 2]);
  return { d2, point: [cp[0], cp[1], cp[2]] };
}

const T1 = new Float64Array(9), T2 = new Float64Array(9), st = { s: 0, t: 0 };
function fetch(P, I, t, T) {
  for (let k = 0; k < 3; k++) { const v = 3 * I[3 * t + k]; T[3 * k] = P[v]; T[3 * k + 1] = P[v + 1]; T[3 * k + 2] = P[v + 2]; }
}

/** Lower bound on the squared distance: all of T lies at least this far to one side of S's plane. */
function slabGap2(S, T) {
  const ax = S[3] - S[0], ay = S[4] - S[1], az = S[5] - S[2], bx = S[6] - S[0], by = S[7] - S[1], bz = S[8] - S[2];
  const x = ay * bz - az * by, y = az * bx - ax * bz, z = ax * by - ay * bx, n2 = x * x + y * y + z * z;
  if (!(n2 > 0)) return 0;
  const a = x * (T[0] - S[0]) + y * (T[1] - S[1]) + z * (T[2] - S[2]), b = x * (T[3] - S[0]) + y * (T[4] - S[1]) + z * (T[5] - S[2]), c = x * (T[6] - S[0]) + y * (T[7] - S[1]) + z * (T[8] - S[2]);
  const m = a > 0 && b > 0 && c > 0 ? Math.min(a, b, c) : a < 0 && b < 0 && c < 0 ? Math.max(a, b, c) : 0;
  return (m * m / n2) * (1 - 1e-12);
}

/** Squared distance between two triangles that do not cross. Writes witnesses to wa, wb when it improves on `best2`. */
export function triTriDistance2(PA, IA, ta, PB, IB, tb, best2, wa, wb) {
  fetch(PA, IA, ta, T1); fetch(PB, IB, tb, T2);
  if (slabGap2(T1, T2) >= best2 || slabGap2(T2, T1) >= best2) return best2;
  let best = best2;
  for (let i = 0; i < 3; i++) {
    const p = 3 * i, q = 3 * ((i + 1) % 3);
    for (let j = 0; j < 3; j++) {
      const r = 3 * j, s = 3 * ((j + 1) % 3);
      const d = segSeg2(T1[p], T1[p + 1], T1[p + 2], T1[q], T1[q + 1], T1[q + 2], T2[r], T2[r + 1], T2[r + 2], T2[s], T2[s + 1], T2[s + 2], st);
      if (d < best) {
        best = d;
        for (let k = 0; k < 3; k++) { wa[k] = T1[p + k] + st.s * (T1[q + k] - T1[p + k]); wb[k] = T2[r + k] + st.t * (T2[s + k] - T2[r + k]); }
      }
    }
  }
  for (let i = 0; i < 9; i += 3) {
    let d = pointTri2(T1[i], T1[i + 1], T1[i + 2], T2[0], T2[1], T2[2], T2[3], T2[4], T2[5], T2[6], T2[7], T2[8]);
    if (d < best) { best = d; for (let k = 0; k < 3; k++) { wa[k] = T1[i + k]; wb[k] = cp[k]; } }
    d = pointTri2(T2[i], T2[i + 1], T2[i + 2], T1[0], T1[1], T1[2], T1[3], T1[4], T1[5], T1[6], T1[7], T1[8]);
    if (d < best) { best = d; for (let k = 0; k < 3; k++) { wb[k] = T2[i + k]; wa[k] = cp[k]; } }
  }
  return best;
}

function normalOf(T, n) {
  const ax = T[3] - T[0], ay = T[4] - T[1], az = T[5] - T[2], bx = T[6] - T[0], by = T[7] - T[1], bz = T[8] - T[2];
  const x = ay * bz - az * by, y = az * bx - ax * bz, z = ax * by - ay * bx, l = Math.hypot(x, y, z);
  if (!(l > 0)) return 0;
  n[0] = x / l; n[1] = y / l; n[2] = z / l;
  return l;
}
const nA = [0, 0, 0], nB = [0, 0, 0], sA = [0, 0, 0], sB = [0, 0, 0];

/** Interval in which triangle T (signed distances s to the other plane) meets the common line direction D. */
function interval(T, s, Dx, Dy, Dz) {
  let lo = Infinity, hi = -Infinity;
  for (let i = 0; i < 3; i++) {
    const j = (i + 1) % 3, a = s[i], b = s[j];
    if ((a > 0) === (b > 0)) continue;
    const t = a / (a - b), p = 3 * i, q = 3 * j;
    const v = Dx * (T[p] + t * (T[q] - T[p])) + Dy * (T[p + 1] + t * (T[q + 1] - T[p + 1])) + Dz * (T[p + 2] + t * (T[q + 2] - T[p + 2]));
    if (v < lo) lo = v; if (v > hi) hi = v;
  }
  return [lo, hi];
}

/**
 * Strict transversal crossing. Both triangles must reach more than `tol` to both sides of the
 * other's plane and share a segment longer than `tol`. Anything less is contact, never a crossing.
 * Returns null or {length, point, normalAngle}.
 */
export function triTriCross(PA, IA, ta, PB, IB, tb, tol) {
  fetch(PA, IA, ta, T1); fetch(PB, IB, tb, T2);
  if (!normalOf(T1, nA) || !normalOf(T2, nB)) return null;
  let mn = Infinity, mx = -Infinity;
  for (let i = 0; i < 3; i++) {
    sB[i] = nA[0] * (T2[3 * i] - T1[0]) + nA[1] * (T2[3 * i + 1] - T1[1]) + nA[2] * (T2[3 * i + 2] - T1[2]);
    if (sB[i] < mn) mn = sB[i]; if (sB[i] > mx) mx = sB[i];
  }
  if (!(mn < -tol && mx > tol)) return null;
  mn = Infinity; mx = -Infinity;
  for (let i = 0; i < 3; i++) {
    sA[i] = nB[0] * (T1[3 * i] - T2[0]) + nB[1] * (T1[3 * i + 1] - T2[1]) + nB[2] * (T1[3 * i + 2] - T2[2]);
    if (sA[i] < mn) mn = sA[i]; if (sA[i] > mx) mx = sA[i];
  }
  if (!(mn < -tol && mx > tol)) return null;
  let Dx = nA[1] * nB[2] - nA[2] * nB[1], Dy = nA[2] * nB[0] - nA[0] * nB[2], Dz = nA[0] * nB[1] - nA[1] * nB[0];
  const l = Math.hypot(Dx, Dy, Dz);
  if (l < 1e-10) return null;
  Dx /= l; Dy /= l; Dz /= l;
  const a = interval(T1, sA, Dx, Dy, Dz), b = interval(T2, sB, Dx, Dy, Dz);
  const lo = Math.max(a[0], b[0]), hi = Math.min(a[1], b[1]);
  if (!(hi - lo > tol)) return null;
  // Recover a point on the common line: solve nA.x=dA, nB.x=dB, D.x=mid.
  const m = (lo + hi) / 2, dA = nA[0] * T1[0] + nA[1] * T1[1] + nA[2] * T1[2], dB = nB[0] * T2[0] + nB[1] * T2[1] + nB[2] * T2[2];
  const c = nA[0] * nB[0] + nA[1] * nB[1] + nA[2] * nB[2], q = 1 - c * c;
  const u = (dA - c * dB) / q, v = (dB - c * dA) / q;
  return { length: hi - lo, point: [u * nA[0] + v * nB[0] + m * Dx, u * nA[1] + v * nB[1] + m * Dy, u * nA[2] + v * nB[2] + m * Dz] };
}

/** Does segment pq pierce the open interior of triangle t? Used for triangles that share one vertex. */
export function segmentPierces(P, p, q, a, b, c, tol) {
  const g = (i, k) => P[3 * i + k];
  const ux = g(b, 0) - g(a, 0), uy = g(b, 1) - g(a, 1), uz = g(b, 2) - g(a, 2), vx = g(c, 0) - g(a, 0), vy = g(c, 1) - g(a, 1), vz = g(c, 2) - g(a, 2);
  const nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx, l = Math.hypot(nx, ny, nz);
  if (!(l > 0)) return false;
  const dp = (nx * (g(p, 0) - g(a, 0)) + ny * (g(p, 1) - g(a, 1)) + nz * (g(p, 2) - g(a, 2))) / l;
  const dq = (nx * (g(q, 0) - g(a, 0)) + ny * (g(q, 1) - g(a, 1)) + nz * (g(q, 2) - g(a, 2))) / l;
  if (!((dp > tol && dq < -tol) || (dp < -tol && dq > tol))) return false;
  const t = dp / (dp - dq), x = [0, 1, 2].map((k) => g(p, k) + t * (g(q, k) - g(p, k)) - g(a, k));
  const w = (nx * (uy * x[2] - uz * x[1]) + ny * (uz * x[0] - ux * x[2]) + nz * (ux * x[1] - uy * x[0])) / (l * l);
  const v = (nx * (x[1] * vz - x[2] * vy) + ny * (x[2] * vx - x[0] * vz) + nz * (x[0] * vy - x[1] * vx)) / (l * l);
  return v > 1e-6 && w > 1e-6 && v + w < 1 - 1e-6;
}

/** Bounding volume tree over a list of triangles. */
export class Tree {
  constructor(P, I, tris, leaf = 2) {
    this.P = P; this.I = I;
    const n = tris.length;
    this.order = Uint32Array.from(tris);
    const bb = new Float64Array(6 * n), cen = new Float64Array(3 * n);
    for (let i = 0; i < n; i++) {
      for (let k = 0; k < 3; k++) {
        const a = P[3 * I[3 * tris[i]] + k], b = P[3 * I[3 * tris[i] + 1] + k], c = P[3 * I[3 * tris[i] + 2] + k];
        bb[6 * i + k] = Math.min(a, b, c); bb[6 * i + 3 + k] = Math.max(a, b, c); cen[3 * i + k] = (a + b + c) / 3;
      }
    }
    const slot = Uint32Array.from({ length: n }, (_, i) => i);
    this.box = []; this.left = []; this.right = []; this.start = []; this.end = [];
    const build = (s, e) => {
      const id = this.left.length;
      this.left.push(-1); this.right.push(-1); this.start.push(s); this.end.push(e);
      const b = [Infinity, Infinity, Infinity, -Infinity, -Infinity, -Infinity], c = [Infinity, Infinity, Infinity, -Infinity, -Infinity, -Infinity];
      for (let i = s; i < e; i++) for (let k = 0; k < 3; k++) {
        const o = slot[i];
        if (bb[6 * o + k] < b[k]) b[k] = bb[6 * o + k]; if (bb[6 * o + 3 + k] > b[3 + k]) b[3 + k] = bb[6 * o + 3 + k];
        if (cen[3 * o + k] < c[k]) c[k] = cen[3 * o + k]; if (cen[3 * o + k] > c[3 + k]) c[3 + k] = cen[3 * o + k];
      }
      this.box.push(...b);
      if (e - s > leaf) {
        let ax = 0; for (let k = 1; k < 3; k++) if (c[3 + k] - c[k] > c[3 + ax] - c[ax]) ax = k;
        slot.subarray(s, e).sort((x, y) => cen[3 * x + ax] - cen[3 * y + ax] || x - y);
        const m = (s + e) >> 1;
        this.left[id] = build(s, m); this.right[id] = build(m, e);
      }
      return id;
    };
    if (n) build(0, n);
    this.order = Uint32Array.from(slot, (i) => tris[i]);
    this.box = Float64Array.from(this.box);
    this.triBox = new Float64Array(6 * n);
    for (let i = 0; i < n; i++) for (let k = 0; k < 6; k++) this.triBox[6 * i + k] = bb[6 * slot[i] + k];
    this.size = n;
  }
  get bounds() { return this.box.subarray(0, 6); }

  /** First hit along o + t d with t in (tMin, tMax). `skip(tri)` may reject. Returns {t, tri} or null. */
  ray(ox, oy, oz, dx, dy, dz, tMin = 0, tMax = Infinity, skip = null, any = false) {
    if (!this.size) return null;
    const { P, I, box } = this, stack = [0];
    const ix = 1 / dx, iy = 1 / dy, iz = 1 / dz;
    let best = tMax, hit = -1;
    while (stack.length) {
      const n = stack.pop(), b = 6 * n;
      let lo = tMin, hi = best;
      for (let k = 0; k < 3; k++) {
        const o = k === 0 ? ox : k === 1 ? oy : oz, inv = k === 0 ? ix : k === 1 ? iy : iz;
        if (!Number.isFinite(inv)) { if (o < box[b + k] || o > box[b + 3 + k]) { lo = 1; hi = 0; break; } continue; }
        let t0 = (box[b + k] - o) * inv, t1 = (box[b + 3 + k] - o) * inv;
        if (t0 > t1) { const q = t0; t0 = t1; t1 = q; }
        if (t0 > lo) lo = t0; if (t1 < hi) hi = t1;
      }
      if (lo > hi + 1e-9) continue;
      if (this.left[n] >= 0) { stack.push(this.left[n], this.right[n]); continue; }
      for (let i = this.start[n]; i < this.end[n]; i++) {
        const tri = this.order[i];
        const a = 3 * I[3 * tri], q = 3 * I[3 * tri + 1], c = 3 * I[3 * tri + 2];
        const e1x = P[q] - P[a], e1y = P[q + 1] - P[a + 1], e1z = P[q + 2] - P[a + 2], e2x = P[c] - P[a], e2y = P[c + 1] - P[a + 1], e2z = P[c + 2] - P[a + 2];
        const px = dy * e2z - dz * e2y, py = dz * e2x - dx * e2z, pz = dx * e2y - dy * e2x, det = e1x * px + e1y * py + e1z * pz;
        if (Math.abs(det) < 1e-18) continue;
        const f = 1 / det, tx = ox - P[a], ty = oy - P[a + 1], tz = oz - P[a + 2];
        const u = f * (tx * px + ty * py + tz * pz); if (u < -1e-12 || u > 1 + 1e-12) continue;
        const qx = ty * e1z - tz * e1y, qy = tz * e1x - tx * e1z, qz = tx * e1y - ty * e1x;
        const v = f * (dx * qx + dy * qy + dz * qz); if (v < -1e-12 || u + v > 1 + 1e-12) continue;
        const t = f * (e2x * qx + e2y * qy + e2z * qz);
        if (t > tMin && t < best && !(skip && skip(tri))) { best = t; hit = tri; if (any) return { t, tri }; }
      }
    }
    return hit < 0 ? null : { t: best, tri: hit };
  }

  /** Nearest surface point. */
  nearest(x, y, z, limit2 = Infinity) {
    const { P, I, box } = this; let best = limit2, tri = -1; const pt = [0, 0, 0];
    const d2box = (n) => { let s = 0; const q = [x, y, z]; for (let k = 0; k < 3; k++) { const d = Math.max(box[6 * n + k] - q[k], 0, q[k] - box[6 * n + 3 + k]); s += d * d; } return s; };
    const visit = (n) => {
      if (this.left[n] >= 0) {
        const l = this.left[n], r = this.right[n], dl = d2box(l), dr = d2box(r);
        if (dl <= dr) { if (dl < best) visit(l); if (dr < best) visit(r); } else { if (dr < best) visit(r); if (dl < best) visit(l); }
        return;
      }
      for (let i = this.start[n]; i < this.end[n]; i++) {
        const t = this.order[i], a = 3 * I[3 * t], b = 3 * I[3 * t + 1], c = 3 * I[3 * t + 2];
        const d = pointTri2(x, y, z, P[a], P[a + 1], P[a + 2], P[b], P[b + 1], P[b + 2], P[c], P[c + 1], P[c + 2]);
        if (d < best) { best = d; tri = t; pt[0] = cp[0]; pt[1] = cp[1]; pt[2] = cp[2]; }
      }
    };
    if (this.size) visit(0);
    return { d: Math.sqrt(best), tri, point: pt };
  }
}

/** Visit triangle pairs of two trees whose boxes come within `gap`. fn returning true stops. */
export function overlapPairs(A, B, gap, fn) {
  if (!A.size || !B.size) return;
  const a = A.box, b = B.box, stack = [0, 0], self = A === B;
  while (stack.length) {
    const j = stack.pop(), i = stack.pop(), p = 6 * i, q = 6 * j;
    if (a[p] > b[q + 3] + gap || b[q] > a[p + 3] + gap || a[p + 1] > b[q + 4] + gap || b[q + 1] > a[p + 4] + gap || a[p + 2] > b[q + 5] + gap || b[q + 2] > a[p + 5] + gap) continue;
    const li = A.left[i] < 0, lj = B.left[j] < 0;
    if (li && lj) {
      for (let x = A.start[i]; x < A.end[i]; x++) for (let y = self && i === j ? x + 1 : B.start[j]; y < B.end[j]; y++) if (fn(A.order[x], B.order[y])) return;
    } else if (self && i === j) {
      stack.push(A.left[i], A.left[i], A.right[i], A.right[i], A.left[i], A.right[i]);
    } else if (lj || (!li && A.end[i] - A.start[i] >= B.end[j] - B.start[j])) stack.push(A.left[i], j, A.right[i], j);
    else stack.push(i, B.left[j], i, B.right[j]);
  }
}

function boxDist2(a, i, b, j) {
  let s = 0; const p = 6 * i, q = 6 * j;
  for (let k = 0; k < 3; k++) { let d = a[p + k] - b[q + 3 + k]; if (d <= 0) d = b[q + k] - a[p + 3 + k]; if (d > 0) s += d * d; }
  return s;
}

/** Minimum distance between two triangle sets that do not cross, with witnesses. */
export function minDistance(A, B) {
  const wa = [0, 0, 0], wb = [0, 0, 0]; let best = Infinity, ta = -1, tb = -1;
  const a = A.box, b = B.box;
  const bd = (i, j) => boxDist2(a, i, b, j);
  const visit = (i, j) => {
    const li = A.left[i] < 0, lj = B.left[j] < 0;
    if (li && lj) {
      for (let x = A.start[i]; x < A.end[i]; x++) for (let y = B.start[j]; y < B.end[j]; y++) {
        if (boxDist2(A.triBox, x, B.triBox, y) >= best) continue;
        const d = triTriDistance2(A.P, A.I, A.order[x], B.P, B.I, B.order[y], best, wa, wb);
        if (d < best) { best = d; ta = A.order[x]; tb = B.order[y]; }
      }
      return;
    }
    let i1 = i, i2 = i, j1 = j, j2 = j;
    if (lj || (!li && A.end[i] - A.start[i] >= B.end[j] - B.start[j])) { i1 = A.left[i]; i2 = A.right[i]; } else { j1 = B.left[j]; j2 = B.right[j]; }
    const d1 = bd(i1, j1), d2 = bd(i2, j2);
    if (d1 <= d2) { if (d1 < best) visit(i1, j1); if (d2 < best) visit(i2, j2); } else { if (d2 < best) visit(i2, j2); if (d1 < best) visit(i1, j1); }
  };
  if (A.size && B.size) visit(0, 0);
  return { distance: Math.sqrt(best), triA: ta, triB: tb, pointA: wa, pointB: wb };
}

/** Generalised winding number: +1 inside a closed, outward-oriented surface, 0 outside. */
export function winding(P, I, t0, t1, x, y, z) {
  let sum = 0;
  for (let i = 3 * t0; i < 3 * t1; i += 3) {
    const a = 3 * I[i], b = 3 * I[i + 1], c = 3 * I[i + 2];
    const ax = P[a] - x, ay = P[a + 1] - y, az = P[a + 2] - z, bx = P[b] - x, by = P[b + 1] - y, bz = P[b + 2] - z, cx = P[c] - x, cy = P[c + 1] - y, cz = P[c + 2] - z;
    const la = Math.sqrt(ax * ax + ay * ay + az * az), lb = Math.sqrt(bx * bx + by * by + bz * bz), lc = Math.sqrt(cx * cx + cy * cy + cz * cz);
    const num = ax * (by * cz - bz * cy) - ay * (bx * cz - bz * cx) + az * (bx * cy - by * cx);
    const den = la * lb * lc + (ax * bx + ay * by + az * bz) * lc + (bx * cx + by * cy + bz * cz) * la + (cx * ax + cy * ay + cz * az) * lb;
    sum += 2 * Math.atan2(num, den);
  }
  return sum / (4 * Math.PI);
}

export function triArea(P, I, t) {
  fetch(P, I, t, T1); const n = [0, 0, 0]; return normalOf(T1, n) / 2;
}
export function triNormal(P, I, t) { fetch(P, I, t, T1); const n = [0, 0, 0]; normalOf(T1, n); return n; }
export function triCentroid(P, I, t) {
  fetch(P, I, t, T1); return [(T1[0] + T1[3] + T1[6]) / 3, (T1[1] + T1[4] + T1[7]) / 3, (T1[2] + T1[5] + T1[8]) / 3];
}

/** Area of the intersection of two 2D triangles by convex clipping. Each is [x0,y0,x1,y1,x2,y2]. */
export function clipArea(S, C) {
  let poly = [[S[0], S[1]], [S[2], S[3]], [S[4], S[5]]];
  const or = Math.sign((C[2] - C[0]) * (C[5] - C[1]) - (C[3] - C[1]) * (C[4] - C[0]));
  if (!or) return 0;
  for (let e = 0; e < 3 && poly.length; e++) {
    const ax = C[2 * e], ay = C[2 * e + 1], bx = C[2 * ((e + 1) % 3)], by = C[2 * ((e + 1) % 3) + 1];
    const side = (p) => or * ((bx - ax) * (p[1] - ay) - (by - ay) * (p[0] - ax));
    const out = [];
    for (let i = 0; i < poly.length; i++) {
      const p = poly[i], q = poly[(i + 1) % poly.length], sp = side(p), sq = side(q);
      if (sp >= 0) out.push(p);
      if ((sp >= 0) !== (sq >= 0)) { const t = sp / (sp - sq); out.push([p[0] + t * (q[0] - p[0]), p[1] + t * (q[1] - p[1])]); }
    }
    poly = out;
  }
  let s = 0; for (let i = 0; i < poly.length; i++) { const p = poly[i], q = poly[(i + 1) % poly.length]; s += p[0] * q[1] - q[0] * p[1]; }
  return Math.abs(s) / 2;
}

/** Orthonormal basis (u, w) of the plane with unit normal n. */
export function basis(n) {
  const r = Math.abs(n[2]) < 0.9 ? [0, 0, 1] : [1, 0, 0];
  const u = norm(cross(r, n)); return [u, cross(n, u)];
}
export const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
export const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
export const norm = (a) => { const l = Math.hypot(a[0], a[1], a[2]) || 1; return [a[0] / l, a[1] / l, a[2] / l]; };
