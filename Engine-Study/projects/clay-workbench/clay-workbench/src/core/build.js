import { CoreError, failure, okStatus } from './status.js';
import { FACE_STRIDE } from './anchors.js';
import { importFixture } from './topology.js';
import { createSurface } from './surface.js';
import { uniformConnectivity, evaluateRest } from './uniform.js';
import { computeNormals, updateNormals } from './mesh.js';
import { refineAdaptive } from './refine.js';
import { measureFaceError } from './errors.js';
import { normalizeRequest } from './request.js';
import { createClay } from './clay.js';
import { createSupport } from './support.js';
import { hashJSON, hashText, canonicalJSON } from './hash.js';
import * as metrics from '../metrics/index.js';

export const MAX_DISPLAY_TRIANGLES = 2_000_000; // above this a uniform display is refused, not attempted

// Optional cache. Every entry is a pure function of its key, so a context can only change speed, never output.
export function createContext() {
  const stages = new Map();
  return {
    memo(stage, key, make, cap = 4) {
      let m = stages.get(stage);
      if (!m) stages.set(stage, (m = new Map()));
      if (m.has(key)) { const v = m.get(key); m.delete(key); m.set(key, v); return v; }
      const v = make();
      m.set(key, v);
      if (m.size > cap) m.delete(m.keys().next().value);
      return v;
    },
    clear() { stages.clear(); },
    pinned: null, // set by a session to its private fixture copy, which cannot change, to skip re-reading it
  };
}

const check = (name, requested, achieved, unit, pass, guarantee, extra = {}) => ({ name, requested, achieved, unit, pass, guarantee, ...extra });

// Runs a metrics function. A missing function or an internal error makes the check unverified, never a pass.
function probe(name, fn) {
  if (typeof metrics[name] !== 'function') return { error: `metrics.${name} is not available` };
  try { return { value: fn(metrics[name]) }; } catch (e) { return { error: `metrics.${name} failed: ${e.message}` }; }
}

export function build(request, fixture, ctx = null) {
  ctx ??= createContext();
  if (!ctx.memo) Object.assign(ctx, createContext()); // a plain {} is accepted as an empty cache
  const timings = {}, t00 = performance.now();
  const timed = (name, fn) => { const t = performance.now(); try { return fn(); } finally { timings[name] = (timings[name] ?? 0) + performance.now() - t; } };
  const result = {
    ...okStatus('build complete', 'done'), request: null, meshes: { eval: null, work: null, A: null, B: null }, displays: { A: null, B: null },
    checks: [], strokes: [], contact: null, binding: null, warnings: [], timings, stats: {},
  };
  const fail = (info) => Object.assign(result, { status: info.status, code: info.code, message: info.message, stage: info.stage, witnesses: info.witnesses });
  try {
    run(request, fixture, ctx, result, timed, fail);
  } catch (e) {
    if (!(e instanceof CoreError)) throw e;
    fail(e.info);
    if (!result.request) result.request = request;
  }
  timings.total = performance.now() - t00;
  return result;
}

