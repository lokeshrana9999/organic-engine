import test from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { EditSession } from '../../src/build/session.js';
import { LIMITS, DEFAULT_REQUEST } from '../../src/build/index.js';
import { serializeSnapshot } from '../../src/core/snapshot.js';
import { sameArray } from './build-helpers.js';

const small = { segmentsA: 16, segmentsB: 20 };
const text = (session) => JSON.stringify(serializeSnapshot(session.current.snapshot));
const FROZEN = ['indices', 'materialIds', 'triangleIds', 'anchorIds', 'restCoordinates', 'refinementParents'];

test('edits move vertices only', () => {
  const s = new EditSession({ request: small });
  const before = s.current.snapshot;
  for (const partial of [{ approach: 0.9 }, { offset: 0.002 }, { taper: 0.001 }, { crown: -0.001 }, { skewDeg: 0.2 }]) {
    assert.equal(s.apply(partial).status, 'ok');
    const now = s.current.snapshot;
    for (const name of FROZEN) assert.ok(sameArray(now.arrays[name].data, before.arrays[name].data), name);
    assert.equal(now.topology.id, before.topology.id);
    assert.equal(now.topology.rebind, null);
    assert.ok(!sameArray(now.arrays.positions.data, before.arrays.positions.data));
  }
  assert.equal(s.rebinds.length, 0);
});

test('session sweep forward and back leaves no trace', () => {
  for (const key of ['approach', 'skewDeg', 'taper', 'crown', 'offset']) {
    const s = new EditSession({ request: { ...small, approach: 0.3 } });
    const { min, max } = LIMITS[key], bits = [];
    for (let i = 0; i <= 100; i++) { const a = s.apply({ [key]: min + ((max - min) * i) / 100 }); bits.push(a.ok ? s.current.snapshot.arrays.positions.data : a.code); }
    for (let i = 100; i >= 0; i--) {
      const a = s.apply({ [key]: min + ((max - min) * i) / 100 });
      if (a.ok) assert.ok(sameArray(s.current.snapshot.arrays.positions.data, bits[i])); else assert.equal(a.code, bits[i]);
    }
  }
});

test('a failed edit keeps the last valid result and reports why', () => {
  const s = new EditSession({ request: small });
  const kept = s.current;
  assert.deepEqual([s.apply({ approach: 1, taper: 0.03 }).status, s.lastAttempt.code], ['infeasible', 'over-compression']);
  assert.equal(s.lastAttempt.request.taper, 0.03);
  assert.equal(s.current, kept);
  assert.equal(s.apply({ approach: NaN }).status, 'numerical-failure');
  assert.equal(s.current, kept);
  assert.equal(s.canUndo, false);
  assert.equal(s.apply({ approach: 0.8 }).ok, true);
  assert.equal(s.request.taper, 0, 'the refused taper is not carried over');
});

test('an unconfirmed pose is reported as unverified and not adopted', () => {
  let answer = true;
  const s = new EditSession({ request: small, verify: () => { if (answer === 'throw') throw new Error('boom'); return answer; } });
  const kept = s.current;
  answer = { message: 'inconclusive' };
  assert.deepEqual([s.apply({ approach: 0.9 }).status, s.lastAttempt.message], ['unverified', 'inconclusive']);
  answer = 'throw';
  assert.match(s.apply({ approach: 0.9 }).message, /boom/);
  assert.equal(s.current, kept);
});

test('undo, redo and reset restore snapshots bit for bit', () => {
  const s = new EditSession({ request: small }), states = [text(s)];
  s.apply({ approach: 0.9 }); states.push(text(s));
  s.setFixture({ kind: 'curved20' }); states.push(text(s));
  s.apply({ segmentsB: 32 }); states.push(text(s));
  s.apply({ approach: 0.6 }); states.push(text(s));
  s.apply({ approach: 0.6 }); // no change, no history
  for (let i = 3; i >= 0; i--) { assert.ok(s.undo().ok); assert.equal(text(s), states[i]); }
  assert.equal(s.canUndo, false);
  assert.deepEqual([s.undo().status, s.lastAttempt.code], ['infeasible', 'nothing-to-undo']);
  assert.equal(text(s), states[0]);
  for (let i = 1; i <= 4; i++) { assert.ok(s.redo().ok); assert.equal(text(s), states[i]); }
  assert.ok(s.reset().ok);
  assert.deepEqual(s.request, { ...DEFAULT_REQUEST, ...small });
  assert.equal(s.fixture.kind, 'flat');
  s.undo();
  assert.equal(text(s), states[4]);
  s.undo(); s.apply({ approach: 0.55 });
  assert.equal(s.canRedo, false);
});

