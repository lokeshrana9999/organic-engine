import test from 'node:test';
import assert from 'node:assert/strict';
import * as core from '../../src/core/index.js';
import { scene, minimal, clone, near } from './helpers.mjs';

const pts = [near(minimal, [-0.25, 0, 0.05], 1), near(minimal, [0.2, 0.1, 0.05], 2)];
const stroke = { id: 'g', kind: 'groove', points: pts, radius: 0.09, strength: 0.012, falloff: 0.9 };
const start = () => { const q = core.defaultRequest(minimal); q.budget.triangles = 9000; q.display.B.triangles = 7000; return core.createSession(minimal, { ...q, strokes: [stroke] }); };
const H = (s) => ['eval', 'work', 'A', 'B'].map((k) => core.hashMesh(s.lastValid.meshes[k])).join();

test('undo, redo and reset restore identical meshes', () => {
  const s = start(), h0 = H(s);
  s.commit([{ ...stroke, strength: 0.02 }]); const h1 = H(s); assert.notEqual(h0, h1);
  s.commit([{ ...stroke, strength: 0.02 }, { id: 'r', kind: 'stamp', stamp: 'ring', points: [pts[1]], radius: 0.14, strength: 0.01 }]); const h2 = H(s);
  assert.equal(s.canRedo, false);
  s.undo(); assert.equal(H(s), h1); s.undo(); assert.equal(H(s), h0); assert.equal(s.canUndo, false); s.undo(); assert.equal(H(s), h0);
  s.redo(); s.redo(); assert.equal(H(s), h2); assert.equal(s.canRedo, false);
  s.undo(); s.commit([stroke]); assert.equal(H(s), h0); assert.equal(s.canRedo, false);
  s.reset(); assert.equal(H(s), h0); assert.equal(s.canUndo, false);
});

test('parameter changes forth and back are history independent', () => {
  const s = start(), seen = [];
  for (const x of [0.012, 0.014, 0.016]) { s.commit([{ ...stroke, strength: x }]); seen.push(H(s)); }
  for (const x of [0.014, 0.012]) { s.commit([{ ...stroke, strength: x }]); assert.equal(H(s), seen[x === 0.014 ? 1 : 0]); }
  s.commit({ evalLevel: 4 }); s.commit({ evalLevel: 5 }); assert.equal(H(s), seen[0]);
});

test('a failed commit keeps the last valid result, history and preview', () => {
  const s = start(), h = H(s), n = s.history.length;
  const r = s.commit([{ ...stroke, strength: 0.09 }]);
  assert.equal(r.status, 'infeasible'); assert.equal(r.code, 'contact-penetration'); assert.equal(s.result, r);
  assert.equal(H(s), h); assert.equal(s.history.length, n);
  assert.equal(s.commit([{ ...stroke, radius: -1 }]).status, 'invalid-input'); assert.equal(H(s), h);
  assert.equal(s.preview([stroke], 'A').status, 'ok');
  assert.equal(s.commit([{ ...stroke, strength: 0.013 }]).status, 'ok');
});

test('preview keeps connectivity and equals what a rebuild puts at the same anchors', () => {
  const s = start(), m = s.lastValid.meshes.work, h = H(s), next = { ...stroke, strength: 0.018, radius: 0.1 };
  const same = s.preview([stroke], 'work'); assert.equal(same.changedCount, 0); assert.deepEqual(same.normals, m.normals);
  const p = s.preview([next], 'work');
  assert.equal(p.positions.length, m.positions.length); assert.ok(p.changedCount > 100); assert.equal(H(s), h, 'preview must not touch the bound mesh');
  const full = core.computeNormals(p.positions, m.indices); assert.deepEqual(p.normals, full);
  s.commit([next]); const q = s.lastValid.meshes.work, at = new Map(); for (let v = 0; v < q.anchorId.length; v++) at.set(q.anchorId[v], v);
  let shared = 0;
  for (let v = 0; v < m.anchorId.length; v++) { const w = at.get(m.anchorId[v]); if (w === undefined) continue; shared++; for (let c = 0; c < 3; c++) assert.equal(p.positions[3 * v + c], q.positions[3 * w + c]); }
  assert.ok(shared > 1000);
  assert.equal(s.preview([{ ...stroke, radius: 0 }], 'work').status, 'invalid-input');
});

