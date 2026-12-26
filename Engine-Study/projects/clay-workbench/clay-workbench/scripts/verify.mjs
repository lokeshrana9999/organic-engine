// Independent Node verification. `node scripts/verify.mjs [--quick]`
// The core builds; every number below is recomputed from exported arrays by scripts/verify/lib.
import * as core from '../src/core/index.js';
import { runSelfTest } from './verify/selftest.mjs';
import { Report, fixture, readJson } from './verify/lib/harness.mjs';
import { at, sub, add, mul, dot, cross, unit, len, vertexNormals, maxAngleDeg, maxEdgeWhere, rawHash, meshRawHash, stats, subset, topology } from './verify/lib/mesh.mjs';
import { section } from './verify/lib/section.mjs';
import { raster, silhouette, shadingDifference } from './verify/lib/raster.mjs';
import { gap, classify } from './verify/lib/proximity.mjs';
import { heights, restOf, restProfile, localBump, wavelength, intervals, centreline, walkCurve, attributeErrors, sectionFidelity, placeAnchor } from './verify/lib/measures.mjs';
import { limitOfLevel1Vertices } from './verify/lib/loop.mjs';
import { clone, gridOn, anchorsNear, regionId, strokeAlong, closeUp, labels, inspectMesh, triangles, rootCount, idMap, onlyComponents, reach, REACH_TOL } from './verify/lib/trial.mjs';

const quick = process.argv.includes('--quick'), R = new Report(quick ? 'verify-quick' : 'verify', { quick });
const scene = core.createDefaultScene(), inspect = (level) => ({ mode: 'uniform', level, policy: 'inspect' });
const request = (strokes, patch = {}) => { const r = clone(core.defaultRequest(scene)); return { ...r, strokes, ...patch }; };
const REF = 5, FINE = 7; // whole-scene helper level, and the panel-only reference level that resolves a narrow groove
const lap = (() => { let t = performance.now(); return n => { const u = performance.now(); (R.out.data.seconds ??= {})[n] = +((u - t) / 1000).toFixed(2); t = u; }; })();

// --- measuring tools and imports -------------------------------------------------------------------------------
for (const s of runSelfTest()) if (!s.pass) R.check('tools', s.name, false, { achieved: s.error });
R.check('tools', 'measurement library self-test', R.out.checks.length === 0, { requested: 'all pass', achieved: `${runSelfTest().filter(s => s.pass).length} pass` });
const imp = core.importFixture(scene); R.check('import', 'default scene accepted', imp.status === 'ok', { requested: 'ok', achieved: imp.status });
const mentions = (w, ids) => { const s = JSON.stringify(w ?? null); return ids.flat(3).every(i => new RegExp(`(^|[^0-9.])${i}([^0-9.]|$)`).test(s)); };
for (const c of readJson('fixtures/negative-manifest.json').cases) R.attempt('negatives', c.file, () => {
  const fx = fixture(c.file.replace('.json', '')), r = core.importFixture(fx), ids = Object.values(c.witness), w = [r.witnesses, r.warnings];
  R.check('negatives', c.file, r.status === c.expect.status && (!c.expect.warning || r.warnings?.length > 0), { requested: JSON.stringify(c.expect), achieved: r.status + (r.warnings?.length ? ` + ${r.warnings.length} warning` : ''), witness: r.witnesses?.slice?.(0, 3) });
  R.check('negatives', c.file + ' names the culprit', mentions(w, ids), { requested: JSON.stringify(c.witness), achieved: mentions(w, ids) ? 'named' : JSON.stringify(w).slice(0, 200) });
  const b = core.build(core.defaultRequest(scene), fx); R.check('negatives', c.file + ' through build()', c.expect.status === 'ok' ? b.status === 'ok' : b.status === 'invalid-input' && !b.meshes?.work, { requested: c.expect.status, achieved: b.status });
  if (c.expect.components && b.meshes?.work) { const t = topology(b.meshes.work); R.check('negatives', 'undeclared seam stays open (own topology)', t.components === 2 && t.boundaryLoops === 2, { requested: '2 components, 2 loops', achieved: `${t.components}, ${t.boundaryLoops}` }); }
});
R.attempt('negatives', 'real NaN', () => { const f = fixture('negative-nan-vertex'); f.vertices[9][1] = NaN; const r = core.importFixture(f); R.check('negatives', 'in-memory NaN coordinate', r.status === 'invalid-input', { requested: 'invalid-input', achieved: r.status }); });
R.attempt('negatives', 'request fields', () => {
  const base = request([]), bad = { 'radius -1': r => { r.strokes = [{ id: 'x', kind: 'groove', points: [{ face: 0, bary: [1 / 3, 1 / 3, 1 / 3] }], radius: -1, strength: 0.02, falloff: 0.5, spacing: 0.05 }]; }, 'falloff 1.5': r => { r.strokes = [{ id: 'x', kind: 'groove', points: [{ face: 0, bary: [1 / 3, 1 / 3, 1 / 3] }], radius: 0.1, strength: 0.02, falloff: 1.5, spacing: 0.05 }]; }, 'bary sum 2': r => { r.strokes = [{ id: 'x', kind: 'groove', points: [{ face: 0, bary: [1, 1, 0] }], radius: 0.1, strength: 0.02, falloff: 0.5, spacing: 0.05 }]; }, 'face out of range': r => { r.strokes = [{ id: 'x', kind: 'groove', points: [{ face: 1e6, bary: [1, 0, 0] }], radius: 0.1, strength: 0.02, falloff: 0.5, spacing: 0.05 }]; }, 'units mm': r => { r.units = 'mm'; }, 'budget text': r => { r.budget = { triangles: '40000' }; } };
  for (const [n, f] of Object.entries(bad)) { const r = clone(base); f(r); const b = core.build(r, scene); R.check('negatives', `request ${n}`, b.status === 'invalid-input', { requested: 'invalid-input', achieved: b.status }); }
});
lap('imports');

