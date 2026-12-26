/** Triangle bounding trees with frozen topology, exact crossing tests, distances and rays. */

const LEAF = 2;

/** Median-split tree over a triangle block, built once from rest coordinates. */
export function buildTree(positions, indices, triStart, triCount) {
  const order = new Int32Array(triCount);
  const cen = new Float64Array(triCount * 3);
  for (let i = 0; i < triCount; i++) {
    order[i] = i;
    for (let a = 0; a < 3; a++) {
      let v = 0;
      for (let k = 0; k < 3; k++) v += positions[indices[(triStart + i) * 3 + k] * 3 + a];
      cen[i * 3 + a] = v / 3;
    }
  }
  const left = []; const right = []; const from = []; const to = [];
  const make = (lo, hi) => {
    const id = left.length; left.push(-1); right.push(-1); from.push(lo); to.push(hi);
    if (hi - lo <= LEAF) return id;
    let ax = 0; let best = -1;
    for (let a = 0; a < 3; a++) {
      let mn = Infinity; let mx = -Infinity;
      for (let i = lo; i < hi; i++) { const v = cen[order[i] * 3 + a]; if (v < mn) mn = v; if (v > mx) mx = v; }
      if (mx - mn > best) { best = mx - mn; ax = a; }
    }
    const part = Array.from(order.subarray(lo, hi)).sort((p, q) => cen[p * 3 + ax] - cen[q * 3 + ax] || p - q);
    order.set(part, lo);
    const mid = (lo + hi) >> 1;
    left[id] = make(lo, mid);
    right[id] = make(mid, hi);
    return id;
  };
  make(0, triCount);
  return { left: Int32Array.from(left), right: Int32Array.from(right), from: Int32Array.from(from), to: Int32Array.from(to), order: order.map((i) => i + triStart), count: left.length };
}

/** Boxes and triangle planes for the current positions. */
export function refit(tree, positions, indices, box) {
  const b = box || new Float64Array(tree.count * 6);
  for (let i = tree.count - 1; i >= 0; i--) {
    const o = i * 6;
    if (tree.left[i] < 0) {
      let x0 = Infinity; let y0 = Infinity; let z0 = Infinity; let x1 = -Infinity; let y1 = -Infinity; let z1 = -Infinity;
      for (let q = tree.from[i]; q < tree.to[i]; q++) {
        const t = tree.order[q] * 3;
        for (let k = 0; k < 3; k++) {
          const v = indices[t + k] * 3; const x = positions[v]; const y = positions[v + 1]; const z = positions[v + 2];
          if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; if (z < z0) z0 = z; if (z > z1) z1 = z;
        }
      }
      b[o] = x0; b[o + 1] = y0; b[o + 2] = z0; b[o + 3] = x1; b[o + 4] = y1; b[o + 5] = z1;
    } else {
      const l = tree.left[i] * 6; const r = tree.right[i] * 6;
      for (let a = 0; a < 3; a++) { b[o + a] = Math.min(b[l + a], b[r + a]); b[o + 3 + a] = Math.max(b[l + 3 + a], b[r + 3 + a]); }
    }
  }
  return b;
}

const EPS = 1e-10;
const sA = new Float64Array(3); const sB = new Float64Array(3);
const iA = new Float64Array(4); const iB = new Float64Array(4);
export const hit = { x: 0, y: 0, z: 0 };

