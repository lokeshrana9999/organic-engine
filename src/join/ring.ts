// Fills the ring of surface between the even outer row of a strip and the ragged hole in the mesh around it.
import type { Vec3 } from '../contract/types.ts';
import { cross, dist, dot, len, sub } from '../math/vec.ts';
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
  for (const lift of LIFTS) {
    const made = fill(row, hole, sense, apart, lift);
    if (made) return made;
  }
  // Round something thin, points of the hole may come to lie a little behind the one before. As a last way they are led once round without that.
  for (const lift of LIFTS) {
    const made = fill(row, hole, sense, apart, lift, true);
    if (made) return made;
  }
  return undefined;
}

/** Share of the mean step between points by which those that would lie behind each other are kept apart. */
const APART = 0.05;
/** Places round a circle of length `whole`, once round in order, moved as little as it takes so that none lies behind the one before. */
function onward(t: readonly number[], whole: number): number[] {
  const wrap = (d: number): number => d - whole * Math.round(d / whole), run = [t[0]];
  for (let i = 1; i < t.length; i++) run.push(run[i - 1] + wrap(t[i] - t[i - 1]));
  if (Math.sign(run.at(-1)! + wrap(t[0] - t.at(-1)!) - run[0]) < 0) return onward(t.toReversed(), whole).reverse();
  const step = (APART * whole) / t.length, blocks: { sum: number; many: number }[] = [];
  run.forEach((x, i) => {
    let b = { sum: x - i * step, many: 1 };
    for (let last = blocks.at(-1); last && last.sum / last.many > b.sum / b.many; last = blocks.at(-1)) { blocks.pop(); b = { sum: b.sum + last.sum, many: b.many + last.many }; }
    blocks.push(b);
  });
  return blocks.flatMap(({ sum, many }) => new Array<number>(many).fill(sum / many)).map((x, i) => x + i * step);
}

/**
 * How many times further out than it is the hole is laid, tried in turn. A long edge of the hole that goes round something
 * thin, such as the rim of a leaf, cuts across the row's circle when the hole lies close to it.
 */
const LIFTS = [1, 1.5, 2.5, 4];

function fill(row: readonly Dot[], hole: readonly Dot[], sense: 1 | -1, apart: (x: number, y: number) => boolean, lift: number, level = false): number[] | undefined {
  const n = row.length, along = [0];
  for (let i = 0; i < n; i++) along.push(along[i] + dist(row[i].p, row[(i + 1) % n].p));
  const R = along[n] / (2 * Math.PI);
  const flat = (t: number, out: number): Flat => [(R + out) * Math.cos(t / R), sense * (R + out) * Math.sin(t / R)];
  const at: Flat[] = row.map((_, i) => flat(along[i], 0));
  const round: number[] = [], far: number[] = [];
  for (const h of hole) {
    let best = Infinity, t = 0;
    for (let i = 0; i < n; i++) {
      const j = (i + 1) % n;
      if (dot(h.normal, row[i].normal) < -0.2 && dot(h.normal, row[j].normal) < -0.2) continue; // the other face of something thin
      const near = toSegment(h.p, row[i].p, row[j].p);
      if (near.distance < best) [best, t] = [near.distance, along[i] + near.share * (along[i + 1] - along[i])];
    }
    if (!(best > 0) || best === Infinity) return undefined;
    round.push(t);
    far.push(lift * best);
  }
  (level ? onward(round, along[n]) : round).forEach((t, i) => at.push(flat(t, far[i])));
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
  settle(triangles, [...row, ...hole]);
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

/**
 * Laying the ring flat bends it, and a flat sliver may come out turned over on the real surface. Such a triangle is
 * mended by flipping one of its edges, wherever that leaves the worse of the two triangles better than before.
 */
function settle(triangles: number[][], dots: readonly Dot[]): void {
  /** Height over longest side, below 0 when it faces against the surface. */
  const shape = ([a, b, c]: number[]): number => {
    const [p, q, r] = [dots[a].p, dots[b].p, dots[c].p], n = cross(sub(q, p), sub(r, p)), long = Math.max(dist(p, q), dist(q, r), dist(r, p));
    const facing = Math.min(...[a, b, c].map((i) => dot(n, dots[i].normal))) / (len(n) || 1);
    return (len(n) / (long * long)) * (facing > 0.1 ? 1 : -1);
  };
  const edges = new Map<string, number>();
  const note = (i: number): void => { const t = triangles[i]; for (let k = 0; k < 3; k++) edges.set(`${t[k]},${t[(k + 1) % 3]}`, i); };
  const forget = (i: number): void => { const t = triangles[i]; for (let k = 0; k < 3; k++) edges.delete(`${t[k]},${t[(k + 1) % 3]}`); };
  triangles.forEach((_, i) => note(i));
  for (let round = 0; round < 20; round++) {
    let mended = false;
    for (let i = 0; i < triangles.length; i++) {
      const own = shape(triangles[i]);
      if (own > LEAST_SHAPE) continue;
      let best: { j: number; one: number[]; two: number[] } | undefined, most = 0;
      for (let k = 0; k < 3; k++) {
        const p = triangles[i][k], q = triangles[i][(k + 1) % 3], r = triangles[i][(k + 2) % 3], j = edges.get(`${q},${p}`);
        if (j === undefined) continue;
        const s = triangles[j].find((v) => v !== p && v !== q) as number;
        if (edges.has(`${r},${s}`) || edges.has(`${s},${r}`)) continue;
        const one = [r, p, s], two = [s, q, r], gain = Math.min(shape(one), shape(two)) - Math.min(own, shape(triangles[j]));
        if (gain > Math.max(most, 1e-6)) [best, most] = [{ j, one, two }, gain];
      }
      if (!best) continue;
      forget(i);
      forget(best.j);
      triangles[i] = best.one;
      triangles[best.j] = best.two;
      note(i);
      note(best.j);
      mended = true;
    }
    if (!mended) return;
  }
}

/** A triangle this flat, as height over longest side, is looked at again. */
const LEAST_SHAPE = 0.02;