// --- baseline geometry used to place strokes -------------------------------------------------------------------
const bare = core.build(request([], { display: { A: inspect(REF), B: { mode: 'work', policy: 'inspect' } } }), scene), E0 = bare.meshes.eval, fine0 = bare.meshes.A, roots = rootCount(E0);
// The rest surface claim: exported rest positions are limits of ordinary Loop subdivision, irregular vertices and borders included.
for (const [n, fx, e] of [['default scene', scene, E0], ['transfer sleeve', fixture('transfer-sleeve'), null]]) R.attempt('surface', n, () => {
  const L = limitOfLevel1Vertices(fx), m = e ?? core.build({ ...clone(core.defaultRequest(fx)), strokes: [], evalLevel: 3 }, fx).meshes.eval, want = new Map(); let worst = 0, wit = null, seen = 0;
  // Level-1 triangles come in fixed order per root: corner pieces 0,1,2 then the middle one.
  for (let r = 0; r < L.F; r++) { const t = [L.level1[12 * r], L.level1[12 * r + 3], L.level1[12 * r + 6], L.level1[12 * r + 1], L.level1[12 * r + 4], L.level1[12 * r + 2]]; [[2, 0, 0], [0, 2, 0], [0, 0, 2], [1, 1, 0], [0, 1, 1], [1, 0, 1]].forEach((b, i) => want.set(r + ':' + b.map(x => x * 4096).join(), t[i])); }
  for (let f = 0; f < m.faceRoot.length; f++) for (let k = 0; k < 3; k++) { const v = want.get(m.faceRoot[f] + ':' + m.cornerBary.subarray(9 * f + 3 * k, 9 * f + 3 * k + 3).join()); if (v === undefined) continue; seen++; const d = len(sub(at(m.rest, m.indices[3 * f + k]), at(L.limit, v))); if (d > worst) { worst = d; wit = { root: m.faceRoot[f], corner: k, controlVertex: v }; } }
  R.check('surface', `${n}: rest positions are Loop limits (own subdivision)`, worst <= 1e-12 && seen > 0, { requested: '<= 1e-12', achieved: worst, unit: 'du', guarantee: 'sampled', samples: seen, witness: wit });
});
{ const seen = idMap(E0); let bad = 0, n = 0; for (const m of [fine0, bare.meshes.work]) for (let v = 0; v < m.anchorId.length; v++) { const u = seen.get(m.anchorId[v]); if (u === undefined) continue; n++; if ([0, 1, 2].some(j => m.rest[3 * v + j] !== E0.rest[3 * u + j])) bad++; } R.check('surface', 'one anchor id, one rest position across eval, reference and work', bad === 0 && n > 0, { requested: 0, achieved: bad, unit: `of ${n} shared` }); }
const compOf = (m, p) => { const g = gridOn(m); return m.faceComponent[g.closest(p).face]; };
const PANEL = compOf(E0, [-0.95, 0, 0.3]); const onPanel = gridOn(E0, f => E0.faceComponent[f] === PANEL);
const expectLoops = topology(E0).boundaryLoops;
const checkMesh = (group, name, m, mode = '') => { const t = inspectMesh(m, roots, expectLoops); R.check(group, `${name} topology faults`, t.failures === 0, { requested: 0, achieved: t.failures, witness: t.failures ? t.witnesses : null }); (R.out.data.topology ??= {})[`${group}/${name}${mode}`] = t; return t; };
{ const N = vertexNormals(E0), a = maxAngleDeg(N, E0.normals); R.check('normals', 'reported eval normals equal own angle-weighted normals', a.deg < 0.01, { requested: '< 0.01', achieved: a.deg, unit: 'deg', witness: a }); }