test('one drag is one undo step', () => {
  const s = new EditSession({ request: small });
  for (const approach of [0.71, 0.75, 0.8]) s.apply({ approach }, { coalesce: 'drag-1' });
  s.apply({ approach: 0.9 }, { coalesce: 'drag-2' });
  s.undo(); assert.equal(s.request.approach, 0.8);
  s.undo(); assert.equal(s.request.approach, 0.7);
  assert.equal(s.canUndo, false);
});

test('connectivity changes are explicit rebinds with a rest-coordinate vertex map', () => {
  const s = new EditSession({ request: small });
  const old = s.current.snapshot;
  const attempt = s.refine(2);
  const now = s.current.snapshot, { rebind } = now.topology;
  assert.deepEqual([rebind.from, rebind.to], [old.topology.id, now.topology.id]);
  assert.notEqual(rebind.from, rebind.to);
  const nOld = old.arrays.anchorIds.data.length, map = rebind.vertexMap.data;
  assert.equal(map.length, now.arrays.anchorIds.data.length);
  assert.equal(attempt.rebind.matched, nOld, 'refinement keeps every old vertex');
  const at = new Map([...old.arrays.anchorIds.data].map((id, v) => [id, v]));
  map.forEach((id, v) => {
    if (id === 0xffffffff) return;
    for (let k = 0; k < 3; k++) assert.equal(now.arrays.restCoordinates.data[3 * v + k], old.arrays.restCoordinates.data[3 * at.get(id) + k]);
  });
  s.apply({ approach: 0.8 });
  assert.equal(s.current.snapshot.topology.rebind, rebind, 'the record stays with the topology');
  s.setFixture('curved20');
  assert.equal(s.lastAttempt.rebind.added, 0, 'the uncurved rest shape is the same');
  s.setFixture({ scale: 100 });
  assert.equal(s.lastAttempt.rebind, null, 'scale keeps connectivity');
  assert.equal(s.rebinds.length, 2);
  JSON.stringify(serializeSnapshot(s.current.snapshot));
});

test('presets survive a JSON round trip', () => {
  const s = new EditSession({ request: small });
  s.apply({ approach: 0.8, taper: 0.002 }); s.setFixture({ kind: 'curved20' });
  s.savePreset('mine');
  const want = text(s), json = s.exportPreset('mine');
  s.reset();
  assert.ok(s.loadPreset('mine').ok);
  assert.deepEqual(s.request.taper, 0.002);
  const other = new EditSession({ request: { ...s.request, taper: 0 }, fixture: s.fixture });
  assert.equal(other.importPreset(json), 'mine');
  assert.ok(other.loadPreset('mine').ok);
  assert.deepEqual(JSON.parse(text(other)).arrays, JSON.parse(want).arrays);
  assert.equal(other.loadPreset('nope').code, 'unknown-preset');
  assert.equal(other.loadPreset({ schema: 'x' }).code, 'bad-preset');
  assert.throws(() => other.importPreset('{"schema":"x"}'), { code: 'bad-preset' });
  assert.equal(other.loadPreset({ ...JSON.parse(json), request: { approach: 9 } }).status, 'infeasible');
  assert.equal(other.request.taper, 0.002);
});

test('shipped presets build and do what their names say', () => {
  const dir = new URL('../../examples/presets/', import.meta.url), seen = {};
  for (const file of readdirSync(dir).filter((f) => f.endsWith('.json'))) {
    const s = new EditSession({ request: small });
    assert.ok(s.loadPreset(JSON.parse(readFileSync(new URL(file, dir), 'utf8'))).ok, file);
    seen[file] = s.current.achieved;
  }
  assert.ok(seen['flat-closed.json'].contactWidthMin.value > 0);
  assert.ok(seen['curved-offset-closed.json'].contactWidthMin.value > 0);
  assert.ok(seen['end-leak-taper.json'].gapEnd.value > 1e-3 && seen['end-leak-taper.json'].contactWidthCentre.value > 0);
  const hairline = seen['hairline-gap.json'].minFrontGap.value;
  assert.ok(hairline > 0 && hairline < 5e-6);
});
