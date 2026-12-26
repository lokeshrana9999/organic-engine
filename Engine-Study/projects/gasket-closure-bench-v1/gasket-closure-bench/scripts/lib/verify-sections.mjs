// The checks behind `npm run verify`. plan() lists tasks, run() executes one and returns rows.
// Expected outcomes come from the fault library, from closed forms (analytic.mjs) or from
// sections cut out of the exported triangles (section.mjs), never from the inspector.
import { createHash } from 'node:crypto';
import { performance } from 'node:perf_hooks';
import { readFileSync } from 'node:fs';
import { build, inspect, inspectTrajectory, defaultPolicy, loadSnapshot, serializeSnapshot, transformSnapshot, reverseEnumeration } from '../../src/index.js';
import { motionKeyframes } from '../../src/build/index.js';
import { EditSession } from '../../src/build/session.js';
import { fixtures, getFixture, compareReport } from '../../src/fixtures/index.js';
import { SeamReader } from './section.mjs';
import * as analytic from './analytic.mjs';
import { coplanarFacesArePartners, displace, exchangeSides, perturbCuts, randomSource, renumberMaterials, splitSideB } from './variants.mjs';

export const SECTIONS = ['library', 'variants', 'measure', 'sweeps', 'continuous'];
export const SEED = 20261224;
const PARAMETERS = ['approach', 'skewDeg', 'taper', 'crown', 'offset'];
const BAD = new Set(['crossing', 'invalid-coincidence', 'unresolved']);

const reproduce = (section, id) => `node scripts/verify.mjs --only ${section} --case ${id}`;
const hash = (snapshot) => createHash('sha256').update(new Uint8Array(snapshot.arrays.positions.data.buffer.slice(0))).digest('hex').slice(0, 16);
const timed = (f) => { const t = performance.now(), value = f(); return [value, performance.now() - t]; };
const round = (x) => (typeof x === 'number' && Number.isFinite(x) ? Number(x.toPrecision(10)) : x);

export function witnesses(report, snapshot) {
  if (report.schema === 'gasket-closure-interval') return report.segments.filter((s) => s.witnesses?.length).flatMap((s) => s.witnesses).slice(0, 4);
  const ids = snapshot?.arrays.triangleIds?.data, picked = report.events.filter((e) => BAD.has(e.class) && e.class !== 'unresolved');
  const list = picked.length ? picked : report.events.filter((e) => e.class === 'unresolved').length ? report.events.filter((e) => e.class === 'unresolved') : report.events;
  return list.slice(0, 4).map((e) => ({ event: e.id, class: e.class, code: e.code, triangles: e.triangles, ...(ids ? { triangleIds: e.triangles.map((t) => ids[t]) } : {}), s: e.s?.map(round) ?? null }));
}

/**
 * `also` lists other honest answers that theory allows. An `unresolved` answer is never counted as a match
 * unless it is the expected verdict.
 */
export function classify(observed, expected, also = []) {
  if (observed === expected) return 'match';
  if (observed === 'closed') return 'false pass';
  if (observed === 'unresolved') return also.includes('unresolved') ? 'unresolved, allowed by theory' : 'unresolved';
  if (also.includes(observed)) return 'match';
  return expected === 'fault' ? 'missed fault' : 'false alarm';
}
export const FAILURES = new Set(['false pass', 'false alarm', 'missed fault', 'detail mismatch', 'mismatch', 'program error']);

const summary = (r) => ({ verdict: r.verdict, path: r.path?.status, fraction: round(r.coverage?.fraction), reasons: r.reasons.slice(0, 3).map((x) => x.code), counts: r.counts });
const detail = (r, snapshot) => ({ observedDetail: summary(r), witnesses: witnesses(r, snapshot) });

// ------------------------------------------------------------------------------------ library

function libraryCase(id) {
  const f = getFixture(id);
  const [report, ms] = f.interval
    ? timed(() => inspectTrajectory(f.interval.frames, defaultPolicy(f.interval.frames[0].snapshot, f.policy), f.interval.motion))
    : (() => { const s = f.make(); return timed(() => inspect(s, defaultPolicy(s, f.policy))); })();
  const mismatches = compareReport(report, f.expected), also = (f.expected.alternatives ?? []).map((a) => a.verdict).filter(Boolean);
  // Motion verdicts have no "closed": clear and allowed-contact are the passing answers there.
  let outcome = mismatches.length ? classify(report.verdict, f.expected.verdict, also) : 'match';
  if (f.interval && mismatches.length && report.verdict !== f.expected.verdict) {
    const pass = (v) => v === 'clear' || v === 'allowed-contact';
    outcome = report.verdict === 'unresolved' ? 'unresolved' : pass(report.verdict) ? 'false pass' : 'false alarm';
  }
  if (outcome === 'match' && mismatches.length) outcome = 'detail mismatch';
  return [{ group: f.category, fixture: id, parameters: f.policy ?? {}, expected: f.expected.verdict, observed: report.verdict, outcome, ms, mismatches,
    ...(outcome === 'match' ? {} : { witnesses: witnesses(report) }), known: true }];
}

// ------------------------------------------------------------------------------------ variants

