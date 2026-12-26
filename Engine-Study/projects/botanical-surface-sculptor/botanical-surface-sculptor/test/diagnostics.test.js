import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { PARAMETER_RANGES, build, defaultFixture, defaultLayer, defaultRequest, flatPatchFixture, heartFixture, validateRequest } from '../src/core/index.js';
import { findSelfIntersections, makeOrder, trianglesCross } from '../src/core/intersect.js';
import { errors } from './helpers.js';

const fixture = defaultFixture();
const example = (name) => JSON.parse(readFileSync(new URL(`../examples/${name}.json`, import.meta.url), 'utf8'));

test('out-of-range and malformed input is refused, never clamped', () => {
  const cases = [
    ['OUT_OF_RANGE', (r) => { r.layers[1].params.angle = 80; }], ['OUT_OF_RANGE', (r) => { r.layers[1].params.count = 19; }], ['OUT_OF_RANGE', (r) => { r.layers[1].strength = 1.51; }],
    ['OUT_OF_RANGE', (r) => { r.form.length = -5; }], ['OUT_OF_RANGE', (r) => { r.layers[1].params.spacingVariation = 1.2; }],
    ['BAD_SCHEMA', (r) => { r.form.length = NaN; }], ['BAD_SCHEMA', (r) => { r.form.lenght = 90; }], ['BAD_SCHEMA', (r) => { r.schema = 'bss/request@2'; }],
    ['BAD_SCHEMA', (r) => { r.layers[1].id = r.layers[0].id; }], ['BAD_SCHEMA', (r) => { r.layers[1].params.count = 3.5; }], ['BAD_SCHEMA', (r) => { r.layers = null; }],
    ['BAD_SCHEMA', (r) => { r.layers[0].blend = 'multiply'; }],
  ];
  for (const [code, change] of cases) {
    const r = defaultRequest(); change(r); const got = build(r, fixture);
    assert.equal(got.status, 'infeasible'); assert.equal(got.mesh, null); assert.ok(errors(got).includes(code), `${code}: ${change}`);
    assert.equal(validateRequest(r, fixture).ok, false);
  }
  const d = build({ ...defaultRequest(), form: { tipCurl: 500 } }, fixture).diagnostics[0];
  assert.equal(d.observed, 500); assert.equal(d.units, 'deg'); assert.deepEqual(d.expected, [PARAMETER_RANGES.form.tipCurl.min, PARAMETER_RANGES.form.tipCurl.max]);
});

test('undersampled detail is flagged with layer, size and vertices, and never passes as valid', () => {
  const { request, fixture: f } = example('negative/undersampled'), r = build(request, f), d = r.diagnostics.find((q) => q.code === 'UNDERSAMPLED');
  assert.equal(r.status, 'unverified'); assert.deepEqual(d.layers, ['fine-veins']); assert.ok(d.observed < d.expected); assert.ok(d.feature.size < 0.5);
  assert.ok(r.mesh.undersampled.some((q) => q === 1)); assert.ok(d.witness.motifs.length > 0);
});

test('a vein that slips between all vertices is still found', () => {
  const f = flatPatchFixture(), r = defaultRequest(f);
  r.layers[0].params.network.paths[0] = { ...r.layers[0].params.network.paths[0], points: [[0.1, 0.05], [0.9, 0.05]], width0: 0.4, width1: 0.4 };
  r.sampling = { ...f.sampling, refine: false, spacing: 2 };
  const got = build(r, f);
  assert.ok(got.mesh.height.every((h) => h === 0), 'no vertex sees it'); assert.equal(got.status, 'unverified'); assert.ok(got.mesh.undersampled.some((q) => q === 1));
});

test('geometry grain beyond the vertex budget reports both the budget and the shortfall', () => {
  const r = defaultRequest(); r.layers[2].carrier = 'geometry'; r.sampling.maxVertices = 60000;
  const got = build(r, fixture), codes = got.diagnostics.map((d) => d.code);
  assert.equal(got.status, 'unverified'); assert.ok(codes.includes('VERTEX_BUDGET') && codes.includes('UNDERSAMPLED')); assert.ok(got.mesh.height.length <= 60000);
});

