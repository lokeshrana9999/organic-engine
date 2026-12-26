// One block per finding of the independent review.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import * as core from '../src/core/index.js';
import { near } from './helpers.js';

const { applyRecipe, build, defaultFixture, defaultLayer, defaultRequest, flatPatchFixture, heartFixture, loadSnapshot, toRecipe, toSnapshot, transferRecipe, validateRequest } = core;
const read = (name) => JSON.parse(readFileSync(new URL(`../examples/${name}.json`, import.meta.url), 'utf8'));
const leaf = defaultFixture(), heart = heartFixture(), patch = flatPatchFixture(), { pairs } = read('correspondence/ovate-to-heart');
const layer = (type, id, change = {}, params = {}) => { const l = defaultLayer(type, id); return { ...l, ...change, mask: { ...l.mask, ...change.mask }, params: { ...l.params, ...params } }; };
const req = (layers, fixture = leaf, more = {}) => ({ ...defaultRequest(fixture), layers, checks: { selfIntersection: false }, ...more });
/** Codes other than the one for the check that these tests leave out. */
const codes = (r) => r.diagnostics.map((d) => d.code).filter((c) => c !== 'CHECK_SKIPPED');
const told = (r) => r.diagnostics.map((d) => `${d.code} ${d.message}`).join(' | ');
const top = (a) => a.reduce((m, v) => Math.max(m, Math.abs(v)), 0);

test('2: a muted layer is never shown, and solo picks among the visible ones', () => {
  const veins = layer('veins', 'veins'), waves = layer('undulation', 'waves');
  const relief = (a, b) => { const h = build(req([{ ...veins, ...a }, { ...waves, ...b }]), leaf).mesh.layerHeights; return ['veins', 'waves'].map((id) => top(h[id] ?? [0]) > 0); };
  assert.deepEqual(relief({ solo: true }, {}), [true, false]);
  assert.deepEqual(relief({ solo: true, visible: false }, {}), [false, false]);
  assert.deepEqual(relief({ solo: true, visible: false }, { solo: true }), [false, true]);
  const grain = layer('grain', 'grain', { solo: true, visible: false });
  assert.ok(core.bakeShadingDetail(req([grain]), leaf, { nu: 16, nv: 8 }).left.every((v) => v === 0));
});