// --- groove trial ----------------------------------------------------------------------------------------------
const RHO = 0.06, GR = { radius: 0.06, strength: 0.03, falloff: 0.8, spacing: 0.03, cornerRadius: RHO };
const gPts = [[-1.55, 0.18, 0.3], [-0.72, 0.31, 0.3], [-0.83, -0.52, 0.3]], gLoc = anchorsNear(E0, onPanel, gPts), groove = strokeAlong('groove', gLoc, { id: 'verify-groove', ...GR });
// The narrow groove needs a finer reference than the whole scene can afford, so the panel is cut out and refined alone.
const fxPanel = onlyComponents(scene, (_, i) => fixtureFaceOnPanel(i)), panelRun = R.attempt('groove', 'panel reference', () => core.build({ ...clone(core.defaultRequest(fxPanel)), strokes: [remap(groove, fxPanel)], display: { A: inspect(FINE - 1), B: inspect(FINE) }, evalLevel: 5 }, fxPanel));
const gr = R.attempt('groove', 'build', () => core.build(request([groove], { display: { A: { mode: 'work', policy: 'enforce' }, B: { mode: 'proxy', triangles: 12000, policy: 'enforce' } } }), scene));
if (gr?.meshes?.work && panelRun?.meshes?.B) R.attempt('groove', 'measurements', () => {
  R.check('groove', 'build status', gr.status === 'ok', { requested: 'ok', achieved: gr.status + ' ' + (gr.message ?? '') });
  const work = gr.meshes.work, ref = { ...panelRun.meshes.B, faceComponent: panelRun.meshes.B.faceComponent.map(() => PANEL) }; R.out.data.grooveReference = { level: FINE, triangles: triangles(ref) }; for (const [n, m] of [['work', work], ['proxy', gr.meshes.B], ['eval', gr.meshes.eval]]) checkMesh('groove', n, m);
  const cl = centreline(fine0, groove.points, RHO), turn = cl.turns[0], hw = heights(work), hr = heights(ref); R.out.data.turn = { angleDeg: turn.angleDeg, arcLength: turn.arcLength, rho: RHO };
  const facesCrossed = new Set(cl.points.map(p => fine0.faceRoot[cl.grid.closest(p).face])).size; R.check('groove', 'crosses coarse face boundaries', facesCrossed > 1, { requested: '> 1 coarse face', achieved: facesCrossed, guarantee: 'sampled', samples: cl.points.length });
  const depthOnLine = walkCurve(ref, cl.points, hr, GR.radius / 40).heights, inner = depthOnLine.slice(Math.floor(depthOnLine.length * 0.1), Math.floor(depthOnLine.length * 0.9)), shallow = Math.max(...inner);
  R.check('groove', 'own centreline lies on the measured groove floor', shallow <= -0.95 * GR.strength, { requested: `<= ${-0.95 * GR.strength}`, achieved: shallow, unit: 'du', guarantee: 'sampled', samples: inner.length });
  const probes = [], place = (leg, frac) => { const l = cl.legs[leg], i = Math.floor(l.length * frac), p = l[i]; return { p, n: unit(sub(l[i + 1], l[i - 1])) }; };
  const a = place(0, 0.45), b = place(1, 0.5), near = { p: add(a.p, mul(a.n, 0.011)), n: a.n }; // a nearby parallel section, not a multiple of the edge length
  const measure = (name, q) => { const pl = { point: q.p, normal: q.n }, B = localBump(restProfile(ref, pl, hr, f => ref.faceComponent[f] === PANEL, q.p), q.p, 2 * GR.radius), W = localBump(restProfile(work, pl, hw, f => work.faceComponent[f] === PANEL, q.p), q.p, 2 * GR.radius), w = wavelength(B), iv = intervals(W, w.lambda), ww = wavelength(W); probes.push({ name, lambda: w.lambda, refDepth: w.peak, workDepth: ww.peak, workLambda: ww.lambda, ...iv }); return { w, iv, ww }; };
  const m1 = measure('leg 1', a), m2 = measure('leg 1, 0.011 du along', near), m3 = measure('leg 2', b); R.out.data.grooveSections = probes;
  const lambda = Math.min(m1.w.lambda, m2.w.lambda, m3.w.lambda), nominal = 2 * GR.radius * GR.falloff, reported = gr.strokes.find(s => s.id === groove.id)?.lambda;
  R.check('groove', 'measured wavelength agrees with the core', Math.abs(lambda - reported) <= 0.05 * reported, { requested: reported, achieved: lambda, unit: 'du', guarantee: 'sampled', samples: 3, coreReported: reported }); if (Math.abs(reported - nominal) > 1e-9) R.note(`core lambda ${reported} differs from formula ${nominal}`);
  R.check('groove', 'intervals per shortest wavelength, worst section gap', Math.min(m1.iv.worst, m2.iv.worst, m3.iv.worst) >= 8, { requested: 8, achieved: Math.min(m1.iv.worst, m2.iv.worst, m3.iv.worst), unit: 'intervals', guarantee: 'sampled', samples: 3 });
  // Sections can miss a long edge, so also inspect every edge of every displaced face.
  const touched = f => [0, 1, 2].some(k => Math.abs(hw[work.indices[3 * f + k]]) > 0), me = maxEdgeWhere(restOf(work), touched), rep = gr.strokes.find(s => s.id === groove.id)?.maxEdge;
  R.check('groove', 'longest rest edge in support vs wavelength / 8', lambda / me.max >= 8 * (1 - 0.02), { requested: 8, achieved: lambda / me.max, unit: 'intervals', witness: { face: work.faceId[me.face], edge: me.max, note: '2% allowance is the uncertainty of the measured wavelength' }, coreReported: rep });
  const wt = walkCurve(work, turn.points, hw, 0.0004); R.check('groove', 'intervals across the turn, worst gap', wt.worst >= 6, { requested: 6, achieved: wt.worst, unit: 'intervals', guarantee: 'sampled', samples: wt.heights.length, witness: wt.witness }); R.out.data.turnWalk = { ...wt, heights: undefined };
  for (const [n, m] of [['first section', m1], ['nearby section', m2]]) R.check('groove', `depth survives in ${n}`, Math.abs(m.ww.peak - m.w.peak) <= 0.02 * GR.strength, { requested: '2% of strength', achieved: Math.abs(m.ww.peak - m.w.peak), unit: 'du', guarantee: 'sampled' });
  const pl = [['leg 1', a], ['nearby', near], ['leg 2', b]].map(([name, q]) => ({ name, point: q.p, normal: q.n })), sf = sectionFidelity(work, ref, pl); R.out.data.grooveSectionDistance = sf; R.check('groove', 'section p95 to reference', sf.p95 <= 0.001, { requested: '<= 0.001 (our limit)', achieved: sf.p95, unit: 'du', guarantee: 'sampled', samples: sf.samples, witness: sf.worst });
  // Grazing light: orthographic close-up on the bend, light 8 degrees above the surface.
  const c = turn.points[120], G = cl.grid.closest(c), n = unit(at(vertexNormals(restOf(fine0)), fine0.indices[3 * G.face])), t = unit(cross(n, [0.3, 1, 0])), light = add(mul(t, Math.cos(8 * Math.PI / 180)), mul(n, Math.sin(8 * Math.PI / 180))), cam = closeUp(c, n, 0.5), ss = 1;
  const own = m => raster({ positions: m.positions, indices: m.indices }, cam, { ss, attr: vertexNormals(m), label: labels(m) }), r0 = own(ref), r1 = own(work), rb = own(subsetOf(E0, PANEL)), inBand = q => r0.tri[q] >= 0 && [0, 1, 2].some(k => hr[ref.indices[3 * r0.tri[q] + k]] !== 0);
  const sd = shadingDifference(r0, r1, light, inBand), gone = shadingDifference(r0, rb, light, inBand); R.out.data.grazing = { work: sd, withoutGroove: gone, camera: cam, light };
  R.check('groove', 'grazing shading vs reference, p95', sd.p95 <= 0.035, { requested: '<= 0.035 (sin 2 deg)', achieved: sd.p95, unit: 'Lambert', guarantee: 'sampled', samples: sd.n, witness: sd.witness });
  R.check('groove', 'grazing test can see a missing groove', gone.p95 > 0.2, { requested: '> 0.2', achieved: gone.p95, unit: 'Lambert', guarantee: 'sampled' });
  R.note(`Grazing worst pixel differs by ${sd.max.toFixed(3)} Lambert at ${JSON.stringify(sd.witness)}; the p95 limit does not bound it.`);
  const back = core.build(request([groove]), scene); R.check('groove', 'same request rebuilt is byte-identical', meshRawHash(back.meshes.work) === meshRawHash(work), { requested: meshRawHash(work), achieved: meshRawHash(back.meshes.work) });
});
lap('groove');

