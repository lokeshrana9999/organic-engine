// Which way surfaces near each other face, proven for a whole stretch of time.
//
// The contact certificate (interval-contact.ts) moves the surfaces apart by a small distance. Where a
// part is thinner than that, the move could undo more than a rest: a sheet lifted off something that
// had already come out on its far side. So the move is only allowed up to a distance at which
//   1. no two faces of the two parts that look the same way lie over each other that close, which keeps
//      a point of one part that lies inside the other nearer to the face it came in by. Side walls that
//      overlap by a strip no wider than the resting mark do not count: a resting part sinks in that far. Nor
//      do faces that both look towards the way out when the parts are pushed apart in one piece, and
//   2. no crossing lies where both parts are that thin, as when a thorn's tip pokes through a leaf.
// Both are bounds over time, not samples: a triangle's normal is a quadratic in time, and along a
// fixed direction the gap between two triangles whose corners move on straight lines is concave.
import { MARKS } from '../contract/types.ts';
import type { MovingMesh, Point } from './interval-body.ts';
import { pointAt } from './interval-body.ts';
import { triangleDistance } from '../../vendor/study/gasket/inspect/distance.js';

/** Cosine from which two faces count as looking the same way, or opposite ways. As in the still check. */
const ALIKE = 0.1;
/** The same for opposite faces that run within 30 degrees of parallel. */
const PARALLEL = Math.cos(Math.PI / 6);
/** Shortest stretch of time that is still split. */
const SHORTEST = 2 ** -12;

type Triangle = [Point, Point, Point];
const at = (m: MovingMesh, t: number, u: number): Triangle =>
  [0, 1, 2].map((k) => pointAt(m.p0, m.p1, m.indices[3 * t + k], u)) as Triangle;
const dot = (a: Point, b: Point): number => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const edges = (t: Triangle): [Point, Point] =>
  [[t[1][0] - t[0][0], t[1][1] - t[0][1], t[1][2] - t[0][2]], [t[2][0] - t[0][0], t[2][1] - t[0][1], t[2][2] - t[0][2]]];
const cross = (a: Point, b: Point): Point => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];

/** Control vectors of the normal between two times: it stays within their hull. */
function normals(from: Triangle, to: Triangle): [Point, Point, Point] {
  const [e, f] = edges(from), [g, h] = edges(to), p = cross(e, h), q = cross(g, f);
  return [cross(e, f), [(p[0] + q[0]) / 2, (p[1] + q[1]) / 2, (p[2] + q[2]) / 2], cross(g, h)];
}

/** Least length of a vector in the hull of these, or 0 when that cannot be told cheaply. */
function shortest(n: [Point, Point, Point]): number {
  const s: Point = [n[0][0] + 2 * n[1][0] + n[2][0], n[0][1] + 2 * n[1][1] + n[2][1], n[0][2] + 2 * n[1][2] + n[2][2]];
  const l = Math.hypot(...s);
  return l > 0 ? Math.max(0, Math.min(...n.map((x) => dot(x, s))) / l) : 0;
}

/** Gap between two triangles along a unit direction from b to a. Negative when they overlap along it. */
const gapAlong = (a: Triangle, b: Triangle, d: Point): number =>
  Math.min(...a.map((p) => dot(p, d))) - Math.max(...b.map((p) => dot(p, d)));

/**
 * Do the triangles overlap by no more than the resting mark, seen along some side of theirs, all the
 * way from the start to the end? Triangles hardly wider than the mark never count as such: a fine
 * mesh is made of nothing else.
 */
function onlyStrip(A: Triangle, B: Triangle, ends: readonly (readonly [Triangle, Triangle])[]): boolean {
  const wide = (own: Triangle, k: number, d: Point): boolean => {
    let lo = 0, hi = 0;
    for (let i = 1; i < 3; i++) {
      if (dot(own[i], d) < dot(own[lo], d)) lo = i;
      if (dot(own[i], d) > dot(own[hi], d)) hi = i;
    }
    // The difference of two fixed corners is linear in time.
    return ends.every((e) => dot(e[k][hi], d) - dot(e[k][lo], d) > 2 * MARKS.restingDepth);
  };
  for (const own of [A, B]) {
    const n = cross(...edges(own));
    for (let k = 0; k < 3; k++) {
      const p = own[k], q = own[(k + 1) % 3], out = cross([q[0] - p[0], q[1] - p[1], q[2] - p[2]], n), l = Math.hypot(...out);
      if (!(l > 0)) continue;
      for (const sign of [1 / l, -1 / l]) {
        const d: Point = [sign * out[0], sign * out[1], sign * out[2]];
        if (ends.every(([a, b]) => gapAlong(a, b, d) >= -MARKS.restingDepth) && wide(A, 0, d) && wide(B, 1, d)) return true;
      }
    }
  }
  return false;
}

/**
 * The first time in [0, end] from which triangles i and j may come closer than `level` while looking
 * the same way (or opposite ways, or within 30 degrees of exactly opposite ways: 'parallel'). Infinity when
 * they are proven not to.
 */
export function firstClose(m: MovingMesh, i: number, j: number, way: 'same' | 'opposite' | 'parallel', level: number, end: number, spend: (n: number) => void): number {
  const sign = way === 'same' ? 1 : -1, least = way === 'parallel' ? PARALLEL : ALIKE;
  const search = (u0: number, u1: number, A0: Triangle, B0: Triangle, A1: Triangle, B1: Triangle): number => {
    spend(1);
    // 1. Never facing that way on this stretch?
    const n = normals(A0, A1), k = normals(B0, B1);
    let most = -Infinity;
    for (const x of n) for (const y of k) most = Math.max(most, sign * dot(x, y));
    if (most <= least * shortest(n) * shortest(k)) return Infinity;
    // 2. Never that close?
    const middle = (u0 + u1) / 2, A = at(m, i, middle), B = at(m, j, middle);
    const { p, q, distance } = triangleDistance(A, B) as { p: Point; q: Point; distance: number };
    if (distance > level) {
      const d: Point = [(p[0] - q[0]) / distance, (p[1] - q[1]) / distance, (p[2] - q[2]) / distance];
      if (Math.min(gapAlong(A0, B0, d), gapAlong(A1, B1, d)) > level) return Infinity;
    }
    if (way === 'same' && onlyStrip(A, B, [[A0, B0], [A1, B1]])) return Infinity;
    if (u1 - u0 <= SHORTEST) return u0;
    const left = search(u0, middle, A0, B0, A, B);
    return left < Infinity ? left : search(middle, u1, A, B, A1, B1);
  };
  return search(0, end, at(m, i, 0), at(m, j, 0), at(m, i, end), at(m, j, end));
}

/**
 * Does triangle t look along `sign` times the push all the way from 0 to `end`? The push goes evenly from its
 * first vector to its second, so the products of the control vectors bound every instant.
 */
export function looksTowards(m: MovingMesh, t: number, push: readonly [Point, Point], sign: 1 | -1, end: number): boolean {
  return normals(at(m, t, 0), at(m, t, end)).every((n) => push.every((d) => sign * dot(n, d) >= 0));
}
