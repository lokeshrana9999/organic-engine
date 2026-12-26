// Meshes made from the exact surface, putting parts together, and relief.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { Carrier, DetailLayer, Mesh, Vec3 } from '../../src/contract/types.ts';
import { NO_CHART } from '../../src/contract/types.ts';
import { makeBulk, makeSheet, makeTube } from '../../src/carriers/index.ts';
import { applyRelief, assemble } from '../../src/mesh/index.ts';
import { dist, dot, mad, sub } from '../../src/math/vec.ts';
import { SHAPES, built, corner, crossings, measure, normalAt } from './shapes.ts';
import { random } from '../support.ts';

const bytes = (m: Mesh) => [m.positions, m.indices, m.trianglePart, m.vertexPart, m.vertexChart, m.uv, m.pointId, m.surfaceNormals, m.relief, m.bend]
  .map((a) => Buffer.from(a.buffer, a.byteOffset, a.byteLength).toString('base64'));

function checkShell(m: Mesh, what: string) {
  const f = measure(m);
  assert.equal(f.openEdges, 0, `${what}: open or badly wound edges`);
  assert.equal(f.euler, 2, `${what}: not one closed shell`);
  assert.ok(f.volume > 0, `${what}: inside out`);
  assert.ok(f.thinnest > 1e-3, `${what}: degenerate triangle, height over longest edge ${f.thinnest}`);
  assert.ok(f.leastFacing > 0.19, `${what}: a triangle leans off its surface, cosine ${f.leastFacing}`);
  assert.equal(f.weldGap, 0, `${what}: welded vertices apart`);
}

for (const [name, make] of Object.entries(SHAPES)) {
  test(`${name}: meshes are closed, consistently wound and free of degenerate triangles`, () => {
    const c = make();
    for (const edge of [15, 6, 2.5, 1.1]) checkShell(c.tessellate(edge), `edge ${edge}`);
  });

  test(`${name}: the mesh does not cross itself`, () => {
    const c = make();
    for (const edge of [6, 2]) assert.equal(crossings(c.tessellate(edge)), 0, `edge ${edge}`);
  });

  test(`${name}: every vertex address evaluates back to its vertex`, () => {
    const c = make(), m = c.tessellate(2);
    assert.equal(m.parts.length, 1);
    assert.equal(m.parts[0].name, c.part);
    for (let i = 0; i < m.pointId.length; i++) {
      const chart = m.parts[0].charts[m.vertexChart[i]], p = c.evaluate(chart.id, m.uv[2 * i], m.uv[2 * i + 1]);
      const off = dist(p.point, corner(m, i));
      assert.ok(off < 1e-9, `vertex ${i} on ${chart.id} is ${off} mm from its address`);
      assert.deepEqual(normalAt(m, i), [...p.normal]);
      assert.equal(m.bend[i], Math.max(0, p.curvature[0], p.curvature[1]));
      assert.equal(m.relief[i], 0);
    }
  });

  test(`${name}: the same input gives the same bytes`, () => {
    const c = make();
    assert.deepEqual(bytes(c.tessellate(2)), bytes(c.tessellate(2)));
    assert.deepEqual(bytes(make().tessellate(2)), bytes(c.tessellate(2)));
  });
}

/** Largest distance, along the normal, between a triangle's middle and the surface. */
function deviation(c: Carrier, m: Mesh): number {
  let most = 0;
  for (let t = 0; t < m.indices.length; t += 3) {
    const ids = [m.indices[t], m.indices[t + 1], m.indices[t + 2]], third = (f: (i: number) => number) => (f(ids[0]) + f(ids[1]) + f(ids[2])) / 3;
    const middle: Vec3 = [third((i) => m.positions[3 * i]), third((i) => m.positions[3 * i + 1]), third((i) => m.positions[3 * i + 2])];
    const p = c.evaluate(m.parts[0].charts[m.vertexChart[ids[0]]].id, third((i) => m.uv[2 * i]), third((i) => m.uv[2 * i + 1]));
    most = Math.max(most, Math.abs(dot(sub(middle, p.point), p.normal)));
  }
  return most;
}

