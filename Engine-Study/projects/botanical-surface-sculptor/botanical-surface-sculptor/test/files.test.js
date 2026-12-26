import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  applyRecipe, build, defaultFixture, defaultRequest, flatPatchFixture, heartFixture, loadSnapshot, toOBJ, toRecipe, toSnapshot, transferRecipe,
} from '../src/core/index.js';
import { Warp, makeWarp } from '../src/core/warp.js';
import { near, sameArray } from './helpers.js';

const read = (name) => JSON.parse(readFileSync(new URL(`../examples/${name}.json`, import.meta.url), 'utf8'));
const leaf = defaultFixture(), heart = heartFixture(), plain = { schema: 'bss/request@1', form: {}, layers: [] };

test('snapshots survive JSON text exactly and can continue an edit', () => {
  const fixture = flatPatchFixture(), request = defaultRequest(fixture), result = build(request, fixture), text = JSON.stringify(toSnapshot(result, request, fixture)), back = loadSnapshot(text);
  for (const key of Object.keys(result.mesh)) if (ArrayBuffer.isView(result.mesh[key])) { assert.equal(back.mesh[key].constructor, result.mesh[key].constructor); assert.ok(back.mesh[key].every((v, i) => v === result.mesh[key][i]), key); }
  assert.deepEqual(back.metrics, JSON.parse(JSON.stringify(result.metrics)));
  const edit = structuredClone(request); edit.form.bendAngle = 40;
  sameArray(build(edit, fixture, { previous: back, freeze: true }).mesh.positions, build(edit, fixture, { previous: result, freeze: true }).mesh.positions, 'edit after loading');
  assert.equal(loadSnapshot(read('snapshots/patch-vein')).status, 'valid');
});

test('damaged snapshots are refused with a reason', () => {
  const break_ = [
    [/schema/, (s) => { s.schema = 'bss/snapshot@9'; }], [/indices/, (s) => { s.mesh.indices.data[3] = 1e6; }], [/positions/, (s) => { s.mesh.positions.data.pop(); }], [/heigh/, (s) => { s.mesh.height.data[0] = null; }],
    [/status/, (s) => { s.status = 'infeasible'; }], [/Float64Array/, (s) => { s.mesh.rest.type = 'Float32Array'; }], [/units/, (s) => { s.units = 'inch'; }], [/Patch length/i, (s) => { s.request.form.length = 1e4; }],
  ];
  for (const [why, change] of break_) { const s = read('snapshots/patch-vein'); change(s); assert.throws(() => loadSnapshot(s), why); }
});

test('OBJ holds every vertex and triangle', () => {
  const s = loadSnapshot(read('snapshots/patch-vein')), text = toOBJ(s.mesh).split('\n'), v = text.filter((l) => l.startsWith('v '));
  assert.equal(v.length, s.mesh.height.length); assert.equal(text.filter((l) => l.startsWith('f ')).length, s.mesh.indices.length / 3);
  v[17].split(' ').slice(1).forEach((q, k) => near(+q, s.mesh.positions[51 + k], 1e-6));
});

test('a recipe carries no mesh and reproduces the surface on the same leaf', () => {
  const recipe = JSON.parse(JSON.stringify(toRecipe(defaultRequest(), leaf)));
  assert.doesNotMatch(JSON.stringify(recipe), /positions|indices/);
  sameArray(build(applyRecipe(plain, recipe), leaf).mesh.positions, build(defaultRequest(), leaf).mesh.positions, 'positions');
  assert.throws(() => applyRecipe(plain, { layers: [] }), /Recipe refused/);
});

test('transfer needs explicit, consistent landmark pairs', () => {
  const recipe = read('recipes/veined-and-painted'), { pairs } = read('correspondence/ovate-to-heart'), code = (c) => { const t = transferRecipe(recipe, leaf, heart, c); assert.equal(t.recipe, null); assert.equal(t.status, 'infeasible'); return t.diagnostics[0].code; };
  assert.equal(code(undefined), 'CORRESPONDENCE_REQUIRED'); assert.equal(code([]), 'CORRESPONDENCE_REQUIRED'); assert.equal(code([{ source: 'base', target: 'nowhere' }]), 'CORRESPONDENCE_REQUIRED');
  const swap = (a, b) => pairs.map((p) => ({ source: p.source, target: p.target === a ? b : p.target === b ? a : p.target }));
  assert.equal(code(swap('midrib-lower', 'midrib-upper')), 'CORRESPONDENCE_NOT_MONOTONE'); assert.equal(code(swap('margin-left-lower', 'margin-left-upper')), 'CORRESPONDENCE_NOT_MONOTONE');
  assert.equal(code(swap('margin-left-lower', 'margin-right-lower')), 'CORRESPONDENCE_NOT_MONOTONE'); assert.equal(code([...pairs, pairs[0]]), 'CORRESPONDENCE_NOT_MONOTONE');
});

test('transfer to the heart leaf: landmarks match exactly, lobes are ambiguous, the clipped stroke is named', () => {
  const recipe = read('recipes/veined-and-painted'), { pairs } = read('correspondence/ovate-to-heart'), t = transferRecipe(recipe, leaf, heart, pairs);
  assert.equal(t.status, 'unverified');
  const warp = new Warp(t.recipe.reference.warp), find = (f, id) => f.landmarks.find((l) => l.id === id).address;
  for (const p of pairs) { const a = find(leaf, p.source), b = find(heart, p.target); warp.eval(b.u, b.v); near(warp.u, a.u, 1e-12, p.source); near(warp.v, a.v, 1e-12, p.source); }
  for (const [u, v] of [[0.2, 0.4], [0.7, -0.8], [0.95, 0.1]]) { const [a, b] = warp.inverse(u, v); warp.eval(a, b); near(warp.u, u, 1e-12); near(warp.v, v, 1e-12); }
  assert.deepEqual(t.ambiguous.map((a) => a.side), ['L', 'R']); assert.ok(t.ambiguous.every((a) => a.area > 20 && a.reason));
  assert.deepEqual(t.clipped.map((c) => c.motifId), ['strokes:S04']); assert.ok(t.clipped[0].amount > 0.05);
  const r = build(applyRecipe(plain, t.recipe), heart); assert.equal(r.status, 'valid', r.diagnostics.map((d) => d.message).join());
  assert.deepEqual(r.networks.veins.paths.map((p) => p.id), build(applyRecipe(plain, recipe), leaf).networks.veins.paths.map((p) => p.id));
  assert.ok(transferRecipe(recipe, leaf, heart, pairs.filter((p) => p.source !== 'tip')).ambiguous.some((a) => /tip/.test(a.reason)));
});

test('a second transfer back to the first leaf returns every address', () => {
  const { pairs } = read('correspondence/ovate-to-heart'), there = transferRecipe(read('recipes/veined-and-painted'), leaf, heart, pairs);
  const back = transferRecipe(there.recipe, heart, leaf, pairs), warp = makeWarp(back.recipe.reference.warp);
  for (const l of leaf.landmarks) { warp.eval(l.address.u, l.address.v); near(warp.u, l.address.u, 1e-9, l.id); near(warp.v, l.address.v, 1e-9, l.id); }
  assert.ok(build(applyRecipe(plain, back.recipe), leaf).ok);
});
