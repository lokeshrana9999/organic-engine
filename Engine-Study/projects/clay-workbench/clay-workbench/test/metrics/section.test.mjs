import { test } from 'node:test';
import assert from 'node:assert/strict';
import { sectionMesh, compareSections } from '../../src/metrics/index.js';
import { grid, join, sphere, move, flip, mesh, rng } from './shapes.mjs';

const length = (pl) => { let s = 0; const n = pl.points.length / 3; for (let i = 0; i < pl.faces.length; i++) { const j = (i + 1) % n; s += Math.hypot(...[0, 1, 2].map((k) => pl.points[3 * j + k] - pl.points[3 * i + k])); } return s; };

test('sphere cut by offset planes: one closed loop on the right circle', () => {
  const m = sphere(5);
  for (const h of [0.37, -0.61, 0.9]) {
    const { polylines, segmentCount } = sectionMesh(m, { point: [0, 0, h], normal: [0, 0, 2] });
    assert.equal(polylines.length, 1);
    const [pl] = polylines;
    assert.ok(pl.closed);
    assert.equal(pl.faces.length, pl.points.length / 3);
    assert.equal(segmentCount, pl.faces.length);
    const r = Math.sqrt(1 - h * h);
    for (let i = 0; i < pl.points.length; i += 3) {
      assert.ok(Math.abs(pl.points[i + 2] - h) < 1e-12);
      assert.ok(Math.abs(Math.hypot(pl.points[i], pl.points[i + 1]) - r) < 2e-3);
    }
    assert.ok(Math.abs(length(pl) - 2 * Math.PI * r) < 2e-3 * 2 * Math.PI * r);
  }
});

test('plane through mesh vertices and edges: no lost, doubled or zero segments', () => {
  const m = sphere(4), { polylines } = sectionMesh(m, { point: [0, 0, 0], normal: [0, 0, 1] }); // equator is an edge loop
  assert.equal(polylines.length, 1);
  assert.ok(polylines[0].closed);
  assert.equal(polylines[0].faces.length, 4 * 16);
  assert.ok(Math.abs(length(polylines[0]) - 2 * Math.PI) < 5e-3);
  // A grid cut exactly along a column of vertices and across every diagonal.
  const g = grid(8, 8);
  const col = sectionMesh(g, { point: [0.5, 0, 0], normal: [1, 0, 0] });
  assert.equal(col.polylines.length, 1);
  assert.equal(col.polylines[0].closed, false);
  assert.equal(col.polylines[0].faces.length, 8);
  assert.equal(col.polylines[0].points.length / 3, 9);
  assert.ok(Math.abs(length(col.polylines[0]) - 1) < 1e-12);
  const dia = sectionMesh(g, { point: [0, 0, 0], normal: [1, -1, 0] });
  assert.equal(dia.polylines.length, 1);
  assert.ok(Math.abs(length(dia.polylines[0]) - Math.SQRT2) < 1e-12);
});

test('reversing the normal through vertices keeps the same curve', () => {
  const g = grid(6, 6, [0, 1], [0, 1], (x, y) => [x, y, 0.1 * Math.sin(3 * x)]);
  for (const s of [1, -1]) assert.ok(Math.abs(length(sectionMesh(g, { point: [0.5, 0, 0], normal: [s, 0, 0] }).polylines[0]) - 1) < 1e-12);
});

test('apex touch and in-plane sheet are reported, not invented', () => {
  const s = sectionMesh(sphere(2), { point: [0, 0, 1], normal: [0, 0, 1] });
  assert.equal(s.segmentCount, 0); assert.equal(s.degenerateChains, 1);
  const g = sectionMesh(grid(3, 3), { point: [0, 0, 0], normal: [0, 0, 1] });
  assert.equal(g.segmentCount, 0); assert.equal(g.coplanarFaces, 18);
});

test('coincident sheets stay separate polylines', () => {
  const g = grid(5, 5), m = join(g, g);
  const { polylines } = sectionMesh(m, { point: [0.43, 0, 0], normal: [1, 0, 0] });
  assert.equal(polylines.length, 2);
  for (const pl of polylines) assert.equal(new Set(Array.from(pl.faces, (f) => m.labels[f])).size, 1);
});

test('non-manifold edge: three sheets give three chains, none lost', () => {
  const m = mesh([[0, 0, 0], [0, 1, 0], [1, 0, 0], [-1, 0, 0], [0, 0, 1]], [[0, 2, 1], [0, 1, 3], [0, 1, 4]]);
  const s = sectionMesh(m, { point: [0, 0.3, 0], normal: [0, 1, 0] });
  assert.equal(s.segmentCount, 3); assert.equal(s.polylines.length, 3);
});