const preset = (name) => { const p = JSON.parse(readFileSync(new URL(`../../examples/presets/${name}.json`, import.meta.url), 'utf8')); return [p.request, p.fixture]; };
const dent = (depth) => (s) => { const half = s.seal.stations.length >> 1, at = s.seal.stations[half].p; return displace(s, (p, m) => (m.size === 1 && m.has(1) && Math.hypot(p[0] - at[0], p[2] - at[2]) < 0.012 ? -depth : 0)); };
/** Generator poses: request, fixture, verdict fixed by the closed form of the pose, optional planted defect. */
const POSES = {
  'pose-flat-closed': [...preset('flat-closed'), 'closed'],
  'pose-curved-closed': [{}, { kind: 'curved20' }, 'closed'],
  'pose-curved-offset-closed': [...preset('curved-offset-closed'), 'closed'],
  'pose-unequal-closed': [{ segmentsA: 48, segmentsB: 36 }, {}, 'closed'],
  'pose-curved-unequal-closed': [{ segmentsA: 40, segmentsB: 52, approach: 0.8 }, { kind: 'curved20' }, 'closed'],
  'pose-open': [{ approach: 0.3 }, {}, 'open'],
  'pose-first-contact': [{ approach: 0.5 }, {}, 'open'],
  'pose-hairline-gap': [...preset('hairline-gap'), 'open'],
  'pose-end-leak': [...preset('end-leak-taper'), 'open'],
  'pose-crowned-ends': [...preset('crowned-ends-curved'), 'open'],
  'pose-dented': [{}, {}, 'fault', dent(0.004)],
  'pose-curved-dented': [{ approach: 0.8 }, { kind: 'curved20' }, 'fault', dent(0.004)],
};
const makePose = (name) => {
  const [request, fixture, , plant] = POSES[name], b = build(request, fixture);
  if (!b.ok) throw new Error(`${name} was not built: ${b.message}`);
  return plant ? plant(b.snapshot) : b.snapshot;
};

// Faults that are only a fault because two faces lie in exactly one plane. Turning the mesh rounds that plane away.
const NEEDS_COPLANAR = new Set(['false-bridge', 'flush-penetration', 'hairpin-inverted', 'forbidden-border-contact', 'flipped-side']);
/**
 * Declared before any run. After a turn every vertex is rounded on its own:
 *  - gaps, crossings, duplicates and welds of finite size survive, so the verdict must stay;
 *  - exact contact survives only where opposing faces have the same three corners, because equal input rounds to equal output;
 *  - any other coplanar contact is no longer exact. The only honest answer is `unresolved`. "closed" would be a false pass.
 */
function turnedExpectation(id, verdict, snapshot) {
  if (verdict === 'closed') return coplanarFacesArePartners(snapshot).partners ? { expected: 'closed', also: [] } : { expected: 'unresolved', also: [], limit: 'opposing faces have different corners, rounding destroys exact coplanarity' };
  if (id === 'edge-line-contact') return { expected: 'open', also: ['unresolved'], limit: 'a line contact is not exact after rounding' };
  if (id === 'pose-first-contact') return { expected: 'open', also: ['unresolved'], limit: 'a line contact is not exact after rounding' };
  if (NEEDS_COPLANAR.has(id) && !coplanarFacesArePartners(snapshot).partners) {
    return { expected: 'unresolved', also: id === 'false-bridge' ? ['fault', 'open'] : ['fault'], limit: 'the fault is a coplanar contact of unequal faces, rounding destroys exact coplanarity' };
  }
  // An open or faulty mesh keeps its verdict, but the contact beside the defect may lose its exactness.
  return coplanarFacesArePartners(snapshot).partners ? { expected: verdict, also: [] } : { expected: verdict, also: [], limit: 'coverage beside the defect is not compared: contact of unequal faces is no longer exact' };
}

const same = (s) => ({ snapshot: s });
const VARIANTS = {
  'scale-100': (s) => same(transformSnapshot(s, { scale: 100 })),
  'scale-0.01': (s) => same(transformSnapshot(s, { scale: 0.01 })),
  reversed: (s) => same(reverseEnumeration(s)),
  'materials-renumbered': (s) => same(renumberMaterials(s)),
  'sides-exchanged': (s) => same(exchangeSides(s)),
  'cuts-perturbed': (s) => { const p = perturbCuts(s, SEED); return p.moved ? { snapshot: p.snapshot, note: `${p.moved} vertices moved` } : { skipped: 'no vertex can move without changing the surface' }; },
  'side-b-split': (s) => { const p = splitSideB(s); return p.added ? { snapshot: p.snapshot, note: `${p.added} edges halved` } : { skipped: 'no edge can be halved without rounding the surface' }; },
  turned: (s, id, verdict) => ({ snapshot: transformSnapshot(s, { rotate: [[1, 2, 3], 37], translate: [0.31, -0.22, 0.17] }), ...turnedExpectation(id, verdict, s) }),
};
const REBUILDS = { 'rebuilt-unequal': (r) => ({ ...r, segmentsB: r.segmentsB === undefined || r.segmentsB === 48 ? 36 : r.segmentsB + 16 }), 'rebuilt-equal': (r) => ({ ...r, segmentsB: r.segmentsA ?? 48 }) };

function variantBase(id) {
  const fixed = POSES[id];
  if (fixed) return { verdict: fixed[2], policy: undefined, snapshot: makePose(id) };
  const f = getFixture(id);
  return { verdict: f.expected.verdict, policy: f.policy, snapshot: f.make() };
}

