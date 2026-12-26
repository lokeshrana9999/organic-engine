// Fills the ring of surface between the even outer row of a strip and the ragged hole in the mesh around it.
import type { Vec3 } from 'file:///E:/projects/personal/engine/src/contract/types.ts';
import { dist, dot, sub } from 'file:///E:/projects/personal/engine/src/math/vec.ts';
import { toSegment } from './seam.ts';
import { solid } from './union.ts';

export interface Dot {
  p: Vec3;
  normal: Vec3;
}

type Flat = [number, number];

const turn = (a: Flat, b: Flat, c: Flat): number => (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]);

/**
 * Triangles over `row` and then `hole`, both closed, numbered in that order. The ring is laid flat first: how far round the
 * row a point is becomes its angle, its distance from the row how far out it is. That keeps lengths near the row, so
 * triangles that are well shaped there are well shaped on the surface. `sense` is 1 when, seen from outside, the row
 * runs anticlockwise round what it encloses. `apart` says whether two points are on different charts; such edges are avoided.
 * Undefined when the hole does not go round the row in a simple way.
 */
export function fillRing(row: readonly Dot[], hole: readonly Dot[], sense: 1 | -1, apart: (x: number, y: number) => boolean): number[] | undefined {
  const n = row.length, along = [0];
  for (let i = 0; i < n; i++) along.push(along[i] + dist(row[i].p, row[(i + 1) % n].p));
  const R = along[n] / (2 * Math.PI);
  const flat = (t: number, out: number): Flat => [(R + out) * Math.cos(t / R), sense * (R + out) * Math.sin(t / R)];
  const at: Flat[] = row.map((_, i) => flat(along[i], 0));
  for (const h of hole) {
    let best = Infinity, t = 0;
    for (let i = 0; i < n; i++) {
      const j = (i + 1) % n;
      if (dot(h.normal, row[i].normal) < -0.2 && dot(h.normal, row[j].normal) < -0.2) continue; // the other face of something thin
      const near = toSegment(h.p, row[i].p, row[j].p);
      if (near.distance < best) [best, t] = [near.distance, along[i] + near.share * (along[i + 1] - along[i])];
    }
    if (!(best > 0) || best === Infinity) return undefined;
    at.push(flat(t, best));
  }
  const area = (ids: readonly number[]): number => ids.reduce((s, v, i) => s + turn([0, 0], at[v], at[ids[(i + 1) % ids.length]]), 0);
  const inside = row.map((_, i) => i), outside = hole.map((_, i) => n + i);
  if (area(inside) > 0) inside.reverse();
  if (area(outside) < 0) outside.reverse();
  // Once round, no more and no less.
  let wound = 0;
  outside.forEach((v, i) => { const p = at[v], q = at[outside[(i + 1) % outside.length]]; wound += Math.atan2(p[0] * q[1] - p[1] * q[0], p[0] * q[0] + p[1] * q[1]); });
  if (Math.round(wound / (2 * Math.PI)) !== 1) return undefined;

  const order = [...outside, ...inside];
  const triangles = solid.triangulate([outside.map((v) => at[v]), inside.map((v) => at[v])], -1, false).map((t) => [...t].map((i) => order[i]));
  if (triangles.length !== n + hole.length || triangles.some(([a, b, c]) => !(turn(at[a], at[b], at[c]) > 0))) return undefined;
  improve(triangles, at, apart);
  return triangles.flat();
}

/** Flips edges until each pair of triangles is as round as it can be, first of all without edges between points that are `apart`. */
function improve(triangles: number[][], at: readonly Flat[], apart: (x: number, y: number) => boolean): void {
  const cot = (a: number, b: number, c: number): number => {
    const u = sub([...at[b], 0], [...at[a], 0]), w = sub([...at[c], 0], [...at[a], 0]);
    return dot(u, w) / Math.abs(turn(at[a], at[b], at[c]));
  };
  for (let round = 0; round < 50; round++) {
    let flipped = false;
    const edges = new Map<string, number>();
    triangles.forEach((t, i) => { for (let k = 0; k < 3; k++) edges.set(`${t[k]},${t[(k + 1) % 3]}`, i); });
    const touched = new Set<number>();
    for (const [key, i] of edges) {
      const [p, q] = key.split(',').map(Number), j = edges.get(`${q},${p}`);
      if (j === undefined || p > q || touched.has(i) || touched.has(j)) continue;
      const r = triangles[i].find((v) => v !== p && v !== q) as number, s = triangles[j].find((v) => v !== p && v !== q) as number;
      // The new edge must stay inside the two triangles, with room to spare.
      const x = turn(at[r], at[p], at[s]), y = turn(at[s], at[q], at[r]), least = 1e-3 * (x + y);
      if (!(x > least && y > least)) continue;
      const now = apart(p, q), then = apart(r, s);
      if (now === then ? !(cot(r, p, q) + cot(s, q, p) < -1e-9) : then) continue;
      triangles[i] = [r, p, s];
      triangles[j] = [s, q, r];
      touched.add(i).add(j);
      flipped = true;
    }
    if (!flipped) return;
  }
}