test('3: a snapshot with corrupt content is refused, whatever its shape', () => {
  const swap = (a, i, j) => { [a[i], a[j]] = [a[j], a[i]]; }, zero = (a) => a.fill(0);
  const cases = {
    'zeroed positions': (s) => zero(s.mesh.positions.data), 'one vertex moved': (s) => { s.mesh.positions.data[31] += 0.5; }, 'zeroed normals': (s) => zero(s.mesh.normals.data), 'normal not unit': (s) => { s.mesh.baseNormals.data[2] = 0.5; },
    'flipped triangle': (s) => swap(s.mesh.indices.data, 3, 4), 'all triangles flipped': (s) => { for (let t = 0; t < s.mesh.indices.data.length; t += 3) swap(s.mesh.indices.data, t, t + 1); },
    'duplicate triangle': (s) => { const d = s.mesh.indices.data; d.splice(3, 3, d[0], d[1], d[2]); }, 'degenerate triangle': (s) => { s.mesh.indices.data[1] = s.mesh.indices.data[0]; },
    'unknown material': (s) => { s.mesh.materialIds.data[0] = 99; }, 'other half': (s) => { s.mesh.materialIds.data[0] = 3 - s.mesh.materialIds.data[0]; }, 'unknown region': (s) => { s.mesh.regionIds.data[0] = 42; }, 'wrong region': (s) => { s.mesh.regionIds.data[0] = 0; }, 'material table': (s) => { s.mesh.materials = []; }, 'region table': (s) => { delete s.mesh.regions; },
    'no boundary': (s) => { s.mesh.boundaryLoops = []; }, 'missing boundary': (s) => { delete s.mesh.boundaryLoops; }, 'wrong boundary': (s) => swap(s.mesh.boundaryLoops[0].vertices.data, 0, 5), 'boundary orientation': (s) => { s.mesh.boundaryLoops[0].orientation = 'cw'; },
    'missing networks': (s) => { delete s.networks; }, 'empty networks': (s) => { s.networks = {}; }, 'path missing': (s) => { s.networks.veins.paths = []; }, 'missing landmarks': (s) => { delete s.landmarks; }, 'landmark lost': (s) => { s.landmarks.pop(); }, 'landmark moved': (s) => { s.landmarks[2].address.u = 0.7; }, 'missing metrics': (s) => { delete s.metrics; },
    'landmark position': (s) => { s.landmarks[1].position[0] += 1e-3; }, 'landmark positions swapped': (s) => { const l = s.landmarks; [l[0].position, l[1].position] = [l[1].position, l[0].position]; }, 'landmark normal': (s) => { s.landmarks[1].normal = [1, 0, 0]; }, 'landmark extra': (s) => { s.landmarks[0].note = 'x'; },
    'one wrong unit normal': (s) => { const n = s.mesh.normals.data; [n[30], n[31], n[32]] = [Math.sin(0.01), 0, Math.cos(0.01)]; }, 'unknown parent': (s) => { s.networks.veins.paths[0].parent = 'veins:nobody'; }, 'vein width': (s) => { s.networks.veins.paths[0].width0 += 0.1; }, 'not a vein': (s) => { s.networks.veins.paths[0] = null; },
    'another request': (s) => { s.request.form.length += 1; }, 'another height': (s) => { s.request.layers[0].strength *= 1.1; },
    'duplicate anchors': (s) => { s.mesh.anchorIds.data[1] = s.mesh.anchorIds.data[0]; }, 'other anchors': (s) => { s.mesh.anchorIds.data[4] += 1; }, 'mesh units': (s) => { s.mesh.units = 'inch'; }, 'mesh handedness': (s) => { s.mesh.handedness = 'left'; }, 'topology id': (s) => { s.mesh.topologyId = 't-0'; },
    'rest plane': (s) => { s.mesh.rest.data[10] += 0.01; }, heights: (s) => { s.mesh.height.data[s.mesh.height.data.findIndex((h) => h > 0.1)] += 0.01; }, 'layer heights': (s) => { s.mesh.layerHeights = {}; }, parents: (s) => { s.mesh.parentage.data[0] = 3; },
    'error but valid': (s) => { s.diagnostics.push({ code: 'FOLDED', severity: 'error', message: 'x', layers: [], witness: {} }); }, 'warning but valid': (s) => { s.diagnostics.push({ code: 'UNDERSAMPLED', severity: 'warning', message: 'x', layers: [], witness: {} }); }, 'unverified without reason': (s) => { s.status = 'unverified'; }, 'no diagnostics': (s) => { delete s.diagnostics; }, 'marked but silent': (s) => { s.mesh.undersampled.data[0] = 1; },
  };
  const accepted = [];
  for (const [name, change] of Object.entries(cases)) {
    const s = read('snapshots/patch-vein'); change(s);
    try { loadSnapshot(s); accepted.push(name); } catch (e) { assert.match(e.message, /^Snapshot refused: /, `${name}: ${e.stack}`); }
  }
  assert.deepEqual(accepted, []);
});

test('3: honest snapshots load: leaves, blocked results, frozen edits, and builds that continue from them', () => {
  const make = (r, f, options) => { const result = build(r, f, options); return [result, loadSnapshot(JSON.stringify(toSnapshot(result, r, f)))]; };
  const [first, back] = make(defaultRequest(), leaf); assert.equal(back.status, 'valid');
  const wide = defaultRequest(); wide.form.widthRight = 40; make(wide, leaf, { previous: first, freeze: true });
  make(defaultRequest(heart), heart);
  for (const name of ['negative/undersampled', 'negative/folded-tight-bend', 'negative/crossing-in-curl', 'presets/key-demo', 'presets/patch-vein-bent']) { const p = read(name), [r, s] = make(p.request, p.fixture); assert.equal(s.status, r.status); }
});