test('meshes converge to the exact surface as the edge shrinks', () => {
  // Small shapes, so that even the rim's bead is resolved by the finest edge.
  const shapes: Carrier[] = [
    built(makeTube({ part: 'stem', points: [[0, 0, 0], [2, 0, 6], [0, 1, 12]], radius: [[0, 1.6], [1, 0.8]], oval: [[0, 1], [1, 0.7]] })),
    built(makeBulk({ part: 'pad', spine: [[0, 0, 0], [0, 0, 6]], sections: [{ at: 0.6, width: 8, height: 7 }] })),
    built(makeSheet({
      part: 'leaf', length: 10, width: [[0.4, 5]], thickness: 1, bend: 60, cup: 30, curl: { left: 30 },
      base: { position: [0, 0, 0], direction: [1, 0, 0], facing: [0, 0, 1] },
    })),
  ];
  for (const c of shapes) {
    const off = [0.8, 0.4, 0.2, 0.1].map((edge) => deviation(c, c.tessellate(edge)));
    for (let i = 1; i < off.length; i++) assert.ok(off[i] < off[i - 1], `${c.part}: ${off.join(', ')}`);
    // Halving the edge should quarter the error; three halvings must win at least a factor of 20.
    assert.ok(off[3] < off[0] / 20, `${c.part}: ${off.join(', ')}`);
    assert.ok(off[3] < 0.005, `${c.part}: ${off.join(', ')}`);
  }
});

test('edges stay near the length asked for', () => {
  for (const [name, make] of Object.entries(SHAPES)) {
    const f = measure(make().tessellate(1));
    assert.ok(f.longestEdge < 2, `${name}: longest edge ${f.longestEdge} for 1`);
  }
});

test('random shapes mesh cleanly', () => {
  const next = random(4), pick = (a: number, b: number) => a + (b - a) * next();
  let made = 0;
  for (let i = 0; i < 60; i++) {
    const length = pick(10, 120), wide = length * pick(0.1, 0.9);
    const sheet = makeSheet({
      part: 's', length, width: [[0.25, wide * pick(0.4, 1)], [0.6, wide], [0.85, wide * pick(0.3, 0.8)]], thickness: pick(0.1, 0.5),
      base: { position: [0, 0, 0], direction: [pick(-1, 1), pick(-1, 1), 1], facing: [1, pick(-1, 1), 0] },
      bend: [[0, pick(-100, 100)], [1, pick(-200, 200)]], twist: pick(-90, 90), sway: pick(-60, 60), cup: pick(-90, 90),
      curl: { left: pick(-150, 150), right: pick(-150, 150) }, tipRadius: pick(0.05, 3),
    });
    const tube = makeTube({
      part: 't', points: [[0, 0, 0], [pick(-10, 10), pick(-10, 10), 30], [pick(-30, 30), pick(-30, 30), 60]],
      radius: [[0, pick(1, 6)], [pick(0.2, 0.8), pick(1, 6)], [1, pick(0.2, 6)]], twist: [[0, 0], [1, pick(-200, 200)]], oval: [[0, pick(0.5, 2)], [1, pick(0.5, 2)]],
    });
    for (const m of [sheet, tube]) {
      if (m.status !== 'ok') { assert.equal(m.status, 'infeasible'); continue; }
      made++;
      checkShell(m.carrier.tessellate(pick(1.5, 8)), `case ${i}`);
    }
  }
  assert.ok(made > 80, `only ${made} of 120 shapes could be built`);
});

test('a stem and a leaf go through the same interface and into one mesh', () => {
  const parts: Carrier[] = [SHAPES.stem(), SHAPES.leaf()];
  const meshes = parts.map((c) => c.tessellate(3)), all = assemble(meshes);
  assert.equal(all.status, 'ok');
  const m = all.mesh!;
  assert.deepEqual(m.parts.map((p) => [p.name, p.kind, p.closed]), [['stem', 'tube', true], ['leaf', 'sheet', true]]);
  for (let i = 0; i < m.pointId.length; i++) {
    const c = parts[m.vertexPart[i]], chart = c.charts[m.vertexChart[i]];
    assert.ok(dist(c.evaluate(chart.id, m.uv[2 * i], m.uv[2 * i + 1]).point, corner(m, i)) < 1e-9);
  }
  for (let t = 0; t < m.trianglePart.length; t++) {
    for (let k = 0; k < 3; k++) assert.equal(m.vertexPart[m.indices[3 * t + k]], m.trianglePart[t]);
  }
  // Two closed shells that share no point.
  const f = measure(m);
  assert.equal(f.openEdges, 0);
  assert.equal(f.euler, 4);
  assert.deepEqual(bytes(assemble(meshes).mesh!), bytes(m));
});

test('assemble refuses two parts with one name', () => {
  const m = SHAPES.stem().tessellate(8), r = assemble([m, m]);
  assert.equal(r.status, 'invalid-input');
  assert.equal(r.issues[0].code, 'duplicate-part');
  assert.equal(assemble([]).status, 'invalid-input');
});

const layer = (part: string, size: number, height: (chart: string, u: number, v: number) => number): DetailLayer => ({
  id: 'test', part, wavelength: 1, bound: () => size, height: (chart, u, v) => ({ h: height(chart, u, v), slope: [0, 0] }),
});
/** 0 on the outline of a face, 1 in its middle. */
const inFace = (u: number, v: number) => (1 - (1 - 2 * u) ** 2) * (1 - (2 * v - 1) ** 2);