test('a mask edge without feather is reported as too sharp for the mesh', () => {
  const r = defaultRequest(); r.layers = [defaultLayer('undulation')]; r.layers[0].mask.uRange = [0.3, 0.7]; r.layers[0].mask.feather = 0;
  const got = build(r, fixture); assert.equal(got.status, 'unverified'); assert.match(got.diagnostics[0].message, /mask edge/);
});

test('folding on a tight bend is blocked, names the layer and keeps the mesh for display only', () => {
  const { request, fixture: f } = example('negative/folded-tight-bend'), r = build(request, f), d = r.diagnostics.find((q) => q.code === 'FOLDED');
  assert.equal(r.status, 'infeasible'); assert.equal(r.mesh, null); assert.ok(r.rejected.positions.length > 0); assert.deepEqual(d.layers, ['ridge']);
  assert.ok(d.observed >= 1); assert.ok(d.witness.triangles.length > 0);
  // Just inside the focal distance (1.833 mm) the same ridge is accepted.
  const lower = structuredClone(request); lower.layers[0].params.strokes[0].height = 1.6; assert.deepEqual(errors(build(lower, f)), []);
  const higher = structuredClone(request); higher.layers[0].params.strokes[0].height = 1.9; assert.deepEqual(errors(build(higher, f)).slice(0, 1), ['FOLDED']);
});

test('self-intersection: known crossings, brute force agreement, skipping', () => {
  const tri = (...p) => Float64Array.from(p.flat());
  const T = [0, 3, 6, 9, 12, 15], X = (P) => trianglesCross(P, ...T), A = [[0, 0, 0], [2, 0, 0], [0, 2, 0]];
  assert.equal(X(tri(...A, [0.5, 0.5, -1], [0.5, 0.5, 1], [0.6, 3, 0])), true, 'pierced');
  assert.equal(X(tri(...A, [0.5, 0.5, 0.01], [0.5, 0.5, 1], [0.6, 3, 1])), false, 'above');
  assert.equal(X(tri(...A, [0.2, 0.2, 0], [1, 0.2, 0], [0.2, 1, 0])), true, 'coplanar overlap');
  assert.equal(X(tri(...A, [2, 0, 0], [0, 2, 0], [2, 2, 0])), false, 'shared edge only touches');
  assert.equal(X(tri(...A, [5, 0, 0], [7, 0, 0], [5, 2, 1e-7])), false, 'far apart, nearly coplanar');
  const { request, fixture: f } = example('negative/crossing-in-curl'), sampling = { ...f.sampling, refine: false }, r = build({ ...request, sampling }, f), m = r.rejected;
  assert.ok(errors(r).includes('SELF_INTERSECTION'));
  let brute = 0;
  for (let s = 0; s < m.indices.length; s += 3) for (let t = s + 3; t < m.indices.length; t += 3) {
    const a = Array.from(m.indices.subarray(s, s + 3)), b = Array.from(m.indices.subarray(t, t + 3));
    let apart = a.some((q) => b.includes(q));
    for (let k = 0; k < 3 && !apart; k++) { const p = a.map((q) => m.positions[3 * q + k]), q = b.map((i) => m.positions[3 * i + k]); apart = Math.max(...p) < Math.min(...q) || Math.max(...q) < Math.min(...p); }
    if (!apart && trianglesCross(m.positions, ...a.map((q) => 3 * q), ...b.map((q) => 3 * q))) brute++;
  }
  const points = { n: m.height.length, x: m.rest.filter((_, i) => i % 2 === 0), y: m.rest.filter((_, i) => i % 2 === 1) };
  assert.ok(brute > 0); assert.equal(findSelfIntersections(m.indices, m.positions, makeOrder(m.indices, points)).count, brute);
  const skipped = build({ ...defaultRequest(), checks: { selfIntersection: false } }, fixture);
  assert.equal(skipped.status, 'unverified'); assert.deepEqual(skipped.diagnostics.map((d) => d.code), ['CHECK_SKIPPED']); assert.equal(skipped.metrics.selfIntersections.achieved, null);
});