let lastBase = { id: null }; // a worker runs the variants of one base in a row
function variantCases(base, wanted) {
  if (lastBase.id !== base) lastBase = { id: base, report: null, ...variantBase(base) };
  const { verdict, policy, snapshot } = lastBase, rows = [];
  for (const name of wanted) {
    let v;
    if (name === 'as-built') v = { snapshot };
    else if (REBUILDS[name]) {
      const [request, fixture] = POSES[base], b = build(REBUILDS[name](request), fixture);
      if (!b.ok) throw new Error(b.message);
      v = { snapshot: b.snapshot, rebuilt: true };
    } else v = VARIANTS[name](snapshot, base, verdict);
    const row = { id: `${base}/${name}`, group: name, fixture: base, parameters: { variant: name, seed: SEED, ...(policy ?? {}) }, known: true };
    if (v.skipped) { rows.push({ ...row, expected: verdict, observed: null, outcome: 'skipped', note: v.skipped }); continue; }
    const expected = v.expected ?? verdict, also = v.also ?? [];
    const [report, ms] = timed(() => inspect(v.snapshot, defaultPolicy(v.snapshot, policy)));
    let outcome = classify(report.verdict, expected, also);
    if (expected === 'unresolved' && outcome === 'match' && verdict !== 'unresolved') outcome = 'unresolved, allowed by theory';
    const mismatches = [];
    if (name === 'as-built') lastBase.report = report;
    else if (outcome === 'match' && report.verdict === verdict && !v.rebuilt) {
      // The surface is the same, so coverage and path must be the same too. A fault is the exception: triangles that take
      // part in it do not count as contact, and which triangles those are depends on the cuts.
      const reference = (lastBase.report ??= inspect(snapshot, defaultPolicy(snapshot, policy)));
      const check = (field, a, b, ok) => { if (!ok) mismatches.push({ field, expected: a, observed: b }); };
      if (verdict !== 'fault') check('path.status', reference.path.status, report.path.status, reference.path.status === report.path.status || (name === 'turned' && also.length > 0));
      const [a, b] = [reference.coverage, report.coverage], area = name.startsWith('scale') ? (report.D / reference.D) ** 2 : 1;
      if (verdict !== 'fault' && !v.limit) {
        check('coverage.fraction', a.fraction, b.fraction, Math.abs(a.fraction - b.fraction) <= 1e-6);
        check('coverage.totalArea', a.totalArea * area, b.totalArea, Math.abs(a.totalArea * area - b.totalArea) <= 1e-6 * Math.max(a.totalArea * area, 1e-3 * report.D ** 2));
      }
      if (mismatches.length) outcome = 'detail mismatch';
    }
    rows.push({ ...row, expected, ...(also.length ? { also } : {}), ...(v.limit ? { limit: v.limit } : {}), ...(v.note ? { note: v.note } : {}), observed: report.verdict, outcome, ms, mismatches, ...(outcome === 'match' ? {} : detail(report, v.snapshot)) });
  }
  return rows;
}

// ------------------------------------------------------------------------------------ measure

const MEASURE = {
  'flat-closed': [{}, 'flat'], 'curved-closed': [{}, 'curved20'], 'full-compression': [{ approach: 1 }, 'flat'],
  'curved-offset-skew': [{ approach: 0.75, offset: 0.006, skewDeg: 0.4 }, 'curved20'],
  'unequal-skew-taper': [{ approach: 0.72, skewDeg: 0.6, taper: 0.003, segmentsA: 48, segmentsB: 36 }, 'flat'],
  'curved-unequal': [{ approach: 0.8, crown: 0.004, segmentsA: 48, segmentsB: 36 }, 'curved20'],
  'end-leak': [{ taper: 0.012 }, 'flat'], 'crowned-ends': [{ crown: 0.018 }, 'curved20'],
  'open-offset': [{ approach: 0.3, offset: 0.03, taper: 0.002 }, 'flat'], 'open-crowned': [{ approach: 0.2, crown: 0.01, offset: 0.013 }, 'curved20'],
  'hairline-gap': [{ approach: 0.49995 }, 'flat'],
};
// Linear sampling 1x, 2x, and a finer mesh to show that the trend goes on.
const LEVELS = [['1x', {}], ['2x', { sampling: 2 }], ['4x-band', { sampling: 2, bandSegments: 16 }]];