test('compareSections: known offset, both directions, witness', () => {
  const a = sectionMesh(grid(10, 10), { point: [0.33, 0, 0], normal: [1, 0, 0] });
  const b = sectionMesh(move(grid(7, 7), [0, 0, 0.02]), { point: [0.33, 0, 0], normal: [1, 0, 0] });
  const c = compareSections(a, b, { spacing: 0.01 });
  assert.equal(c.status, 'ok');
  for (const k of ['p50', 'p95', 'max']) for (const d of [c.aToB, c.bToA]) assert.ok(Math.abs(d[k] - 0.02) < 1e-12);
  assert.equal(c.aToB.witness.point.length, 3);
  assert.ok(c.aToB.witness.face < 200 && c.aToB.witness.nearestFace < 98);
  assert.equal(c.aToB.samples, 101);
});

test('compareSections is asymmetric where it must be: a bump and a shortened section', () => {
  const cut = { point: [0, 0.5, 0], normal: [0, 1, 0] };
  const flat = sectionMesh(grid(1, 1), cut);
  const bump = sectionMesh(grid(100, 1, [0, 1], [0, 1], (x, y) => [x, y, Math.max(0, 0.05 - Math.abs(x - 0.5))]), cut);
  const c = compareSections(bump, flat, { spacing: 0.003 });
  assert.ok(Math.abs(c.max - 0.05) < 1e-12); // peak is a vertex, found although not on the sampling lattice
  assert.ok(Math.abs(c.aToB.witness.point[0] - 0.5) < 1e-12);
  const half = sectionMesh(grid(4, 1, [0, 0.5]), cut);
  const h = compareSections(half, flat, { spacing: 0.01 });
  assert.ok(h.aToB.max < 1e-15); assert.ok(Math.abs(h.bToA.max - 0.5) < 1e-12); assert.ok(Math.abs(h.max - 0.5) < 1e-12);
});

test('compareSections: empty and label-matched cases cannot pass a limit', () => {
  const cut = { point: [0.4, 0, 0], normal: [1, 0, 0] }, one = grid(4, 4), two = join(one, move(one, [0, 0, 0.01]));
  const none = sectionMesh(one, { point: [9, 0, 0], normal: [1, 0, 0] }), s = sectionMesh(one, cut);
  assert.equal(compareSections(s, none, { spacing: 0.1 }).max, Infinity);
  assert.equal(compareSections(none, none, { spacing: 0.1 }).max <= 1, false);
  const s2 = sectionMesh(two, cut);
  assert.ok(Math.abs(compareSections(s2, s, { spacing: 0.1 }).max - 0.01) < 1e-12);
  const lab = compareSections(s2, s, { spacing: 0.1, labelsA: two.labels, labelsB: new Uint32Array(32) });
  assert.equal(lab.max, Infinity); assert.equal(lab.status, 'unmatched');
});

test('distances match brute force on a wavy pair', () => {
  const cut = { point: [0, 0.31, 0], normal: [0.2, 1, 0.1] };
  const a = sectionMesh(grid(40, 40, [0, 1], [0, 1], (x, y) => [x, y, 0.1 * Math.sin(9 * x + y)]), cut);
  const b = sectionMesh(grid(17, 17, [0, 1], [0, 1], (x, y) => [x, y, 0.1 * Math.sin(9 * x + y)]), cut);
  const c = compareSections(a, b, { spacing: 0.01 }), pb = b.polylines[0].points;
  let max = 0;
  const pa = a.polylines[0].points;
  for (let i = 0; i < pa.length; i += 3) {
    let d = Infinity;
    for (let j = 0; j + 3 < pb.length; j += 3) {
      const u = [0, 1, 2].map((k) => pb[j + 3 + k] - pb[j + k]), w = [0, 1, 2].map((k) => pa[i + k] - pb[j + k]);
      const t = Math.min(1, Math.max(0, (u[0] * w[0] + u[1] * w[1] + u[2] * w[2]) / (u[0] ** 2 + u[1] ** 2 + u[2] ** 2)));
      d = Math.min(d, Math.hypot(...w.map((x, k) => x - u[k] * t)));
    }
    max = Math.max(max, d);
  }
  assert.ok(c.aToB.max >= max - 1e-14 && c.aToB.max < max * 1.2);
});
