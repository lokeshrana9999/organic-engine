import test from 'node:test';
import assert from 'node:assert/strict';
import * as core from '../../src/core/index.js';
import { scene, octahedron, fixtureFile, audit, vec, dist, D } from './helpers.mjs';

const sleeve = fixtureFile('transfer-sleeve.json');
const spike = (p) => (Math.hypot(p[0] - 0.3, p[1] - 0.2) < 0.25 ? 0.02 : Infinity);

for (const [name, fx] of Object.entries({ scene, octahedron, sleeve })) test(`adaptive mesh is conforming and keeps borders: ${name}`, () => {
  const topo = core.importFixture(fx).topology, S = core.createSurface(topo);
  const r = core.refineAdaptive({ topology: topo, evaluate: (a) => S.evaluate(a), budget: 12000, sizeField: (a, p) => spike(p) });
  assert.equal(r.code, 'ok'); assert.ok(r.triangles <= 12000);
  const m = r.forest.toMesh(), t = audit(m);
  assert.deepEqual([t.nonManifold, t.flipped, t.degenerate], [0, 0, 0]);
  assert.equal(t.euler, topo.eulers.reduce((a, b) => a + b, 0));
  // a hanging vertex would open the mesh: every border edge must lie on a coarse border edge
  const onCoarseBorder = new Set(m.boundaryLoops.flatMap((L) => L.vertices.map((v, i) => `${v},${L.vertices[(i + 1) % L.vertices.length]}`)));
  assert.equal(t.border.length, onCoarseBorder.size);
  for (const [a, b] of t.border) assert.ok(onCoarseBorder.has(`${a},${b}`) || onCoarseBorder.has(`${b},${a}`));
  // loops visit the original border vertices in the original order
  m.boundaryLoops.forEach((L, i) => assert.deepEqual(L.vertices.filter((v) => v < topo.nV), topo.boundaryLoops[i].vertices));
  // orientation: facets agree with the limit normal
  for (let f = 0; f < m.faceId.length; f++) {
    const [p, q, s] = [0, 1, 2].map((k) => vec(m.positions, m.indices[3 * f + k])), n = vec(m.restNormals, m.indices[3 * f]);
    const u = q.map((x, c) => x - p[c]), v = s.map((x, c) => x - p[c]);
    const dot = (u[1] * v[2] - u[2] * v[1]) * n[0] + (u[2] * v[0] - u[0] * v[2]) * n[1] + (u[0] * v[1] - u[1] * v[0]) * n[2];
    assert.ok(dot > 0, `face ${f} is turned over`);
  }
  // leaves tile each root exactly
  const area = new Map();
  for (let f = 0; f < m.faceId.length; f++) area.set(m.faceRoot[f], (area.get(m.faceRoot[f]) ?? 0) + 2 ** -m.faceDepth[f]);
  assert.equal(area.size, topo.nF); for (const a of area.values()) assert.equal(a, 1);
  assert.equal(new Set(m.faceId).size, m.faceId.length); assert.equal(new Set(m.anchorId).size, m.anchorId.length);
});

test('protected edges survive splitting, with the same end points', () => {
  const topo = core.importFixture(sleeve).topology, S = core.createSurface(topo);
  const m = core.refineAdaptive({ topology: topo, evaluate: (a) => S.evaluate(a), budget: 6000 }).forest.toMesh();
  const deg = new Map(); let len = 0, coarse = 0;
  for (let i = 0; i < m.protectedEdges.length; i += 2) { const [a, b] = [m.protectedEdges[i], m.protectedEdges[i + 1]]; deg.set(a, (deg.get(a) ?? 0) + 1); deg.set(b, (deg.get(b) ?? 0) + 1); len += dist(vec(m.rest, a), vec(m.rest, b)); }
  for (const d of deg.values()) assert.equal(d, 2); // still one closed loop
  for (const v of topo.protectedLoops[0].vertices) assert.ok(deg.has(v));
  const fine = core.subdivideUniform(topo, 5);
  for (let i = 0; i < fine.protectedEdges.length; i += 2) coarse += dist(vec(fine.rest, fine.protectedEdges[i]), vec(fine.rest, fine.protectedEdges[i + 1]));
  assert.ok(Math.abs(len - coarse) < 0.01 * coarse, `${len} vs ${coarse}`);
});

test('size field is honoured, measured on the finished mesh', () => {
  const topo = core.importFixture(scene).topology, S = core.createSurface(topo);
  const r = core.refineAdaptive({ topology: topo, evaluate: (a) => S.evaluate(a), budget: 60000, sizeField: (a, p) => spike(p) }), m = r.forest.toMesh();
  let worst = 0, inside = 0;
  for (let f = 0; f < m.faceId.length; f++) {
    const p = [0, 1, 2].map((k) => vec(m.rest, m.indices[3 * f + k]));
    if (!p.some((q) => spike(q) < 1)) continue;
    inside++; worst = Math.max(worst, dist(p[0], p[1]), dist(p[1], p[2]), dist(p[2], p[0]));
  }
  assert.ok(inside > 500); assert.ok(worst <= 0.02, `longest ${worst}`);
  assert.equal(core.refineAdaptive({ topology: topo, evaluate: (a) => S.evaluate(a), budget: 1000, sizeField: (a, p) => spike(p) }).code, 'feature-budget');
});

