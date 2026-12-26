import test from 'node:test';
import assert from 'node:assert/strict';
import { createSnapshot, serializeSnapshot, loadSnapshot, transformSnapshot, reverseEnumeration, defaultPolicy, SnapshotError } from '../../src/core/snapshot.js';

const make = () => createSnapshot({
  name: 'tri',
  arrays: { positions: new Float64Array([0, 0, 0, 0.1, 0, 0, 0, 1 / 3, 0, 0, 0, 1]), indices: [0, 1, 2, 0, 2, 3], materialIds: [1, 2] },
  materials: [{ id: 1, name: 'A.band', side: 'A', role: 'band' }, { id: 2, name: 'B.band', side: 'B', role: 'band' }],
});
const code = (c) => (e) => e instanceof SnapshotError && e.code === c;

test('JSON round trip is bit-exact and declares types', () => {
  const s = make();
  const json = JSON.stringify(serializeSnapshot(s));
  const raw = JSON.parse(json);
  assert.equal(raw.arrays.positions.type, 'Float64Array');
  assert.ok(Array.isArray(raw.arrays.positions.data));
  assert.deepEqual(loadSnapshot(json).arrays.positions.data, s.arrays.positions.data);
});

test('loader rejects bad input instead of repairing it', () => {
  const raw = () => JSON.parse(JSON.stringify(serializeSnapshot(make())));
  const bad = (mutate, c) => { const r = raw(); mutate(r); assert.throws(() => loadSnapshot(r), code(c)); };
  bad((r) => (r.version = '2.0.0'), 'bad-version');
  bad((r) => (r.arrays.positions.data[0] = null), 'non-finite');
  bad((r) => (r.arrays.indices.data[0] = 99), 'index-range');
  bad((r) => (r.arrays.indices.data[0] = 0.5), 'bad-integer');
  bad((r) => (r.arrays.positions.type = 'Float32Array'), 'bad-type');
  bad((r) => (r.arrays.materialIds.data[0] = 7), 'unknown-material');
  assert.throws(() => loadSnapshot('{'), code('bad-json'));
});

test('scale, reversal and policy follow the model', () => {
  const s = transformSnapshot(make(), { scale: 100 });
  assert.equal(s.referenceHalfWidth, 50);
  assert.ok(Math.abs(defaultPolicy(s).tolerance - 5e-4) < 1e-15);
  const r = reverseEnumeration(make());
  assert.deepEqual([...r.arrays.indices.data], [0, 2, 3, 0, 1, 2]);
  assert.deepEqual([...r.arrays.materialIds.data], [2, 1]);
});