function run(rawRequest, fixture, ctx, result, timed, fail) {
  // ---- input
  const { imported, surface, fixtureKey } = timed('import', () => fixtureStage(ctx, fixture));
  if (imported.status !== 'ok') throw new CoreError(imported.status, imported.code, imported.message, imported.stage, imported.witnesses);
  const topo = imported.topology;
  const { request: req, warnings } = normalizeRequest(rawRequest, topo, fixture);
  result.request = req;
  result.warnings = [...imported.warnings, ...warnings];
  const { checks } = result;
  const required = (c, info) => { checks.push({ ...c, severity: 'required' }); if (c.pass === false && result.status === 'ok') fail(info); };
  const target = (c) => checks.push({ ...c, severity: 'target' });

  const evalTriangles = topo.nF * 4 ** req.evalLevel;
  if (evalTriangles > 4e6) throw new CoreError('infeasible', 'eval-too-large', `evalLevel ${req.evalLevel} would need ${evalTriangles} triangles; the limit is 4000000`, 'eval', [{ evalTriangles }]);

  // ---- clay field
  timed('support', () => supportStage(ctx, fixtureKey, surface, req));
  const { clay, clayKey, support } = timed('strokes', () => clayStage(ctx, fixture, surface, req));
  result.strokes = clay.strokes.map((s) => s.report());

  // ---- adaptive working mesh
  const tol = () => ({ geomTol: req.requirements.geomTol, normalDeg: req.requirements.normalDeg, silhouettePx: req.requirements.silhouettePx, camera: req.camera });
  const workKey = `${clayKey}|${req.budget.triangles}|${canonicalJSON(req.camera)}`;
  const work = timed('refine', () => ctx.memo('work', workKey, () => buildWork(topo, clay, req, tol, takeSized(ctx, clayKey))));
  if (work.code === 'non-finite') throw new CoreError('numerical-failure', 'non-finite', 'a surface or displacement sample is not finite', 'refine', work.witnesses);
  if (work.code === 'budget-below-roots') throw new CoreError('infeasible', 'budget-below-roots', `the fixture alone has ${topo.nF} triangles, more than the budget of ${req.budget.triangles}`, 'refine', [{ requested: req.budget.triangles, needed: topo.nF }]);
  if (work.code === 'anchor-resolution') throw new CoreError('infeasible', 'anchor-resolution', 'the requested sampling is finer than the dyadic anchor grid', 'refine', []);
  result.meshes.work = work.mesh;
  const nWork = work.mesh.faceId.length;
  required(check('triangle-budget', req.budget.triangles, nWork, 'triangles', nWork <= req.budget.triangles, 'exact'), failure('infeasible', 'over-budget', 'work mesh exceeds the budget', 'refine'));

  const features = timed('measure', () => measured(ctx, workKey, work.mesh, clay));
  features.forEach((m, i) => Object.assign(result.strokes[i], { maxEdge: m.maxEdge, supportTriangles: m.triangles, turns: m.turns }));
  for (const c of featureChecks(features, req)) {
    required(c, failure('infeasible', 'feature-sampling', work.featureComplete
      ? `${c.name} for stroke ${c.stroke}: ${c.requested} intervals requested, ${round3(c.achieved)} achieved`
      : `budget of ${req.budget.triangles} triangles is too small: ${c.stroke} needs edges of at most ${round3(c.requestedInterval, 6)} du, achieved ${round3(c.achievedInterval, 6)} du; about ${work.featureTriangles}${work.featureEstimated ? ' (extrapolated)' : ''} triangles would do`,
    'refine', [{ stroke: c.stroke, requestedInterval: c.requestedInterval, achievedInterval: c.achievedInterval, unit: 'du', budget: req.budget.triangles, budgetEstimate: work.featureTriangles, estimateKind: work.featureEstimated ? 'extrapolated' : 'counted', worst: c.witness ?? null }]));
  }
  if (!work.featureComplete && result.status === 'ok') fail(failure('infeasible', 'feature-sampling', `about ${work.featureTriangles} triangles are needed to sample the strokes; the budget is ${req.budget.triangles}`, 'refine', [{ budget: req.budget.triangles, budgetEstimate: work.featureTriangles }]));
  ctx.memo('vertex-stats', workKey, () => clay.vertexStats(work.mesh)).forEach((v, i) => {
    const s = Object.assign(result.strokes[i], v), cr = s.cornerRadius;
    if (cr && cr.achieved !== null) target(check('corner-radius', cr.requested, cr.achieved, 'du', cr.achieved >= cr.requested * (1 - 1e-9), 'exact', { stroke: s.id }));
    if (v.attenuatedVertices) target(check('protected-attenuation', 0, v.attenuatedVertices, 'vertices', false, 'exact', { stroke: s.id, minMask: v.minMask, note: 'height is faded to zero towards a protected loop' }));
  });

  const topoRep = probe('topologyReport', (f) => ctx.memo('topology', workKey, () => f(work.mesh)));
  addTopology(topoRep, work.mesh, topo, required);
  const err = work.error;
  target(check('geometric-error', req.requirements.geomTol, err.max, 'du', err.max <= req.requirements.geomTol, 'sampled', { samples: err.samples, p95: err.p95, witness: err.witness }));
  target(check('normal-variation', req.requirements.normalDeg, err.maxNormalDeg, 'deg', err.maxNormalDeg <= req.requirements.normalDeg, 'sampled', { samples: err.samples, witness: err.normalWitness }));

  // ---- frozen evaluation mesh and contact
  const evalKey = `${clayKey}|${req.evalLevel}`;
  const ev = timed('eval', () => ctx.memo('eval', evalKey, () => buildUniform(ctx, fixtureKey, topo, surface, clay, req.evalLevel), 3));
  result.meshes.eval = ev;
  const contact = timed('contact', () => contactState(ctx, evalKey, fixtureKey, topo, ev, req));
  result.contact = contact;
  for (const p of contact.pairs) {
    const bad = p.class === 'penetrating' || p.passedThrough;
    required(check('contact', 'not penetrating', p.class, 'class', p.class === null ? null : !bad, 'sampled', { pair: p.name, minGap: p.minGap, restMinGap: p.restMinGap, requestedGap: 0, gapUnit: 'du', witness: p.witness, samples: p.probeCount, note: p.error }),
      failure('infeasible', 'contact-penetration', `${p.name}: ${p.passedThrough ? 'the sheets pass through each other' : `penetration of ${round3(-p.minGap, 5)} du`}${p.restClass === 'penetrating' ? ' (already present in the undisplaced fixture)' : ''}`, 'contact', [{ pair: p.name, minGap: p.minGap, ...p.witness }]));
  }

  // ---- displays
  for (const which of ['A', 'B']) {
    const d = timed(`display${which}`, () => makeDisplay({ which, spec: req.display[which], ctx, fixtureKey, topo, surface, clay, req, tol, work, workKey, ev, evalKey, features }));
    result.displays[which] = d.record; result.meshes[which] = d.mesh;
    if (d.fatal && result.status === 'ok') fail(d.fatal);
  }

  const count = (m) => (m ? { triangles: m.faceId.length, vertices: m.anchorId.length, bytes: meshBytes(m) } : null);
  result.stats = {
    coarse: topo.counts, eval: count(ev), work: count(work.mesh), A: count(result.meshes.A), B: count(result.meshes.B),
    featureTriangles: work.featureTriangles, refinementRounds: work.rounds, tolerancesMet: work.toleranceMet, unresolvedLeaves: work.unresolvedLeaves ?? 0, supportTriangles: support.nF ?? null,
  };
  if (result.status === 'ok' && checks.some((c) => c.severity === 'required' && c.pass === null)) {
    fail(failure('unverified', 'check-unavailable', 'a required check could not run', 'checks', checks.filter((c) => c.pass === null).map((c) => ({ check: c.name, note: c.note ?? null }))));
  }
  result.binding = { bindingId: `b-${hashJSON({ fixtureKey, req })}`, parentBinding: null, map: null };
}

