import test from 'node:test';
import assert from 'node:assert/strict';
import * as core from '../../src/core/index.js';
import { createHost } from '../../src/app/host.js';
import { scene, near } from '../core/helpers.mjs';

const row = (y, x0 = -2.4, x1 = 0.4) => Array.from({ length: 8 }, (_, i) => near(scene, [x0 + (x1 - x0) * i / 7, y + 0.03 * Math.sin(i), 0]));
const line = (id, y, over = {}) => ({ id, kind: 'groove', points: row(y), radius: 0.11, strength: 0.045, falloff: 0.7, spacing: 0.25, ...over });
const open = (triangles = 20000) => {
  const host = createHost(), request = { ...core.defaultRequest(scene), strokes: [], budget: { triangles }, display: { A: { mode: 'work', policy: 'enforce' }, B: { mode: 'proxy', triangles: 12000, policy: 'enforce' } } };
  const first = host('open', { request });
  assert.equal(first.report.status, 'ok', first.report.message);
  return host;
};
const add = (host, strokes, auto = true) => host('commit', { op: { type: 'add', strokes }, auto });
const ids = (r) => r.report.request.strokes.map((s) => s.id);

test('strokes beyond the budget raise it, together with the lighter display, and are all kept', () => {
  const host = open(), strokes = [-1, -0.6, -0.2, 0.2, 0.6, 1].map((y, i) => line(`p${i}`, y));
  const r = add(host, strokes);
  assert.equal(r.report.status, 'ok'); assert.deepEqual(ids(r), strokes.map((s) => s.id)); assert.deepEqual(r.settled, ids(r));
  assert.ok(r.raised.to > r.raised.from && r.raised.to === r.report.request.budget.triangles);
  assert.equal(r.report.displays.B.rolledBack, false); assert.equal(r.refused, undefined);
  assert.equal(host('undo').report.request.strokes.length, 5);
});

test('a stroke that cannot be made is refused alone and leaves nothing behind', () => {
  const host = open(60000), bad = line('bad', 0, { points: [near(scene, [-1, 0, 0]), { face: 0, bary: [2, 2, -3] }] });
  const r = add(host, [line('a', -0.5), bad, line('b', 0.5)]);
  assert.deepEqual(ids(r), ['a', 'b']); assert.equal(r.report.status, 'ok'); assert.equal(r.stale, false);
  assert.ok(r.refused.message); assert.deepEqual(r.settled, ['a', 'bad', 'b']);
  assert.deepEqual(ids(add(host, [line('c', 0.9)])), ['a', 'b', 'c']);
});

test('without auto the budget stays and an oversized stroke is refused', () => {
  const host = open(5000), r = add(host, [line('a', 0)], false);
  assert.equal(r.report.request.budget.triangles, 5000); assert.deepEqual(ids(r), []); assert.equal(r.refused.code, 'feature-sampling');
});