function measureCase(id) {
  const [base, kind] = MEASURE[id], levels = [], checks = [];
  const check = (level, name, expected, observed, low, high = low) => checks.push({ level, name, expected: round(expected), observed: round(observed), low, high, ok: observed - expected >= -low && observed - expected <= high });
  for (const [level, extra] of LEVELS) {
    const request = { ...base, ...extra }, built = build(request, { kind });
    if (!built.ok) throw new Error(`${id} ${level}: ${built.message}`);
    // Only the exported text goes on from here. The builder's own record is removed first.
    const exported = loadSnapshot(JSON.stringify(serializeSnapshot({ ...built.snapshot, provenance: null })));
    const [reader, readMs] = timed(() => { const r = new SeamReader(exported); r.measure(); return r; });
    const [report, inspectMs] = timed(() => inspect(exported));
    const m = reader.measure(), L = m.length, seen = report.coverage;

    // Cell size across the band, read from the triangles.
    const spacing = Math.max(...['A', 'B'].flatMap((side) => reader.cut(0, reader.strips[0])[side].filter((g) => g.contact).map((g) => g.t1 - g.t0)));
    const cell = Math.max(...['A', 'B'].map((side) => Math.max(...reader.sides[side].map((t) => t.hi - t.lo))));
    const crown = Math.abs(base.crown ?? 0);
    const gapBound = 2 * (spacing ** 2 / 8) * analytic.CROWN_CURVATURE + (cell ** 2 / 8) * (2 * crown) / analytic.D ** 2 + 1e-12;

    const stations = exported.seal.stations.map((st) => Math.min(L, Math.max(0, reader.frame.sOf(st.p))));
    const offsets = stations.slice(1).flatMap((s, i) => [0.37, 0.5, 0.83].map((f) => stations[i] + f * (s - stations[i])));
    const cuts = {};
    for (const [kindOfCut, list] of [['stations', stations], ['offset', offsets]]) {
      const out = { cuts: list.length, widthMean: 0, widthMax: 0, gapMax: 0, widthOutside: 0, gapOutside: 0, widthSmallest: Infinity, gapSmallest: Infinity };
      for (const s of list) {
        const section = reader.cut(s), width = Math.max(0, reader.contactOf(section).width), gap = reader.gapOf(section).gap, want = analytic.sectionAt(base, s);
        // A flattened zone can only end at a mesh column, so each side loses less than one column per edge.
        const around = [-1, -0.5, 0, 0.5, 1].map((k) => analytic.sectionAt(base, Math.min(2 * analytic.D, Math.max(0, s + k * cell))).width);
        const spread = Math.max(...around) - Math.min(...around), error = want.width - width;
        if (error < -spread - 1e-9 || error > 2 * spacing + spread + 1e-9) out.widthOutside++;
        // Where the front passes from touching to open inside one cell, the mesh cuts the corner of max(0, gap): at most a quarter of its change.
        const signed = [-1, 0, 1].map((k) => { const q = analytic.sectionAt(base, Math.min(2 * analytic.D, Math.max(0, s + k * cell))); return q.gap > 0 ? q.gap : -2 * analytic.crownDepth(Math.max(0, q.zone - q.shift / 2)); });
        const kink = Math.min(...signed) < 0 && Math.max(...signed) > 0 ? (Math.max(...signed) - Math.min(...signed)) / 4 : 0;
        if (Math.abs(gap - want.gap) > gapBound + kink) out.gapOutside++;
        out.widthMean += Math.abs(error) / list.length; out.widthMax = Math.max(out.widthMax, Math.abs(error)); out.gapMax = Math.max(out.gapMax, Math.abs(gap - want.gap));
        out.widthSmallest = Math.min(out.widthSmallest, width); out.gapSmallest = Math.min(out.gapSmallest, gap);
      }
      cuts[kindOfCut] = out;
      check(level, `contact width, ${kindOfCut}: cuts outside the closed-form bound`, 0, out.widthOutside, 0);
      check(level, `front gap, ${kindOfCut}: cuts outside the closed-form bound`, 0, out.gapOutside, 0);
    }
    const area = reader.contactArea(), ideal = analytic.contactArea(base);
    // Area once more from the offset cuts alone (three-cut average per cell).
    const areaFromCuts = offsets.reduce((sum, s, i) => sum + Math.max(0, reader.contactOf(reader.cut(s)).width) * (stations[Math.floor(i / 3) + 1] - stations[Math.floor(i / 3)]) / 3, 0);

    // (a) against the inspector, which never sees these sections.
    check(level, 'seam length', L, seen.length, 1e-5 * L, 1e-12);          // the inspector measures the station chords
    check(level, 'contact area', area, seen.totalArea, 1e-9 * Math.max(area, 1e-3));
    check(level, 'covered fraction', m.fraction, seen.fraction, 1e-6);
    const patch = report.map.contacts.reduce((sum, c) => sum + Math.abs(c.poly.reduce((a, u, i) => { const v = c.poly[(i + 1) % c.poly.length]; return a + u[0] * v[1] - v[0] * u[1]; }, 0)) / 2, 0);
    check(level, 'contact patches drawn on the seam map, summed area', area, patch, 1e-3 * area + 1e-12); // the unwrapped map stretches a bent seam by up to t / R
    const quarter = m.strips.filter((q) => q.s1 > L / 4 + 1e-9 && q.s0 < (3 * L) / 4 - 1e-9).flatMap((q) => q.cuts.map((c) => Math.max(0, c.width)));
    const least = Math.min(...quarter), slope = Math.max(0, ...m.strips.flatMap((q) => [0, 1].map((k) => Math.abs(q.cuts[k].width - q.cuts[k + 1].width) / (q.cuts[k + 1].s - q.cuts[k].s))).filter(Number.isFinite));
    // The inspector samples 257 stations between the rows and takes edges as straight in its unwrapped map; a chord sags by cell^2 / 8R.
    const sag = 1e-9 + (reader.frame.bent ? 1.01 * least * (cell / reader.frame.R) ** 2 / 8 : 0);
    check(level, 'smallest contact width, middle half', least, seen.middleHalf.minWidth, sag, sag + (slope * L) / 2 / 257);
    // The inspector probes the clearance once inside every seal triangle, so its smallest value lies between the true
    // minimum and the front gap one column and one cell away from it.
    const clearance = Math.min(...report.map.cells.filter((c) => c.clearance !== null).map((c) => c.clearance));
    if (m.gap > 0) {
      const lean = cell * 2 * (Math.abs(base.taper ?? 0) + 2 * crown) / analytic.D, half = analytic.sectionAt(base, analytic.D).shift / 2;
      check(level, 'smallest probed clearance', m.gap, clearance, 1e-12, 2 * (analytic.crownDepth(half + spacing) - analytic.crownDepth(half)) + lean);
      const tiny = report.events.filter((e) => e.code === 'sub-tolerance-gap' && e.materials.includes(1) && e.materials.includes(11));
      if (m.gap < report.tolerance) check(level, 'smallest reported hairline gap', m.gap, Math.min(...tiny.map((e) => e.gap)), 1e-12);
    }
    // (b) against the closed form.
    check(level, 'contact area against closed form', ideal, area, 2 * spacing * L + 1e-9, 1e-3 * ideal + 1e-9);
    const truth = analytic.sectionAt(base, 0), judged = reader.judge(exported.allowedPairs);
    check(level, 'inspector verdict agrees with the sections', 1, report.verdict === judged.verdict || judged.also.includes(report.verdict) ? 1 : 0, 0);
    levels.push({ level, request, triangles: exported.arrays.materialIds.data.length, bandCell: round(spacing), seamCell: round(cell), readMs, inspectMs, length: round(L), area: round(area), areaFromOffsetCuts: round(areaFromCuts), areaClosedForm: round(ideal), areaError: round(ideal - area),
      inspectorArea: round(seen.totalArea), coveredFraction: round(m.fraction), inspectorFraction: round(seen.fraction), smallestGap: round(m.gap), inspectorClearance: round(clearance), gapStart: round(truth.gap), cuts, verdict: report.verdict, sectionVerdict: judged.verdict });
  }
  const wrong = checks.filter((c) => !c.ok);
  return [{ group: kind, fixture: `generator ${kind}`, parameters: base, expected: `${checks.length} checks`, observed: `${checks.length - wrong.length} hold`, outcome: wrong.length ? 'mismatch' : 'match', mismatches: wrong, levels, checks: checks.length, ms: levels.reduce((t, l) => t + l.inspectMs, 0) }];
}