test('relief moves each vertex along the exact normal', () => {
  const stem = SHAPES.stem(), leaf = SHAPES.leaf(), mesh = assemble([stem.tessellate(2), leaf.tessellate(2)]).mesh!, before = bytes(mesh);
  const ribs = layer('stem', 0.2, (_, u, v) => 0.2 * Math.cos(12 * Math.PI * u) * Math.sin(Math.PI * v) ** 2);
  const first = applyRelief(mesh, ribs, stem);
  assert.equal(first.status, 'ok', JSON.stringify(first.issues));
  const dents = layer('leaf', 0.05, (chart, u, v) => (chart === 'front' ? -0.05 * inFace(u, v) : 0));
  const both = applyRelief(first.mesh!, dents, leaf);
  assert.equal(both.status, 'ok', JSON.stringify(both.issues));
  const m = both.mesh!, parts = [stem, leaf], layers = [ribs, dents];
  for (let i = 0; i < m.pointId.length; i++) {
    const k = m.vertexPart[i], chart = parts[k].charts[m.vertexChart[i]].id, u = m.uv[2 * i], v = m.uv[2 * i + 1];
    const p = parts[k].evaluate(chart, u, v), h = layers[k].height(chart, u, v).h;
    assert.ok(Math.abs(m.relief[i] - h) < 1e-12);
    assert.ok(dist(corner(m, i), mad(p.point, p.normal, h)) < 1e-9);
    // bend looks to the side the relief goes to.
    assert.equal(m.bend[i], Math.max(0, ...(m.relief[i] >= 0 ? p.curvature : p.curvature.map((x) => -x))));
  }
  const f = measure(m);
  assert.equal(f.openEdges, 0);
  assert.equal(f.weldGap, 0);
  assert.deepEqual(bytes(mesh), before, 'the input mesh was changed');
});

test('two layers add up', () => {
  const stem = SHAPES.stem(), one = layer('stem', 0.1, () => 0.1), two = layer('stem', 0.3, () => 0.3);
  const m = applyRelief(applyRelief(stem.tessellate(4), one, stem).mesh!, two, stem).mesh!;
  for (let i = 0; i < m.pointId.length; i++) {
    const p = stem.evaluate('side', m.uv[2 * i], m.uv[2 * i + 1]);
    assert.ok(dist(corner(m, i), mad(p.point, p.normal, 0.4)) < 1e-9);
  }
});

test('relief that would tear or fold the surface is refused with a place', () => {
  const stem = SHAPES.stem(), mesh = stem.tessellate(4), leaf = SHAPES.leaf(), sheet = leaf.tessellate(3);
  const code = (r: ReturnType<typeof applyRelief>) => { assert.notEqual(r.status, 'ok'); assert.equal(r.mesh, undefined); return r.issues[0]; };
  const tear = code(applyRelief(mesh, layer('stem', 1, (_, u) => 0.1 * u), stem));
  assert.equal(tear.code, 'relief-seam-jump');
  assert.ok(tear.at);
  assert.equal(code(applyRelief(sheet, layer('leaf', 1, (chart) => (chart === 'front' ? 0.1 : 0)), leaf)).code, 'relief-seam-jump');
  assert.equal(code(applyRelief(mesh, layer('stem', 0.1, () => 0.2), stem)).code, 'relief-over-bound');
  // Pressing a stem in deeper than its own radius turns it inside out.
  const fold = code(applyRelief(mesh, layer('stem', 5, () => -4.5), stem));
  assert.equal(fold.code, 'relief-folds');
  assert.ok(fold.observed! >= 1 && fold.at);
  assert.equal(code(applyRelief(mesh, layer('stem', 1, () => NaN), stem)).code, 'bad-relief');
  assert.equal(code(applyRelief(mesh, layer('twig', 1, () => 0), stem)).code, 'unknown-part');
  assert.equal(code(applyRelief(mesh, layer('stem', 1, () => 0), leaf)).code, 'wrong-part');
});

test('relief leaves blend bands alone, and must have faded out before them', () => {
  const stem = SHAPES.stem(), mesh = stem.tessellate(4);
  // Pretend that everything past the middle belongs to a blend.
  const vertexChart = mesh.vertexChart.map((c, i) => (mesh.uv[2 * i + 1] > 0.5 ? NO_CHART : c));
  const banded: Mesh = { ...mesh, vertexChart };
  const done = applyRelief(banded, layer('stem', 0.1, () => 0.1), stem).mesh!;
  for (let i = 0; i < mesh.pointId.length; i++) assert.equal(done.relief[i], vertexChart[i] === NO_CHART ? 0 : 0.1);
});