/** Transversal triangle-triangle intersection (interval overlap test). Coplanar contact is not a crossing. */
export function trianglesCross(p, a0, a1, a2, b0, b1, b2) {
  const ax = p[a0]; const ay = p[a0 + 1]; const az = p[a0 + 2];
  const e1x = p[a1] - ax; const e1y = p[a1 + 1] - ay; const e1z = p[a1 + 2] - az;
  const e2x = p[a2] - ax; const e2y = p[a2 + 1] - ay; const e2z = p[a2 + 2] - az;
  const nx = e1y * e2z - e1z * e2y; const ny = e1z * e2x - e1x * e2z; const nz = e1x * e2y - e1y * e2x;
  const nl = Math.abs(nx) + Math.abs(ny) + Math.abs(nz);
  const lim = EPS * nl;
  const d0 = nx * (p[b0] - ax) + ny * (p[b0 + 1] - ay) + nz * (p[b0 + 2] - az);
  const d1 = nx * (p[b1] - ax) + ny * (p[b1 + 1] - ay) + nz * (p[b1 + 2] - az);
  const d2 = nx * (p[b2] - ax) + ny * (p[b2 + 1] - ay) + nz * (p[b2 + 2] - az);
  if ((d0 > -lim && d1 > -lim && d2 > -lim) || (d0 < lim && d1 < lim && d2 < lim)) return false;
  const bx = p[b0]; const by = p[b0 + 1]; const bz = p[b0 + 2];
  const f1x = p[b1] - bx; const f1y = p[b1 + 1] - by; const f1z = p[b1 + 2] - bz;
  const f2x = p[b2] - bx; const f2y = p[b2 + 1] - by; const f2z = p[b2 + 2] - bz;
  const mx = f1y * f2z - f1z * f2y; const my = f1z * f2x - f1x * f2z; const mz = f1x * f2y - f1y * f2x;
  const lim2 = EPS * (Math.abs(mx) + Math.abs(my) + Math.abs(mz));
  const c0 = mx * (ax - bx) + my * (ay - by) + mz * (az - bz);
  const c1 = mx * (p[a1] - bx) + my * (p[a1 + 1] - by) + mz * (p[a1 + 2] - bz);
  const c2 = mx * (p[a2] - bx) + my * (p[a2 + 1] - by) + mz * (p[a2 + 2] - bz);
  if ((c0 > -lim2 && c1 > -lim2 && c2 > -lim2) || (c0 < lim2 && c1 < lim2 && c2 < lim2)) return false;
  const lx = ny * mz - nz * my; const ly = nz * mx - nx * mz; const lz = nx * my - ny * mx;
  sA[0] = c0; sA[1] = c1; sA[2] = c2; sB[0] = d0; sB[1] = d1; sB[2] = d2;
  interval(p, a0, a1, a2, sA, lx, ly, lz, iA);
  interval(p, b0, b1, b2, sB, lx, ly, lz, iB);
  const lo = Math.max(iA[0], iB[0]); const hi = Math.min(iA[1], iB[1]);
  const len2 = lx * lx + ly * ly + lz * lz;
  if (!(hi - lo > EPS * Math.sqrt(len2))) return false;
  return true;
}

function interval(p, v0, v1, v2, s, lx, ly, lz, out) {
  let lo = Infinity; let hi = -Infinity;
  const v = [v0, v1, v2];
  for (let i = 0; i < 3; i++) {
    const j = (i + 1) % 3;
    if ((s[i] < 0) === (s[j] < 0)) continue;
    const t = s[i] / (s[i] - s[j]);
    const x = p[v[i]] + t * (p[v[j]] - p[v[i]]); const y = p[v[i] + 1] + t * (p[v[j] + 1] - p[v[i] + 1]); const z = p[v[i] + 2] + t * (p[v[j] + 2] - p[v[i] + 2]);
    const q = x * lx + y * ly + z * lz;
    if (q < lo) { lo = q; hit.x = x; hit.y = y; hit.z = z; }
    if (q > hi) hi = q;
  }
  out[0] = lo; out[1] = hi;
}

const stack = new Int32Array(8192);

