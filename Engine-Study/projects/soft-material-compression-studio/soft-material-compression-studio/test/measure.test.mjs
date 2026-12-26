import test from 'node:test';
import assert from 'node:assert/strict';
import { signedVolume, sectionLoops, sectionArea, volumeFromSections } from '../core/measure.js';
import { createSample } from '../core/samples.js';

test('rectangular block has the known volume by both methods and on all axes', () => {
  const { positions, indices } = createSample('rectangular-block').mesh;
  assert.ok(Math.abs(signedVolume(positions, indices) - 120000) < 1e-6);
  for (const axis of ['x', 'y', 'z']) {
    assert.ok(Math.abs(volumeFromSections(positions, indices, axis, 37) - 120000) < 1e-6, axis);
  }
});

test('section loops are closed, oriented and right even through a grid line', () => {
  const { positions, indices } = createSample('rectangular-block').mesh;
  for (const [axis, offset, area] of [['x', 0, 1500], ['x', 1.234, 1500], ['y', 0, 2400], ['z', 15, 4000]]) {
    const loops = sectionLoops(positions, indices, axis, offset);
    assert.equal(loops.length, 1);
    assert.ok(loops[0].closed);
    assert.ok(Math.abs(sectionArea(loops) - area) < 1e-6);
  }
});

test('reversed triangles give a negative volume', () => {
  const { positions, indices } = createSample('rectangular-block').mesh;
  assert.ok(signedVolume(positions, indices.slice().reverse()) < 0);
});

test('section volume agrees with signed volume on curved samples', () => {
  for (const kind of ['rounded-block', 'pear']) {
    const { positions, indices } = createSample(kind).mesh;
    const volume = signedVolume(positions, indices);
    assert.ok(Math.abs(volumeFromSections(positions, indices, 'x', 300) / volume - 1) < 1e-3, kind);
  }
});