// --- doubled linear sampling and offset cuts -------------------------------------------------------------------
R.attempt('sampling', 'panel only, uniform reference doubled', () => {
  const lo = FINE - 1, hi = FINE, r = panelRun;
  if (!r.meshes?.A || !r.meshes?.B) return R.check('sampling', 'panel build', false, { requested: 'ok', achieved: r.status + ' ' + r.message });
  const { A, B, work } = r.meshes, planes = []; for (const [axis, vals] of [[[1, 0, 0], [-1.3, -1.0, -0.775]], [[0, 1, 0], [0.22, 0.0, -0.3]]]) for (const v of vals) { planes.push({ name: `${axis[0] ? 'x' : 'y'}=${v}`, point: mul(axis, v), normal: axis }); planes.push({ name: `${axis[0] ? 'x' : 'y'}=${v}+0.0037`, point: mul(axis, v + 0.0037), normal: axis }); }
  const self = sectionFidelity(A, B, planes, 0.003), w1 = sectionFidelity(work, A, planes, 0.003), w2 = sectionFidelity(work, B, planes, 0.003); R.out.data.sampling = { levels: [lo, hi], triangles: { [lo]: triangles(A), [hi]: triangles(B), work: triangles(work) }, referenceVsDoubled: self, workVsBaseline: w1, workVsDoubled: w2 };
  R.check('sampling', `uniform ${lo} vs ${hi} section p95`, self.p95 <= 0.001, { requested: '<= 0.001 (our limit)', achieved: self.p95, unit: 'du', guarantee: 'sampled', samples: self.samples, witness: self.worst });
  R.check('sampling', `uniform ${lo} vs ${hi} section max`, self.max <= 0.005, { requested: '<= 0.005 (our limit)', achieved: self.max, unit: 'du', guarantee: 'sampled', witness: self.worst });
  R.check('sampling', 'work vs doubled reference p95', w2.p95 <= 0.001, { requested: '<= 0.001 (our limit)', achieved: w2.p95, unit: 'du', guarantee: 'sampled', samples: w2.samples });
  const off = sf => { const on = sf.rows.filter(x => !x.plane.includes('+')), of = sf.rows.filter(x => x.plane.includes('+')); return [Math.max(...on.map(x => x.p95)), Math.max(...of.map(x => x.p95))]; }, [p0, p1] = off(w2);
  R.check('sampling', 'offset cuts tell the same story', p1 <= Math.max(2 * p0, 2e-4), { requested: '<= 2x the on-grid cut', achieved: `${p0.toExponential(2)} / ${p1.toExponential(2)}`, unit: 'du', guarantee: 'sampled' });
});
function subsetOf(m, c) { const s = subset(m, f => m.faceComponent[f] === c); return { ...s, faceComponent: new Uint32Array(s.sourceFace.length).fill(c) }; }
function fixtureFaceOnPanel(i) { const c = scene.faces[i].reduce((s, v) => add(s, scene.vertices[v]), [0, 0, 0]).map(x => x / scene.faces[i].length); return E0.faceComponent[gridOnce().closest(c).face] === PANEL; }
function gridOnce() { return gridOnce.g ??= gridOn(E0); }
// The same physical stroke on a smaller fixture: anchors are found again from the rest position, not by assuming index order.
function remap(s, fx) { const e = core.build({ ...clone(core.defaultRequest(fx)), strokes: [], evalLevel: 5 }, fx).meshes.eval, g = gridOn(e); return { ...s, points: s.points.map((a) => anchorsNear(e, g, [placeAnchor(E0, a).point])[0].anchor) }; }
lap('sampling');