function fixtureStage(ctx, fixture) {
  if (ctx.pinned?.fixture === fixture) return ctx.pinned.stage;
  const text = canonicalJSON(fixture ?? null);
  return ctx.memo('fixture', text, () => {
    const imported = importFixture(fixture);
    return { imported, surface: imported.status === 'ok' ? createSurface(imported.topology) : null, fixtureKey: hashText(text) };
  });
}

export function pinFixture(ctx, fixture) { ctx.pinned = null; const stage = fixtureStage(ctx, fixture); ctx.pinned = { fixture, stage }; }

const supportStage = (ctx, fixtureKey, surface, req) => ctx.memo('support', `${fixtureKey}|${req.supportLevel}`, () => createSupport(surface, req.supportLevel), 2);

function clayStage(ctx, fixture, surface, req) {
  const { fixtureKey } = fixtureStage(ctx, fixture), support = supportStage(ctx, fixtureKey, surface, req);
  const clayKey = `${fixtureKey}|${req.supportLevel}|${req.protectWidth}|${canonicalJSON(req.strokes)}|${canonicalJSON(req.requirements)}`;
  return { clayKey, support, clay: ctx.memo('clay', clayKey, () => createClay({ surface, support, strokes: req.strokes, protectWidth: req.protectWidth, requirements: req.requirements }), 8) };
}

