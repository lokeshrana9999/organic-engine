// Heavy work units: scalar sweeps and judged batches of requests. Runs in the main thread or a worker.
import { build, refine, moveFlange, flangeFrom, circle } from '../core/index.js';
import { baseDesign, clone, SCALARS, HOLD, BOTH_HANDLES, SWEEPS, VOCABULARY, exportOf } from './scalars.mjs';
import * as M from './measure.mjs';
import { prng } from './prng.mjs';
import * as cases from './cases.mjs';
import { selfTests } from './selftest.mjs';

const byId = Object.fromEntries([...SCALARS, HOLD, BOTH_HANDLES].map((s) => [s.id, s]));
const codeOf = (r) => (r.status === 'ok' ? 'ok' : `${r.status}/${r.issues.map((i) => i.code).join('+')}`);
const sameArray = (a, b) => a.length === b.length && a.every((v, i) => Object.is(v, b[i]));
const outcome = (r) => JSON.stringify([r.status, r.issues, r.goals, r.achieved, r.checks]);

// ---------------------------------------------------------------- sweeps

/** 101 values forward, the same 101 back, one build after another as a user would drag. */
export function runSweep({ index, count }) {
  const spec = SWEEPS[index], scalar = byId[spec.scalar], values = Array.from({ length: count }, (_, i) => scalar.lo + ((scalar.hi - scalar.lo) * i) / (count - 1));
  const design = (v, i) => { const d = baseDesign(); spec.prepare?.(d); scalar.set(d, v); if (spec.toggle) HOLD.set(d, i % 2 ? 'area' : 'perimeter'); return d; };
  const run = (order, keep) => {
    let previous = null;
    for (const i of order) { const d = design(values[i], i), r = build(d.request, d.fixture, previous ? { previous } : {}); if (r.mesh) previous = r; keep(i, r); }
  };
  const forward = [], out = { id: spec.id, lo: scalar.lo, hi: scalar.hi, count, builds: 2 * count, outcomes: {}, mismatched: [], nonFinite: [], vocabulary: [], connectivityChanged: 0, transitions: [], steps: null, goalMisses: {}, exceptions: 0 };
  let indices = null;
  const range = [...values.keys()];
  run(range, (i, r) => {
    forward[i] = { positions: r.mesh?.positions ?? null, text: outcome(r), code: codeOf(r) };
    out.outcomes[forward[i].code] = (out.outcomes[forward[i].code] ?? 0) + 1;
    if (!VOCABULARY.has(r.status)) out.vocabulary.push(r.status);
    if (r.mesh) {
      if (indices && (r.mesh.indices !== indices.indices || r.mesh.materialIds !== indices.materialIds || r.mesh.rest !== indices.rest || r.mesh.triangleRegions !== indices.triangleRegions)) out.connectivityChanged++;
      indices ??= r.mesh;
      if (!r.mesh.positions.every(Number.isFinite)) out.nonFinite.push(values[i]);
    }
    for (const g of r.goals) if (r.status === 'ok' && g.verdict !== 'pass') out.goalMisses[`${g.name}:${g.verdict}`] = (out.goalMisses[`${g.name}:${g.verdict}`] ?? 0) + 1;
    if (i && forward[i - 1].code !== forward[i].code) out.transitions.push({ between: [values[i - 1], values[i]], from: forward[i - 1].code, to: forward[i].code });
  });
  run(range.slice().reverse(), (i, r) => {
    const f = forward[i], same = f.text === outcome(r) && (f.positions === null ? !r.mesh : r.mesh && sameArray(f.positions, r.mesh.positions));
    if (!same) out.mismatched.push(values[i]);
    if (r.mesh && r.mesh.indices !== indices.indices) out.connectivityChanged++;
  });
  // Largest vertex step between neighbouring values. The toggled sweep compares equal modes, two apart.
  const stride = spec.toggle ? 2 : 1, steps = [];
  for (let i = stride; i < count; i++) {
    const a = forward[i - stride].positions, b = forward[i].positions;
    if (!a || !b) continue;
    let far = 0, at = 0;
    for (let k = 0; k < a.length; k += 3) { const d = Math.hypot(a[k] - b[k], a[k + 1] - b[k + 1], a[k + 2] - b[k + 2]); if (d > far) { far = d; at = k / 3; } }
    steps.push({ far, at, between: [values[i - stride], values[i]], codes: [forward[i - stride].code, forward[i].code] });
  }
  const sorted = steps.map((s) => s.far).sort((a, b) => a - b), median = sorted[sorted.length >> 1] ?? 0, top = steps.reduce((a, b) => (!a || b.far > a.far ? b : a), null);
  out.steps = { compared: steps.length, notCompared: count - stride - steps.length, median, max: top?.far ?? 0, maxBetween: top?.between ?? null, vertex: top?.at ?? null };
  out.jumps = steps.filter((s) => s.far > 1e-9 && s.far > 12 * median).map((s) => ({ step: s.far, medians: median > 0 ? s.far / median : null, between: s.between, vertex: s.at, codes: s.codes }));
  return out;
}

