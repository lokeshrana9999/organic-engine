// Regression checks for the independent review (numbers are the review's), damaged snapshots, and proof that the checks can fail.
import { readFileSync } from 'node:fs';
import { core, exported, req, layer, network, path, codes, errors, brief, meshProblems, statusProblems } from '../lib/driver.mjs';
import { compare, landmarkDrift, locateLandmarks, makeLocator, measuredHeights } from '../lib/mesh.mjs';

const leaf = () => structuredClone(core.defaultFixture()), heart = () => structuredClone(core.heartFixture());
const example = (f) => JSON.parse(readFileSync(new URL(`../../examples/${f}`, import.meta.url), 'utf8'));
const strokes = (id, list, over = {}) => layer('strokes', id, { strength: 1, ...over, params: { strokes: list } });
const relief = (mesh, sel = () => true) => measuredHeights(mesh.positions, mesh.basePositions, mesh.indices).reduce((m, h, i) => (sel(i) ? Math.max(m, Math.abs(h)) : m), 0);
const attempt = (f) => { try { return f(); } catch (e) { return { threw: String(e), code: e.code, status: 'threw', ok: false, diagnostics: [] }; } };

export const groups = {
  'review2-mute-solo'(r) {
    const fx = leaf(), make = (a, b) => [layer('veins', 'veins', a), layer('undulation', 'broad', { strength: 0.6, ...b })], on = core.build(req(make({}, {})), fx);
    // Expected from the ruling: a muted layer is never shown; solo restricts to soloed layers that are visible.
    const table = [[1, 0, 1, 0, 'veins+broad'], [0, 0, 1, 0, 'broad'], [1, 1, 1, 0, 'veins'], [0, 1, 1, 0, ''], [0, 1, 0, 0, ''], [1, 1, 0, 1, 'veins'], [0, 1, 1, 1, 'broad'], [1, 1, 1, 1, 'veins+broad'], [0, 1, 0, 1, '']];
    for (const [va, sa, vb, sb, want] of table) {
      const e = exported(req(make({ visible: !!va, solo: !!sa }, { visible: !!vb, solo: !!sb })), fx, { previous: on, freeze: true });
      const alone = exported(req(make({}, {}).filter((l) => want.includes(l.id))), fx, { previous: on, freeze: true });
      r.equal({ id: `veins-${va ? 'on' : 'mute'}${sa ? '-solo' : ''}-broad-${vb ? 'on' : 'mute'}${sb ? '-solo' : ''}`, name: `shows ${want || 'the smooth base'}`, expected: [true, want !== ''], observed: [!!e.mesh && compare(e.mesh.positions, alone.mesh.positions).same, !!e.mesh && relief(e.mesh) > 0], fixture: fx.id, parameters: { veins: { visible: !!va, solo: !!sa }, broad: { visible: !!vb, solo: !!sb } } });
    }
  },

  'review3-loader'(r) {
    // Damage to one saved leaf. The loader must refuse each, whatever the damage leaves intact.
    const fx = leaf(), q = core.defaultRequest(), request = { ...q, sampling: { ...fx.sampling, spacing: 4, refine: false } }, e = exported(request, fx), where = { fixture: fx.id, parameters: { sampling: request.sampling } };
    const sound = attempt(() => core.loadSnapshot(JSON.parse(e.json)));
    r.equal({ id: 'undamaged', name: 'the undamaged snapshot loads', expected: undefined, observed: sound.threw, ...where });
    const d = (s, k) => s.mesh[k].data, tri = (s, t) => d(s, 'indices').slice(3 * t, 3 * t + 3), first = (a, f) => a.findIndex(f);
    const damage = {
      'positions-zero': (s) => d(s, 'positions').fill(0), 'positions-one': (s) => { d(s, 'positions')[3 * 200 + 2] += 0.01; }, 'positions-short': (s) => { d(s, 'positions').splice(-3); }, 'positions-text': (s) => { d(s, 'positions')[7] = '1.5'; }, 'positions-null': (s) => { d(s, 'positions')[7] = null; }, 'positions-float32': (s) => { s.mesh.positions.type = 'Float32Array'; }, 'positions-itemsize': (s) => { s.mesh.positions.itemSize = 2; }, 'positions-missing': (s) => { delete s.mesh.positions; },
      'base-zero': (s) => d(s, 'basePositions').fill(0), 'base-one': (s) => { d(s, 'basePositions')[3 * 200] += 0.01; },
      'normals-zero': (s) => d(s, 'normals').fill(0), 'normals-flipped': (s) => { s.mesh.normals.data = d(s, 'normals').map((x) => -x); }, 'normals-one': (s) => { const n = d(s, 'normals'), i = 3 * 150; [n[i], n[i + 1], n[i + 2]] = [1, 0, 0]; }, 'base-normals-zero': (s) => d(s, 'baseNormals').fill(0),
      'triangle-flipped': (s) => { const [a, b, c] = tri(s, 100); d(s, 'indices').splice(300, 3, b, a, c); }, 'triangle-duplicate': (s) => { d(s, 'indices').push(...tri(s, 100)); d(s, 'materialIds').push(d(s, 'materialIds')[100]); }, 'triangle-removed': (s) => { d(s, 'indices').splice(300, 3); d(s, 'materialIds').splice(100, 1); }, 'triangle-repeated-corner': (s) => { d(s, 'indices')[301] = d(s, 'indices')[300]; }, 'triangle-out-of-range': (s) => { d(s, 'indices')[300] = 1e9; }, 'triangle-negative': (s) => { d(s, 'indices')[300] = -1; }, 'triangle-other-vertex': (s) => { d(s, 'indices')[300] = (d(s, 'indices')[300] + 200) % (d(s, 'positions').length / 3); },
      'material-unknown': (s) => { d(s, 'materialIds')[100] = 99; }, 'material-swapped': (s) => { const m = d(s, 'materialIds'), i = first(m, (x) => x === 1); m[i] = 2; }, 'materials-table-missing': (s) => { delete s.mesh.materials; },
      'region-unknown': (s) => { d(s, 'regionIds')[100] = 77; }, 'regions-table-missing': (s) => { delete s.mesh.regions; },
      'loops-missing': (s) => { delete s.mesh.boundaryLoops; }, 'loops-empty': (s) => { s.mesh.boundaryLoops = []; }, 'loop-reversed': (s) => { s.mesh.boundaryLoops[0].vertices.data.reverse(); }, 'loop-short': (s) => { s.mesh.boundaryLoops[0].vertices.data.splice(5, 1); }, 'loop-open': (s) => { s.mesh.boundaryLoops[0].closed = false; },
      'networks-missing': (s) => { delete s.networks; }, 'networks-empty': (s) => { s.networks = {}; }, 'network-path-removed': (s) => { s.networks.veins.paths.pop(); }, 'network-duplicate-id': (s) => { const p = s.networks.veins.paths; p[2].id = p[1].id; }, 'network-unknown-parent': (s) => { s.networks.veins.paths[2].parent = 'veins:nobody'; },
      'landmarks-missing': (s) => { delete s.landmarks; }, 'landmark-removed': (s) => { s.landmarks.pop(); }, 'landmark-moved': (s) => { s.landmarks[3].position[0] += 1; }, 'landmark-address': (s) => { s.landmarks[3].address.u = 0.123; }, 'landmarks-swapped': (s) => { const l = s.landmarks; [l[2].position, l[3].position] = [l[3].position, l[2].position]; },
      'anchor-duplicate': (s) => { d(s, 'anchorIds')[11] = d(s, 'anchorIds')[10]; }, 'anchor-changed': (s) => { d(s, 'anchorIds')[10] += 1; },
      'parent-unknown': (s) => { d(s, 'parentage')[20] = 1e8; }, 'address-moved': (s) => { d(s, 'addresses')[2 * 200] += 0.01; }, 'rest-moved': (s) => { d(s, 'rest')[2 * 200] += 0.5; },
      'height-changed': (s) => { d(s, 'height')[200] += 0.2; }, 'layer-height-changed': (s) => { s.mesh.layerHeights.veins.data[200] += 0.2; }, 'layer-height-missing': (s) => { delete s.mesh.layerHeights.veins; },
      'mesh-units': (s) => { s.mesh.units = 'inch'; }, 'units': (s) => { s.units = 'inch'; }, 'handedness': (s) => { s.handedness = 'left'; }, 'schema': (s) => { s.schema = 'bss/snapshot@2'; }, 'topology-id': (s) => { s.mesh.topologyId = 't-0000000000000000'; },
      'error-but-valid': (s) => { s.status = 'valid'; s.diagnostics = [{ code: 'FOLDED', severity: 'error', message: 'x', layers: [], witness: {} }]; }, 'warning-hidden': (s) => { s.status = 'valid'; }, 'status-unknown': (s) => { s.status = 'fine'; }, 'blocked-with-mesh': (s) => { s.status = 'infeasible'; }, 'request-missing': (s) => { delete s.request; }, 'fixture-missing': (s) => { delete s.fixture; }, 'mesh-missing': (s) => { s.mesh = null; },
    };
    for (const [id, f] of Object.entries(damage)) {
      const s = JSON.parse(e.json); f(s);
      const changed = JSON.stringify(s) !== e.json, x = attempt(() => core.loadSnapshot(s));
      r.add({ id, name: 'a damaged snapshot is refused with a reason', kind: 'exact', expected: 'refused', observed: !changed ? 'nothing was damaged' : x.threw ? `refused: ${x.threw.slice(0, 120)}` : 'accepted', pass: changed && !!x.threw && !/TypeError|RangeError|ReferenceError/.test(x.threw), ...where });
    }
    // Self-consistent, but not what the stored request describes: only a rebuild can tell.
    const s = JSON.parse(e.json); s.request.form.tipCurl = 60; const y = attempt(() => { const l = core.loadSnapshot(s); return core.compareResults(l, core.build(l.request, l.fixture, { previous: l, freeze: true })); });
    r.add({ id: 'other-request', name: 'a snapshot whose request describes another leaf does not match its rebuild', kind: 'exact', expected: 'refused or not the same', observed: y.threw ?? { same: y.same }, pass: !!y.threw || y.same === false, ...where });
    const o = core.loadSnapshot(JSON.parse(e.json)), z = core.compareResults(o, core.build(o.request, o.fixture, { previous: o, freeze: true }));
    r.equal({ id: 'own-request', name: 'and the undamaged one does match', expected: true, observed: z.same, ...where, witness: z.differences });
  },

  'review4-recipe-other-leaf'(r) {
    const A = leaf(), H = heart(), Q = req([layer('veins', 'veins')]), recipe = JSON.parse(JSON.stringify(core.toRecipe(Q, A))), where = { fixture: H.id, parameters: { recipeFrom: A.id } };
    r.equal({ id: 'names-leaf', name: 'a recipe names the leaf whose addresses it uses', expected: A.id, observed: recipe.fixture, ...where });
    const x = attempt(() => core.applyRecipe(req([]), recipe, H));
    r.equal({ id: 'refused', name: 'applying it to another leaf without landmarks is refused', expected: ['threw', 'CORRESPONDENCE_REQUIRED'], observed: [x.status, x.code ?? null], ...where, witness: x.threw });
    const b = attempt(() => core.build(core.applyRecipe(req([]), recipe), H));
    r.equal({ id: 'build-refused', name: 'and so is building the unbound request on another leaf', expected: ['infeasible', null, true], observed: [b.status, b.mesh && 'mesh', codes(b).includes('CORRESPONDENCE_REQUIRED')], ...where, witness: codes(b) });
    r.equal({ id: 'own-leaf', name: 'on its own leaf it applies', expected: 'valid', observed: attempt(() => core.build(core.applyRecipe(req([]), recipe, A), A)).status, fixture: A.id });
    const c = example('correspondence/ovate-to-heart.json').pairs, t = core.transferRecipe(recipe, A, H, c), back = attempt(() => core.applyRecipe(req([]), t.recipe, A));
    r.equal({ id: 'transferred', name: 'a transferred recipe belongs to the target only', expected: [H.id, 'valid', 'CORRESPONDENCE_REQUIRED'], observed: [t.recipe.fixture, core.build(core.applyRecipe(req([]), t.recipe, H), H).status, back.code ?? null], ...where });
    r.add({ id: 'wrong-source', name: 'a recipe of another leaf is not transferred as if it were the source\'s', kind: 'exact', expected: 'no recipe, an error', observed: brief(attempt(() => core.transferRecipe(t.recipe, A, H, c))), pass: (() => { const w = attempt(() => core.transferRecipe(t.recipe, A, H, c)); return !w.threw && !w.recipe && errors(w).length > 0; })(), ...where });
  },

  'review5-locked-spacing-transfer'(r) {
    const A = leaf(), H = heart(), c = example('correspondence/ovate-to-heart.json').pairs;
    for (const lock of ['spacing', 'count']) {
      const q = req([layer('veins', 'veins', { lock })]), src = core.build(q, A).networks.veins.paths, t = core.transferRecipe(core.toRecipe(q, A), A, H, c), where = { fixture: H.id, parameters: { lock } };
      const e = exported(core.applyRecipe(req([]), t.recipe, H), H), dst = e.snap.networks.veins.paths, lost = src.map((p) => p.id).filter((id) => !dst.some((p) => p.id === id)), told = t.clipped.map((x) => x.motifId);
      r.equal({ id: `${lock}-lost`, name: 'veins that find no room on the target are all named', expected: lost, observed: lost.filter((id) => told.includes(id)), ...where, witness: { lost, told } });
      if (lost.length) r.equal({ id: `${lock}-diagnostic`, name: 'and stated as MOTIF_CLIPPED, so the transfer is not called valid', expected: [true, false], observed: [codes(t).includes('MOTIF_CLIPPED'), t.status === 'valid'], ...where });
      const gap = (ps, L) => { const u = ps.filter((p) => p.parent && p.points.at(-1)[1] > 0).map((p) => p.points[0][0]).sort((a, b) => a - b); return ((u.at(-1) - u[0]) * L) / (u.length - 1); };
      if (lock === 'spacing') r.relative({ id: 'spacing-kept', name: 'the spacing in mm is kept', expected: gap(src, A.form.length), observed: gap(dst, H.form.length), tol: 0.05, units: 'mm', ...where });
      // The landmarks must place the veins: marks painted at the source veins' starts show where the warp puts them.
      const H2 = heart(), m = H2.landmarks.filter((l) => c.some((p) => p.target === l.id) && l.address.region === 'blade' && l.address.v === 0 && l.address.u > 0 && l.address.u < 1); for (const l of m) l.address.u += 0.06;
      const side = (ps) => ps.filter((p) => p.parent && p.points.at(-1)[1] > 0).map((p) => p.points[0][0]), starts = side(src), half = (starts.at(-1) - starts[0]) / (starts.length - 1) / 2, asked = lock === 'spacing' ? [Math.max(0, starts[0] - half), starts.at(-1) + half] : starts, marks = strokes('marks', asked.map((u, i) => ({ id: `S${i}`, points: [[u, 0]], radius: 1, height: 0.1 }))), found = [];
      for (const [name, X] of [['heart', H], ['moved landmarks', H2]]) {
        const y = core.transferRecipe(core.toRecipe(req([layer('veins', 'veins', { lock }), marks]), A), A, X, c), at = y.recipe.layers[1].params.strokes.map((q) => q.points[0][0]), got = side(core.build(core.applyRecipe(req([]), y.recipe, X), X).networks.veins.paths);
        // By count each vein sits on its mark. By spacing the marks bound the stretch that carries the veins (half a spacing beyond the end ones), and they keep their mm inside it.
        const farthest = lock === 'spacing' ? Math.max(0, at[0] - got[0], got.at(-1) - at.at(-1)) : Math.max(...at.map((u, i) => Math.abs(u - got[i])));
        found.push({ name, stretch: [at[0], at.at(-1)], first: got[0], last: got.at(-1), farthest });
      }
      r.add({ id: `${lock}-landmarks`, name: lock === 'spacing' ? 'the veins stay inside the stretch of midrib that the landmarks give them, and follow when it moves' : 'every vein starts where the landmarks put it, also after they are moved', kind: 'sampled observation', expected: 'outside by <= 0.002, and moved', observed: found, tolerance: 0.002, units: 'address', pass: found.every((f) => f.farthest <= 0.002) && found[1].first > found[0].first + 1e-4, ...where, witness: { moved: m.map((l) => l.id), by: 0.06 } });
    }
  },

  'review6-no-false-warnings'(r) {
    const fx = leaf(), bad = [], heights = []; let n = 0;
    for (const s of [1, -1]) for (let k = 0; k < 16; k++) {
      const u = 0.12 + (0.76 * k) / 15, x = core.build(req([strokes('paint', [{ id: 'S01', points: [[u, 0.45 * s], [u, 1 * s]], radius: 2.5, height: 0.8 }])]), fx); n++;
      if (x.status !== 'valid') bad.push([+(u * s).toFixed(3), x.status, x.diagnostics[0]?.message]); else heights.push(relief(x.mesh));
    }
    const where = { fixture: fx.id, parameters: { stroke: '5 mm wide, 0.8 mm high, |v| 0.45 to the margin', places: n } };
    r.equal({ id: 'strokes-to-margin', name: 'ordinary strokes run to the margin are resolved, not flagged', expected: 0, observed: bad.length, units: `of ${n}`, ...where, witness: bad.slice(0, 4) });
    r.add({ id: 'strokes-present', name: 'and their relief is on the triangles', kind: 'sampled observation', expected: '> 0.7', observed: Math.min(...heights), units: 'mm', pass: heights.length > 0 && Math.min(...heights) > 0.7, ...where });
    const cases = { 'veins-left-only': layer('veins', 'veins', { mask: { sides: ['L'] } }), 'veins-right-only': layer('veins', 'veins', { mask: { sides: ['R'] } }), 'veins-v-mask': layer('veins', 'veins', { mask: { vRange: [0.1, 0.9] } }), 'undulation-v-mask': layer('undulation', 'broad', { mask: { uRange: [0.25, 0.75], vRange: [0.1, 0.9] } }), 'veins-zero-height': layer('veins', 'veins', { strength: 0 }), 'thin-veins-zero-height': layer('veins', 'veins', { strength: 0, params: { width: 0.4 } }), 'stroke-zero-height': strokes('paint', [{ id: 'S01', points: [[0.5, 0.3], [0.6, 0.3]], radius: 0.3, height: 0 }]) };
    for (const [id, l] of Object.entries(cases)) { const x = core.build(req([l]), fx); r.equal({ id, name: 'an ordinary masked or zero-height layer is valid with default settings', expected: 'valid', observed: x.status, fixture: fx.id, parameters: { layer: id }, witness: x.diagnostics.map((d) => [d.code, d.message]) }); }
    for (const [id, l] of Object.entries({ 'zero-height-unrefined-veins': cases['thin-veins-zero-height'], 'zero-height-unrefined-stroke': cases['stroke-zero-height'] })) { const x = core.build(req([l], {}, { sampling: { ...fx.sampling, refine: false } }), fx); r.equal({ id, name: 'nothing to resolve, so nothing to flag, even without refinement', expected: false, observed: codes(x).includes('UNDERSAMPLED'), fixture: fx.id, witness: codes(x) }); }
    // The limit itself must still work: a mask edge that the mesh really cannot carry is flagged.
    const x = core.build(req([layer('undulation', 'broad', { mask: { uRange: [0.3, 0.7], feather: 0.005 } })], {}, { sampling: { ...fx.sampling, spacing: 3, refine: false } }), fx);
    r.equal({ id: 'limit-kept', name: 'a mask edge of 0.5 mm on a 3 mm mesh is still flagged', expected: ['unverified', true], observed: [x.status, codes(x).includes('UNDERSAMPLED')], fixture: fx.id, witness: x.diagnostics.map((d) => d.message) });
  },

  'review8-dot-undersampled'(r) {
    const fx = leaf(), plain = core.build(req([]), fx), P = plain.mesh, f = makeLocator(P.addresses, P.indices)(0.5, 0.42);
    // The middle of a triangle whose corners are all more than the dot's radius away.
    const middle = [0, 1].map((c) => f.vertices.reduce((s, v) => s + P.addresses[2 * v + c], 0) / 3), dot = strokes('dot', [{ id: 'S01', points: [middle], radius: 0.3, height: 0.8 }]);
    const runs = { 'no-refinement': () => core.build(req([dot], {}, { sampling: { ...fx.sampling, refine: false } }), fx), frozen: () => core.build(req([dot]), fx, { previous: plain, freeze: true }) };
    for (const [id, f] of Object.entries(runs)) {
      const x = f(), got = x.mesh ? relief(x.mesh) : null, where = { fixture: fx.id, parameters: { radius: 0.3, height: 0.8, run: id } };
      r.add({ id: `${id}-lost`, name: 'the case is real: the dot is not on the triangles at its height', kind: 'sampled observation', expected: '< 0.4', observed: got, units: 'mm', pass: got !== null && got < 0.4, ...where });
      r.equal({ id, name: 'a dot that falls between the vertices is flagged', expected: ['unverified', ['dot']], observed: [x.status, x.diagnostics.find((d) => d.code === 'UNDERSAMPLED')?.layers ?? null], ...where, witness: codes(x) });
    }
    const fine = core.build(req([dot]), fx);
    r.add({ id: 'refined', name: 'with refinement the dot is there', kind: 'sampled observation', expected: 0.8, observed: fine.mesh ? relief(fine.mesh) : null, tolerance: '5% relative', units: 'mm', pass: fine.status === 'valid' && Math.abs(relief(fine.mesh) / 0.8 - 1) < 0.05, fixture: fx.id, witness: brief(fine) });
  },

  'review9-height-override'(r) {
    const fx = leaf(), p = path('veins:L01', [[0.3, 0.2], [0.6, 0.6]], 1.6, [0, 0.4]);
    for (const [id, a, o] of [['start-zero', p, { height: 0.5 }], ['all-zero', { ...p, height1: 0 }, { height: 0.5 }], ['width-too', p, { height: 0.5, width: 2 }]]) {
      const x = attempt(() => core.build(req([network('veins', [a], { params: { overrides: { 'veins:L01': o } } })]), fx)), where = { fixture: fx.id, parameters: { heights: [a.height0, a.height1], override: o } };
      const q = x.networks?.veins?.paths?.[0], finite = !q || [q.height0, q.height1, q.width0, q.width1].every(Number.isFinite), got = x.mesh ? relief(x.mesh) : null;
      r.add({ id, name: 'a height set on a path that starts at zero gives that height or a stated refusal, never NaN or a silent loss', kind: 'sampled observation', expected: 'finite, and relief > 0.4 or not valid', observed: { status: x.status, finite, relief: got, codes: codes(x), threw: x.threw }, units: 'mm', pass: !x.threw && finite && (got > 0.4 || x.status !== 'valid'), ...where, witness: q && { height0: q.height0, height1: q.height1 } });
    }
  },

  'review10-validation'(r) {
    const fx = leaf(), Q = (f) => { const q = req([layer('veins', 'veins')]); f?.(q); return q; }, F = (f) => { const x = leaf(); f(x); return x; };
    const cases = {
      'landmark-no-address': [Q(), F((x) => { delete x.landmarks[2].address; })], 'landmark-null': [Q(), F((x) => { x.landmarks[2] = null; })], 'landmark-text': [Q(), F((x) => { x.landmarks[2].address.u = 'half'; })], 'landmark-v3': [Q(), F((x) => { x.landmarks[2].address.v = 3; })], 'landmark-duplicate': [Q(), F((x) => { x.landmarks[2].id = x.landmarks[1].id; })], 'landmarks-not-a-list': [Q(), F((x) => { x.landmarks = {}; })],
      'outline-missing': [Q(), F((x) => { delete x.outline; })], 'outline-unsorted': [Q(), F((x) => { x.outline.left.width.reverse(); })], 'stem-negative': [Q(), F((x) => { x.stem.length = -4; })], 'fixture-null': [Q(), null], 'request-null': [null, fx], 'layers-missing': [Q((q) => { delete q.layers; }), fx], 'layer-null': [Q((q) => { q.layers[0] = null; }), fx], 'layer-duplicate-id': [Q((q) => { q.layers.push(structuredClone(q.layers[0])); }), fx], 'mask-crossed': [Q((q) => { q.layers[0].mask.uRange = [0.7, 0.3]; }), fx], 'mask-null': [Q((q) => { q.layers[0].mask = null; }), fx],
      'override-null': [Q((q) => { q.layers[0].params.overrides = { 'veins:L03': null }; }), fx], 'override-unknown-id': [Q((q) => { q.layers[0].params.overrides = { nonsense: { angle: 50 } }; }), fx], 'override-text': [Q((q) => { q.layers[0].params.overrides = { 'veins:L03': { reachesMargin: 'no' } }; }), fx], 'override-out-of-range': [Q((q) => { q.layers[0].params.overrides = { 'veins:L03': { angle: 90 } }; }), fx],
      'reference-text': [Q((q) => { q.reference = 'leaf'; }), fx], 'reference-stem': [Q((q) => { q.reference = { form: fx.form, outline: fx.outline, stem: { length: -5, halfWidth: 0.8 } }; }), fx], 'warp-text': [Q((q) => { q.reference = { form: fx.form, outline: fx.outline, warp: 'x' }; }), fx], 'warp-broken': [Q((q) => { q.reference = { form: fx.form, outline: fx.outline, warp: { left: [[0, 'a']], right: null } }; }), fx],
      'network-no-points': [Q((q) => { q.layers[0].params.network = { paths: [{ id: 'veins:L01' }] }; }), fx], 'stroke-null': [Q((q) => { q.layers.push(strokes('paint', [null])); }), fx],
    };
    for (const [id, [q, f]] of Object.entries(cases)) { const x = attempt(() => core.build(q, f)); r.add({ id, name: 'malformed input is refused with a diagnostic, without an exception', kind: 'exact', expected: 'infeasible, no mesh, an error', observed: x.threw ?? brief(x), pass: x.status === 'infeasible' && !x.mesh && errors(x).length > 0 && errors(x).every((d) => typeof d.message === 'string' && !/\[object/.test(d.message)), fixture: fx.id, parameters: { case: id }, witness: errors(x)[0]?.message }); }
    const c = example('correspondence/ovate-to-heart.json').pairs, R = core.toRecipe(Q(), fx), H = heart();
    for (const [id, a] of Object.entries({ 'transfer-no-layers': [{ ...R, layers: undefined }, fx, H, c], 'transfer-null-recipe': [null, fx, H, c], 'transfer-null-target': [R, fx, null, c], 'transfer-odd-pairs': [R, fx, H, [null, 3]] })) { const x = attempt(() => core.transferRecipe(...a)); r.add({ id, name: 'a malformed transfer is refused, without an exception', kind: 'exact', expected: 'no recipe, an error', observed: x.threw ?? brief(x), pass: !x.threw && !x.recipe && errors(x).length > 0, fixture: H.id, parameters: { case: id } }); }
    // An edit of a vein that is not there now is kept and mentioned, not refused.
    const x = core.build(Q((q) => { q.layers[0].params.count = 2; q.layers[0].params.overrides = { 'veins:R03': { angle: 50 } }; }), fx);
    r.equal({ id: 'absent-vein-edit', name: 'an edit of a vein beyond the present count is mentioned as not used', expected: [true, true], observed: [x.ok, codes(x).includes('NOT_USED')], fixture: fx.id, witness: x.diagnostics.map((d) => d.message) });
  },

  'review15-mask-and-relief'(r) {
    const fx = leaf(), und = (mask) => layer('undulation', 'broad', { strength: 1, mask });
    const x = core.build(req([und({ uRange: [0.5, 0.505], feather: 0.2 })]), fx);
    r.equal({ id: 'narrow-mask', name: 'a mask narrower than its soft edge is reported', expected: ['unverified', true], observed: [x.status, codes(x).includes('MASKED_OUT')], fixture: fx.id, parameters: { uRange: [0.5, 0.505], feather: 0.2 }, witness: x.diagnostics.map((d) => d.message) });
    const beside = core.build(req([strokes('paint', [{ id: 'S01', points: [[0.3, 0.4], [0.5, 0.4]], radius: 3, height: 0.8 }], { mask: { sides: ['R'] } })]), fx);
    r.equal({ id: 'beside', name: 'so is a mask beside the strokes', expected: ['unverified', true], observed: [beside.status, codes(beside).includes('MASKED_OUT')], fixture: fx.id, witness: codes(beside) });
    // The reported relief against the triangles, one layer at a time.
    const V = (over) => layer('veins', 'veins', over), S = (over) => strokes('paint', [{ id: 'S01', points: [[0.35, 0.4], [0.6, 0.4]], radius: 3, height: -1.2 }], over);
    for (const [id, l] of Object.entries({ veins: V({}), 'veins-half': V({ mask: { sides: ['L'] } }), 'veins-u': V({ mask: { uRange: [0.4, 0.7] } }), undulation: und({}), 'undulation-narrow': und({ uRange: [0.45, 0.55], feather: 0.05 }), 'undulation-nothing-left': und({ uRange: [0.5, 0.505], feather: 0.2 }), stroke: S({}), 'stroke-clipped': S({ mask: { uRange: [0.45, 1], feather: 0.1 } }) })) {
      const e = exported(req([l]), fx), m = e.snap.metrics[`${l.id}.relief`];
      if (!e.mesh) { r.equal({ id: `relief-${id}`, name: 'builds', expected: true, observed: false, fixture: fx.id, witness: codes(e.result) }); continue; }
      r.within({ id: `relief-${id}`, name: 'achieved relief is what the triangles show after masking', expected: relief(e.mesh), observed: m?.achieved ?? NaN, tol: 1e-9, units: 'mm', fixture: fx.id, parameters: { layer: l.id, mask: l.mask }, witness: m });
    }
  },

  // Proof that the checks can fail: the same measuring functions on results damaged on purpose.
  'guard-checks-can-fail'(r) {
    const fx = leaf(), e = exported(core.defaultRequest(), fx), m = e.mesh, marks = locateLandmarks(m, e.snap.landmarks), copy = (over) => ({ ...m, ...Object.fromEntries(Object.entries(over).map(([k, f]) => { const a = m[k].slice(); f(a); return [k, a]; })) });
    const moved = (over, f) => { const l = structuredClone(e.snap.landmarks); f(l); return landmarkDrift(marks, copy(over), l).filter((d) => !(d.drift <= 0.1 && d.off <= 0.1)).map((d) => d.id); };
    const inner = 3 * marks.find((x) => x.id === e.snap.landmarks[2].id).triangle;
    const faults = {
      'landmark-slides': () => moved({}, (l) => { const v = m.indices[inner + 40]; l[2].position = Array.from(m.positions.slice(3 * v, 3 * v + 3)).map((x, k) => (k === 0 ? x + 0.4 : x)); }), 'landmark-floats': () => moved({}, (l) => { l[2].position[2] += 0.2; }), 'landmarks-swap': () => moved({}, (l) => { [l[2].position, l[3].position] = [l[3].position, l[2].position]; }), 'landmark-left-behind': () => moved({ positions: (a) => { for (let i = 0; i < a.length; i += 3) a[i] += 1; } }, () => {}),
      'mesh-triangle-turned': () => meshProblems(copy({ indices: (a) => { [a[300], a[301]] = [a[301], a[300]]; } })), 'mesh-vertex-pulled-through': () => meshProblems(copy({ positions: (a) => { const v = m.indices[inner]; a[3 * v + 2] -= 8; a[3 * v] += 6; } })), 'mesh-not-a-number': () => meshProblems(copy({ positions: (a) => { a[30] = NaN; } })), 'mesh-hole': () => meshProblems({ ...m, indices: m.indices.filter((_, i) => i < 3000 || i >= 3003) }),
      'status-valid-with-error': () => statusProblems({ ...e.result, diagnostics: [{ code: 'FOLDED', severity: 'error' }] }), 'status-blocked-without-reason': () => statusProblems({ ...e.result, status: 'infeasible', ok: false, mesh: null, diagnostics: [] }), 'status-undersampled-valid': () => statusProblems({ ...e.result, status: 'valid', diagnostics: [{ code: 'UNDERSAMPLED', severity: 'warning' }] }),
    };
    r.equal({ id: 'baseline', name: 'the undamaged result raises nothing', expected: [[], [], []], observed: [moved({}, () => {}), meshProblems(m), statusProblems(e.result)], fixture: fx.id });
    for (const [id, f] of Object.entries(faults)) { const got = f(); r.add({ id, name: 'a deliberate fault is caught by the check that is meant to catch it', kind: 'exact', expected: 'at least one finding', observed: got.length, units: 'findings', pass: got.length > 0, fixture: fx.id, witness: JSON.stringify(got[0]) }); }
  },
};