const round3 = (x, n = 3) => (Number.isFinite(x) ? Number(x.toFixed(n)) : String(x));

function meshBytes(m) { let n = 0; for (const v of Object.values(m)) if (ArrayBuffer.isView(v)) n += v.byteLength; return n; }

/**
 * How many triangles the strokes of a request need before any are spent on accuracy, without building anything else.
 * The sized mesh is kept for the next build of the same strokes, so asking first costs that build nothing.
 * Returns { status, triangles, complete }; when the need exceeds `limit`, complete is false and triangles extrapolated.
 */
export function measureNeed(rawRequest, fixture, ctx, limit = 500000) {
  try {
    const { imported, surface, fixtureKey } = fixtureStage(ctx, fixture);
    if (imported.status !== 'ok') return { status: imported.status, triangles: null, complete: false };
    const topo = imported.topology, { request: req } = normalizeRequest(rawRequest, topo, fixture);
    supportStage(ctx, fixtureKey, surface, req);
    const { clay, clayKey } = clayStage(ctx, fixture, surface, req);
    const r = refineAdaptive({ topology: topo, evaluator: clay, leafSize: clay.leafSize, budget: limit, sizeOnly: true });
    if (r.code === 'feature-budget') return { status: 'ok', triangles: Math.ceil(r.featureTriangles * remaining(r.forest, clay)), complete: false };
    if (r.code !== 'ok') return { status: 'infeasible', triangles: null, complete: false };
    ctx.sized = { clayKey, start: r };
    return { status: 'ok', triangles: r.featureTriangles, complete: true };
  } catch (e) {
    if (e instanceof CoreError) return { status: e.status, triangles: null, complete: false }; // the build reports it in full
    throw e;
  }
}
function takeSized(ctx, clayKey) {
  const { sized } = ctx; ctx.sized = null; // the forest is refined in place, so it serves one build
  return sized?.clayKey === clayKey ? sized.start : null;
}

function buildWork(topo, clay, req, tol, start) {
  const run = (o) => refineAdaptive({ topology: topo, evaluator: clay, leafSize: clay.leafSize, minEdge: clay.errorFloor(), indicators: tol(), budget: req.budget.triangles, ...o });
  // Measure what the features need even when it does not fit, so an infeasible answer can say how much would do.
  const cap = Math.max(4 * req.budget.triangles, 400000);
  let r = run({ maxTriangles: cap, start });
  const out = { featureTriangles: r.featureTriangles, featureEstimated: false, featureComplete: true, rounds: r.rounds, toleranceMet: r.toleranceMet, unresolvedLeaves: r.unresolvedLeaves, code: r.code, witnesses: r.forest.numericFailures.slice(0, 20) };
  if (r.code === 'feature-budget' || r.code === 'feature-cap') {
    if (r.code === 'feature-cap') { out.featureEstimated = true; out.featureTriangles = Math.ceil(r.featureTriangles * remaining(r.forest, clay)); }
    out.featureComplete = false;
    r = run({ mandatory: false });
    out.code = r.code === 'ok' ? 'feature-budget' : r.code; out.rounds = r.rounds; out.toleranceMet = false;
  }
  if (r.code !== 'ok') return out;
  out.mesh = r.forest.toMesh();
  out.error = measureFaceError(out.mesh, clay, r.forest, req.camera);
  return out;
}

// Area growth still needed by leaves that miss their size: triangles scale with (edge ratio)^2.
function remaining(forest, clay) {
  let need = 0;
  for (let f = 0; f < forest.nF; f++) { const q = forest.longest(f) / clay.leafSize(forest, f); need += q > 1 ? q * q * 2 : 1; }
  return Math.max(1, need / forest.nF);
}

