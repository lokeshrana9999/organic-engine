// Defects found by adversarial review of the interval inspector. Each test failed before its fix, unless marked as a guard.
import test from 'node:test';
import assert from 'node:assert/strict';
import { inspect, inspectInterval } from '../../src/index.js';
import { facing, M } from '../../src/fixtures/mesh.js';
import { mesh, sheet, box, checkTiling, LINEAR } from './interval-helpers.js';

/** The snapshot without its first triangle of the given material. */
function without(snapshot, material) {
  const s = structuredClone(snapshot), ids = [...s.arrays.materialIds.data], t = ids.indexOf(material), indices = [...s.arrays.indices.data];
  indices.splice(3 * t, 3);
  ids.splice(t, 1);
  s.arrays.indices.data = Uint32Array.from(indices);
  s.arrays.materialIds.data = Uint32Array.from(ids);
  return s;
}

const touching = () => mesh([sheet({ up: false, material: 1 }), sheet({ material: 2 })]);
const states = (r) => r.segments.map((s) => [s.state, s.code]);

test('forbiddenPairs beats allowedPairs in intervals as in static inspection (false pass)', () => {
  const s = { ...touching(), forbiddenPairs: [{ a: 1, b: 2 }] };
  assert.equal(inspect(s).verdict, 'fault');
  const r = inspectInterval(s, s, undefined, LINEAR);
  assert.equal(r.verdict, 'fault');
  assert.deepEqual(states(r), [['invalid-coincidence', 'forbidden-pair']]);
});

test('an invalid policy or index leaves the interval unresolved instead of passing or throwing', () => {
  const near = mesh([sheet({ y: 1e-7, up: false, material: 1 }), sheet({ material: 2 })]);
  for (const policy of [{ mode: 'Measured' }, { mode: 'measured', tolerance: -1 }, { mode: 'measured', tolerance: NaN }, { allowedPairs: [null] }]) {
    assert.equal(inspect(near, policy).verdict, 'invalid-input');
    const r = inspectInterval(near, near, policy, LINEAR);
    assert.deepEqual(states(r), [['unresolved', 'bad-policy']], JSON.stringify(policy));
  }
  const broken = structuredClone(touching());
  broken.arrays.indices.data[0] = 999;
  assert.deepEqual(states(inspectInterval(broken, broken, undefined, LINEAR)), [['unresolved', 'index-range']]);
});

test('a part wholly inside another solid is not clear (false pass)', () => {
  const at = (x) => mesh([box([-1, -1, -1], [1, 1, 1], 1), box([x - 0.2, -0.2, -0.2], [x + 0.2, 0.2, 0.2], 2)]);
  const inside = inspectInterval(at(0), at(0.1), undefined, LINEAR);
  assert.deepEqual(states(inside), [['crossing', 'enclosed']]);
  // In through one wall, a stay inside without any surface contact, out through the other.
  const through = inspectInterval(at(-3), at(3), undefined, LINEAR);
  checkTiling(assert, through);
  for (const t of [0.35, 0.5, 0.65]) assert.equal(through.segments.find((s) => s.t0 <= t && t < s.t1).state, 'crossing', `t=${t}`);
  for (const t of [0.1, 0.9]) assert.equal(through.segments.find((s) => s.t0 <= t && t < s.t1).state, 'clear', `t=${t}`);
});

test('a part inside a body with a hole in its mesh is unresolved (false pass)', () => {
  const s = without(facing({ name: 'debris', extra: (m) => m.box([-0.1, 0.1], [0.1, 0.2], [-0.05, 0.05], M.debris) }), M.A.back);
  assert.equal(inspectInterval(s, s, undefined, LINEAR).verdict, 'unresolved');
  const free = without(facing({ name: 'no debris' }), M.A.back);
  assert.equal(inspectInterval(free, free, undefined, LINEAR).verdict, 'allowed-contact');
});

test('sliding off a face and tilting beyond its rim is no crossing', () => {
  // The upper sheet never gets below the lower plane y = 0. It leaves it only past the rim.
  const faces = [[0, 3, 1], [0, 2, 3], [2, 5, 3], [2, 4, 5]];
  const upper = (points) => ({ points, faces, material: 1 });
  const lower = sheet({ nx: 2, nz: 2, material: 2 });
  const a = mesh([upper([[-1, 0, -1], [-1, 0, 1], [0, 0, -1], [0, 0, 1], [1, 1, -1], [1, 0, 1]]), lower]);
  const b = mesh([upper([[-1.5, 0, -1], [-1.5, 0.5, 1], [-0.5, 0, -1], [-0.5, 0, 1], [0.5, 0, -1], [0.5, 0, 1]]), lower]);
  const r = inspectInterval(a, b, undefined, LINEAR);
  assert.ok(!r.segments.some((s) => s.state === 'crossing'), JSON.stringify(states(r)));
});