// ---------------------------------------------------------------- judged requests

const SAMPLED = { LOCAL_INVERSION: 'fold', LOCAL_SECTION_COLLISION: 'fold', REMOTE_SECTION_COLLISION: 'cross', COVER_COLLISION: 'cross', SECTION_SELF_CROSSING: 'ring' };

/** d(wall point)/ds along the tangent, per unit of path length, from finite differences of positions. */
function smoothAdvance(r, { ring, sample }) {
  const { stations, around } = r.requested.sampling, s = ring / stations, m = sample / around, h = 1e-6, a = Math.max(0, s - h), b = Math.min(1, s + h), e = r.evaluator;
  const T = M.unit(M.sub(e.path(b).position, e.path(a).position));
  return M.dot(M.sub(e.point(b, m), e.point(a, m)), T) / M.norm(M.sub(e.path(b).position, e.path(a).position));
}

/**
 * Build one design, export it and judge the triangles without the core. `disagreements` are cases where
 * the two sides reach different conclusions; `unresolved` are cases one side could not decide.
 */
export function judge(name, design, { deep, finer = false }) {
  const out = { name, code: null, status: null, disagreements: [], unresolved: [], unavailable: null, deep, measured: null };
  let r;
  try { r = build(design.request, design.fixture); } catch (e) { out.code = 'EXCEPTION'; out.disagreements.push({ kind: 'exception', message: String(e.stack ?? e).slice(0, 300) }); return out; }
  out.code = codeOf(r); out.status = r.status;
  const say = (kind, detail) => out.disagreements.push({ kind, ...detail });
  if (!VOCABULARY.has(r.status)) say('undocumented status', { observed: r.status });
  if (r.status !== 'ok' && !(r.issues.length && r.issues.every((i) => i.code && i.message))) say('undiagnosed failure', {});
  if (!r.mesh) { out.unavailable = 'no geometry was constructed, so there is nothing to measure'; return out; }

  const broken = r.mesh.positions.findIndex((v) => !Number.isFinite(v));
  if (broken >= 0) {
    const v = Math.floor(broken / 3);
    say('non-finite vertices', { observed: r.mesh.positions.reduce((n, x) => n + !Number.isFinite(x), 0) / 3, witness: { vertex: v, materialId: r.mesh.materialIds[v], rest: [r.mesh.rest[2 * v], r.mesh.rest[2 * v + 1]] }, coreStatus: r.status });
    out.unavailable = 'the core returned NaN coordinates'; return out;
  }
  const snap = exportOf(r, design.fixture), { mesh } = snap, topology = M.auditTopology(mesh), rings = M.ringsOf(mesh), advance = M.axialAdvance(rings), quality = M.triangleQuality(mesh);
  if (!topology.ok) say('topology', { observed: topology.problems });
  if (Math.max(...rings.map((q) => q.outOfPlane)) > 1e-9) say('ring not planar', { observed: Math.max(...rings.map((q) => q.outOfPlane)) });
  const ok = r.status === 'ok', m = out.measured = { advance: advance.min, minArea: quality.minArea };
  if (ok && quality.degenerate) say('degenerate triangles in an ok result', { observed: quality.degenerate, minArea: quality.minArea });

  // Perimeters: the core's claim about each station against the ring rebuilt from triangles.
  for (const st of r.achieved.stations) {
    const ring = M.ringNear(rings, st.s), requested = design.request.stations.find((q) => q.s === st.s).perimeter;
    if (Math.abs(ring.perimeter - st.tessellated.perimeter) > 1e-9 || Math.abs(ring.area - st.tessellated.area) > 1e-9) say('tessellated measurement', { station: st.s, observed: [ring.perimeter, ring.area], expected: st.tessellated });
    // Smooth and tessellated differ by the chord error. In an ok result it must stay inside the 1% budget.
    const chord = Math.abs(ring.perimeter / st.smooth.perimeter - 1);
    m.chordError = Math.max(m.chordError ?? 0, chord);
    if (ok && chord > 0.01) say('mesh misses the smooth perimeter by over 1%', { station: st.s, observed: ring.perimeter, expected: st.smooth.perimeter });
    if (ok && st.perimeterHeld && Math.abs(ring.perimeter / requested - 1) > 0.01) say('perimeter reported as held, triangles are over 1% off', { station: st.s, observed: ring.perimeter, expected: requested });
  }
  if (ok && rings.some((q, i) => i > 0 && M.dot(q.normal, M.sub(q.centroid, rings[i - 1].centroid)) <= 0)) say('core says ok, a section runs clockwise', {});
  if (ok && advance.min <= 0) say('core says ok, wall folds back', { observed: advance.min, witness: advance.at });

  // Clearance: exact triangle distance, both against the core's mesh value and its smooth value.
  const box = design.fixture.obstacle;
  if (box) {
    const mine = M.meshBoxDistance(mesh, box), c = r.checks.obstacle, touching = mine.value <= 0;
    m.clearance = mine.value; m.clearanceGap = Math.abs(mine.value - c.tessellated); m.smoothGap = c.smooth === null ? null : mine.value - c.smooth;
    if (m.clearanceGap > 1.001e-3) say('clearance', { observed: mine.value, expected: c.tessellated, triangle: mine.triangle });
    if (finer && ok && c.value > 0 && !c.contained) {
      // Refined triangles look for a point closer than the core's reported (local-search) minimum.
      const next = refine(r, design.fixture);
      if (!next.mesh) out.unresolved.push({ kind: 'clearance not confirmed on a finer mesh', observed: next.status });
      else { m.fineClearance = M.meshBoxDistance(exportOf(next, design.fixture).mesh, box).value; if (m.fineClearance < c.value - 1e-3) say('a finer mesh comes closer to the obstacle', { observed: m.fineClearance, expected: c.value }); }
    }
    if (deep) {
      const enclosed = touching ? null : M.boxInsideDuct(mesh, box);
      if (Boolean(enclosed) !== c.contained && !touching) say('obstacle inside the duct', { observed: enclosed ?? 'outside', expected: c.contained ? 'contained' : 'not contained', coreClearance: c.value });
    }
  }

  const codes = r.issues.map((i) => i.code), kinds = [...new Set(codes.map((c) => SAMPLED[c]).filter(Boolean))];
  if (deep || kinds.length) {
    const x = M.selfIntersections(mesh);
    m.crossings = x.count; m.crossingLength = x.longest; m.trianglePairsTested = x.tested; out.deep = true;
    if (x.coplanar) out.unresolved.push({ kind: 'coplanar triangle pairs', observed: x.coplanar });
    if (ok && x.count) say('core says ok, triangles intersect', { observed: x.count, longest: x.longest, witness: { triangles: x.worst.triangles, position: x.worst.position, regions: x.worst.triangles.map((t) => mesh.triangleRegions[t]), rest: x.worst.triangles.map((t) => mesh.rest[2 * mesh.indices[3 * t]]) } });
    // A rejection by a sampled check needs evidence in the triangles as well.
    if (r.status === 'infeasible' && kinds.length) {
      const ringCross = rings.find((q) => M.polygonCrossesItself(q.points)), evidence = { crossings: x.count, advance: advance.min, ringCrossesItself: ringCross?.s ?? null };
      out.rejection = { codes, confirmed: x.count > 0 || advance.min <= 0 || Boolean(ringCross) ? 'in the triangles' : null, evidence };
      if (!out.rejection.confirmed && codes.includes('LOCAL_INVERSION')) {
        // A fold narrower than the ring spacing cannot show in the mesh; differentiate the smooth wall instead.
        evidence.smoothAdvance = smoothAdvance(r, r.checks.inversion.witness);
        if (evidence.smoothAdvance <= 1e-3) out.rejection.confirmed = 'on the smooth wall only';
      }
      if (!out.rejection.confirmed) say('core rejects, triangles show no fault', { codes, evidence, coreWitness: r.issues[0].witness });
    }
    if (r.status === 'unverified') out.unresolved.push({ kind: 'core verdict unverified', codes, observed: { crossings: x.count, advance: advance.min } });
  }
  return out;
}