function buildUniform(ctx, fixtureKey, topo, surface, clay, level) {
  const rest = ctx.memo('uniform-rest', `${fixtureKey}|${level}`, () => {
    const con = uniformConnectivity(topo, level), r = evaluateRest(surface, con);
    if (r.degenerate.length) throw new CoreError('numerical-failure', 'degenerate-tangent', `${r.degenerate.length} surface point(s) have no tangent plane`, 'eval', r.degenerate.slice(0, 20).map((v) => ({ vertex: v })));
    return { ...con, rest: r.rest, restNormals: r.restNormals, normals0: computeNormals(r.rest, con.indices) };
  }, 3);
  const { normals0, ...con } = rest;
  const { positions, height, touchedVertices } = clay.displace(con);
  return { ...con, positions, height, normals: updateNormals(positions, con.indices, normals0, touchedVertices), faceError: null };
}

const measured = (ctx, key, mesh, clay) => ctx.memo('features', key, () => clay.measure(mesh), 8);

function featureChecks(features, req) {
  const out = [];
  for (const m of features) {
    out.push(check('intervals-per-wavelength', req.requirements.intervalsPerWavelength, m.maxEdge > 0 ? m.lambda / m.maxEdge : null, 'intervals',
      m.maxEdge > 0 ? m.lambda / m.maxEdge >= req.requirements.intervalsPerWavelength : null, 'exact',
      { stroke: m.id, requestedInterval: m.lambda / req.requirements.intervalsPerWavelength, achievedInterval: m.maxEdge, intervalUnit: 'du', witness: m.witness }));
    m.turns.forEach((t, k) => out.push(check('intervals-per-turn', req.requirements.intervalsPerTurn, t.maxEdge > 0 ? t.arc / t.maxEdge : null, 'intervals',
      t.maxEdge > 0 ? t.arc / t.maxEdge >= req.requirements.intervalsPerTurn : null, 'exact',
      { stroke: m.id, turn: k, requestedInterval: t.arc / req.requirements.intervalsPerTurn, achievedInterval: t.maxEdge, intervalUnit: 'du' })));
  }
  return out;
}

function addTopology(rep, mesh, topo, required) {
  if (rep.error) return required(check('topology', 0, null, 'failures', null, 'exact', { note: rep.error }), failure('unverified', 'topology', rep.error, 'topology'));
  const t = rep.value, n = t.failures.reduce((s, f) => s + f.count, 0);
  const euler = topo.eulers.reduce((a, b) => a + b, 0), same = t.euler === euler && t.components === topo.components && t.boundaryLoops === topo.boundaryLoops.length;
  required(check('topology', 0, n, 'failures', n === 0, 'exact', { failures: t.failures, tJunctions: t.tJunctions }),
    failure('numerical-failure', 'topology', `${n} topology failure(s) in the work mesh`, 'topology', t.failures));
  required(check('topology-class', `${topo.components} components, euler ${euler}, ${topo.boundaryLoops.length} borders`, `${t.components} components, euler ${t.euler}, ${t.boundaryLoops} borders`, 'class', same, 'exact'),
    failure('numerical-failure', 'topology-changed', 'refinement changed the component, Euler or border count', 'topology'));
}

// Pairs from the fixture; without a declaration every pair of components is probed.
function contactPairs(topo) {
  if (topo.contactPairs.length) return topo.contactPairs.map((p, i) => ({ name: p.name ?? `pair ${i}`, a: p.a, b: p.b }));
  const out = [];
  for (let i = 0; i < topo.components && out.length < 64; i++) for (let j = i + 1; j < topo.components && out.length < 64; j++) out.push({ name: `component ${i} / component ${j}`, a: { component: i }, b: { component: j } });
  return out;
}

