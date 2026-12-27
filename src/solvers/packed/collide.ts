// Adapted from vendor/study/bud/core/collide.js. For the solver's own repairs only; the checker has its own test.
/** Triangle bounding trees with frozen topology, exact crossing tests, distances and rays. */

const LEAF = 2;

/** Median-split tree over a triangle block, built once from rest coordinates. */
export interface Tree {
  left: Int32Array; right: Int32Array; from: Int32Array; to: Int32Array; order: Int32Array; count: number;
}
export interface Hit { triA: number; triB: number; point: [number, number, number] }

export function buildTree(positions: Float64Array, indices: Uint32Array, triStart: number, triCount: number): Tree {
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
  const left: number[] = []; const right: number[] = []; const from: number[] = []; const to: number[] = [];
  const make = (lo: number, hi: number): number => {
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
export function refit(tree: Tree, positions: Float64Array, indices: Uint32Array): Float64Array {
  const b = new Float64Array(tree.count * 6);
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
const hit = { x: 0, y: 0, z: 0 };

/** Transversal triangle-triangle intersection (interval overlap test). Coplanar contact is not a crossing. */
function trianglesCross(p: Float64Array, a0: number, a1: number, a2: number, b0: number, b1: number, b2: number): boolean {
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

function interval(p: Float64Array, v0: number, v1: number, v2: number, s: Float64Array, lx: number, ly: number, lz: number, out: Float64Array): void {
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
export function crossBlocks(p: Float64Array, idx: Uint32Array, tA: Tree, bA: Float64Array, tB: Tree, bB: Float64Array, limit: number, skip: ((ta: number, tb: number) => boolean) | null, out: Hit[] | null): number {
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