// --- backside trial --------------------------------------------------------------------------------------------
R.attempt('backside', 'fold and sheets', () => {
  const front = regionId(scene, 'front'), back = regionId(scene, 'back'), gF = gridOn(E0, f => E0.faceRegion[f] === front), FOLD = E0.faceComponent[E0.faceRegion.indexOf(front)];
  const run = (label, target, kind, o) => {
    const loc = anchorsNear(E0, gF, target), s = strokeAlong(kind, loc, { id: label, ...o }), r = core.build(request([s]), scene); R.check('backside', `${label}: build`, r.status === 'ok', { requested: 'ok', achieved: r.status + ' ' + (r.message ?? '') }); if (!r.meshes?.work) return;
    for (const [n, m] of [['eval', r.meshes.eval], ['work', r.meshes.work]]) {
      const base = n === 'eval' ? E0 : null; checkMesh('backside', `${label} ${n}`, m);
      if (base) { R.check('backside', `${label}: eval connectivity and identities frozen`, rawHash(m.indices, m.faceId, m.anchorId) === rawHash(base.indices, base.faceId, base.anchorId), { requested: 'identical', achieved: 'compared by sha256' }); R.check('backside', `${label}: rest surface unchanged`, rawHash(m.rest) === rawHash(base.rest)); }
      if (quick && o.reachesBack && n === 'eval') { R.note(`${label}: reach on the eval mesh is measured only in the full run (it takes about a minute).`); continue; }
      const line = loc.length > 1 ? centreline(m, s.points, o.cornerRadius ?? o.radius).points : [placeAnchor(m, s.points[0]).point], q = reach(m, f => m.faceComponent[f] === FOLD, line, o.radius); let other = 0, hidden = 0, hiddenN = 0; const isFold = new Uint8Array(m.rest.length / 3), isBack = new Uint8Array(m.rest.length / 3); m.faceRegion.forEach((g, f) => { for (let k = 0; k < 3; k++) { const v = m.indices[3 * f + k]; if (m.faceComponent[f] === FOLD) isFold[v] = 1; if (g === back) isBack[v] = 1; } });
      let hiddenClosest = Infinity;
      for (let v = 0; v < isFold.length; v++) {
        const c = [0, 1, 2].some(j => !Object.is(m.positions[3 * v + j], m.rest[3 * v + j]));
        if (isBack[v]) { hiddenN++; if (c) hidden++; for (const q of [line[0], line[Math.floor(line.length / 2)]]) hiddenClosest = Math.min(hiddenClosest, len(sub(at(m.rest, v), q))); }
        if (c && !isFold[v]) other++;
      }
      R.check('backside', `${label} ${n}: disconnected sheets and panel bit-identical`, other === 0, { requested: 0, achieved: other, unit: 'vertices' });
      if (!o.reachesBack) R.check('backside', `${label} ${n}: hidden flank bit-identical`, hidden === 0 && hiddenN > 0, { requested: 0, achieved: `${hidden} of ${hiddenN}`, unit: 'vertices' });
      if (!o.reachesBack) R.check('backside', `${label} ${n}: hidden flank is inside Euclidean radius (the trap is real)`, hiddenClosest < o.radius, { requested: `< ${o.radius}`, achieved: hiddenClosest, unit: 'du' });
      if (o.reachesBack) R.check('backside', `${label} ${n}: stroke at the bend does wrap round`, hidden > 0, { requested: '> 0 back vertices', achieved: hidden, unit: 'vertices' });
      R.check('backside', `${label} ${n}: farthest changed vertex, own geodesic`, q.beyond === 0 && q.changed > 0, { requested: `<= ${o.radius} (+${REACH_TOL * 100}% for our path length)`, achieved: q.worst, unit: 'du', witness: { ...q.worstVertex, beyond: q.beyond, tightened: q.tightened, unreachable: q.unresolved }, samples: q.changed, guarantee: 'exact' });
      R.check('backside', `${label} ${n}: nothing inside 0.9 radius was missed`, q.missed === 0, { requested: 0, achieved: q.missed, unit: 'vertices', witness: q.missedWitness });
    }
    return r;
  };
  const ex = [Infinity, -Infinity, Infinity, -Infinity]; E0.faceRegion.forEach((g, f) => { if (g === front) for (let k = 0; k < 3; k++) { const p = at(E0.rest, E0.indices[3 * f + k]); ex[0] = Math.min(ex[0], p[0]); ex[1] = Math.max(ex[1], p[0]); ex[2] = Math.min(ex[2], p[1]); ex[3] = Math.max(ex[3], p[1]); } }); const X = t => ex[0] + t * (ex[1] - ex[0]), Y = t => ex[2] + t * (ex[3] - ex[2]);
  run('dab', [[X(0.45), Y(0.5), 0.5]], 'stamp', { stamp: 'dimple', radius: 0.18, strength: 0.03, falloff: 1, spacing: 0.1 });
  run('ridge', [[X(0.25), Y(0.35), 0.5], [X(0.6), Y(0.65), 0.5]], 'ridge', { radius: 0.15, strength: 0.02, falloff: 0.9, spacing: 0.05 });
  run('bend dab', [[X(1), Y(0.5), 0.5]], 'stamp', { stamp: 'dimple', radius: 0.3, strength: 0.012, falloff: 1, spacing: 0.1, reachesBack: true });
});
lap('backside');