test('3: compareResults looks at every array of a stored mesh and its rebuild', () => {
  const s = loadSnapshot(read('snapshots/patch-vein')), again = build(s.request, s.fixture, { previous: s, freeze: true });
  assert.deepEqual(core.compareResults(s, again), { same: true, differences: [] });
  const fields = (change) => { const q = structuredClone(s); change(q); const c = core.compareResults(q, again); assert.equal(c.same, false); return c.differences.map((d) => d.field); };
  assert.deepEqual(fields((q) => { q.mesh.normals[5] += 1e-3; }), ['mesh.normals']);
  assert.deepEqual(fields((q) => { q.mesh.materialIds[0] = 2; q.mesh.layerHeights.veins[3] += 1; }), ['mesh.materialIds', 'mesh.layerHeights.veins']);
  assert.deepEqual(fields((q) => { q.mesh.boundaryLoops[0].vertices[0] = 9; q.landmarks[0].position[0] += 1; q.status = 'unverified'; }), ['status', 'mesh.boundaryLoops', 'landmarks']);
  assert.deepEqual(fields((q) => { q.mesh.positions = q.mesh.positions.slice(3); }), ['mesh.positions']);
  const c = structuredClone(s); c.mesh.positions[7] += 1e-6; assert.equal(core.compareResults(c, again, { tolerance: 1e-5 }).same, true);
  near(core.compareResults(c, again).differences[0].largest, 1e-6, 1e-12);
});

test('4: a recipe for one leaf is refused on another until landmarks are matched', () => {
  const recipe = toRecipe(defaultRequest(), leaf), plain = { schema: 'bss/request@1', form: {}, layers: [] };
  const refused = (f) => { try { f(); } catch (e) { return e.code; } return 'accepted'; };
  assert.equal(recipe.fixture, leaf.id);
  assert.equal(refused(() => applyRecipe(plain, recipe, heart)), 'CORRESPONDENCE_REQUIRED');
  assert.ok(build(applyRecipe(plain, recipe, leaf), leaf).ok);
  // Without the fixture argument the request still knows which leaf it is for.
  const wrong = build(applyRecipe(plain, recipe), heart); assert.equal(wrong.status, 'infeasible'); assert.deepEqual(codes(wrong), ['CORRESPONDENCE_REQUIRED']);
  const moved = transferRecipe(recipe, leaf, heart, pairs).recipe; assert.equal(moved.fixture, heart.id);
  const request = applyRecipe(plain, moved, heart); assert.ok(build(request, heart).ok);
  assert.equal(refused(() => applyRecipe(plain, moved, leaf)), 'CORRESPONDENCE_REQUIRED');
  assert.equal(toRecipe(request, heart).fixture, heart.id);
  assert.equal(transferRecipe(recipe, heart, leaf, pairs).diagnostics[0].code, 'CORRESPONDENCE_REQUIRED', 'the source leaf must be the leaf of the recipe');
  // Files saved before recipes named their leaf.
  const old = structuredClone(recipe); delete old.fixture; assert.equal(refused(() => applyRecipe(plain, old, heart)), 'CORRESPONDENCE_REQUIRED'); assert.equal(refused(() => applyRecipe(plain, old, leaf)), 'accepted');
});

test('5: veins locked in spacing follow the landmarks on transfer, and every lost vein is named', () => {
  const veins = layer('veins', 'veins', { lock: 'spacing' }), recipe = toRecipe(req([veins]), leaf), t = transferRecipe(recipe, leaf, heart, pairs);
  const r = build(applyRecipe(req([], heart), t.recipe, heart), heart), before = build(req([veins]), leaf).networks.veins.paths.map((p) => p.id), after = r.networks.veins.paths.map((p) => p.id);
  const lost = before.filter((id) => !after.includes(id));
  assert.deepEqual(t.clipped.map((c) => c.motifId).filter((id) => lost.includes(id)).sort(), lost.sort());
  assert.ok(lost.length); assert.equal(t.status, 'unverified'); assert.ok(t.clipped.every((c) => c.amount > 0 && c.units && c.reason));
  assert.deepEqual(r.diagnostics.filter((d) => d.code === 'MOTIF_CLIPPED').flatMap((d) => d.witness.motifs).sort(), lost);
  // Moving the landmarks moves the veins.
  const other = structuredClone(heart); other.landmarks.find((l) => l.id === 'midrib-lower').address.u = 0.45; other.landmarks.find((l) => l.id === 'midrib-upper').address.u = 0.85;
  const u = build(applyRecipe(req([], other), transferRecipe(recipe, leaf, other, pairs).recipe, other), other).networks.veins.paths.map((p) => p.points[0][0]);
  assert.notDeepEqual(u, r.networks.veins.paths.map((p) => p.points[0][0]));
  // The spacing itself stays locked in mm.
  near(r.metrics['veins.spacing'].achieved, build(req([veins]), leaf).metrics['veins.spacing'].achieved, 0.05);
  // A shorter leaf without any transfer loses veins too.
  const short = build(req([veins], leaf, { form: { ...leaf.form, length: 60 } }), leaf); assert.ok(codes(short).includes('MOTIF_CLIPPED')); assert.ok(short.diagnostics.flatMap((d) => d.witness.motifs ?? []).includes('veins:L07'));
});