// ------------------------------------------------------------------------------------ sweeps

const FULL = { fixture: { kind: 'flat', scale: 1 }, request: { approach: 0.7 }, note: 'full declared range' };
const INNER = { fixture: { kind: 'curved20', scale: 1 }, request: { approach: 0.7, offset: 0.004, skewDeg: 0.3, taper: 0.002, crown: 0.002, segmentsA: 48, segmentsB: 36 }, note: 'feasible range, unequal tessellation' };
const SWEEPS = { flat: FULL, curved: INNER };
const COUNT = 101;

function sweepRange(name, key) {
  const { request } = SWEEPS[name];
  return name === 'flat' ? analytic.RANGES[key] : analytic.feasibleRange(request, key);
}
const sweepRequest = (name, key, i) => { const [a, b] = sweepRange(name, key); return { ...SWEEPS[name].request, [key]: i === 0 ? a : i === COUNT - 1 ? b : (a * (COUNT - 1 - i) + b * i) / (COUNT - 1) }; };

/** Paired extremes: every pair of parameters, both signs, at the declared limit and at feasible values. */
function extremes() {
  const out = [], base = { approach: 0.7 };
  for (const [i, p] of PARAMETERS.entries()) for (const q of PARAMETERS.slice(i + 1)) for (const [level, part] of [['limit', null], ['feasible', 1], ['half', 0.5]]) for (const a of [0, 1]) for (const b of [0, 1]) {
    const value = (key, end) => { if (part === null) return analytic.RANGES[key][end]; const v = analytic.feasibleRange(base, key)[end], from = base[key] ?? 0; return from + part * (v - from); };
    out.push({ id: `extreme/${out.length}`, group: `paired extremes, ${level}`, request: { ...base, [p]: value(p, a), [q]: value(q, b) }, fixture: { kind: out.length % 2 ? 'curved20' : 'flat', scale: 1 } });
  }
  return out;
}

const MIXED = 260, PLANTED = 80;
function mixed() {
  const random = randomSource(SEED), out = [], pick = (list) => list[Math.floor(random() * list.length)];
  const between = (a, b) => a + (b - a) * random();
  for (let i = 0; i < MIXED + PLANTED; i++) {
    const planted = i >= MIXED, wide = !planted && random() < 0.2, k = wide ? 1 : between(0.02, 0.2);
    const request = {
      approach: wide ? between(0, 1) : between(planted ? 0.62 : 0.35, 0.95), skewDeg: k * between(-8, 8), taper: k * between(-0.04, 0.04), crown: k * between(-0.04, 0.04), offset: k * between(-0.1, 0.1),
      segmentsA: pick([24, 32, 40, 48]), segmentsB: pick([24, 32, 40, 48]), bandSegments: pick([6, 8, 10, 12]),
    };
    for (const key of PARAMETERS.slice(1)) if (random() < 0.25) request[key] = 0;
    out.push({ id: planted ? `planted/${i - MIXED}` : `mixed/${i}`, group: planted ? 'planted defects' : 'seeded mixed', request, fixture: { kind: pick(['flat', 'curved20']), scale: pick([1, 1, 1, 100, 0.01]) }, ...(planted ? { plant: pick(['dent', 'groove', 'hairline-groove']), at: between(0.15, 0.85), size: between(1e-4, 6e-3) } : {}) });
  }
  return out;
}

/** Damage side A of a finished mesh: press one band vertex into side B, or lift one whole vertex row off it. */
function plant(snapshot, { plant: kind, at, size }) {
  const reader = new SeamReader(snapshot), D = snapshot.referenceHalfWidth, scale = D / analytic.D;
  const target = at * reader.length, band = new Set(snapshot.seal.contactA), surface = new Set(snapshot.seal.surfaceA);
  const P = snapshot.arrays.positions.data, point = (v) => [P[3 * v], P[3 * v + 1], P[3 * v + 2]];
  const use = new Map(); // vertices of side A only, with their materials
  snapshot.arrays.materialIds.data.forEach((m, i) => { if (surface.has(m)) for (let k = 0; k < 3; k++) { const v = snapshot.arrays.indices.data[3 * i + k]; if (!use.has(v)) use.set(v, new Set()); use.get(v).add(m); } });
  let row = null;
  for (const v of use.keys()) { const s = reader.frame.sOf(point(v)); if (row === null || Math.abs(s - target) < Math.abs(row - target)) row = s; }
  const inRow = [...use.keys()].filter((v) => Math.abs(reader.frame.sOf(point(v)) - row) < 1e-9 * D);
  if (kind === 'dent') {
    const c = reader.contactOf(reader.cut(row)), plane = reader.frame.plane(row), middle = c.width > 0 ? (c.lo + c.hi) / 2 : 0;
    const own = inRow.filter((v) => [...use.get(v)].every((m) => band.has(m))).sort((a, b) => Math.abs(plane.t(point(a)) - middle) - Math.abs(plane.t(point(b)) - middle))[0];
    return displace(snapshot, (p, m, v) => (v === own ? -p[1] - size * scale : 0));
  }
  const lift = kind === 'groove' ? size * scale : 1e-7 * scale, chosen = new Set(inRow.filter((v) => P[3 * v + 1] === 0));
  return displace(snapshot, (p, m, v) => (chosen.has(v) ? lift : 0));
}

