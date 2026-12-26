// The crossing search takes shortcuts for speed. Here they are held against the plain exact test on
// every pair, over random meshes full of ties, and against the clock.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { HIT, findHits } from '../../src/check/crossings.ts';
import { prepare } from '../../src/check/prepare.ts';
import { buildTree, pairsOf } from '../../src/check/tree.ts';
import type { Vec3 } from '../../src/contract/types.ts';
import { buildBvh, selfPairs } from '../../vendor/study/gasket/inspect/bvh.js';
import { triangleDistance } from '../../vendor/study/gasket/inspect/distance.js';
import { REL, createRelator } from '../../vendor/study/gasket/inspect/tritri.js';
import { closestOnTriangle, coplanarOverlap } from '../library/truth.ts';
import { random } from '../support.ts';
import { subject, turned, type Piece } from './shapes.ts';

/** Triangles over few lattice points: shared corners, shared edges, coplanar and collinear cases abound. */
function soup(seed: number, size: number, shear: number): Piece {
  const next = random(seed);
  const points: Vec3[] = [];
  const known = new Set<string>();
  while (points.length < 14) {
    const [i, j, k] = [0, 0, 0].map(() => Math.floor(next() * size));
    if (known.has(`${i},${j},${k}`)) continue;
    known.add(`${i},${j},${k}`);
    // The shear gives coordinates that are not exact in binary, so ties become near ties.
    points.push([i + shear * j, j + shear * k * 0.3, k - shear * i * 0.7]);
  }
  const triangles: [number, number, number][] = [];
  while (triangles.length < 40) {
    const t = [0, 0, 0].map(() => Math.floor(next() * points.length)) as [number, number, number];
    if (new Set(t).size === 3) triangles.push(t);
  }
  return { name: 'soup', points, triangles, closed: false };
}

/**
 * Does a triangle of no width lie across the inside of the other one? Area cannot show that, so look
 * at places along its longest side.
 */
function needleAcross(A: [Vec3, Vec3, Vec3], B: [Vec3, Vec3, Vec3]): boolean {
  const gap = (p: Vec3, q: Vec3) => Math.hypot(p[0] - q[0], p[1] - q[1], p[2] - q[2]);
  const toLine = (p: Vec3, a: Vec3, b: Vec3) => { // Heron would lose everything here, so use the foot on the line
    const e = b.map((x, k) => x - a[k]), s = e.reduce((x, y, k) => x + y * (p[k] - a[k]), 0) / e.reduce((x, y) => x + y * y, 0);
    return gap(p, a.map((x, k) => x + s * e[k]) as unknown as Vec3);
  };
  return [[A, B], [B, A]].some(([needle, other]) => {
    const k = [0, 1, 2].reduce((x, y) => (gap(needle[y], needle[(y + 1) % 3]) > gap(needle[x], needle[(x + 1) % 3]) ? y : x));
    const from = needle[k], to = needle[(k + 1) % 3];
    if (toLine(needle[(k + 2) % 3], from, to) > 1e-9) return false;
    return Array.from({ length: 199 }, (_, i) => (i + 1) / 200).filter((s) => {
      const p = from.map((x, d) => x + s * (to[d] - x)) as unknown as Vec3;
      return gap(p, closestOnTriangle(p, other)) < 1e-9 && [0, 1, 2].every((i) => toLine(p, other[i], other[(i + 1) % 3]) > 1e-3);
    }).length >= 2; // one place only would be a needle piercing it
  });
}