test('a smaller budget gives a coarsening of the larger one', () => {
  const topo = core.importFixture(scene).topology, S = core.createSurface(topo), run = (budget) => core.refineAdaptive({ topology: topo, evaluate: (a) => S.evaluate(a), budget }).forest.toMesh();
  const big = run(7000), small = run(3000), map = core.relateMeshes(big, small);
  assert.equal(map.faces.counts.refined + map.faces.counts.rootOnly, 0);
  assert.equal(map.vertices.counts.new, 0);
  const back = core.relateMeshes(small, big);
  assert.equal(back.faces.counts.coarsened + back.faces.counts.rootOnly, 0);
  for (let f = 0; f < big.faceId.length; f++) assert.ok(core.isAncestorFace(back.faces.ancestor[f], big.faceId[f]));
});

test('ids decode to their anchors and parents', () => {
  const m = core.subdivideUniform(scene, 3);
  for (let v = 0; v < m.anchorId.length; v += 7) { const a = core.anchorFromId(m.anchorId[v]); assert.equal(a.face, m.anchorFace[v]); assert.deepEqual(a.bary, [...m.anchorBary.subarray(3 * v, 3 * v + 3)]); }
  for (let f = 0; f < m.faceId.length; f += 5) { assert.ok(Number.isSafeInteger(m.faceId[f])); assert.equal(core.parentFaceId(m.faceId[f]), m.faceParent[f]); assert.equal(core.decodeFaceId(m.faceId[f]).depth, 3); }
});

test('error estimate falls about fourfold per uniform level and indicators stay separate', () => {
  const topo = core.importFixture(scene).topology, S = core.createSurface(topo), evaluate = (a) => S.evaluate(a);
  const e = [3, 4].map((l) => core.estimateError({ topology: topo, mesh: core.subdivideUniform(topo, l), evaluate }).max);
  assert.ok(e[0] / e[1] > 3 && e[0] / e[1] < 5.5, `ratio ${e[0] / e[1]}`);
  const m = core.subdivideUniform(topo, 3), I = core.errorIndicators({ topology: topo, mesh: m, evaluate, sizeField: () => 0.05, camera: scene.camera });
  assert.ok(Math.max(...I.deviation) > 0 && Math.max(...I.normalDeg) > 1 && Math.max(...I.silhouettePx) > 0);
  assert.ok(Math.abs(Math.max(...I.featureRatio) - Math.max(...I.length) / 0.05) < 1e-12);
});

test('attributes: material and UV follow the roots, transferred data is exact at shared anchors', () => {
  const topo = core.importFixture(sleeve).topology, S = core.createSurface(topo);
  const run = (budget) => core.refineAdaptive({ topology: topo, evaluate: (a) => S.evaluate(a), budget }).forest.toMesh(), a = run(3000), b = run(9000), u = core.subdivideUniform(topo, 4);
  for (let f = 0; f < b.faceId.length; f++) assert.equal(b.faceMaterial[f], topo.material[b.faceRoot[f]]);
  // the linear function "UV of the root" must survive at every corner
  for (let f = 0; f < b.faceId.length; f += 11) for (let k = 0; k < 3; k++) for (let c = 0; c < 2; c++) {
    const w = b.cornerBary.subarray(9 * f + 3 * k, 9 * f + 3 * k + 3), r = 6 * b.faceRoot[f];
    assert.ok(Math.abs(b.cornerUV[6 * f + 2 * k + c] - (w[0] * topo.cornerUV[r + c] + w[1] * topo.cornerUV[r + 2 + c] + w[2] * topo.cornerUV[r + 4 + c]) / D) < 1e-12);
  }
  // interpolation error is bounded by the source's own resolution: coarse adaptive leaves against level 4
  for (const [from, to, tol] of [[a, b, 0.05], [b, a, 0.05], [a, u, 0.05], [u, b, 0.002]]) {
    const t = core.transferAttributes(from, to, { vertex: { rest: { itemSize: 3, data: from.rest } }, face: { mat: { itemSize: 1, data: from.faceMaterial }, one: { itemSize: 1, data: new Float64Array(from.faceId.length).fill(2), mode: 'average' } } });
    assert.deepEqual([...t.face.mat.data], [...to.faceMaterial]); assert.ok(t.face.one.data.every((x) => Math.abs(x - 2) < 1e-12));
    let worst = 0; const ix = t.map.vertices.from;
    for (let v = 0; v < ix.length; v++) { const d = dist(vec(t.vertex.rest.data, v), vec(to.rest, v)); if (ix[v] >= 0) assert.equal(d, 0); worst = Math.max(worst, d); }
    assert.ok(worst < tol, `interpolated rest is ${worst} away`);
  }
});

test('a crease between overlapping dabs ends at the refinement floor instead of failing', () => {
  // First transfer failure: the crease has unbounded normal variation, and refinement chased it to the end of the anchor grid.
  const fx = core.createMinimalScene(), base = core.defaultRequest(fx);
  const strokes = [{ id: 'dabs', kind: 'stamp', stamp: 'dimple', points: [{ face: 0, bary: [0.5, 0.3, 0.2] }, { face: 0, bary: [0.2, 0.3, 0.5] }], radius: 0.1, strength: 0.03, falloff: 0.8, spacing: 0.1 }];
  for (const triangles of [8000, 40000]) {
    const r = core.build({ ...base, strokes, budget: { triangles } }, fx);
    assert.equal(r.status, 'ok', r.message);
    assert.ok(r.meshes.work.faceId.length <= triangles);
  }
  const r = core.build({ ...base, strokes, budget: { triangles: 40000 } }, fx);
  assert.equal(r.stats.tolerancesMet, false); assert.ok(r.stats.unresolvedLeaves > 0, 'the shortfall is reported');
});