/** All crossing triangle pairs between two blocks, up to `limit`. `skip(triA, triB)` may exclude pairs by design. */
export function crossBlocks(p, idx, tA, bA, tB, bB, limit, skip, out) {
  let n = 0; let found = 0;
  stack[n++] = 0; stack[n++] = 0;
  const self = tA === tB;
  while (n > 0) {
    const j = stack[--n]; const i = stack[--n];
    const a = i * 6; const b = j * 6;
    if (bA[a] > bB[b + 3] || bA[a + 3] < bB[b] || bA[a + 1] > bB[b + 4] || bA[a + 4] < bB[b + 1] || bA[a + 2] > bB[b + 5] || bA[a + 5] < bB[b + 2]) continue;
    const la = tA.left[i]; const lb = tB.left[j];
    if (la < 0 && lb < 0) {
      for (let q = tA.from[i]; q < tA.to[i]; q++) for (let r = self && i === j ? q + 1 : tB.from[j]; r < tB.to[j]; r++) {
        const ta = tA.order[q]; const tb = tB.order[r];
        if (skip && skip(ta, tb)) continue;
        const u = ta * 3; const v = tb * 3;
        if (self) {
          const a0 = idx[u]; const a1 = idx[u + 1]; const a2 = idx[u + 2]; const b0 = idx[v]; const b1 = idx[v + 1]; const b2 = idx[v + 2];
          if (a0 === b0 || a0 === b1 || a0 === b2 || a1 === b0 || a1 === b1 || a1 === b2 || a2 === b0 || a2 === b1 || a2 === b2) continue;
        }
        if (trianglesCross(p, idx[u] * 3, idx[u + 1] * 3, idx[u + 2] * 3, idx[v] * 3, idx[v + 1] * 3, idx[v + 2] * 3)) {
          found++;
          if (out) out.push({ triA: ta, triB: tb, point: [hit.x, hit.y, hit.z] });
          if (found >= limit) return found;
        }
      }
    } else if (self && i === j) {
      const l = tA.left[i]; const r = tA.right[i];
      stack[n++] = l; stack[n++] = l; stack[n++] = r; stack[n++] = r; stack[n++] = l; stack[n++] = r;
    } else if (lb < 0 || (la >= 0 && tA.to[i] - tA.from[i] >= tB.to[j] - tB.from[j])) {
      stack[n++] = la; stack[n++] = j; stack[n++] = tA.right[i]; stack[n++] = j;
    } else { stack[n++] = i; stack[n++] = lb; stack[n++] = i; stack[n++] = tB.right[j]; }
  }
  return found;
}

/** Squared point-triangle distance; closest point in cp. */
const cp = [0, 0, 0];
export function pointTri(px, py, pz, p, a, b, c) {
  const abx = p[b] - p[a]; const aby = p[b + 1] - p[a + 1]; const abz = p[b + 2] - p[a + 2];
  const acx = p[c] - p[a]; const acy = p[c + 1] - p[a + 1]; const acz = p[c + 2] - p[a + 2];
  const apx = px - p[a]; const apy = py - p[a + 1]; const apz = pz - p[a + 2];
  const d1 = abx * apx + aby * apy + abz * apz; const d2 = acx * apx + acy * apy + acz * apz;
  let v; let w;
  const bpx = apx - abx; const bpy = apy - aby; const bpz = apz - abz;
  const d3 = abx * bpx + aby * bpy + abz * bpz; const d4 = acx * bpx + acy * bpy + acz * bpz;
  const cpx = apx - acx; const cpy = apy - acy; const cpz = apz - acz;
  const d5 = abx * cpx + aby * cpy + abz * cpz; const d6 = acx * cpx + acy * cpy + acz * cpz;
  const vc = d1 * d4 - d3 * d2; const vb = d5 * d2 - d1 * d6; const va = d3 * d6 - d5 * d4;
  if (d1 <= 0 && d2 <= 0) { v = 0; w = 0; }
  else if (d3 >= 0 && d4 <= d3) { v = 1; w = 0; }
  else if (vc <= 0 && d1 >= 0 && d3 <= 0) { v = d1 / (d1 - d3); w = 0; }
  else if (d6 >= 0 && d5 <= d6) { v = 0; w = 1; }
  else if (vb <= 0 && d2 >= 0 && d6 <= 0) { v = 0; w = d2 / (d2 - d6); }
  else if (va <= 0 && d4 - d3 >= 0 && d5 - d6 >= 0) { w = (d4 - d3) / (d4 - d3 + (d5 - d6)); v = 1 - w; }
  else { const q = 1 / (va + vb + vc); v = vb * q; w = vc * q; }
  cp[0] = p[a] + v * abx + w * acx; cp[1] = p[a + 1] + v * aby + w * acy; cp[2] = p[a + 2] + v * abz + w * acz;
  return (px - cp[0]) ** 2 + (py - cp[1]) ** 2 + (pz - cp[2]) ** 2;
}
const sa = [0, 0, 0]; const sb = [0, 0, 0];
function segSeg(p, a, b, c, d) {
  const ux = p[b] - p[a]; const uy = p[b + 1] - p[a + 1]; const uz = p[b + 2] - p[a + 2];
  const vx = p[d] - p[c]; const vy = p[d + 1] - p[c + 1]; const vz = p[d + 2] - p[c + 2];
  const rx = p[a] - p[c]; const ry = p[a + 1] - p[c + 1]; const rz = p[a + 2] - p[c + 2];
  const A = ux * ux + uy * uy + uz * uz; const E = vx * vx + vy * vy + vz * vz; const F = vx * rx + vy * ry + vz * rz;
  const C = ux * rx + uy * ry + uz * rz; const B = ux * vx + uy * vy + uz * vz;
  const den = A * E - B * B;
  let s = den > 1e-14 * A * E ? Math.min(1, Math.max(0, (B * F - C * E) / den)) : 0;
  let t = (B * s + F) / E;
  if (t < 0) { t = 0; s = Math.min(1, Math.max(0, -C / A)); } else if (t > 1) { t = 1; s = Math.min(1, Math.max(0, (B - C) / A)); }
  for (let k = 0; k < 3; k++) { sa[k] = p[a + k] + s * (p[b + k] - p[a + k]); sb[k] = p[c + k] + t * (p[d + k] - p[c + k]); }
  return (sa[0] - sb[0]) ** 2 + (sa[1] - sb[1]) ** 2 + (sa[2] - sb[2]) ** 2;
}