// --- contact and rollback --------------------------------------------------------------------------------------
R.attempt('contact', 'sheets', () => {
  const comps = [...new Set(E0.faceComponent)], bb = comps.map(c => { const z = [0, 0, 0], ids = new Set(); E0.faceComponent.forEach((q, f) => { if (q === c) for (let k = 0; k < 3; k++) ids.add(E0.indices[3 * f + k]); }); for (const v of ids) at(E0.rest, v).forEach((x, j) => { z[j] += x / ids.size; }); return { c, z }; }), sheets = bb.filter(b => b.z[1] < -0.3 && b.z[0] > 1).sort((a, b) => b.z[2] - a.z[2]).map(b => b.c);
  if (sheets.length !== 2) return R.check('contact', 'two sheets found', false, { requested: 2, achieved: sheets.length });
  const [F, K] = sheets, tol = core.defaultRequest(scene).contact, both = m => [F, K].map(c => subset(m, f => m.faceComponent[f] === c)), own = m => { const [a, b] = both(m), g = gap(a, b, { maxDist: 0.12, cell: 0.03 }); return { ...g, class: classify(g, tol) }; };
  const coreClass = r => { const p = (r.contact?.pairs ?? []).filter(p => { const pr = scene.contactPairs?.find(q => q.name === p.name); return pr && [pr.a, pr.b].every(s => s.component !== undefined ? [F, K].includes(s.component) : [...new Set(E0.faceComponent.filter((_, f) => E0.faceRegion[f] === s.region))].every(c => [F, K].includes(c))); }); return p[0]?.class ?? null; };
  const g0 = own(E0); R.check('contact', 'sheets start near, not touching', g0.class === 'near', { requested: 'near', achieved: `${g0.class} (${g0.minGap.toFixed(4)})`, guarantee: 'sampled', samples: g0.distribution.n, coreReported: coreClass(bare) });
  const gF = gridOn(E0, f => E0.faceComponent[f] === F), gK = gridOn(E0, f => E0.faceComponent[f] === K); let mid = null, md = Infinity; for (const v of new Set(subset(E0, f => E0.faceComponent[f] === K).indices)) { const p = at(E0.rest, v), h = gF.closest(p, 0.2); const q = [0, 1, 2].map(k => E0.anchorBary[3 * v + k] / 8192).sort((x, y) => x - y); if (h && Math.min(...h.bary) > 0.01 && q[0] > 0.12 && q[2] > 0.58 /* middle of a level-1 triangle */) { const d = len(sub(p, mul(add(...sheets.map(c => bb.find(b => b.c === c).z)), 0.5))); if (d < md) { md = d; mid = p; } } }
  const loc = anchorsNear(E0, gK, [mid]), nK = unit(at(vertexNormals(restOf(E0)), E0.indices[3 * loc[0].face])), hitF = gF.closest(mid), towards = dot(sub(hitF.point, mid), nK) > 0, press = (strength, o = {}) => core.build(request([strokeAlong(towards ? 'ridge' : 'groove', loc, { id: 'press', radius: 0.12, strength, falloff: 1, spacing: 0.05 })], o), scene);
  for (const [name, k, want] of [['light press', hitF.distance * 0.5, 'near'], ['press through', hitF.distance * 1.5, 'penetrating']]) { const r = press(k), g = own(r.meshes.eval), cc = coreClass(r); R.check('contact', `${name}: own class on eval`, g.class === want, { requested: want, achieved: `${g.class} (${g.minGap.toFixed(4)}, ${g.crossings} crossings)`, guarantee: g.crossings ? 'exact' : 'sampled', samples: g.distribution.n, witness: g.witness }); R.check('contact', `${name}: core agrees`, cc === g.class, { requested: g.class, achieved: cc, coreReported: r.contact?.pairs }); }
  // A display too coarse to carry the press must be rolled back under enforce, and shown but rejected under inspect.
  // The dab touches the other sheet and sits between level-1 vertices, so level 1 cannot see it.
  const strength = hitF.distance - 0.0008; { const r = press(strength), g = own(r.meshes.eval); R.check('contact', 'press to touch: own class on eval', g.class === 'touching', { requested: 'touching', achieved: `${g.class} (${g.minGap.toFixed(5)})`, guarantee: 'sampled', samples: g.distribution.n }); R.check('contact', 'press to touch: core agrees', coreClass(r) === g.class, { requested: g.class, achieved: coreClass(r) }); R.check('contact', 'press to touch: build status', r.status === 'ok', { requested: 'ok', achieved: `${r.status} ${r.message}` }); }
  for (const policy of ['enforce', 'inspect']) {
    const r = press(strength, { display: { A: { mode: 'work', policy: 'enforce' }, B: { mode: 'uniform', level: 1, policy } } }), d = r.displays.B, m = r.meshes.B, g = own(m), e = own(r.meshes.eval), fails = d.checks.filter(c => c.pass === false).map(c => c.name);
    if (policy === 'enforce') { R.check('rollback', 'coarse display rolled back', d.rolledBack === true && d.checks.some(c => c.pass === false && c.witness != null) && triangles(m) > triangles(r.meshes.eval) / 4096, { requested: 'rolledBack with witness', achieved: `rolledBack=${d.rolledBack}; failed: ${fails.join(', ')}` }); R.check('rollback', 'shown mesh keeps the contact class (own)', g.class === e.class, { requested: e.class, achieved: g.class, guarantee: g.crossings ? 'exact' : 'sampled' }); checkMesh('rollback', 'shown mesh', m); }
    else { R.check('rollback', 'inspect shows the coarse mesh but rejects it', d.rejected === true && triangles(m) === roots * 4, { requested: `rejected, ${roots * 4} triangles`, achieved: `rejected=${d.rejected}, ${triangles(m)}` }); R.check('rollback', 'the rejected mesh really is wrong (own class)', g.class !== e.class, { requested: `not ${e.class}`, achieved: g.class, guarantee: 'sampled' }); }
  }
});
lap('contact');