function inspectRequest({ id, group, request, fixture, plant: kind, ...rest }) {
  const row = { id, group, fixture: `generator ${fixture.kind}`, parameters: { ...request, ...(fixture.scale !== 1 ? { scale: fixture.scale } : {}), ...(kind ? { plant: kind, ...rest } : {}) } };
  const b = build(request, fixture), theory = analytic.feasible(request), marginal = theory.margin < 3e-5;
  if (!b.ok) {
    const agrees = b.status === 'infeasible' ? !theory.ok || marginal : false;
    return { ...row, status: b.status, code: b.code, expected: theory.ok ? 'feasible' : 'infeasible', observed: b.status, outcome: b.status === 'numerical-failure' ? 'numerical failure' : agrees ? 'infeasible' : 'mismatch', ...(agrees ? {} : { mismatches: [{ field: 'status', expected: theory.ok ? 'feasible' : theory.reason, observed: b.message }] }) };
  }
  let { snapshot } = b;
  const built = hash(snapshot);
  if (!theory.ok && !marginal) return { ...row, status: b.status, hash: built, expected: 'infeasible', observed: 'built', outcome: 'mismatch', mismatches: [{ field: 'status', expected: theory.reason, observed: 'ok' }] };
  if (kind) {
    try { snapshot = plant(snapshot, { plant: kind, ...rest }); } catch (error) {
      if (!/moved no vertex/.test(error.message)) throw error;
      return { ...row, status: 'ok', hash: built, expected: null, observed: null, outcome: 'skipped', note: 'no contact at that station, nothing to damage' };
    }
  }
  const reader = new SeamReader(snapshot), truth = reader.judge(snapshot.allowedPairs), m = reader.measure();
  const [report, ms] = timed(() => inspect(snapshot));
  const base = { ...row, status: 'ok', hash: built, observed: report.verdict, ms, sectionGap: round(m.gap), sectionCoverage: round(m.fraction), reason: truth.reason, numericalFailures: report.numerical.failures.length };
  if (truth.verdict === null) return { ...base, expected: null, outcome: 'skipped', note: `no independent verdict: ${truth.reason}`, ...detail(report, snapshot) };
  let outcome = classify(report.verdict, truth.verdict, truth.also);
  const mismatches = [];
  if (outcome === 'match' && report.verdict !== 'fault' && Math.abs(report.coverage.fraction - m.fraction) > 1e-5) { outcome = 'detail mismatch'; mismatches.push({ field: 'coverage.fraction', expected: m.fraction, observed: report.coverage.fraction }); }
  return { ...base, expected: truth.verdict, ...(truth.also.length ? { also: truth.also } : {}), ...(truth.at?.s !== undefined ? { at: round(truth.at.s) } : {}), outcome, ...(mismatches.length ? { mismatches } : {}), ...(outcome === 'match' ? {} : detail(report, snapshot)) };
}

/** One edit session, 101 values up and the same 101 values down. */
function sweepPass(name, key) {
  const { request, fixture } = SWEEPS[name], session = new EditSession({ request, fixture }), up = [], down = [];
  const step = (list, i) => { const a = session.apply({ [key]: sweepRequest(name, key, i)[key] }); list[i] = { status: a.status, code: a.code, hash: a.ok ? hash(session.current.snapshot) : null }; };
  for (let i = 0; i < COUNT; i++) step(up, i);
  for (let i = COUNT - 1; i >= 0; i--) step(down, i);
  const mismatches = up.flatMap((u, i) => (u.status === down[i].status && u.code === down[i].code && u.hash === down[i].hash ? [] : [{ field: `value ${i}`, expected: u, observed: down[i] }]));
  return { group: 'forward and back', fixture: `generator ${fixture.kind}`, parameters: { sweep: key, range: sweepRange(name, key).map(round), others: request }, expected: 'bitwise equal positions and equal status', observed: mismatches.length ? `${mismatches.length} differ` : 'equal', outcome: mismatches.length ? 'mismatch' : 'match', mismatches, statuses: up.map((u) => u.status), hashes: up.map((u) => u.hash) };
}

/** Bad numbers must be named as such, not as impossible geometry, and the other way round. */
const STATUS = {
  'not-a-number': [{ approach: NaN }, {}, 'numerical-failure'], infinite: [{ taper: Infinity }, {}, 'numerical-failure'], text: [{ crown: '0.01' }, {}, 'numerical-failure'],
  'above-range': [{ approach: 1.0000001 }, {}, 'infeasible'], 'below-range': [{ offset: -0.11 }, {}, 'infeasible'], 'off-step': [{ segmentsA: 50 }, {}, 'infeasible'],
  'over-compression': [{ approach: 1, taper: 0.04 }, {}, 'infeasible'], 'bands-miss': [{ offset: 0.09 }, {}, 'infeasible'], 'unknown-fixture': [{}, { kind: 'conical' }, 'infeasible'],
};
function statusCase(id) {
  const [request, fixture, want] = STATUS[id], b = build(request, fixture), wrong = b.status !== want || b.ok || b.snapshot !== null;
  return { group: 'request status', fixture: 'generator', parameters: { ...request, ...fixture, approach: request.approach === undefined ? undefined : String(request.approach) }, expected: want, observed: b.status, code: b.code, outcome: wrong ? 'mismatch' : 'match', mismatches: wrong ? [{ field: 'status', expected: want, observed: b.status }] : [], known: true };
}

