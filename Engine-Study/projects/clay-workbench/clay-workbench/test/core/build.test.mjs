import test from 'node:test';
import assert from 'node:assert/strict';
import * as core from '../../src/core/index.js';
import { scene, minimal, clone, near, vec, dist, audit, fixtureFile } from './helpers.mjs';

const ctx = core.createContext();
const uniform = (level) => ({ mode: 'uniform', level, policy: 'inspect' });
const req = (fx, strokes, extra = {}) => ({ ...core.defaultRequest(fx), strokes, ...extra });
const presets = Object.fromEntries(Object.entries(core.presets).map(([k, v]) => [k, core.build(v, scene, ctx)]));

test('every preset builds and its feature sampling holds when measured from the mesh', () => {
  for (const [name, r] of Object.entries(presets)) {
    assert.equal(r.status, 'ok', `${name}: ${r.message}`);
    assert.ok(r.stats.work.triangles <= r.request.budget.triangles);
    assert.equal(r.displays.B.rolledBack, false, `${name}: ${r.displays.B.reason}`);
  }
  // independent: every face with a displaced corner has rest edges of at most lambda / 8
  const r = presets.groove, m = r.meshes.work, s = r.request.strokes[0], lambda = 2 * s.radius * s.falloff;
  let worst = 0, n = 0;
  for (let f = 0; f < m.faceId.length; f++) {
    const v = [0, 1, 2].map((k) => m.indices[3 * f + k]);
    if (!v.some((x) => m.height[x] !== 0)) continue;
    n++; const p = v.map((x) => vec(m.rest, x)); worst = Math.max(worst, dist(p[0], p[1]), dist(p[1], p[2]), dist(p[2], p[0]));
  }
  assert.ok(n > 3000); assert.ok(worst <= lambda / 8, `${worst} > ${lambda / 8}`);
  assert.ok(Math.abs(r.strokes[0].maxEdge - worst) < 0.02 * worst); // the core also counts faces touched between corners
  assert.equal(r.strokes[0].turns.filter((t) => t.radius < 0.08).length, 1);
  const crossed = new Set(), mats = new Set();
  for (let f = 0; f < m.faceId.length; f++) if (m.height[m.indices[3 * f]] < -0.9 * s.strength) { crossed.add(m.faceRoot[f]); mats.add(m.faceMaterial[f]); }
  assert.ok(crossed.size > 5); assert.deepEqual([...mats].sort(), [1, 2]);
});

test('all meshes conform and carry one identity per anchor', () => {
  const r = presets.showcase, byId = new Map();
  for (const name of ['eval', 'work', 'B']) {
    const m = r.meshes[name], t = audit(m);
    assert.deepEqual([t.nonManifold, t.flipped, t.degenerate, t.euler], [0, 0, 0, 4], name);
    for (let v = 0; v < m.anchorId.length; v++) {
      const p = vec(m.positions, v), q = byId.get(m.anchorId[v]);
      if (q) assert.deepEqual(p, q); else byId.set(m.anchorId[v], p);
    }
  }
});

test('backside: outside reach nothing moves, by identity and to the last bit', () => {
  const r = presets.backside;
  for (const name of ['eval', 'work']) {
    const m = r.meshes[name], moved = { 3: 0, 4: 0, 5: 0, other: 0 };
    for (let f = 0; f < m.faceId.length; f++) for (let k = 0; k < 3; k++) {
      const v = m.indices[3 * f + k], same = [0, 1, 2].every((c) => Object.is(m.positions[3 * v + c], m.rest[3 * v + c]));
      if (!same) moved[m.faceRegion[f] >= 3 && m.faceRegion[f] <= 5 ? m.faceRegion[f] : 'other']++;
      else assert.equal(m.height[v], 0);
    }
    assert.ok(moved[3] > 100, 'front flank is grooved'); assert.ok(moved[4] > 20, 'the groove wraps onto the bend');
    assert.equal(moved[5], 0, 'back flank moved'); assert.equal(moved.other, 0, 'another sheet moved');
  }
  // the back flank really is closer through the air than the radius reaches on some other setting
  const s = clone(r.request.strokes[0]); s.radius = 0.3; s.strength = 0.01;
  const wide = core.build(req(scene, [s], { requirements: { intervalsPerWavelength: 3 } }), scene, ctx), m = wide.meshes.eval;
  let back = 0; for (let f = 0; f < m.faceId.length; f++) if (m.faceRegion[f] === 5 && m.height[m.indices[3 * f]] !== 0) back++;
  assert.ok(back > 0, 'a stroke wide enough to go around the bend does reach the back');
});