export const pairList = () => { const all = [...SCALARS, HOLD], out = []; for (let i = 0; i < all.length; i++) for (let j = i + 1; j < all.length; j++) for (const a of ['lo', 'hi']) for (const b of ['lo', 'hi']) out.push([all[i].id, a, all[j].id, b]); return out; };
export function pairDesign([i, a, j, b]) { const d = baseDesign(); byId[i].set(d, byId[i][a]); byId[j].set(d, byId[j][b]); return d; }

/** One seeded request. Ranges are wider than the sweeps and several features are combined at once. */
export function mixedDesign(seed, k) {
  const q = prng(seed + 7919 * k), d = baseDesign(), { request: r, fixture: f } = d, u = (n) => Array.from({ length: n }, () => q.between(-1, 1));
  // A third of the requests is mild, a third medium, a third wild, so valid ducts are judged as well.
  const w = [0.3, 0.6, 1][k % 3];
  r.route.handles = [[3.3 + 1.7 * w * q.between(-1, 1), 2 * w * q.between(-1, 1), 2.5 * w * q.between(-1, 0.8)], [6.7 + 1.7 * w * q.between(-1, 1), 2 * w * q.between(-1, 1), 2.5 * w * q.between(-1, 0.8)]];
  r.route.tangentLengths = [q.between(0.2, 3.5), q.between(0.2, 3.5)];
  if (q.chance(0.4)) r.route.lengthLock = { enabled: true, target: q.between(9.8, 14), direction: u(3) };
  for (const s of r.stations.slice(1, 4)) { s.perimeter = 4 + 1.3 * w * q.between(-1, 1); s.aspect = Math.exp(1.6 * w * q.between(-0.6, 1)); s.roundness = 1 - 0.65 * w * q.next(); s.offsets = u(4).map((v) => 0.12 * w * v * s.perimeter); }
  if (q.chance(0.3)) r.hold = 'area';
  if (q.chance(0.5)) r.twist.stationsDeg = [0, ...u(3).map((v) => 90 * v), 0];
  if (q.chance(0.4)) { r.outlet.mode = 'cover'; r.outlet.cover = { offset: q.between(0.1, 1.2), lateral: u(2).map((v) => 0.4 * v), tiltDeg: u(2).map((v) => 35 * v), shoulderScale: q.between(0.4, 1.2), closureHeight: q.between(0.05, 0.8) }; }
  if (q.chance(0.6)) f.flanges.outlet = flangeFrom({ origin: [10 + 1.5 * w * q.between(-1, 1), 2 * w * q.between(-1, 1), 2 * w * q.between(-1, 1)], tangent: [1, 0.6 * w * q.between(-1, 1), 0.6 * w * q.between(-1, 1)], profile: circle(4), rollDeg: q.between(-120, 120) });
  if (q.chance(0.1)) r.adapters.outlet.phase = null;
  if (q.chance(0.15)) r.adapters.outlet.phase = 'relabel';
  f.obstacle = { name: 'block', center: [q.between(3, 7), q.between(-1.5, 1.5), q.between(-1.5, 1.5)], size: [q.between(0.2, 1.5), q.between(0.2, 5), q.between(0.2, 1.5)], yawDeg: q.between(-90, 90) };
  r.requirements.clearance = q.between(0, 0.5);
  return d;
}

export function runPairs({ from, to, step, deepEvery }) { return pairList().filter((_, k) => k % step === 0).slice(from, to).map((p, k) => judge(`${p[0]}=${p[1]} & ${p[2]}=${p[3]}`, pairDesign(p), { deep: (from + k) % deepEvery === 0, finer: (from + k) % 10 === 0 })); }
export function runMixed({ from, to, seed, deepEvery }) { return Array.from({ length: to - from }, (_, k) => judge(`mixed #${from + k}`, mixedDesign(seed, from + k), { deep: (from + k) % deepEvery === 0, finer: (from + k) % 10 === 0 })); }

/** A named section. A crash becomes a failed check, so the rest of the run still reports. */
export function runCase({ name, quick }) {
  try { return JSON.parse(JSON.stringify((name === 'selfTests' ? selfTests : cases[name])({ quick }))); } catch (e) { return { section: name, checks: [{ name: 'section ran to the end', pass: false, observed: String(e.stack) }], notes: [], findings: [], skipped: [], data: {} }; }
}
export const TASKS = { case: runCase, sweep: runSweep, pairs: runPairs, mixed: runMixed };