test('shortcuts agree with the exact test on every pair', () => {
  let compared = 0, hits = 0;
  for (let seed = 1; seed <= 150; seed++) {
    const m = prepare(subject([soup(seed, seed % 3 === 0 ? 3 : 5, seed % 2 ? 0 : 0.1)]).mesh);
    const { relate } = createRelator({ P: m.P, idx: m.tp, posId: Int32Array.from(m.P, (_, i) => i), axis: m.axis, axisSign: m.axisSign });
    const corners = (ids: number[]) => ids.map((p) => m.P[p]) as [Vec3, Vec3, Vec3];
    const want: string[] = [];
    for (let a = 0; a < m.nt; a++) for (let b = a + 1; b < m.nt; b++) {
      if (m.degenerate[a] || m.degenerate[b]) continue;
      compared++;
      const A = [0, 1, 2].map((k) => m.tp[3 * a + k]), B = [0, 1, 2].map((k) => m.tp[3 * b + k]);
      const shared = A.filter((p) => B.includes(p)).length;
      const r = relate(a, b);
      let kind: number | null = r === REL.CROSS ? HIT.cross : r === REL.AREA ? HIT.overlap : r === REL.DISJOINT ? null : HIT.touch;
      if (shared === 1 && r === REL.POINT) kind = null;
      if (shared === 2 && r === REL.SEGMENT) kind = null;
      if (shared === 0 && r === REL.DISJOINT && triangleDistance(A.map((p) => m.P[p]), B.map((p) => m.P[p])).distance <= 1e-6) kind = HIT.near;
      // Neighbours folded shut to within rounding: exactly apart, but nothing a mesh may contain.
      if (shared > 0 && kind === null && coplanarOverlap(corners(A), corners(B)) > 1e-9) kind = HIT.near;
      if (shared > 0 && kind === null && needleAcross(corners(A), corners(B))) kind = HIT.near;
      if (kind !== null) want.push(`${a},${b},${kind}`);
    }
    const got = findHits(m).data;
    const list: string[] = [];
    for (let i = 0; i < got.length; i += 3) list.push(got.slice(i, i + 3).join());
    assert.deepEqual(list.sort(), want.sort(), `seed ${seed}`);
    hits += want.length;
  }
  assert.ok(compared > 50_000 && hits > 5_000, `the test must bite: ${compared} pairs, ${hits} hits`);
});

test('the box tree and its pairs are those of the vendored code', () => {
  const next = random(5), soup = (n: number, spread: number, size: number): Float64Array => Float64Array.from({ length: 6 * n }, () => 0).map((_, i, a) => { const k = i % 6; if (k >= 3) return a[i]; const lo = Math.round(next() * spread) / 4; a[i + 3] = lo + size * next(); return lo; });
  // Coarse coordinates put many centres at one place, so the lopsided splits are met too.
  for (const [n, spread, size] of [[1, 4, 1], [5, 4, 1], [300, 40, 1], [3000, 400, 3], [500, 0, 2]]) {
    const boxes = soup(n, spread, size), mine = buildTree(boxes), theirs = buildBvh(boxes);
    for (const key of ['order', 'bounds', 'left', 'first', 'count'] as const) assert.deepEqual(mine[key], theirs[key], `${n} boxes: ${key}`);
    const sorted = (p: { pairs: Int32Array; count: number }): string => Array.from({ length: p.count }, (_, i) => `${p.pairs[2 * i]},${p.pairs[2 * i + 1]}`).sort().join(' ');
    assert.equal(sorted(pairsOf(mine, 1e-3)), sorted(selfPairs(theirs, 1e-3) as { pairs: Int32Array; count: number }));
  }
});

test('40,000 triangles within 200 ms', () => {
  const rows = 200;
  const wavy = turned('stem', Array.from({ length: rows }, (_, i): [number, number] => [5 + Math.sin(i / 9), i * 0.3]), 100, true, true);
  const { mesh } = subject([wavy]);
  assert.equal(mesh.indices.length / 3, 40_000);
  const times: number[] = [];
  for (let i = 0; i < 5; i++) {
    const start = performance.now();
    assert.equal(findHits(prepare(mesh)).count, 0);
    times.push(performance.now() - start);
  }
  // The best of five, so another busy program does not decide the result.
  assert.ok(Math.min(...times) <= 200, `took ${times.map((t) => t.toFixed(0)).join(', ')} ms`);
});