test('a far flank stroke leaves the back untouched although it is 0.12 du away', () => {
  const pts = [[1.75, 0.5, 0.07], [1.75, 1.1, 0.07]].map((p) => near(scene, p, 3));
  const r = core.build(req(scene, [{ id: 's', kind: 'ridge', points: pts, radius: 0.2, strength: 0.03, falloff: 0.9 }]), scene, ctx), m = r.meshes.eval;
  assert.equal(r.status, 'ok', r.message);
  for (let f = 0; f < m.faceId.length; f++) if (m.faceRegion[f] !== 3) for (let k = 0; k < 3; k++) assert.equal(m.height[m.indices[3 * f + k]], 0);
});

test('groove pushed through the sheet behind is infeasible, measured on eval', () => {
  const pts = [[1.85, -0.9, 0.05], [2.1, -0.8, 0.05]].map((p) => near(scene, p, 6)), s = { id: 's', kind: 'groove', points: pts, radius: 0.12, strength: 0.03, falloff: 0.9 };
  const ok = core.build(req(scene, [s]), scene, ctx), deep = core.build(req(scene, [{ ...s, strength: 0.08 }]), scene, ctx);
  assert.equal(ok.status, 'ok', ok.message);
  assert.equal(deep.status, 'infeasible'); assert.equal(deep.code, 'contact-penetration'); assert.equal(deep.stage, 'contact');
  assert.ok(deep.contact.pairs[1].minGap < -0.02, `${deep.contact.pairs[1].minGap}`); assert.ok(deep.witnesses.length === 1);
  assert.ok(deep.meshes.work && deep.meshes.eval, 'meshes are still returned for inspection');
});

test('budget too small: infeasible with both intervals and a budget that then works', () => {
  const q = clone(core.presets.groove); q.budget.triangles = 5000;
  const r = core.build(q, scene, ctx), w = r.witnesses[0];
  assert.equal(r.status, 'infeasible'); assert.equal(r.code, 'feature-sampling');
  assert.ok(w.achievedInterval > w.requestedInterval && w.budgetEstimate > 5000);
  assert.ok(r.stats.work.triangles <= 5000);
  q.budget.triangles = w.budgetEstimate; assert.equal(core.build(q, scene, ctx).status, 'ok');
  q.budget.triangles = w.budgetEstimate - 1; assert.equal(core.build(q, scene, ctx).status, 'infeasible');
  q.budget.triangles = 200; assert.equal(core.build(q, scene, ctx).code, 'budget-below-roots');
});

test('displays: enforce rolls back, inspect shows and flags, both name the failed check', () => {
  const q = clone(core.presets.groove);
  q.display = { A: { mode: 'proxy', triangles: 1500, policy: 'enforce' }, B: { mode: 'proxy', triangles: 1500, policy: 'inspect' } };
  const r = core.build(q, scene, ctx), { A, B } = r.displays;
  assert.equal(r.status, 'ok');
  assert.ok(A.rejected && A.rolledBack && A.achieved.mode === 'work'); assert.equal(r.meshes.A, r.meshes.work); assert.ok(A.minTriangles > 1500);
  assert.ok(B.rejected && !B.rolledBack && B.achieved.triangles <= 1500);
  for (const d of [A, B]) assert.ok(d.checks.some((c) => c.name === 'intervals-per-wavelength' && c.pass === false));
  const map = core.relateMeshes(r.meshes.work, r.meshes.B); assert.equal(map.faces.counts.refined + map.faces.counts.rootOnly, 0, 'a proxy is a coarsening of work');
  const big = core.build({ ...q, display: { A: uniform(7), B: uniform(4) } }, scene, ctx);
  assert.ok(big.displays.A.rolledBack && /limited to/.test(big.displays.A.reason)); assert.equal(big.displays.B.achieved.level, 4);
});

test('the cheap silhouette bound is not smaller than the drawn outline difference allows', async () => {
  const { silhouetteDeviation } = await import('../../src/metrics/index.js');
  for (const r of [presets.groove, presets.showcase]) {
    const c = r.displays.B.checks.find((x) => x.name === 'silhouette'); assert.equal(c.method, 'deviation-bound');
    const s = silhouetteDeviation(r.meshes.eval, r.meshes.B, r.request.camera, {});
    assert.ok(s.maxPx <= c.achieved + s.uncertaintyPx, `${s.maxPx} px drawn, bound ${c.achieved}`);
  }
});