/** Smallest distance between two blocks, by branch and bound. Returns {distance, pointA, pointB, triA, triB}. */
export function blockDistance(p, idx, tA, bA, tB, bB, bound = Infinity, skip = null) {
  let best = bound * bound; const r = { distance: bound, triA: -1, triB: -1, pointA: null, pointB: null };
  const boxD = (i, j) => {
    const a = i * 6; const b = j * 6; let d = 0;
    for (let k = 0; k < 3; k++) { const g = Math.max(bA[a + k] - bB[b + 3 + k], bB[b + k] - bA[a + 3 + k]); if (g > 0) d += g * g; }
    return d;
  };
  const visit = (i, j, dd) => {
    if (dd >= best) return;
    const la = tA.left[i]; const lb = tB.left[j];
    if (la < 0 && lb < 0) {
      for (let q = tA.from[i]; q < tA.to[i]; q++) for (let s = tB.from[j]; s < tB.to[j]; s++) {
        const ta = tA.order[q]; const tb = tB.order[s];
        if (skip && skip(ta, tb)) continue;
        const u = [idx[ta * 3] * 3, idx[ta * 3 + 1] * 3, idx[ta * 3 + 2] * 3]; const v = [idx[tb * 3] * 3, idx[tb * 3 + 1] * 3, idx[tb * 3 + 2] * 3];
        const set = (d, A, B) => { if (d < best) { best = d; r.triA = ta; r.triB = tb; r.pointA = A.slice(); r.pointB = B.slice(); } };
        if (trianglesCross(p, u[0], u[1], u[2], v[0], v[1], v[2])) { set(-1, [hit.x, hit.y, hit.z], [hit.x, hit.y, hit.z]); best = 0; r.crossing = true; return; }
        for (let k = 0; k < 3; k++) {
          let d = pointTri(p[u[k]], p[u[k] + 1], p[u[k] + 2], p, v[0], v[1], v[2]);
          if (d < best) set(d, [p[u[k]], p[u[k] + 1], p[u[k] + 2]], cp);
          d = pointTri(p[v[k]], p[v[k] + 1], p[v[k] + 2], p, u[0], u[1], u[2]);
          if (d < best) set(d, cp, [p[v[k]], p[v[k] + 1], p[v[k] + 2]]);
          for (let m = 0; m < 3; m++) { d = segSeg(p, u[k], u[(k + 1) % 3], v[m], v[(m + 1) % 3]); if (d < best) set(d, sa, sb); }
        }
      }
      return;
    }
    let c;
    if (lb < 0 || (la >= 0 && tA.to[i] - tA.from[i] >= tB.to[j] - tB.from[j])) c = [[la, j], [tA.right[i], j]];
    else c = [[i, lb], [i, tB.right[j]]];
    const d0 = boxD(c[0][0], c[0][1]); const d1 = boxD(c[1][0], c[1][1]);
    if (d0 <= d1) { visit(c[0][0], c[0][1], d0); visit(c[1][0], c[1][1], d1); } else { visit(c[1][0], c[1][1], d1); visit(c[0][0], c[0][1], d0); }
  };
  visit(0, 0, boxD(0, 0));
  if (r.triA >= 0) r.distance = Math.sqrt(Math.max(0, best));
  return r;
}

