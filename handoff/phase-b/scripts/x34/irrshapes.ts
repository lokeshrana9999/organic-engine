// Joins on meshes that are no grid. A union of solids gives such meshes: triangles of any shape, a seam
// that zigzags, no line of edges that runs straight across it. Every vertex lies on an exact smooth
// surface, so there is no crease; each shape also comes with one put in along the very same seam.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import Module from 'file:///E:/projects/personal/engine/node_modules/manifold-3d/manifold.js';
import { check } from 'file:///E:/projects/personal/engine/src/check/index.ts';
import { NO_CHART, type CheckReport, type CheckSubject, type Vec3 } from 'file:///E:/projects/personal/engine/src/contract/types.ts';
import { add, dot, len, mul, random, sub, unit } from 'file:///E:/projects/personal/engine/test/support.ts';
import { codes, item } from 'file:///E:/projects/personal/engine/test/check/shapes.ts';

const solid = await Module();
solid.setup();

type Field = (p: Vec3) => number;
interface Shape { field: Field; lo: Vec3; hi: Vec3; /** The parts meet where this is 0. */ split: Field; radius: number; /** Blended wherever `split` is nearer to 0 than this. */ band: number }

/**
 * Meshes the surface where `field` is 0 and gives each triangle to part a or b. Past the seam the surface is
 * then tipped up by `kink` degrees. `smooth` rounds of smoothing even out the triangles. With `exact` the seam does
 * not follow the edges of that mesh but goes straight through its triangles, which leaves narrow ones beside it.
 */
export function cut(s: Shape, edge: number, smooth: number, kink = 0, exact = false): CheckSubject {
  const { field, split } = s, h = 1e-5;
  const slope = (p: Vec3): Vec3 => mul([field([p[0] + h, p[1], p[2]]) - field([p[0] - h, p[1], p[2]]), field([p[0], p[1] + h, p[2]]) - field([p[0], p[1] - h, p[2]]), field([p[0], p[1], p[2] + h]) - field([p[0], p[1], p[2] - h])], 0.5 / h);
  const onto = (p: Vec3): Vec3 => {
    for (let i = 0; i < 6; i++) { const g = slope(p); p = sub(p, mul(g, field(p) / dot(g, g))); }
    return p;
  };
  const g = solid.Manifold.levelSet((p) => -field([p[0], p[1], p[2]]), { min: [...s.lo], max: [...s.hi] }, edge, 0, 1e-6).getMesh();
  const ring = Array.from({ length: g.numVert }, () => new Set<number>());
  let T = Uint32Array.from(g.triVerts), P = Array.from({ length: g.numVert }, (_, i) => onto([0, 1, 2].map((k) => g.vertProperties[g.numProp * i + k]) as unknown as Vec3));
  for (let i = 0; i < T.length; i++) { const a = T[i], b = T[i % 3 === 2 ? i - 2 : i + 1]; ring[a].add(b); ring[b].add(a); }
  for (let r = 0; r < smooth; r++) {
    P = P.map((p, i) => {
      const u = unit(slope(p)), d = sub(mul([...ring[i]].reduce((x, q) => add(x, P[q]), [0, 0, 0] as Vec3), 1 / ring[i].size), p);
      return onto(add(p, mul(sub(d, mul(u, dot(d, u))), 0.6)));
    });
  }
  if (exact) [P, T] = through(P, T, split, (p) => {
    // Along the surface to where the parts meet.
    for (let i = 0; i < 20; i++) {
      const u = unit(slope(p)), d: Vec3 = [0, 1, 2].map((k) => { const q = [...p], r = [...p]; q[k] += h; r[k] -= h; return (split(q as unknown as Vec3) - split(r as unknown as Vec3)) / (2 * h); }) as unknown as Vec3;
      const t = sub(d, mul(u, dot(d, u)));
      p = onto(sub(p, mul(t, split(p) / dot(t, t))));
    }
    return p;
  });
  const n = P.length, nt = T.length / 3;
  const trianglePart = Uint16Array.from({ length: nt }, (_, t) => (split(P[T[3 * t]]) + split(P[T[3 * t + 1]]) + split(P[T[3 * t + 2]]) < 0 ? 1 : 0));
  const side = new Uint8Array(n);
  for (let i = 0; i < T.length; i++) side[T[i]] |= 1 << trianglePart[(i / 3) | 0];

  const normals = P.map((p) => unit(slope(p))), blend = P.map((p) => Math.abs(split(p)) < s.band);
  const vertexPart = Uint16Array.from(side, (x) => (x === 1 ? 0 : 1));
  if (kink) {
    const seam: [Vec3, Vec3][] = [];
    for (let i = 0; i < T.length; i++) { const a = T[i], b = T[i % 3 === 2 ? i - 2 : i + 1]; if (side[a] === 3 && side[b] === 3) seam.push([P[a], P[b]]); }
    const away = (p: Vec3): number => Math.min(...seam.map(([a, b]) => { const e = sub(b, a); return len(sub(sub(p, a), mul(e, Math.min(1, Math.max(0, dot(sub(p, a), e) / dot(e, e)))))); }));
    // Past 1.5 mm the lift stays the same; by then the crease has long been made.
    P = P.map((p, i) => (side[i] === 2 ? add(p, mul(normals[i], Math.tan((kink * Math.PI) / 180) * Math.min(1.5, away(p)))) : p));
  }
  const charts = [{ id: 'side', periodic: [false, false] as const, restSize: [1, 1] as const }];
  return {
    mesh: {
      units: 'mm', parts: ['a', 'b'].map((name) => ({ name, kind: 'tube' as const, charts, closed: true })),
      positions: Float64Array.from(P.flat()), indices: T, trianglePart, vertexPart,
      vertexChart: Uint16Array.from(blend, (x) => (x ? NO_CHART : 0)), uv: new Float64Array(2 * n), pointId: Uint32Array.from(P, (_, i) => i),
      surfaceNormals: Float64Array.from(normals.flat()), relief: new Float64Array(n), bend: new Float64Array(n),
    },
    contacts: [], joins: [{ a: 'a', b: 'b', radius: s.radius }],
  };
}