// ------------------------------------------------------------------------------------ continuous

const coarse = { segmentsA: 16, segmentsB: 16 };
/** contactFrom: closed-form instant of first contact in t, null = no contact at any time, 0 = contact throughout. */
const CONTINUOUS = {
  'flat-close': [{ approach: 0.3 }, { approach: 0.7 }, 'flat', {}, 0.5],
  'flat-close-full': [{ approach: 0 }, { approach: 1 }, 'flat', {}, 0.5],
  'curved-close': [{ approach: 0.3 }, { approach: 0.7 }, 'curved20', {}, 0.5],
  'curved-close-unequal': [{ approach: 0.35, segmentsB: 36 }, { approach: 0.75, segmentsB: 36 }, 'curved20', {}, 0.375],
  'flat-reopen': [{ approach: 0.8 }, { approach: 0.4 }, 'flat', {}, 0],
  'taper-close': [{ approach: 0.1, taper: 0.01, ...coarse }, { approach: 0.9, taper: 0.01, ...coarse }, 'flat', { maxBreakpoints: 1000 }, 0.1875],
  'taper-close-bounded': [{ approach: 0.1, taper: 0.01 }, { approach: 0.9, taper: 0.01 }, 'flat', {}, 0.1875],
  'offset-open': [{ approach: 0.4, offset: 0 }, { approach: 0.4, offset: 0.03 }, 'flat', {}, null],
  'offset-closed': [{ approach: 0.7, offset: 0 }, { approach: 0.7, offset: 0.01 }, 'curved20', {}, 0],
  'skew-open': [{ approach: 0.4, skewDeg: 0 }, { approach: 0.4, skewDeg: 2 }, 'flat', {}, null],
  'skew-closed': [{ approach: 0.7, skewDeg: 0 }, { approach: 0.7, skewDeg: 1 }, 'flat', {}, 0],
};
const SAMPLES = 21;

function continuousCase(id) {
  const [r0, r1, kind, options, contactFrom] = CONTINUOUS[id], k = motionKeyframes(r0, r1, { kind }, options);
  if (!k.ok) throw new Error(`${id}: ${k.message}`);
  const [report, ms] = timed(() => inspectTrajectory(k.keyframes, defaultPolicy(k.keyframes[0].snapshot), k.motion));
  const at = (t) => { const r = { ...r0 }; for (const p of PARAMETERS) if (r0[p] !== r1[p]) r[p] = (r0[p] ?? 0) + ((r1[p] ?? 0) - (r0[p] ?? 0)) * t; return r; };
  const mismatches = [], miss = (field, expected, observed) => mismatches.push({ field, expected, observed });

  // Is the stated motion bound true? Build the pose between keyframes and compare with the straight line.
  let largest = 0;
  for (let i = 1; i < k.keyframes.length; i += Math.max(1, Math.floor(k.keyframes.length / 24))) {
    const a = k.keyframes[i - 1], b = k.keyframes[i], w = 0.41, mid = build(at(a.t + w * (b.t - a.t)), { kind }).snapshot.arrays.positions.data, p = a.snapshot.arrays.positions.data, q = b.snapshot.arrays.positions.data;
    for (let v = 0; v < mid.length; v += 3) largest = Math.max(largest, Math.hypot(...[0, 1, 2].map((c) => mid[v + c] - (p[v + c] + w * (q[v + c] - p[v + c])))));
  }
  const allowance = k.motion.deviation ?? k.roundoff;
  if (largest > allowance) miss('motion bound', allowance, largest);

  // Sampled poses are observations at instants. They may contradict a certificate, they cannot create one.
  const samples = [];
  for (let i = 0; i < SAMPLES; i++) {
    const t = i / (SAMPLES - 1), s = build(at(t), { kind }).snapshot, r = inspect(s), segment = report.segments.find((x) => t >= x.t0 && t <= x.t1);
    const touching = r.counts.allowedContact > 0, faulty = r.verdict === 'fault';
    samples.push({ t, verdict: r.verdict, touching, segment: segment?.state ?? null });
    if (!segment) miss(`sample t = ${t}`, 'a covering segment', null);
    else if (segment.state === 'clear' && (touching || faulty) && t > segment.t0 && t < segment.t1) miss(`sample t = ${t}`, 'clear', r.verdict);
    else if (segment.state === 'allowed-contact' && faulty) miss(`sample t = ${t}`, 'no fault', r.verdict);
    else if ((segment.state === 'crossing' || segment.state === 'invalid-coincidence') && !faulty) miss(`sample t = ${t}`, segment.state, r.verdict);
  }
  // Closed form: no certified clear stretch may reach past first contact, no certified contact may start before it.
  const first = contactFrom ?? Infinity;
  for (const s of report.segments) {
    if (s.state === 'clear' && contactFrom !== 0 && s.t1 > first + 1e-6) miss('certified clear after first contact', first, s.t1);
    if (s.state === 'clear' && contactFrom === 0 && s.t0 < 1e-9 && id !== 'flat-reopen') miss('certified clear while in contact', 0, s.t1);
    if (s.state === 'allowed-contact' && s.t0 < first - 1e-5 && contactFrom !== 0) miss('certified contact before first contact', first, s.t0);
    if (s.state === 'crossing' || s.state === 'invalid-coincidence') miss('segment state', 'no fault on this path', s.state);
  }
  const length = (ok) => report.segments.filter((s) => ok(s.state)).reduce((sum, s) => sum + s.t1 - s.t0, 0);
  const certified = length((s) => s !== 'unresolved'), unresolved = length((s) => s === 'unresolved');
  const expected = contactFrom === null ? 'clear' : 'allowed-contact';
  const outcome = mismatches.length ? 'mismatch' : unresolved > 0 ? 'unresolved' : report.verdict === expected ? 'match' : report.verdict === 'fault' ? 'false alarm' : 'false pass';
  return [{ group: k.motion.type, fixture: `generator ${kind}`, parameters: { from: r0, to: r1, ...options }, motion: k.motion, largestDeviationSeen: round(largest), keyframes: k.keyframes.length, expected, observed: report.verdict, outcome, mismatches, ms, certified: round(certified), unresolved: round(unresolved), firstContactClosedForm: contactFrom,
    segments: report.segments.map(({ t0, t1, state, code }) => ({ t0, t1, state, code })), sampled: { poses: SAMPLES, disagree: mismatches.filter((m) => m.field.startsWith('sample')).length, touchingFrom: samples.find((s) => s.touching)?.t ?? null }, ...(outcome === 'match' ? {} : { witnesses: witnesses(report) }) }];
}