test('6: broad strokes at the margin and veins masked to one half are resolved by the mesh', () => {
  const bad = [];
  const see = (name, layers, f = leaf) => { const r = build(req(layers, f), f); if (codes(r).length) bad.push(`${name}: ${told(r)}`); };
  see('left veins', [layer('veins', 'veins', { mask: { sides: ['L'] } })]); see('right veins', [layer('veins', 'veins', { mask: { sides: ['R'] } })]); see('left veins on the heart', [layer('veins', 'veins', { mask: { sides: ['L'] } })], heart);
  see('left undulation', [layer('undulation', 'undulation', { mask: { sides: ['L'] } })]); see('masked band', [layer('veins', 'veins', { mask: { uRange: [0.3, 0.7], vRange: [0.2, 0.8] } })]);
  let k = 0;
  for (const radius of [2, 5]) for (const u of [0.2, 0.45, 0.7, 0.85]) for (const s of [1, -1]) see(`stroke ${++k}`, [layer('strokes', 'strokes', {}, { strokes: [{ id: 'S1', points: [[u, 0.4 * s], [u + 0.04, 0.7 * s], [u + 0.08, s]], radius, height: 0.8 }] })]);
  assert.deepEqual(bad, []);
});

test('6: veins and strokes without height are not flagged', () => {
  const none = [layer('veins', 'veins', { strength: 0 }), layer('strokes', 's', {}, { strokes: [{ id: 'S1', points: [[0.5, 0.4], [0.6, 0.5]], radius: 0.4, height: 0 }] })];
  assert.deepEqual(codes(build(req(none, leaf, { sampling: { ...leaf.sampling, refine: false } }), leaf)), []);
});

test('8: a single dot that falls between the vertices is reported', () => {
  const dot = layer('strokes', 's', {}, { strokes: [{ id: 'S1', points: [[0.513, 0.437]], radius: 0.3, height: 0.8 }] });
  const coarse = build(req([dot], leaf, { sampling: { ...leaf.sampling, refine: false } }), leaf), frozen = build(req([dot]), leaf, { previous: build(req([]), leaf), freeze: true });
  for (const r of [coarse, frozen]) { assert.equal(r.status, 'unverified'); assert.ok(codes(r).includes('UNDERSAMPLED')); assert.deepEqual(r.diagnostics.find((d) => d.code === 'UNDERSAMPLED').witness.motifs, ['s:S1']); }
  assert.deepEqual(codes(build(req([dot]), leaf)), []);
});

test('9: a height override also works on an explicit path that starts at zero height', () => {
  const r = defaultRequest(patch), l = r.layers[0], path = l.params.network.paths[0];
  const peak = (h0, h1, height) => { const q = structuredClone(r); Object.assign(q.layers[0].params.network.paths[0], { height0: h0, height1: h1 }); q.layers[0].params.overrides = { [path.id]: { height } }; const b = build(q, patch); assert.ok(b.networks.veins.paths.every((p) => Number.isFinite(p.height0) && Number.isFinite(p.height1))); return b.metrics['veins.relief']; };
  for (const [a, b] of [[0, 0], [0, 0.5], [0.5, 0], [0.4, 0.4]]) { const m = peak(a, b, 0.8); near(m.requested, 0.8, 1e-12, `${a} to ${b}`); assert.ok(m.achieved > 0.55, `${a} to ${b}: ${m.achieved}`); }
});