function contactState(ctx, evalKey, fixtureKey, topo, ev, req) {
  const pairs = contactPairs(topo), tolKey = canonicalJSON(req.contact);
  const run = (mesh) => probe('contactProbe', (f) => f(mesh, pairs, { ...req.contact }).pairs);
  const rest = ctx.memo('contact-rest', `${fixtureKey}|${req.evalLevel}|${tolKey}`, () => run({ ...ev, positions: ev.rest }));
  const now = ctx.memo('contact', `${evalKey}|${tolKey}`, () => {
    if (!pairs.length) return { value: [] };
    // sheets no stroke has moved keep the contact state of the undisplaced fixture
    const comps = new Set(), regions = new Set();
    for (let f = 0; f < ev.faceId.length; f++) if (ev.height[ev.indices[3 * f]] !== 0 || ev.height[ev.indices[3 * f + 1]] !== 0 || ev.height[ev.indices[3 * f + 2]] !== 0) { comps.add(ev.faceComponent[f]); regions.add(ev.faceRegion[f]); }
    const moved = (s) => (s.component === undefined || comps.has(s.component)) && (s.region === undefined || regions.has(s.region));
    const redo = pairs.filter((p) => moved(p.a) || moved(p.b));
    if (rest.error) return rest;
    const r = redo.length ? probe('contactProbe', (f) => f(ev, redo, { ...req.contact }).pairs) : { value: [] };
    return r.error ? r : { value: pairs.map((p, i) => { const k = redo.indexOf(p); return k < 0 ? rest.value[i] : r.value[k]; }) };
  }, 8);
  return {
    measuredOn: 'eval', evalLevel: req.evalLevel, touchTol: req.contact.touchTol, nearTol: req.contact.nearTol,
    pairs: pairs.map((p, i) => {
      const a = now.value?.[i], b = rest.value?.[i];
      if (!a || a.class === null) return { name: p.name, class: null, minGap: null, error: now.error ?? a?.status ?? 'no result', restClass: b?.class ?? null };
      return {
        name: p.name, class: a.class, minGap: a.minGap, witness: a.witness, probeCount: a.probeCount, crossings: a.crossings ?? null, side: a.side ?? null,
        restClass: b?.class ?? null, restMinGap: b?.minGap ?? null,
        passedThrough: a.class !== 'penetrating' && !!(a.side && b?.side && a.side !== b.side),
      };
    }),
  };
}

const contactClasses = (ctx, key, mesh, topo, req) => ctx.memo('contact', `${key}|${canonicalJSON(req.contact)}`, () => probe('contactProbe', (f) => f(mesh, contactPairs(topo), { ...req.contact }).pairs), 8);

const restNormalsOf = new WeakMap();
/**
 * Positions, normals and heights of a bound mesh under other strokes. Connectivity and identities do not change.
 * `requestBase` supplies everything but the strokes. Returns { status, positions, normals, height, changedCount }.
 */
export function previewMesh(mesh, strokes, requestBase, fixture, ctx) {
  const empty = { positions: null, normals: null, height: null, changedCount: 0 };
  try {
    const { imported, surface } = fixtureStage(ctx, fixture);
    const { request: req } = normalizeRequest({ ...requestBase, strokes }, imported.topology, fixture);
    const { clay } = clayStage(ctx, fixture, surface, req);
    const { positions, height, touchedVertices } = clay.displace(mesh);
    let n0 = restNormalsOf.get(mesh.anchorId);
    if (!n0) restNormalsOf.set(mesh.anchorId, (n0 = computeNormals(mesh.rest, mesh.indices)));
    const normals = updateNormals(positions, mesh.indices, n0, touchedVertices), P = mesh.positions;
    let changedCount = 0;
    for (let i = 0; i < P.length; i += 3) if (P[i] !== positions[i] || P[i + 1] !== positions[i + 1] || P[i + 2] !== positions[i + 2]) changedCount++;
    return { ...okStatus('preview', 'preview'), positions, normals, height, changedCount };
  } catch (e) { if (!(e instanceof CoreError)) throw e; return { ...e.info, ...empty }; }
}