test('protected border never moves and attenuation is reported', () => {
  const s = { id: 's', kind: 'ridge', points: [near(scene, [-2.5, -1.48, 0]), near(scene, [-1.5, -1.3, 0])], radius: 0.12, strength: 0.03, falloff: 0.9 };
  const r = core.build(req(scene, [s]), scene, ctx), m = r.meshes.work;
  for (const v of m.protectedEdges) assert.deepEqual(vec(m.positions, v), vec(m.rest, v));
  assert.ok(r.strokes[0].attenuatedVertices > 0); assert.equal(r.checks.find((c) => c.name === 'protected-attenuation').pass, false);
});

test('same request, same bytes: with or without cache, whatever was built before', () => {
  const fresh = core.build(core.presets.showcase, core.createDefaultScene());
  for (const k of ['eval', 'work', 'A', 'B']) assert.equal(core.hashMesh(fresh.meshes[k]), core.hashMesh(presets.showcase.meshes[k]), k);
  assert.equal(fresh.binding.bindingId, presets.showcase.binding.bindingId);
});

test('strokes that cannot be laid out fail explicitly', () => {
  const bad = req(scene, [{ id: 's', kind: 'groove', points: [near(scene, [0, 0, 0.2], 2), near(scene, [2, 0.8, 0.06], 3)], radius: 0.05, strength: 0.01 }]);
  const r = core.build(bad, scene, ctx);
  assert.equal(r.status, 'infeasible'); assert.equal(r.code, 'path-crosses-components'); assert.equal(r.stage, 'path');
  for (const patch of [{ radius: 0 }, { radius: NaN }, { falloff: 1.2 }, { kind: 'dent' }, { points: [] }, { points: [{ face: 9999, bary: [1, 0, 0] }] }, { points: [{ face: 0, bary: [0.5, 0.5, 0.5] }] }, { strength: '1' }]) {
    const q = clone(bad); Object.assign(q.strokes[0], patch);
    const x = core.build(q, scene, ctx); assert.equal(x.status, 'invalid-input', JSON.stringify(patch)); assert.ok(x.witnesses[0].path.startsWith('strokes[0]'));
  }
});

test('transfer fixture: stamps across the seam through the public API', () => {
  const sleeve = fixtureFile('transfer-sleeve.json'), r = core.build(core.presets.transferStamp, sleeve);
  assert.equal(r.status, 'ok', r.message); const t = audit(r.meshes.work);
  assert.deepEqual([t.nonManifold, t.flipped, t.euler], [0, 0, 0]);
  // a point on the identified seam: heights must be continuous over it because it is one set of vertices
  const topo = core.importFixture(sleeve).topology, seam = new Set(sleeve.identifications.map(([a]) => topo.vertexMap[a]));
  let face = -1; for (let f = 0; f < topo.nF && face < 0; f++) if ([0, 1, 2].filter((k) => seam.has(topo.tri[3 * f + k])).length === 2) face = f;
  const c = [0, 1, 2].map((k) => (seam.has(topo.tri[3 * face + k]) ? 0.48 : 0.04)), q = req(sleeve, [{ id: 's', kind: 'stamp', stamp: 'ring', points: [{ face, bary: c }], radius: 0.12, strength: 0.015 }]);
  const s = core.build(q, sleeve); assert.equal(s.status, 'ok', s.message);
  // the ring profile is steepest at 1.875 * strength / shoulder; across the seam no edge may be steeper
  const m = s.meshes.work, slope = 1.875 * 0.015 / (0.38 * 0.12 * 0.7); let worst = 0;
  for (let i = 0; i < m.indices.length; i += 3) for (let k = 0; k < 3; k++) { const a = m.indices[i + k], b = m.indices[i + ((k + 1) % 3)]; worst = Math.max(worst, Math.abs(m.height[a] - m.height[b]) / dist(vec(m.rest, a), vec(m.rest, b))); }
  assert.ok(worst > 0.5 * slope && worst < 1.02 * slope, `steepest edge ${worst}, profile ${slope}`);
});

test('minimal scene has a declared pair and stays apart by default', () => {
  const r = core.build(core.defaultRequest(minimal), minimal);
  assert.equal(r.status, 'ok'); assert.equal(r.contact.pairs.length, 1); assert.equal(r.contact.pairs[0].class, 'near');
});