// ------------------------------------------------------------------------------------ tasks

const chunk = (list, size) => Array.from({ length: Math.ceil(list.length / size) }, (_, i) => list.slice(i * size, (i + 1) * size));

/** Every task: { section, kind, cases: [ids], arg, weight }. Heavier tasks run first. */
export function plan() {
  const tasks = [];
  for (const f of fixtures) tasks.push({ section: 'library', kind: 'library', arg: f.id, cases: [f.id], weight: f.interval ? 20 : 1 });
  for (const f of fixtures.filter((x) => !x.interval)) { const names = ['as-built', ...Object.keys(VARIANTS)]; tasks.push({ section: 'variants', kind: 'variants', arg: f.id, names, cases: names.map((n) => `${f.id}/${n}`), weight: 5 }); }
  for (const id of Object.keys(POSES)) { const names = ['as-built', ...Object.keys(VARIANTS), ...(POSES[id][3] ? [] : Object.keys(REBUILDS))]; tasks.push({ section: 'variants', kind: 'variants', arg: id, names, cases: names.map((n) => `${id}/${n}`), weight: 20 }); }
  for (const id of Object.keys(MEASURE)) tasks.push({ section: 'measure', kind: 'measure', arg: id, cases: [id], weight: 25 });
  for (const name of Object.keys(SWEEPS)) for (const key of PARAMETERS) {
    tasks.push({ section: 'sweeps', kind: 'pass', arg: [name, key], cases: [`${name}/${key}/pass`], weight: 15 });
    for (const part of chunk(Array.from({ length: COUNT }, (_, i) => i), 13)) tasks.push({ section: 'sweeps', kind: 'sweep', arg: [name, key], index: part, cases: part.map((i) => `${name}/${key}/${i}`), weight: 15 });
  }
  for (const list of [extremes(), mixed()]) for (const part of chunk(list, 12)) tasks.push({ section: 'sweeps', kind: 'request', items: part, cases: part.map((x) => x.id), weight: 12 });
  tasks.push({ section: 'sweeps', kind: 'status', cases: Object.keys(STATUS).map((id) => `status/${id}`), weight: 1 });
  for (const id of Object.keys(CONTINUOUS)) tasks.push({ section: 'continuous', kind: 'continuous', arg: id, cases: [id], weight: 60 });
  return tasks;
}

const matches = (id, wanted) => !wanted || id === wanted || id.startsWith(`${wanted}/`);

export function select(tasks, only, wanted) {
  return tasks.filter((t) => (!only || t.section === only) && t.cases.some((id) => matches(id, wanted))).map((t) => ({ ...t, wanted }));
}

/** Run one task. A thrown error becomes a `program error` row for the case it happened in. */
export function run(task) {
  const rows = [], { section, wanted } = task;
  const one = (id, f) => {
    if (!matches(id, wanted)) return;
    try { for (const row of [f()].flat()) rows.push({ section, id, ...row }); } catch (error) {
      rows.push({ section, id, group: task.kind, fixture: id, parameters: task.arg ?? null, expected: 'a result', observed: `${error.name}: ${error.message}`, outcome: 'program error', stack: error.stack?.split('\n').slice(0, 5) });
    }
  };
  if (task.kind === 'library') one(task.arg, () => libraryCase(task.arg));
  else if (task.kind === 'variants') for (const n of task.names) one(`${task.arg}/${n}`, () => variantCases(task.arg, [n]));
  else if (task.kind === 'measure') one(task.arg, () => measureCase(task.arg));
  else if (task.kind === 'pass') one(task.cases[0], () => sweepPass(...task.arg));
  else if (task.kind === 'sweep') { const [name, key] = task.arg; for (const i of task.index) one(`${name}/${key}/${i}`, () => inspectRequest({ id: `${name}/${key}/${i}`, group: `${key} sweep, ${SWEEPS[name].fixture.kind}`, request: sweepRequest(name, key, i), fixture: SWEEPS[name].fixture })); }
  else if (task.kind === 'request') for (const x of task.items) one(x.id, () => inspectRequest(x));
  else if (task.kind === 'status') for (const id of Object.keys(STATUS)) one(`status/${id}`, () => statusCase(id));
  else if (task.kind === 'continuous') one(task.arg, () => continuousCase(task.arg));
  for (const row of rows) row.reproduce = reproduce(section, row.id);
  return rows;
}

export const SETTINGS = { seed: SEED, sweepValues: COUNT, mixedRequests: MIXED, plantedDefects: PLANTED, sweeps: Object.fromEntries(Object.entries(SWEEPS).map(([k, v]) => [k, { ...v, ranges: Object.fromEntries(PARAMETERS.map((p) => [p, sweepRange(k, p).map(round)])) }])), samplesPerMotion: SAMPLES };
