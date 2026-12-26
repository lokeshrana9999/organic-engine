// Bodies: parts joined into one surface. Answers "is this point inside that body" and
// "how far is it from its surface" for the topology and contact checks.
import type { CheckSubject, Vec3 } from '../contract/types.ts';
import { closestOnTriangle } from '../../vendor/study/gasket/inspect/distance.js';
import { orient3d } from '../../vendor/study/gasket/inspect/predicates.js';
import { corner, unionFind, type Prepared, type Tree } from './prepare.ts';
import { distance, dot } from './vec.ts';

export interface Bodies {
  /** Body number of each part. */
  of: Int32Array;
  /** Parts of each body. */
  parts: number[][];
  /** True when the body has no border, no tangled edge and one winding, so inside and outside exist. */
  closed: boolean[];
}

export function findBodies(m: Prepared, subject: CheckSubject): Bodies {
  const uf = unionFind(m.names.length);
  for (const j of subject.joins) {
    const a = m.partIndex.get(j?.a), b = m.partIndex.get(j?.b);
    if (a !== undefined && b !== undefined) uf.join(a, b);
  }
  // Parts that really share points are one surface, declared or not.
  for (let p = 0; p + 1 < m.fanStart.length; p++) {
    for (let i = m.fanStart[p] + 1; i < m.fanStart[p + 1]; i++) {
      if (m.part[m.fan[i]] !== m.part[m.fan[i - 1]]) uf.join(m.part[m.fan[i]], m.part[m.fan[i - 1]]);
    }
  }
  const of = new Int32Array(m.names.length);
  const parts: number[][] = [];
  const number = new Map<number, number>();
  for (let i = 0; i < of.length; i++) {
    const root = uf.find(i);
    let n = number.get(root);
    if (n === undefined) {
      n = parts.length;
      number.set(root, n);
      parts.push([]);
    }
    of[i] = n;
    parts[n].push(i);
  }
  const closed = parts.map(() => true);
  for (let t = 0; t < m.nt; t++) {
    const good = m.neighbour[3 * t] >= 0 && m.neighbour[3 * t + 1] >= 0 && m.neighbour[3 * t + 2] >= 0
      && m.edgeConsistent[3 * t] && m.edgeConsistent[3 * t + 1] && m.edgeConsistent[3 * t + 2] && !m.degenerate[t];
    if (!good) closed[of[m.part[t]]] = false;
  }
  return { of, parts, closed };
}

// Fixed directions without symmetry, so a ray rarely grazes an edge; another one is tried when it does.
const DIRECTIONS: readonly Vec3[] = [
  [0.5377, 0.6121, 0.5798], [-0.7123, 0.3391, 0.6145], [0.2917, -0.8443, 0.4495], [0.8311, 0.1987, -0.5194],
  [-0.4231, -0.5639, 0.7093], [0.1373, 0.9211, -0.3643], [0.9341, -0.2713, 0.2321], [-0.1931, 0.2347, 0.9527],
  [0.6067, -0.4519, -0.6541], [-0.8839, -0.3877, -0.2617], [0.0719, 0.4603, 0.8849], [0.3853, 0.7867, -0.4823],
];

/** The point lies on the surface itself, so it is neither in nor out. */
export const ON_SURFACE = 'on-surface';

/**
 * How many times the surface of these parts wraps around p: 1 inside, 0 outside, -1 inside a body
 * that is turned inside out. Exact for the given point. Undefined when every ray grazed an edge.
 *
 * With `own` set, p lies inside triangle `own`, which is left out, and the ray leaves on its outer
 * side. The answer then belongs to a point just off that side.
 */
export function winding(
  m: Prepared,
  parts: readonly number[],
  p: Vec3,
  own = -1,
): number | typeof ON_SURFACE | undefined {
  const n: Vec3 | null = own < 0 ? null : [m.normal[3 * own], m.normal[3 * own + 1], m.normal[3 * own + 2]];
  const lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity];
  for (const part of parts) {
    const { bvh } = m.partTree(part);
    if (!bvh.nt) continue;
    for (let k = 0; k < 3; k++) {
      lo[k] = Math.min(lo[k], bvh.bounds[k]);
      hi[k] = Math.max(hi[k], bvh.bounds[3 + k]);
    }
  }
  const reach = 4 * (Math.hypot(hi[0] - lo[0], hi[1] - lo[1], hi[2] - lo[2]) + distance(p, [lo[0], lo[1], lo[2]]) + 1);
  if (!Number.isFinite(reach)) return 0; // no triangles
  for (const base of DIRECTIONS) {
    let sign = 1;
    if (n) {
      const d = dot(n, base);
      if (Math.abs(d) < 0.1) continue;
      sign = d > 0 ? 1 : -1;
    }
    const q: Vec3 = [p[0] + sign * base[0] * reach, p[1] + sign * base[1] * reach, p[2] + sign * base[2] * reach];
    const w = countAlong(m, parts, p, q, own);
    if (w !== undefined) return w;
  }
  return undefined;
}

