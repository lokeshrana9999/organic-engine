import test from 'node:test';
import assert from 'node:assert/strict';
import {
  build, defaultRequest, exportComparison, exportFixture, exportSnapshot, loadComparison, loadFixture, loadSnapshot, measurementRow, runComparison, sharedMotionRequest, toCSV,
} from '../core/index.js';
import { pose, sample } from './helpers.mjs';

test('a snapshot survives JSON exactly and rebuilds to the same mesh', () => {
  const result = pose({ press: { type: 'pad', x: 7 } });
  const json = JSON.stringify(exportSnapshot({ request: result.request, fixture: sample('rounded-block'), result }));
  const loaded = loadSnapshot(json);
  assert.deepEqual(loaded.result, result);
  assert.deepEqual(loaded.fixture, sample('rounded-block'));
  assert.deepEqual(build(loaded.request, loaded.fixture).mesh.positions, result.mesh.positions);
});

test('malformed files are refused', () => {
  const good = exportFixture(sample('pear'));
  const broken = (change) => { const copy = structuredClone(good); change(copy); return () => loadFixture(JSON.stringify(copy)); };
  assert.throws(broken((f) => { f.schema = 'smcs.fixture/2'; }), /smcs.fixture\/1/);
  assert.throws(broken((f) => { f.mesh.indices.data[4] = -1; }), /not valid/);
  assert.throws(broken((f) => { f.mesh.positions.data[4] = null; }), /not valid/);
  assert.throws(broken((f) => { f.mesh.regionIds.data.pop(); }), /region ID/);
  assert.throws(broken((f) => { f.mesh.materialIds.data[1] = 0; }), /unique/);
  assert.throws(broken((f) => { f.units = 'inch'; }), /mm/);
});

test('a comparison uses equal travel in mm and replays', () => {
  const block = sample('rounded-block'), pear = sample('pear');
  const motion = defaultRequest({ press: { type: 'bar' } });
  const shared = sharedMotionRequest(motion, block, pear);
  assert.ok(Math.abs(shared.travelMm - 9) < 1e-12);
  const poses = runComparison({ motion, samples: [block, pear], phases: [0, 1] });
  const loaded = loadComparison(JSON.stringify(exportComparison({ motion, samples: [block, pear], poses })));
  assert.equal(loaded.poses.length, 4);
  for (const stored of loaded.poses) {
    const again = measurementRow(build(stored.request, loaded.samples.find((s) => s.id === stored.fixtureId)));
    assert.deepEqual(again, stored.measurement);
  }
});

test('the measurement table has one full row per pose, failures included', () => {
  const rows = [pose({}), pose({ compression: 0.5, press: { tiltDeg: 15 }, minThickness: 6 })].map(measurementRow);
  const lines = toCSV(rows).trim().split('\n');
  assert.equal(lines.length, 3);
  assert.equal(lines[1].split(',').length, lines[0].split(',').length);
  assert.match(lines[2], /infeasible/);
});