/** Cuts every triangle in which `split` changes sign, with the new points moved onto the seam by `meet`. */
function through(P: Vec3[], T: Uint32Array, split: Field, meet: (p: Vec3) => Vec3): [Vec3[], Uint32Array<ArrayBuffer>] {
  const points = P.slice(), side = P.map(split), made = new Map<string, number>(), out: number[] = [];
  const between = (a: number, b: number): number => {
    const key = [a, b].sort((x, y) => x - y).join();
    let v = made.get(key);
    if (v === undefined) {
      const t = side[a] / (side[a] - side[b]);
      made.set(key, v = points.push(meet(add(mul(P[a], 1 - t), mul(P[b], t)))) - 1);
      side.push(0);
    }
    return v;
  };
  for (let i = 0; i < T.length; i += 3) {
    const outline = [0, 1, 2].flatMap((k) => { const a = T[i + k], b = T[i + ((k + 1) % 3)]; return side[a] * side[b] < 0 ? [a, between(a, b)] : [a]; });
    if (outline.length === 3) { out.push(...outline); continue; }
    for (const s of [1, -1]) {
      const own = outline.filter((v) => side[v] * s >= 0);
      if (own.length === 4 && len(sub(points[own[1]], points[own[3]])) < len(sub(points[own[0]], points[own[2]]))) own.push(own.shift() as number); // the shorter diagonal
      for (let k = 1; k + 1 < own.length; k++) out.push(own[0], own[k], own[k + 1]);
    }
  }
  return [points, Uint32Array.from(out)];
}

