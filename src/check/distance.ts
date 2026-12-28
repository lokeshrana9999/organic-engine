// The least distance between two parts of a mesh, or two sets of its triangles, triangle against triangle. It says nothing about whether a mesh is valid.
import type { Mesh, Vec3 } from '../contract/types.ts';
import { closestOnTriangle } from '../../vendor/study/gasket/inspect/distance.js';
import { corner, prepare, type Prepared } from './prepare.ts';
import { buildTree, type BoxTree } from './tree.ts';
import { add, cross, distance, dot, scale, sub } from './vec.ts';

export interface Apart { mm: number; /** The two places that are this far from each other. */ at: readonly [Vec3, Vec3] }

/** Least distance between two sets of mesh parts, by name. 0 where they touch or cross. Undefined when one of them has no triangles. */
export function distanceBetween(mesh: Mesh, a: readonly string[], b: readonly string[]): Apart | undefined { return distancesIn(mesh)(a, b); }

/** The same for many pairs of one mesh. With `within`, a pair that is further apart than that gives undefined, which is quicker to find out. */
export function distancesIn(mesh: Mesh): (a: readonly string[], b: readonly string[], within?: number) => Apart | undefined {
  const m = prepare(mesh), own = (names: readonly string[]): number[] => names.map((n) => m.partIndex.get(n)).filter((i) => i !== undefined);
  return (a, b, within = Infinity) => {
    const best: { mm: number; at: readonly [Vec3, Vec3] | undefined } = { mm: within * (1 + 1e-12) + 1e-12, at: undefined };
    for (const p of own(a)) for (const q of own(b)) between(m, m.partTree(p), m.partTree(q), best);
    return best.at && { mm: best.mm, at: best.at };
  };
}

/** The same between two sets of triangles, by their numbers. */
export function distanceOfTriangles(m: Prepared, a: readonly number[], b: readonly number[]): Apart | undefined {
  const best: { mm: number; at: readonly [Vec3, Vec3] | undefined } = { mm: Infinity, at: undefined };
  const tree = (list: readonly number[]): Branch => ({ bvh: buildTree(Float64Array.from(list.flatMap((t) => [...m.boxes.subarray(6 * t, 6 * t + 6)]))), ids: Int32Array.from(list) });
  between(m, tree(a), tree(b), best);
  return best.at && { mm: best.mm, at: best.at };
}

/** Distance between two boxes of two trees. */
const gap = (s: Float64Array, i: number, t: Float64Array, j: number): number => {
  let sum = 0;
  for (let k = 0; k < 3; k++) sum += Math.max(0, s[6 * i + k] - t[6 * j + 3 + k], t[6 * j + k] - s[6 * i + 3 + k]) ** 2;
  return Math.sqrt(sum);
};

type Branch = ReturnType<Prepared['partTree']>;
function between(m: Prepared, one: Branch, two: Branch, best: { mm: number; at: readonly [Vec3, Vec3] | undefined }): void {
  const S = one.bvh, T = two.bvh;
  if (!S.nt || !T.nt) return;
  const stack: [number, number, number][] = [[0, 0, gap(S.bounds, 0, T.bounds, 0)]];
  const widest = (t: BoxTree, n: number): number => Math.max(...[0, 1, 2].map((k) => t.bounds[6 * n + 3 + k] - t.bounds[6 * n + k]));
  while (stack.length && best.mm > 0) {
    const [i, j, d] = stack.pop()!;
    if (d >= best.mm) continue;
    const splitsI = S.left[i] >= 0 && (T.left[j] < 0 || widest(S, i) >= widest(T, j));
    if (splitsI || T.left[j] >= 0) {
      const next = (splitsI ? [[S.left[i], j], [S.left[i] + 1, j]] : [[i, T.left[j]], [i, T.left[j] + 1]]).map(([x, y]) => [x, y, gap(S.bounds, x, T.bounds, y)] as [number, number, number]);
      // The closer pair is looked at first.
      stack.push(...next.sort((x, y) => y[2] - x[2]));
      continue;
    }
    for (let x = S.first[i]; x < S.first[i] + S.count[i]; x++) for (let y = T.first[j]; y < T.first[j] + T.count[j]; y++) {
      if (gap(S.boxes, S.order[x], T.boxes, T.order[y]) >= best.mm) continue;
      const t = one.ids ? one.ids[S.order[x]] : S.order[x], u = two.ids ? two.ids[T.order[y]] : T.order[y];
      triangles([0, 1, 2].map((k) => corner(m, t, k)), [0, 1, 2].map((k) => corner(m, u, k)), best);
    }
  }
}

function triangles(a: readonly Vec3[], b: readonly Vec3[], best: { mm: number; at: readonly [Vec3, Vec3] | undefined }): void {
  const take = (x: Vec3, y: Vec3): void => { const d = distance(x, y); if (d < best.mm) { best.mm = d; best.at = [x, y]; } };
  for (const p of a) take(p, closestOnTriangle(p, b[0], b[1], b[2]) as Vec3);
  for (const p of b) take(closestOnTriangle(p, a[0], a[1], a[2]) as Vec3, p);
  for (let i = 0; i < 3; i++) for (let j = 0; j < 3; j++) take(...closestOnLines(a[i], a[(i + 1) % 3], b[j], b[(j + 1) % 3]));
  for (let i = 0; i < 3; i++) for (const [line, other] of [[a, b], [b, a]]) { const p = pierced(line[i], line[(i + 1) % 3], other); if (p) take(p, p); }
}

/** The closest places on two stretches of line. */
function closestOnLines(p: Vec3, p2: Vec3, q: Vec3, q2: Vec3): [Vec3, Vec3] {
  const d = sub(p2, p), e = sub(q2, q), r = sub(p, q), a = dot(d, d), c = dot(e, e), f = dot(e, r), g = dot(d, r), b = dot(d, e), wide = a * c - b * b, held = (x: number): number => Math.min(1, Math.max(0, x));
  if (!(a > 0) || !(c > 0)) { const t = c > 0 ? held(f / c) : 0, s = a > 0 ? held(-g / a) : 0; return [add(p, scale(d, s)), add(q, scale(e, t))]; }
  let s = wide > 1e-12 * a * c ? held((b * f - g * c) / wide) : 0, t = (b * s + f) / c;
  if (t < 0 || t > 1) { t = held(t); s = held((b * t - g) / a); }
  return [add(p, scale(d, s)), add(q, scale(e, t))];
}

/** Where a stretch of line goes through a triangle. */
function pierced(p: Vec3, q: Vec3, t: readonly Vec3[]): Vec3 | undefined {
  const e = sub(t[1], t[0]), f = sub(t[2], t[0]), d = sub(q, p), h = cross(d, f), det = dot(e, h);
  if (det === 0) return undefined;
  const s = sub(p, t[0]), u = dot(s, h) / det, k = cross(s, e), v = dot(d, k) / det, w = dot(f, k) / det;
  return u >= 0 && v >= 0 && u + v <= 1 && w >= 0 && w <= 1 ? add(p, scale(d, w)) : undefined;
}