function makeDisplay(a) {
  const { spec, work, workKey } = a;
  const made = achieve(a, spec);
  const record = { requested: spec, achieved: null, checks: [], rejected: false, rolledBack: false, reason: null, minTriangles: work.featureTriangles };
  const describe = (m, mode, level) => ({ mode, triangles: m.faceId.length, vertices: m.anchorId.length, ...(level === undefined ? {} : { level }) });
  if (made.mesh) {
    record.checks = displayChecks(a, made);
    const failed = record.checks.filter((c) => c.pass !== true);
    if (!failed.length) { record.achieved = describe(made.mesh, made.mode, spec.level); return { record, mesh: made.mesh }; }
    record.rejected = true;
    record.reason = failed.map((c) => `${c.name}${c.pass === null ? ' unverified' : ''}: requested ${fmt(c.requested)}, achieved ${fmt(c.achieved)} ${c.unit}`).join('; ');
    if (spec.policy === 'inspect') { record.achieved = describe(made.mesh, made.mode, spec.level); return { record, mesh: made.mesh }; }
  } else {
    record.rejected = true; record.reason = made.reason;
    record.checks = [check('display-triangles', MAX_DISPLAY_TRIANGLES, made.triangles, 'triangles', false, 'exact')];
  }
  // Roll back to the work mesh, whose own checks still have to hold.
  if (made.key !== workKey) {
    record.rolledBack = true;
    record.attempted = made.mesh ? describe(made.mesh, made.mode, spec.level) : { mode: spec.mode, triangles: made.triangles, level: spec.level };
    record.achieved = describe(work.mesh, 'work');
    return { record, mesh: work.mesh };
  }
  record.achieved = describe(work.mesh, 'work');
  const failed = record.checks.filter((c) => c.pass !== true), unver = failed.every((c) => c.pass === null);
  return { record, mesh: work.mesh, fatal: failure(unver ? 'unverified' : 'infeasible', 'display-limits', `display ${a.which}: the work mesh itself misses a display limit (${record.reason})`, 'display', failed.map((c) => ({ check: c.name, requested: c.requested, achieved: c.achieved, witness: c.witness ?? null }))) };
}
const fmt = (x) => (typeof x === 'number' ? round3(x, 4) : x);

function achieve({ ctx, fixtureKey, topo, surface, clay, req, tol, work, workKey, ev, evalKey }, spec) {
  if (spec.mode === 'work') return { mesh: work.mesh, error: work.error, mode: 'work', key: workKey };
  if (spec.mode === 'uniform') {
    const n = topo.nF * 4 ** spec.level;
    if (n > MAX_DISPLAY_TRIANGLES) return { mesh: null, triangles: n, reason: `uniform level ${spec.level} needs ${n} triangles; displays are limited to ${MAX_DISPLAY_TRIANGLES}` };
    if (spec.level === req.evalLevel) return { mesh: withError(ev, clay), mode: 'uniform', key: evalKey };
    const key = `${workKey}|uniform${spec.level}`;
    return { mesh: ctx.memo('uniform', key, () => withError(buildUniform(ctx, fixtureKey, topo, surface, clay, spec.level), clay), 2), mode: 'uniform', key };
  }
  if (spec.triangles >= work.mesh.faceId.length) return { mesh: work.mesh, error: work.error, mode: 'proxy', key: workKey };
  const key = `${workKey}|proxy${spec.triangles}`;
  const made = ctx.memo('proxy', key, () => {
    // Same refinement sequence as `work`, stopped earlier; both are prefixes, so the proxy coarsens work's trees.
    // Below the feature minimum the mandatory phase cannot run, and splits are confined to work's trees instead.
    const mandatory = work.featureComplete && work.featureTriangles <= spec.triangles;
    const within = mandatory ? null : (work.splits ??= internalFaces(work.mesh));
    const r = refineAdaptive({ topology: topo, evaluator: clay, leafSize: clay.leafSize, minEdge: clay.errorFloor(), indicators: tol(), budget: spec.triangles, mandatory, within });
    if (r.code !== 'ok') return { code: r.code };
    const m = r.forest.toMesh();
    return { mesh: m, error: measureFaceError(m, clay, r.forest, req.camera) };
  }, 6);
  if (made.code) return { mesh: null, triangles: topo.nF, reason: `a proxy of ${spec.triangles} triangles is below the ${topo.nF} coarse triangles` };
  return { mesh: made.mesh, error: made.error, mode: 'proxy', key };
}