// --- regressions found by the sweeps ----------------------------------------------------------------------------
R.attempt('regression', 'overlapping dabs', () => { for (const triangles of [8000, 40000, 120000]) { const r = core.build(request([{ id: 'dabs', kind: 'stamp', stamp: 'dimple', points: [{ face: 40, bary: [0.4, 0.3, 0.3] }, { face: 42, bary: [0.4, 0.3, 0.3] }], radius: 0.12, strength: 0.02, falloff: 0.8, spacing: 0.12 }], { budget: { triangles } }), scene); R.check('regression', `row of overlapping dabs, budget ${triangles}`, r.status === 'ok', { requested: 'ok', achieved: `${r.status} ${r.code}: ${r.message}` }); } });

// --- freeze, history, reload -----------------------------------------------------------------------------------
R.attempt('session', 'freeze and history', () => {
  const s = core.createSession(scene, request([groove])), key = () => { const r = s.result; return ['eval', 'work', 'A', 'B'].map(k => meshRawHash(r.meshes[k])).join('/'); }, h0 = key(), work0 = s.result.meshes.work, conn = rawHash(work0.indices, work0.faceId, work0.anchorId);
  const hist = [h0]; let bad = 0, moved = 0, last, lastStroke; for (let i = 1; i <= (quick ? 6 : 20); i++) { lastStroke = { ...clone(groove), strength: 0.03 + 0.0005 * i }; last = s.preview([lastStroke], 'work'); if (last.positions.length !== work0.positions.length || last.normals.length !== work0.normals.length || rawHash(work0.indices, work0.faceId, work0.anchorId) !== conn) bad++; let k = 0; for (let j = 0; j < last.positions.length; j++) if (last.positions[j] !== work0.positions[j]) { k = 1; break; } moved += k; }
  R.check('freeze', 'connectivity and ids fixed through the drag', bad === 0, { requested: 0, achieved: bad, unit: 'frames' }); R.check('freeze', 'every frame moved the clay', moved === (quick ? 6 : 20), { requested: quick ? 6 : 20, achieved: moved, unit: 'frames' }); R.check('freeze', 'committed state untouched by previews', key() === h0);
  { const n = vertexNormals({ positions: last.positions, indices: work0.indices }), a = maxAngleDeg(n, last.normals); R.check('freeze', 'preview normals equal own normals', a.deg < 0.01, { requested: '< 0.01', achieved: a.deg, unit: 'deg', witness: a }); }
  const prev = Float64Array.from(last.positions); s.commit([lastStroke]); const w1 = s.result.meshes.work, ids = idMap(w1); let diff = 0, shared = 0; for (let v = 0; v < work0.anchorId.length; v++) { const j = ids.get(work0.anchorId[v]); if (j === undefined) continue; shared++; if ([0, 1, 2].some(k => prev[3 * v + k] !== w1.positions[3 * j + k])) diff++; } R.check('freeze', 'commit reproduces the last preview at shared anchors', diff === 0 && shared > 0, { requested: 0, achieved: diff, unit: `of ${shared} vertices` });
  R.check('session', 'commit creates a linked binding', s.result.binding?.parentBinding != null && s.result.binding.parentBinding !== s.result.binding.bindingId, { achieved: JSON.stringify({ id: s.result.binding?.bindingId, parent: s.result.binding?.parentBinding }) }); hist.push(key());
  s.commit([lastStroke, { ...clone(groove), id: 'second', kind: 'ridge', points: anchorsNear(E0, onPanel, [[-1.8, -0.6, 0.3], [-1.2, -0.9, 0.3]]).map(x => x.anchor), cornerRadius: undefined }].map(x => JSON.parse(JSON.stringify(x)))); hist.push(key());
  s.setDisplay('B', { mode: 'proxy', triangles: 6000, policy: 'inspect' }); hist.push(key()); R.check('session', 'every step changed something', new Set(hist).size === hist.length, { requested: hist.length, achieved: new Set(hist).size, unit: 'distinct states' });
  let ok = 0; for (let i = hist.length - 2; i >= 0; i--) { s.undo(); if (key() === hist[i]) ok++; } R.check('session', 'undo returns each earlier state', ok === hist.length - 1, { requested: hist.length - 1, achieved: ok, unit: 'states' });
  ok = 0; for (let i = 1; i < hist.length; i++) { s.redo(); if (key() === hist[i]) ok++; } R.check('session', 'redo returns each later state', ok === hist.length - 1, { requested: hist.length - 1, achieved: ok, unit: 'states' });
  const before = key(), stand = s.result, badCommit = s.commit([{ ...lastStroke, radius: -1 }]); R.check('session', 'a failed commit keeps the last valid result', ['eval', 'work', 'A', 'B'].map(k => meshRawHash(s.lastValid.meshes[k])).join('/') === before, { requested: 'unchanged', achieved: `commit -> ${badCommit?.status ?? s.result.status}` });
  const src = s.lastValid ?? stand, snap = JSON.parse(JSON.stringify(core.exportSnapshot(src, scene, { meshes: ['work', 'A', 'B', 'eval'] }))), l = core.loadSnapshot(snap); R.check('reload', 'snapshot loads', l.status === 'ok', { requested: 'ok', achieved: l.status + ' ' + (l.message ?? '') });
  if (l.status === 'ok') { R.check('reload', 'meshes survive JSON bit for bit', ['work', 'A', 'B', 'eval'].every(k => meshRawHash(l.meshes[k]) === meshRawHash(src.meshes[k]))); const again = core.build(l.request, l.fixture); R.check('reload', 'rebuild from the snapshot is bit-identical', ['eval', 'work', 'A', 'B'].map(k => meshRawHash(again.meshes[k])).join('/') === before); }
  const spoil = f => { const o = JSON.parse(JSON.stringify(snap)); f(o); return core.loadSnapshot(o).status; }, W = o => (o.meshes.work.arrays); for (const [n, f] of [['position nudged', o => { W(o).positions.data[4] += 1e-9; }], ['index swapped', o => { const d = W(o).indices.data; [d[0], d[1]] = [d[1], d[0]]; }], ['wrong version', o => { o.schema = 'clay-snapshot/99'; }], ['height array removed', o => { delete W(o).height; }]]) { const q = R.attempt('reload', `tampered: ${n}`, () => spoil(f)); if (q) R.check('reload', `tampered: ${n}`, q === 'invalid-input', { requested: 'invalid-input', achieved: q }); }
  s.reset(); R.check('session', 'reset restores the opening state', key() === h0);
});
lap('session');
R.note('Sampled checks state what was seen at finite probes; nothing is claimed between them. Exact checks inspected every element.');
process.exit(R.finish());