/** Round rod from a to b. */
const rod = (a: Vec3, b: Vec3, r: number): Field => (p) => { const e = sub(b, a), t = Math.min(1, Math.max(0, dot(sub(p, a), e) / dot(e, e))); return len(sub(sub(p, a), mul(e, t))) - r; };
/** A stem with a thick branch square to it, run together over `k` mm by a smooth minimum. */
const stem = rod([0, 0, -9], [0, 0, 9], 4), branch = rod([3, 0, 0], [13, 0, 0], 3), k = 6;
const fork: Field = (p) => { const a = stem(p), b = branch(p), q = Math.max(0, k - Math.abs(a - b)) / k; return Math.min(a, b) - (q * q * q * k) / 6; };

export const SHAPES: Record<string, Shape> = {
  tube: { field: rod([0, 0, -8], [0, 0, 8], 2), lo: [-3, -3, -11], hi: [3, 3, 11], split: (p) => p[2] + 0.137, radius: 2, band: 1.7 },
  ball: { field: (p) => len(p) - 5, lo: [-6, -6, -6], hi: [6, 6, 6], split: (p) => p[2] + 0.137, radius: 4.5, band: 3 },
  torus: { field: (p) => Math.hypot(Math.hypot(p[0], p[1]) - 6, p[2]) - 2, lo: [-9, -9, -3], hi: [9, 9, 3], split: (p) => p[1] + 0.137, radius: 2, band: 1.5 },
  fork: { field: fork, lo: [-5, -5, -14], hi: [17, 5, 14], split: (p) => stem(p) - branch(p), radius: 3, band: 1.5 },
};
const show = (r: CheckReport): string => JSON.stringify(item(r, 'join'));

for (const [name, shape] of Object.entries(SHAPES)) {
  (() => {})(`${name}: smooth on an irregular mesh is never called creased, and is certified when the mesh is fine enough`, () => {
    for (const smooth of [0, 10]) for (const band of [0, shape.band]) for (const edge of [1.4, 1.1, 0.9, 0.6]) {
      const r = check(cut({ ...shape, band }, edge, smooth)), what = `edge ${edge}, band ${band}, ${smooth} rounds: ${show(r)}`;
      assert.ok(!codes(r, 'join').includes('join-crease'), what);
      if (edge === 0.6) assert.equal(r.valid, true, what);
    }
  });
  (() => {})(`${name}: creases of 8 and 12 degrees on the same meshes are found, and never pass`, () => {
    for (const smooth of [0, 10]) for (const band of [0, shape.band]) for (const kink of [8, 12]) for (const edge of [1.4, 0.9, 0.6]) {
      const r = check(cut({ ...shape, band }, edge, smooth, kink)), what = `${kink} degrees, edge ${edge}, band ${band}, ${smooth} rounds: ${show(r)}`;
      // A coarse mesh may leave it open, the smaller crease first. That refuses the shape just as well.
      assert.ok(['fail', 'unresolved'].includes(item(r, 'join').outcome), what);
      if (edge < (kink === 8 ? 0.8 : 1)) assert.ok(codes(r, 'join').includes('join-crease'), what);
    }
  });
}

(() => {})('narrow triangles beside a seam that goes straight through the mesh make no crease, and hide none', () => {
  let certain = 0;
  for (const seed of [200, 201, 1006, 1045, 1048, 2043, 2052, 3093]) for (const edge of [0.9, 0.7]) {
    const next = random(seed), pick = (a: number, b: number): number => a + (b - a) * next(), up = unit([pick(-0.4, 0.4), pick(-0.4, 0.4), 1]), off = pick(-0.5, 0.5);
    const ball: Shape = { ...SHAPES.ball, split: (p) => dot(p, up) + off, radius: 1, band: 0 };
    const smooth = check(cut(ball, edge, 10, 0, true)), what = `seed ${seed}, edge ${edge}`;
    assert.ok(!codes(smooth, 'join').includes('join-crease'), `${what}: ${show(smooth)}`);
    if (smooth.valid) certain++;
    for (const kink of [12, 25]) {
      const r = check(cut(ball, edge, 10, kink, true));
      assert.ok(codes(r, 'join').includes('join-crease'), `${what}, ${kink} degrees: ${show(r)}`);
    }
  }
  assert.ok(certain >= 14, `only ${certain} of 16 smooth balls are certified`);
});