function countAlong(m: Prepared, parts: readonly number[], p: Vec3, q: Vec3, own: number): number | typeof ON_SURFACE | undefined {
  let total = 0;
  for (const part of parts) {
    const { bvh, ids } = m.partTree(part);
    if (!bvh.nt) continue;
    const stack = [0];
    while (stack.length) {
      const node = stack.pop() as number;
      if (!segmentMeetsBox(p, q, bvh.bounds, 6 * node)) continue;
      if (bvh.left[node] >= 0) {
        stack.push(bvh.left[node], bvh.left[node] + 1);
        continue;
      }
      for (let i = bvh.first[node]; i < bvh.first[node] + bvh.count[node]; i++) {
        const local = bvh.order[i];
        if (!segmentMeetsBox(p, q, bvh.boxes, 6 * local)) continue;
        const t = ids ? ids[local] : local;
        if (t === own) continue;
        const a = corner(m, t, 0), b = corner(m, t, 1), c = corner(m, t, 2);
        const sp = orient3d(a, b, c, p);
        const sq = orient3d(a, b, c, q);
        if (sp === sq && sp !== 0) continue;
        const e0 = orient3d(p, q, a, b), e1 = orient3d(p, q, b, c), e2 = orient3d(p, q, c, a);
        const positive = e0 > 0 || e1 > 0 || e2 > 0;
        const negative = e0 < 0 || e1 < 0 || e2 < 0;
        if (positive && negative) continue;
        if (sp === 0 && sq !== 0) return ON_SURFACE;
        if (sq === 0 || e0 === 0 || e1 === 0 || e2 === 0) return undefined; // grazes; try another ray
        total += sp < 0 ? 1 : -1; // leaving through the front means p was behind it
      }
    }
  }
  return total;
}

/** Slab test, padded so rounding can only add candidates. */
function segmentMeetsBox(p: Vec3, q: Vec3, box: Float64Array, o: number): boolean {
  let lo = 0, hi = 1;
  for (let k = 0; k < 3; k++) {
    const d = q[k] - p[k];
    const pad = 1e-12 * (Math.abs(p[k]) + Math.abs(q[k]) + 1);
    const mn = box[o + k] - pad, mx = box[o + 3 + k] + pad;
    if (d === 0) {
      if (p[k] < mn || p[k] > mx) return false;
      continue;
    }
    const t0 = (mn - p[k]) / d, t1 = (mx - p[k]) / d;
    lo = Math.max(lo, Math.min(t0, t1) - 1e-12);
    hi = Math.min(hi, Math.max(t0, t1) + 1e-12);
    if (lo > hi) return false;
  }
  return true;
}

export interface Nearest {
  triangle: number;
  distance: number;
  point: Vec3;
}

/** Closest point on the given parts. */
export function nearest(m: Prepared, parts: readonly number[], p: Vec3): Nearest {
  const best: Nearest = { triangle: -1, distance: Infinity, point: p };
  for (const part of parts) search(m, m.partTree(part), p, best);
  return best;
}

function boxDistance(p: Vec3, box: Float64Array, o: number): number {
  const x = Math.max(box[o] - p[0], 0, p[0] - box[o + 3]);
  const y = Math.max(box[o + 1] - p[1], 0, p[1] - box[o + 4]);
  const z = Math.max(box[o + 2] - p[2], 0, p[2] - box[o + 5]);
  return Math.sqrt(x * x + y * y + z * z);
}

function search(m: Prepared, tree: Tree, p: Vec3, best: Nearest): void {
  const { bvh, ids } = tree;
  if (!bvh.nt) return;
  const stack = [0], reach = [boxDistance(p, bvh.bounds, 0)];
  while (stack.length) {
    const node = stack.pop() as number;
    if ((reach.pop() as number) >= best.distance) continue;
    if (bvh.left[node] >= 0) {
      const l = bvh.left[node], r = l + 1;
      const dl = boxDistance(p, bvh.bounds, 6 * l), dr = boxDistance(p, bvh.bounds, 6 * r);
      if (dl < dr) {
        stack.push(r, l);
        reach.push(dr, dl);
      } else {
        stack.push(l, r);
        reach.push(dl, dr);
      }
      continue;
    }
    for (let i = bvh.first[node]; i < bvh.first[node] + bvh.count[node]; i++) {
      const local = bvh.order[i];
      if (boxDistance(p, bvh.boxes, 6 * local) >= best.distance) continue;
      const t = ids ? ids[local] : local;
      const q = closestOnTriangle(p, corner(m, t, 0), corner(m, t, 1), corner(m, t, 2)) as Vec3;
      const d = distance(p, q);
      if (d < best.distance) {
        best.distance = d;
        best.triangle = t;
        best.point = q;
      }
    }
  }
}