function withError(mesh, clay) { if (!mesh.faceError) { mesh.faceError = new Float64Array(mesh.faceId.length); measureFaceError(mesh, clay, null); } return mesh; }

function internalFaces(mesh) {
  const s = new Set();
  for (let f = 0; f < mesh.faceId.length; f++) {
    const root = mesh.faceRoot[f] * FACE_STRIDE;
    for (let p = (mesh.faceId[f] - root) >>> 1; p >= 1; p >>>= 1) { if (s.has(root + p)) break; s.add(root + p); }
  }
  return s;
}

function displayChecks({ ctx, topo, clay, req, work, workKey, ev, evalKey }, made) {
  const out = [], { mesh, key } = made;
  // The work mesh is judged against the frozen evaluation mesh, everything else against the work mesh.
  const ref = key === workKey ? ev : work.mesh, refKey = key === workKey ? evalKey : workKey, refName = key === workKey ? 'eval' : 'work';
  const n = mesh.faceId.length;
  if (made.mode === 'proxy') out.push(check('display-triangles', work.mesh === mesh ? work.mesh.faceId.length : n, n, 'triangles', true, 'exact'));
  for (const c of featureChecks(measured(ctx, key, mesh, clay), req)) out.push(c);
  const refC = contactClasses(ctx, evalKey, ev, topo, req), own = contactClasses(ctx, key, mesh, topo, req);
  contactPairs(topo).forEach((p, i) => {
    const x = refC.value?.[i], y = own.value?.[i], known = x && y && x.class !== null && y.class !== null;
    out.push(check('contact-class', x?.class ?? null, y?.class ?? null, 'class', known ? x.class === y.class : null, 'sampled', { pair: p.name, minGap: y?.minGap ?? null, refMinGap: x?.minGap ?? null, witness: y?.witness ?? null, note: refC.error ?? own.error }));
  });
  const camKey = canonicalJSON(req.camera), limit = req.requirements.silhouettePx, bound = made.error?.maxPx;
  // Every mesh samples the same surface at the same parameters, so an outline cannot move further than the largest
  // projected distance to that surface. If that settles the question we stop there; otherwise the outlines are drawn.
  if (bound !== undefined && bound <= limit / 2) out.push(check('silhouette', limit, bound, 'px', true, 'sampled', { method: 'deviation-bound', reference: 'true surface', samples: made.error.samples }));
  else {
    const sil = ctx.memo('silhouette', `${refKey}|${key}|${camKey}`, () => probe('silhouetteDeviation', (f) => f(ref, mesh, req.camera, {})), 8);
    if (sil.error || sil.value.status !== 'ok') out.push(check('silhouette', limit, null, 'px', null, 'sampled', { method: 'raster', note: sil.error ?? sil.value.status, reference: refName }));
    else out.push(check('silhouette', limit, sil.value.maxPx, 'px', sil.value.maxPx <= limit, 'sampled', { method: 'raster', reference: refName, resolutionPx: sil.value.resolutionPx, uncertaintyPx: sil.value.uncertaintyPx, p95: sil.value.p95Px, changedPixels: sil.value.changedPixels, witness: sil.value.witness }));
  }
  const br = ctx.memo('branch', `${refKey}|${key}|${camKey}`, () => probe('compareBranchOrder', (f) => f(ref, mesh, req.camera, {})), 8);
  if (br.error || br.value.status !== 'ok') out.push(check('branch-order', 0, null, 'changed rays', null, 'sampled', { note: br.error ?? br.value.status, reference: refName }));
  else out.push(check('branch-order', 0, br.value.changed, 'changed rays', br.value.changed === 0, 'sampled', { reference: refName, samples: br.value.stable, unstable: br.value.unstable, witness: br.value.witnesses[0] ?? null }));
  return out;
}