test('10: malformed requests and fixtures are refused by name, never thrown', () => {
  const V = () => req([layer('veins', 'veins')]), cases = {
    'landmark null': (r, f) => { f.landmarks[0] = null; }, 'landmark without address': (r, f) => { delete f.landmarks[3].address; }, 'landmark v = 3': (r, f) => { f.landmarks[4].address.v = 3; }, 'landmark id twice': (r, f) => { f.landmarks[1].id = 'base'; }, 'landmark without id': (r, f) => { delete f.landmarks[1].id; },
    'override null': (r) => { r.layers[0].params.overrides['veins:L03'] = null; }, 'override of nothing': (r) => { r.layers[0].params.overrides['veins:Q99'] = { height: 1 }; }, 'reachesMargin "no"': (r) => { r.layers[0].params.overrides['veins:L03'] = { reachesMargin: 'no' }; }, 'hidden 1': (r) => { r.layers[0].params.overrides['veins:L03'] = { hidden: 1 }; }, 'overrides list': (r) => { r.layers[0].params.overrides = []; },
    'warp true': (r, f, ref) => { ref.warp = true; }, 'warp without sides': (r, f, ref) => { ref.warp = {}; }, 'warp not rising': (r, f, ref) => { ref.warp = read('correspondence/ovate-to-heart') && transferRecipe(toRecipe(V(), leaf), leaf, heart, pairs).recipe.reference.warp; ref.warp.left.midrib[1][1] = 0.99; },
    'reference stem': (r, f, ref) => { ref.stem = { length: -3, halfWidth: 1 }; }, 'reference stem text': (r, f, ref) => { ref.stem = 'x'; }, 'reference kind': (r, f, ref) => { ref.kind = 'tree'; }, 'reference text': (r) => { r.reference = 'x'; },
    'reachesMargin in a path': (r) => { r.layers[0].params.network = { paths: [{ id: 'a', points: [[0.1, 0.1], [0.4, 0.4]], width0: 1, width1: 1, height0: 1, height1: 1, reachesMargin: 'no' }] }; },
  };
  for (const [name, change] of Object.entries(cases)) {
    const r = V(), f = defaultFixture(), ref = { ...toRecipe(r, f).reference }; change(r, f, ref); if (Object.keys(ref).length && /warp|reference (stem|kind)/.test(name)) r.reference = ref;
    const got = build(r, f); assert.equal(got.status, 'infeasible', name); assert.ok(codes(got).some((c) => c === 'BAD_SCHEMA' || c === 'OUT_OF_RANGE'), name);
  }
  // An edit of a vein that the current count leaves out is kept, and only noted.
  const kept = V(); kept.layers[0].params.count = 2; kept.layers[0].params.overrides['veins:R03'] = { height: 1 };
  const got = build(kept, leaf); assert.ok(got.ok); assert.ok(got.diagnostics.some((d) => d.severity === 'info' && /veins:R03/.test(d.message)));
});

test('10: replacing any part of a request, fixture or recipe by nonsense never throws', () => {
  const full = req([layer('undulation', 'u'), layer('veins', 'veins', {}, { count: 1, overrides: { 'veins:L01': { height: 0.5 } } }), layer('strokes', 's', {}, { strokes: [{ id: 'S1', points: [[0.4, 0.4], [0.5, 0.5]], radius: 3, height: 0.5 }] })]);
  full.layers.push(layer('veins', 'own', {}, { network: { strength: 0.4, width: 1, paths: [{ id: 'a', parent: null, side: 'L', points: [[0.2, 0.2], [0.4, 0.4]], width0: 1, width1: 1, height0: 0.4, height1: 0.4 }] } }));
  const moved = transferRecipe(toRecipe(full, leaf), leaf, heart, pairs).recipe, base = { request: applyRecipe(full, moved, heart), fixture: heart };
  const walk = (v, path = []) => (v && typeof v === 'object' ? [path, ...Object.keys(v).slice(0, 4).flatMap((k) => walk(v[k], [...path, k]))] : [path]);
  const set = (root, path, value) => { let q = root; for (const k of path.slice(0, -1)) q = q[k]; if (value === undefined) delete q[path.at(-1)]; else q[path.at(-1)] = value; };
  const thrown = [];
  for (const path of walk(base).filter((p) => p.length > 1)) for (const value of [null, undefined, 'x', -7, {}, [], [null], true]) {
    const q = structuredClone(base); set(q, path, value);
    try { validateRequest(q.request, q.fixture); if (path.length < 5) core.bakeShadingDetail(q.request, q.fixture, { nu: 3, nv: 3 }); } catch (e) { thrown.push(`${path.join('.')} = ${JSON.stringify(value)}: ${e.message}`); }
  }
  const recipe = toRecipe(full, leaf);
  for (const path of walk(recipe)) if (path.length) for (const value of [null, undefined, 'x', {}, [null]]) {
    const q = structuredClone(recipe); set(q, path, value);
    try { const t = transferRecipe(q, leaf, heart, pairs); assert.ok(t.status); } catch (e) { thrown.push(`recipe ${path.join('.')} = ${JSON.stringify(value)}: ${e.message}`); }
  }
  for (const f of [null, {}, { ...leaf, landmarks: null }, { ...leaf, landmarks: [null] }]) for (const [a, b] of [[f, heart], [leaf, f]]) try { assert.equal(transferRecipe(recipe, a, b, pairs).status, 'infeasible'); } catch (e) { thrown.push(`transfer fixture ${JSON.stringify(f)?.slice(0, 30)}: ${e.message}`); }
  assert.deepEqual(thrown, []);
});

