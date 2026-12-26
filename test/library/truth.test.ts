// Proves that every library case is what it says it is, by plain measurement and without the checker.

import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { test } from 'node:test';
import type { CheckSubject, Vec3 } from '../../src/contract/types.ts';
import { cases } from './index.ts';
import { chartDistance, closestOnTriangle, coplanarOverlap, crossingLength, crossings, truth, triangleDistance, winding } from './truth.ts';

const near = (got: number, want: number, tol: number, what: string) => assert.ok(Math.abs(got - want) <= tol, `${what}: got ${got}, drawn as ${want}`);

test('the measuring tools give known answers', () => {
  const flat: [Vec3, Vec3, Vec3] = [[0, 0, 0], [4, 0, 0], [0, 4, 0]];
  const up = (x: number, z: number): [Vec3, Vec3, Vec3] => [[x, 1, z], [x, 2, z], [x, 1, z + 2]];
  near(crossingLength(flat, up(1, -1)), 0.5, 1e-12, 'upright triangle cut halfway up its height');
  assert.equal(crossingLength(flat, up(1, 0)), 0, 'standing on the face is not crossing');
  assert.equal(crossingLength(flat, up(5, -1)), 0, 'beside the face');
  near(coplanarOverlap(flat, [[0, 0, 0], [2, 0, 0], [0, 2, 0]]), 2, 1e-12, 'small triangle inside a large one');
  assert.equal(coplanarOverlap(flat, [[5, 0, 0], [7, 0, 0], [5, 2, 0]]), 0);
  near(triangleDistance(flat, up(1, 0.3)), 0.3, 1e-12, 'hovering');
  near(triangleDistance([[-1, 0, 0], [1, 0, 0], [0, -1, -1]], [[0, -1, 0.4], [0, 1, 0.4], [1, 0, 2]]), 0.4, 1e-12, 'edge over edge');
  assert.deepEqual(closestOnTriangle([-1, 1, 3], flat), [0, 1, 0]);
  const cube = cases.find((c) => c.id === 'brick')!.build().mesh, T: [Vec3, Vec3, Vec3][] = [];
  const at = (i: number): Vec3 => [cube.positions[3 * i], cube.positions[3 * i + 1], cube.positions[3 * i + 2]];
  for (let t = 0; t < cube.indices.length; t += 3) T.push([at(cube.indices[t]), at(cube.indices[t + 1]), at(cube.indices[t + 2])]);
  near(winding([0.1, 0.2, 0.3], T), 1, 1e-9, 'inside');
  near(winding([0.1, 0.2, 9], T), 0, 1e-9, 'outside');
});

test('ids are unique, every case explains itself and there are at least 60', () => {
  assert.equal(new Set(cases.map((c) => c.id)).size, cases.length);
  assert.ok(cases.every((c) => c.why.length > 10));
  assert.ok(cases.length >= 60);
});

const bytes = (s: CheckSubject) => {
  const h = createHash('sha256').update(JSON.stringify([s.mesh.parts, s.contacts, s.joins, s.caps ?? null, s.bones ?? null]));
  const m = s.mesh;
  for (const a of [m.positions, m.indices, m.trianglePart, m.vertexPart, m.vertexChart, m.uv, m.pointId, m.surfaceNormals, m.relief, m.bend]) h.update(new Uint8Array(a.buffer, a.byteOffset, a.byteLength));
  return h.digest('hex');
};

for (const c of cases) {
  test(`truth: ${c.id}`, () => {
    const s = c.build(), t = truth(s), m = s.mesh, n = m.vertexPart.length;
    assert.equal(bytes(c.build()), bytes(s), 'the same case gives the same bytes');
    for (const [a, k] of [[m.positions, 3], [m.surfaceNormals, 3], [m.uv, 2], [m.vertexChart, 1], [m.pointId, 1], [m.relief, 1], [m.bend, 1]] as const) assert.equal(a.length, k * n);
    assert.equal(m.trianglePart.length * 3, m.indices.length);
    for (let i = 0; i < n; i++) near(Math.hypot(m.surfaceNormals[3 * i], m.surfaceNormals[3 * i + 1], m.surfaceNormals[3 * i + 2]), 1, 1e-9, `normal ${i}`);

    const facts = JSON.stringify({ ...t, crossings: t.crossings && { ...t.crossings, between: [...t.crossings.between] } });
    assert.equal(t.failing.length === 0, c.expect.valid, facts);
    for (const name of c.expect.failing ?? []) assert.ok(t.failing.includes(name), `${name}: ${facts}`);
    for (const e of c.expect.contacts ?? []) assert.equal(t.pairs.find((p) => (p.a === e.a && p.b === e.b) || (p.a === e.b && p.b === e.a))?.state, e.state, facts);

    const d = c.designed ?? {};
    if (d.depthMm !== undefined) near(t.pairs[0].depth, d.depthMm, 1e-6, 'depth');
    if (d.gapMm !== undefined) near(t.pairs[0].gap, d.gapMm, 1e-6, 'gap');
    if (d.bandMm !== undefined) near(t.joins[0].band, d.bandMm, 1e-6, 'band');
    // A coarse row spans 0.2 rad, where a tangent through three points is off by about a degree.
    if (d.joinDeg !== undefined) near(t.joins[0].angle, d.joinDeg, 1.5, 'join angle');
    // Facets of a coarse arc sit slightly closer together than the exact faces.
    if (d.thicknessMm !== undefined) near(chartDistance(s, 'leaf', 'top', 'bottom'), d.thicknessMm, 0.005, 'thickness');
  });
}

test('the rolled leaf keeps air between its turns', () => {
  const s = cases.find((c) => c.id === 'leaf-curled-tight')!.build();
  // The nearest approach of outside to inside is the gap, since the wall itself is thicker.
  const gap = chartDistance(s, 'leaf', 'top', 'bottom');
  assert.ok(gap > 0.08 && gap < 0.11, `gap ${gap}`);
});

test('clay crossings match the published audit', () => {
  // Counts from Engine-Study/reports/IMPLEMENTATION-AUDIT.md; 1.1 is from experiments/out/clay-selfcross.json.
  const published: Record<string, number> = { 0.3: 0, 0.5: 14, 0.8: 450, 1.1: 645, 1.4: 957 };
  for (const [strength, count] of Object.entries(published)) {
    const got = crossings(cases.find((c) => c.id === `clay-sleeve-${strength}`)!.build()).self;
    assert.equal(got, count, `strength ${strength}`);
  }
});
