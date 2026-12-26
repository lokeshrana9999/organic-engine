import test from 'node:test';
import assert from 'node:assert/strict';
import * as core from '../../src/core/index.js';
import { scene, plain, clone, fixtureFile, octahedron } from './helpers.mjs';

test('default scene: four sheets, regular interior, one protected loop', () => {
  const r = core.importFixture(scene);
  assert.equal(r.status, 'ok');
  assert.equal(r.topology.components, 4);
  assert.deepEqual(r.topology.eulers, [1, 1, 1, 1]);
  assert.deepEqual(Object.keys(r.topology.valenceHistogram.interior), ['6']);
  assert.deepEqual(r.topology.boundaryLoops.map((l) => l.protected), [true, false, false, false]);
});

test('sleeve: declared seam joins, protected loop accepted, Euler 0', () => {
  const r = core.importFixture(fixtureFile('transfer-sleeve.json'));
  assert.equal(r.status, 'ok');
  assert.deepEqual(r.topology.eulers, [0]);
  assert.equal(r.topology.counts.mergedVertices, 11);
  assert.ok(r.topology.irregularVertices > 0);
});

const square = [[0, 0, 0], [1, 0, 0], [1, 1, 0], [0, 1, 0]];
const cases = {
  'non-manifold-edge': plain([...square, [0, 0, 1]], [[0, 1, 2], [1, 0, 3], [0, 1, 4]]),
  'inconsistent-orientation': plain(square, [[0, 1, 2], [0, 3, 2]]),
  'non-manifold-vertex': plain([[0, 0, 0], [1, 0, 0], [0, 1, 0], [-1, 0, 0], [0, -1, 0]], [[0, 1, 2], [0, 3, 4]]),
  'isolated-vertex': plain([...square, [5, 5, 5]], [[0, 1, 2]]),
  'degenerate-face': plain([[0, 0, 0], [1, 0, 0], [2, 0, 0]], [[0, 1, 2]]),
  'duplicate-face': plain(square, [[0, 1, 2], [2, 1, 0]]),
  'index-range': plain(square, [[0, 1, 9]]),
  'unsupported-polygon': plain([...square, [0, 0, 1]], [[0, 1, 2, 3, 4]]),
  'corner-not-on-border': { ...octahedron, corners: [0] },
  'protected-loop-off-edges': plain(square, [[0, 1, 2, 3]], { protectedLoops: [{ id: 1, vertices: [1, 3, 2] }] }),
  'schema-version': { ...plain(square, [[0, 1, 2]]), schema: 'clay-fixture/2' },
  units: { ...plain(square, [[0, 1, 2]]), units: 'mm' },
};
for (const [code, fx] of Object.entries(cases)) test(`rejects ${code}`, () => {
  const r = core.importFixture(fx);
  assert.equal(r.status, 'invalid-input'); assert.equal(r.code, code);
  const b = core.build({ schema: 'clay-request/1' }, fx);
  assert.equal(b.status, 'invalid-input'); assert.equal(b.meshes.work, null);
});

test('coincident vertices stay separate unless declared', () => {
  const two = plain([...square, [1, 0, 0], [2, 0, 0], [2, 1, 0], [1, 1, 0]], [[0, 1, 2, 3], [4, 5, 6, 7]]);
  const open = core.importFixture(two);
  assert.equal(open.topology.components, 2); assert.equal(open.warnings[0].code, 'coincident-unmerged');
  const joined = core.importFixture({ ...clone(two), identifications: [[1, 4], [2, 7]] });
  assert.equal(joined.topology.components, 1); assert.equal(joined.warnings.length, 0);
  // meshes of touching, undeclared sheets never share a vertex or a normal
  const m = core.subdivideUniform(two, 3), side = new Map();
  for (let f = 0; f < m.faceId.length; f++) for (let k = 0; k < 3; k++) { const v = m.indices[3 * f + k]; assert.ok((side.get(v) ?? m.faceComponent[f]) === m.faceComponent[f]); side.set(v, m.faceComponent[f]); }
});

test('scene files on disk match their generators', () => {
  assert.deepEqual(fixtureFile('default-scene.json'), clone(core.createDefaultScene()));
  assert.deepEqual(fixtureFile('minimal-scene.json'), clone(core.createMinimalScene()));
});