test('15: achieved relief is measured after masking, and a mask that takes most of it is reported', () => {
  const waves = (mask) => build(req([layer('undulation', 'waves', { strength: 3, mask })]), leaf);
  const narrow = waves({ uRange: [0.5, 0.505], feather: 0.2 }), m = narrow.metrics['waves.relief'];
  assert.equal(narrow.status, 'unverified'); assert.ok(codes(narrow).includes('MASKED_OUT'), told(narrow));
  near(m.achieved, top(narrow.mesh.layerHeights.waves), 1e-12); assert.ok(m.achieved < 0.1);
  const d = narrow.diagnostics.find((q) => q.code === 'MASKED_OUT'); assert.deepEqual(d.layers, ['waves']); assert.ok(d.observed < d.expected);
  for (const mask of [{}, { sides: ['L'] }, { uRange: [0.3, 0.7], feather: 0.2 }]) { const r = waves(mask); assert.ok(!codes(r).includes('MASKED_OUT')); near(r.metrics['waves.relief'].achieved, top(r.mesh.layerHeights.waves), 1e-12); }
  const dot = (mask) => build(req([layer('strokes', 's', { mask }, { strokes: [{ id: 'S1', points: [[0.4, 0.5], [0.5, 0.5]], radius: 3, height: 0.8 }] })]), leaf);
  assert.ok(codes(dot({ sides: ['R'] })).includes('MASKED_OUT')); assert.deepEqual(codes(dot({ sides: ['L'] })), []);
});

test('refinement that settles slowly still ends in a finished mesh', () => {
  // Found by the seeded mixed requests: one edge or two were left to split when the passes ran out.
  const paint = layer('strokes', 'paint', { mask: { sides: ['L'], feather: 0.05, marginFade: 0.08 } }, { strokes: [{ id: 'paint:0', points: [[0.8425553388893604, -0.49647983447648586], [0.398104009591043, -0.47543468568474057]], radius: 3.643735946738161, height: 0.9797233259305358 }] });
  const r = build(req([{ ...paint, strength: 1, seed: 1 }], leaf, { form: { length: 158.386461019516 } }), leaf);
  assert.ok(r.ok, told(r)); assert.ok(!codes(r).includes('VERTEX_BUDGET'));
});

test('6: veins and strokes without height do not shape the mesh, whatever their width', () => {
  const plain = build(req([]), leaf), id = (r) => r.mesh.topologyId;
  const flat = [layer('veins', 'veins', { strength: 0 }, { width: 0.4 }), layer('strokes', 's', { strength: 0 }, { strokes: [{ id: 'S1', points: [[0.5, 0.4], [0.6, 0.5]], radius: 0.3, height: 0.5 }] })];
  const r = build(req(flat), leaf); assert.deepEqual(codes(r), []); assert.equal(id(r), id(plain));
  // One flat vein among raised ones: the others still get their edges.
  const path = (name, v, height) => ({ id: name, parent: null, side: 'L', points: [[0.3, v], [0.6, v]], width0: 1.5, width1: 1.5, height0: height, height1: height });
  const drawn = (...paths) => build(req([layer('veins', 'veins', { strength: 0.4 }, { network: { paths } })]), leaf);
  assert.equal(id(drawn(path('a', 0.3, 0), path('b', 0.6, 0.4))), id(drawn(path('b', 0.6, 0.4))));
  assert.equal(id(drawn(path('b', 0.6, 0.1))), id(drawn(path('b', 0.6, 0.4)))); // but how high never matters
});