test('commit binds to its parent with a complete id map', () => {
  const s = start(), before = s.lastValid; s.commit([{ ...stroke, points: [pts[1]], radius: 0.1 }]);
  const b = s.result.binding, m = s.result.meshes.work; assert.equal(b.parentBinding, before.binding.bindingId);
  const c = b.map.faces.counts; assert.equal(c.same + c.refined + c.coarsened, m.faceId.length); assert.equal(c.rootOnly, 0);
  const v = b.map.vertices.counts; assert.equal(v.kept + v.new, m.anchorId.length); assert.equal(v.kept + v.removed, before.meshes.work.anchorId.length);
  const old = new Set(before.meshes.work.anchorId); let kept = 0; for (const id of m.anchorId) if (old.has(id)) kept++; assert.equal(kept, v.kept);
});

test('display changes are undoable and leave work alone', () => {
  const s = start(), w = core.hashMesh(s.lastValid.meshes.work), b = core.hashMesh(s.lastValid.meshes.B);
  s.setDisplay('B', { mode: 'uniform', level: 4, policy: 'inspect' }); assert.equal(core.hashMesh(s.lastValid.meshes.work), w); assert.equal(s.lastValid.displays.B.achieved.triangles, 16 * 4 ** 4);
  s.undo(); assert.equal(core.hashMesh(s.lastValid.meshes.B), b);
});

test('snapshot round trip through text, and tampering is refused', () => {
  const s = start(), snap = s.snapshot({ meshes: ['work', 'B'] }), text = JSON.stringify(snap), back = core.loadSnapshot(JSON.parse(text));
  assert.equal(back.status, 'ok', back.message); assert.equal(back.hash, snap.hash);
  for (const k of ['work', 'B']) assert.equal(core.hashMesh(back.meshes[k]), core.hashMesh(s.lastValid.meshes[k]));
  assert.ok(back.meshes.work.positions instanceof Float64Array);
  const again = core.createSession(back.fixture, back.request); assert.equal(core.hashMesh(again.lastValid.meshes.work), core.hashMesh(s.lastValid.meshes.work), 'reload and rebuild');
  const spoil = (f, code) => { const o = JSON.parse(text); f(o); const r = core.loadSnapshot(o); assert.equal(r.status, 'invalid-input'); assert.equal(r.code, code); };
  spoil((o) => { o.schema = 'clay-snapshot/2'; }, 'schema-version');
  spoil((o) => { o.meshes.work.arrays.positions.data[7] += 1e-12; }, 'hash-mismatch');
  spoil((o) => { o.meshes.work.arrays.indices.data[7] = 1e8; }, 'index-range');
  spoil((o) => { o.request.strokes[0].strength = 0.0121; }, 'hash-mismatch');
  spoil((o) => { o.meshes.work.arrays.height.data.pop(); }, 'bad-array');
  spoil((o) => { o.meshes.work.arrays.faceId.data[0] = null; }, 'non-finite');
});

test('session copies its inputs', () => {
  const fx = clone(minimal), s = core.createSession(fx, core.defaultRequest(fx)), h = H(s);
  fx.vertices[0][2] += 1; s.commit([stroke]); s.undo(); assert.equal(H(s), h); assert.ok(scene.vertices.length > 0);
});

test('asking for the need first gives the same mesh as building directly', () => {
  const s = start(), t = start(), more = [stroke, { ...stroke, id: 'k', kind: 'ridge', points: [near(minimal, [-0.2, 0.2, 0.05], 1), near(minimal, [0.2, 0.25, 0.05], 2)] }];
  const before = H(s), need = s.need(more);
  assert.equal(H(s), before); assert.equal(need.complete, true);
  s.commit(more); t.commit(more);
  assert.equal(H(s), H(t)); assert.equal(need.triangles, s.result.stats.featureTriangles);
  const tight = s.need(more, 300);
  assert.equal(tight.complete, false); assert.ok(tight.triangles > 300);
});

test('strokes that share a commit are undone one by one', () => {
  const s = start(), extra = [0.1, 0.2].map((y, i) => ({ ...stroke, id: `e${i}`, points: [near(minimal, [-0.2, y, 0.05], 1), near(minimal, [0.2, y, 0.05], 2)] }));
  const h0 = H(s);
  s.commit([stroke, ...extra], { steps: [[stroke, extra[0]]] });
  const h2 = H(s);
  s.undo(); assert.deepEqual(s.lastValid.request.strokes.map((k) => k.id), ['g', 'e0']); assert.equal(s.result.status, 'ok');
  s.undo(); assert.equal(H(s), h0); assert.equal(s.canUndo, false);
  s.redo(); s.redo(); assert.equal(H(s), h2);
});