/** True when the ray hits the block at a positive distance. */
export function rayHits(p, idx, tree, box, o, d) {
  let n = 0; stack[n++] = 0;
  const ix = 1 / d[0]; const iy = 1 / d[1]; const iz = 1 / d[2];
  while (n > 0) {
    const i = stack[--n]; const b = i * 6;
    let t0 = 1e-9; let t1 = Infinity;
    let a = (box[b] - o[0]) * ix; let c = (box[b + 3] - o[0]) * ix; if (a > c) { const t = a; a = c; c = t; } if (a > t0) t0 = a; if (c < t1) t1 = c;
    a = (box[b + 1] - o[1]) * iy; c = (box[b + 4] - o[1]) * iy; if (a > c) { const t = a; a = c; c = t; } if (a > t0) t0 = a; if (c < t1) t1 = c;
    a = (box[b + 2] - o[2]) * iz; c = (box[b + 5] - o[2]) * iz; if (a > c) { const t = a; a = c; c = t; } if (a > t0) t0 = a; if (c < t1) t1 = c;
    if (t0 > t1) continue;
    if (tree.left[i] >= 0) { stack[n++] = tree.left[i]; stack[n++] = tree.right[i]; continue; }
    for (let q = tree.from[i]; q < tree.to[i]; q++) {
      const t = tree.order[q] * 3; const v0 = idx[t] * 3; const v1 = idx[t + 1] * 3; const v2 = idx[t + 2] * 3;
      const e1x = p[v1] - p[v0]; const e1y = p[v1 + 1] - p[v0 + 1]; const e1z = p[v1 + 2] - p[v0 + 2];
      const e2x = p[v2] - p[v0]; const e2y = p[v2 + 1] - p[v0 + 1]; const e2z = p[v2 + 2] - p[v0 + 2];
      const hx = d[1] * e2z - d[2] * e2y; const hy = d[2] * e2x - d[0] * e2z; const hz = d[0] * e2y - d[1] * e2x;
      const det = e1x * hx + e1y * hy + e1z * hz;
      if (Math.abs(det) < 1e-14) continue;
      const f = 1 / det; const sx = o[0] - p[v0]; const sy = o[1] - p[v0 + 1]; const sz = o[2] - p[v0 + 2];
      const u = f * (sx * hx + sy * hy + sz * hz); if (u < -1e-12 || u > 1 + 1e-12) continue;
      const qx = sy * e1z - sz * e1y; const qy = sz * e1x - sx * e1z; const qz = sx * e1y - sy * e1x;
      const v = f * (d[0] * qx + d[1] * qy + d[2] * qz); if (v < -1e-12 || u + v > 1 + 1e-12) continue;
      if (f * (e2x * qx + e2y * qy + e2z * qz) > 1e-9) return true;
    }
  }
  return false;
}