test('each slider builds over its whole range from the default leaf', () => {
  const run = (change) => { const r = defaultRequest(); r.sampling = { ...r.sampling, spacing: 1.6, samplesAcross: 5.2 }; change(r); return build(r, fixture); };
  for (const [key, { min, max }] of Object.entries(PARAMETER_RANGES.form)) for (const v of [min, max]) assert.deepEqual(errors(run((r) => { r.form[key] = v; })), [], `form.${key} = ${v}`);
  for (const [key, { min, max }] of Object.entries(PARAMETER_RANGES.veins)) for (const v of [min, max]) assert.deepEqual(errors(run((r) => { const l = r.layers[1]; if (key in l.params) l.params[key] = v; else l[key] = v; })), [], `veins.${key} = ${v}`);
});

test('every saved example builds to the status it declares', () => {
  for (const name of ['presets/plain', 'presets/sparse', 'presets/strongly-veined', 'presets/irregular-rippled', 'presets/key-demo', 'presets/patch-vein-bent', 'negative/undersampled', 'negative/folded-tight-bend', 'negative/crossing-in-curl']) {
    const p = example(name), r = build(p.request, p.fixture);
    assert.equal(r.status, p.expected.status, name); if (p.expected.code) assert.ok(r.diagnostics.some((d) => d.code === p.expected.code), name);
  }
});

test('short, wide leaves with a steep base keep every flat triangle upright, also at coarse sampling', () => {
  // Found by the paired extremes: address midpoints between rows of very different width left thin triangles inverted.
  const cases = [
    [{ length: 40 }, { angle: 75 }, 0.5], [{ length: 40 }, { count: 18 }, 0.5], [{ length: 40, widthLeft: 45 }, {}, 1],
    [{ length: 40, widthLeft: 60, widthRight: 58.5, fullnessLeft: 1, fullnessRight: -1 }, { count: 18, angle: 75, width: 1 }, 0.4],
    [{ length: 50.5, widthLeft: 60, widthRight: 8, fullnessLeft: 1, fullnessRight: -1 }, { count: 18, angle: 75, width: 1 }, 0.5],
  ];
  for (const [form, params, scale] of cases) {
    const fixture = defaultFixture(), request = defaultRequest(fixture);
    request.layers = request.layers.filter((l) => l.type === 'veins');
    Object.assign(request.form, { cupping: 0, tipCurl: 0, waviness: 0, arch: 0, bend: 0 }, form);
    Object.assign(request.layers[0].params, params);
    request.sampling = { ...fixture.sampling, scale };
    const { mesh, rejected } = build(request, fixture), { rest: r, indices: t } = mesh ?? rejected;
    let inverted = 0;
    for (let k = 0; k < t.length; k += 3) {
      const [a, b, c] = [2 * t[k], 2 * t[k + 1], 2 * t[k + 2]];
      if (!((r[b] - r[a]) * (r[c + 1] - r[a + 1]) - (r[b + 1] - r[a + 1]) * (r[c] - r[a]) > 0)) inverted++;
    }
    assert.equal(inverted, 0, JSON.stringify({ form, params, scale }));
  }
});

test('an outline that overlaps itself while still flat is blocked and named', () => {
  const fixture = heartFixture(), request = defaultRequest(fixture);
  Object.assign(request.form, { length: 40, widthLeft: 57, widthRight: 60, fullnessLeft: -1, fullnessRight: 1 });
  request.layers = [];
  const result = build(request, fixture), note = result.diagnostics.find((d) => d.code === 'FOLDED');
  assert.equal(result.status, 'infeasible');
  assert.match(note.message, /flat outline of the (left|right) half overlaps itself/);
  assert.ok(note.observed <= 0);
});
