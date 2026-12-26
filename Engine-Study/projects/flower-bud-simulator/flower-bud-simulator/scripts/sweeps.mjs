/**
 * Parameter sweeps over the core. Writes results/sweeps.json.
 *   node scripts/sweeps.mjs                 whole suite (three workers)
 *   node scripts/sweeps.mjs --case <id>     run one case again and print it
 *   node scripts/sweeps.mjs --budget 480    stop starting new cases after so many seconds; the rest count as skipped
 */
import { Worker, isMainThread, parentPort } from 'node:worker_threads';
import { writeFileSync, mkdirSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { cpus } from 'node:os';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import * as core from '../src/core/index.js';

const round = (v, d = 5) => (typeof v === 'number' && Number.isFinite(v) ? Math.round(v * 10 ** d) / 10 ** d : v);
const lerp = (a, b, t) => a + (b - a) * t;
const S = core.schema.petalOverride;
const PETAL_KEYS = ['lengthScale', 'widthScale', 'thickness', 'sideBias', 'cup', 'edgeRoll', 'tipCurl', 'azimuthShift'];
const RANGE = Object.fromEntries(PETAL_KEYS.map((k) => [k, k === 'azimuthShift' ? [-30, 30] : [S[k].min, S[k].max]]));
const SEED = 20240611;
function random(seed) { let a = seed >>> 0; return () => { a = (a + 0x6d2b79f5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }

/** Every case is a list of poses that run in order inside one worker. */
export function suite() {
  const list = [];
  const sweep = (id, scalar, lo, hi, n, back, make) => {
    const poses = [];
    for (let i = 0; i < n; i++) poses.push({ i, dir: 'forward', value: round(lerp(lo, hi, i / (n - 1)), 10) });
    if (back) for (let i = n - 1; i >= 0; i--) poses.push({ i, dir: 'back', value: round(lerp(lo, hi, i / (n - 1)), 10) });
    // long sweeps are cut into blocks so that workers share them; each index is solved forward and back in the same block
    const step = back ? 17 : n;
    for (let b = 0; b < n; b += step) list.push({ id: `${id}${back ? `#${b / step}` : ''}`, group: back ? 'scalar-101' : 'scalar-other-petals', scalar, poses: poses.filter((p) => p.i >= b && p.i < b + step).map((p) => ({ ...p, change: make(p.value) })) });
  };
  sweep('opening', 'opening', 0, 1, 101, true, (v) => ({ opening: v }));
  for (const k of PETAL_KEYS) sweep(`R1P2.${k}@0`, k, RANGE[k][0], RANGE[k][1], 101, true, (v) => ({ opening: 0, petals: { R1P2: { [k]: v } } }));
  sweep('R1P2.hold@0', 'hold', 0, 1, 101, true, (v) => ({ opening: 0, petals: { R1P2: { tipCurl: -40, hold: v } } }));
  sweep('clearance@0', 'clearance', 0, 0.3, 101, true, (v) => ({ opening: 0, clearance: v }));
  sweep('apexLean@0', 'apexLean.amount', 0, 6, 101, true, (v) => ({ opening: 0, apexLean: { amount: v } }));
  for (const id of ['R0P1', 'R2P3']) for (const o of [0, 0.35, 1]) for (const k of PETAL_KEYS) sweep(`${id}.${k}@${o}`, k, RANGE[k][0], RANGE[k][1], 11, false, (v) => ({ opening: o, petals: { [id]: { [k]: v } } }));
  for (let a = 0; a < PETAL_KEYS.length; a++) for (let b = a + 1; b < PETAL_KEYS.length; b++) for (const x of [0, 1]) for (const y of [0, 1]) {
    const [k, l] = [PETAL_KEYS[a], PETAL_KEYS[b]];
    list.push({ id: `pair.${k}=${RANGE[k][x]}.${l}=${RANGE[l][y]}`, group: 'paired-extremes', scalar: `${k}+${l}`, poses: [0, 0.35, 1].map((o) => ({ value: o, change: { opening: o, petals: { R1P2: { [k]: RANGE[k][x], [l]: RANGE[l][y] } } } })) });
  }
  const ids = core.defaultRequest().rings.flatMap((g) => Array.from({ length: g.count }, (_, i) => `${g.id}P${i}`));
  for (let c = 0; c < 120; c++) {
    const rnd = random(SEED + c); const petals = {};
    const strength = c % 2 ? 1 : 0.5;                // every other request stays in the middle half of the ranges
    for (let k = 0; k < 1 + Math.floor(rnd() * 5); k++) { const o = petals[ids[Math.floor(rnd() * ids.length)]] = {}; for (const key of PETAL_KEYS) if (rnd() < 0.4) { const [lo, hi] = RANGE[key]; const mid = key === 'thickness' ? 0.5 : 0.5 * (lo + hi); o[key] = round(mid + strength * (lerp(lo, hi, rnd()) - mid), 3); } }
    list.push({ id: `mixed.${c}`, group: strength === 1 ? 'mixed-full-range' : 'mixed-half-range', scalar: 'mixed', seed: SEED + c, poses: [0, 0.3, 1].map((o) => ({ value: o, change: { opening: o, petals } })) });
  }
  for (const [n, petals] of [['default', {}], ['long-curled', { R2P3: { lengthScale: 1.2, tipCurl: 40 } }], ['wide-rolled', { R0P1: { widthScale: 1.2, edgeRoll: 25 } }], ['thick-cupped', { R1P2: { thickness: 0.8, cup: 20 } }]])
    for (const o of [0, 0.05, 0.3, 0.6, 1]) list.push({ id: `refine.${n}@${o}`, group: 'refinement', scalar: 'resolution', refine: true, poses: [{ value: o, change: { opening: o, petals } }] });
  return list;
}

const prepared = core.prepare(core.defaultRequest());
let fine = null;
const digest = (r) => createHash('sha256').update(Buffer.from(r.mesh.positions.buffer)).digest('hex');
const key = (s) => ({ ok: 'ok', infeasible: 'infeasible', 'numerical-failure': 'numerical', unverified: 'unverified' }[s] || 'invalid');

export function runCase(c) {
  const out = { id: c.id, group: c.group, scalar: c.scalar, counts: { ok: 0, infeasible: 0, numerical: 0, unverified: 0, invalid: 0 }, poses: c.poses.length, failures: [], okWithCrossing: 0, returnMismatch: 0, maxDrift: 0, minThickness: 1, maxPush: 0, rechecked: 0 };
  const seen = new Map();
  c.poses.forEach((p, k) => {
    const r = core.solve(prepared, p.change);
    out.counts[key(r.status)]++;
    if (r.status !== 'ok') { const m = r.messages.find((x) => x.level === 'error') || {}; out.failures.push({ value: p.value, dir: p.dir, status: r.status, code: m.code, text: m.text, ids: m.ids, at: m.at, expected: m.expected, observed: m.observed, change: p.change }); }
    if (!r.mesh) return;
    out.maxPush = Math.max(out.maxPush, r.achieved.maxNeighbourPush);
    if (r.status === 'ok') for (const q of r.petals) { const a = r.achieved.petals[q.id]; const b = r.requested.petals[q.id]; out.maxDrift = Math.max(out.maxDrift, (100 * Math.abs(a.spineLength - b.spineLength)) / b.spineLength); }
    if (r.status === 'ok' && (k % 6 === 0)) for (const q of core.measure(r, { gaps: false }).petals) out.minThickness = Math.min(out.minThickness, q.achieved.thicknessMin / q.requested.thickness);
    if (p.dir) { const h = digest(r); if (p.dir === 'forward') seen.set(p.value, h); else if (seen.get(p.value) !== h) out.returnMismatch++; }
    if (r.status === 'ok' && (k % 6 === 0 || c.refine)) { out.rechecked++; if (core.checkCrossings(r, { limit: 1 }).count) out.okWithCrossing++; }
    if (c.refine) {
      fine = fine || core.refine(prepared);
      const f = core.solve(fine, p.change);
      const map = fine.refinement.coarseToFine; let dev = 0;
      const A = r.mesh.positions; const B = f.mesh.positions;
      for (let v = 0; v < map.length; v++) if (map[v] >= 0) dev = Math.max(dev, Math.hypot(A[v * 3] - B[map[v] * 3], A[v * 3 + 1] - B[map[v] * 3 + 1], A[v * 3 + 2] - B[map[v] * 3 + 2]));
      const ma = core.measure(r, { gaps: false }).petals; const mb = core.measure(f, { gaps: false }).petals;
      const rel = (g) => Math.max(...ma.map((q, i) => (100 * Math.abs(g(q) - g(mb[i]))) / g(mb[i])));
      out.refinement = { baseline: r.status, doubled: f.status, sameVerdict: r.status === f.status, doubledMessage: f.status === 'ok' ? null : f.messages[0].text, trianglesBaseline: r.mesh.indices.length / 3, trianglesDoubled: f.mesh.indices.length / 3,
        maxVertexDeviation: round(dev), spineLengthDiffPercent: round(rel((q) => q.achieved.spineLength)), widthDiffPercent: round(rel((q) => q.achieved.width)), areaDiffPercent: round(rel((q) => q.achieved.midArea)) };
    }
  });
  return out;
}

/** Default flower at 401 openings: how far does any vertex move from one pose to the next, and does it jump? */
function continuityScan() {
  const n = 401; let a = null; let b = null; let step = 0; let jump = { size: 0 };
  for (let i = 0; i < n; i++) {
    const opening = i / (n - 1); const P = core.solve(prepared, { opening }, { validate: false }).mesh.positions;
    if (b) for (let v = 0; v < P.length; v += 3) {
      step = Math.max(step, Math.hypot(P[v] - b[v], P[v + 1] - b[v + 1], P[v + 2] - b[v + 2]));
      if (a) { const d = Math.hypot(P[v] - 2 * b[v] + a[v], P[v + 1] - 2 * b[v + 1] + a[v + 1], P[v + 2] - 2 * b[v + 2] + a[v + 2]); if (d > jump.size) jump = { size: d, opening }; }
    }
    a = b; b = P;
  }
  return { poses: n, largestStepMm: round(step), largestChangeOfStepMm: round(jump.size), atOpening: jump.opening };
}

if (!isMainThread) {
  parentPort.on('message', (c) => { if (!c) process.exit(0); try { parentPort.postMessage(runCase(c)); } catch (e) { parentPort.postMessage({ id: c.id, group: c.group, scalar: c.scalar, crashed: String(e.stack || e), poses: c.poses.length }); } });
} else if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const arg = (n) => { const i = process.argv.indexOf(n); return i > 0 ? process.argv[i + 1] : null; };
  const cases = suite();
  if (arg('--case')) {
    const c = cases.find((x) => x.id === arg('--case'));
    if (!c) { console.error(`no case ${arg('--case')}`); process.exit(2); }
    console.log(JSON.stringify(runCase(c), null, 2));
  } else {
    const t0 = performance.now(); const budget = Number(arg('--budget') || 480) * 1000;
    const results = []; let next = 0;
    const workers = Math.min(3, Math.max(1, cpus().length - 1));
    await Promise.all(Array.from({ length: workers }, () => new Promise((resolve, reject) => {
      const w = new Worker(fileURLToPath(import.meta.url));
      const feed = () => { if (next < cases.length && performance.now() - t0 < budget) w.postMessage(cases[next++]); else { w.postMessage(null); resolve(); } };
      w.on('message', (r) => { results.push(r); if (results.length % 60 === 0) console.log(`${results.length}/${cases.length} cases, ${((performance.now() - t0) / 1000).toFixed(0)} s`); feed(); });
      w.on('error', reject); feed();
    })));
    const order = new Map(cases.map((c, i) => [c.id, i]));
    results.sort((a, b) => order.get(a.id) - order.get(b.id));
    const zero = () => ({ poses: 0, ok: 0, infeasible: 0, numerical: 0, unverified: 0, invalid: 0, skipped: 0, crashed: 0 });
    const groups = {}; const scalars = {}; const total = zero();
    const command = (id) => `node scripts/sweeps.mjs --case "${id}"`;
    const failures = [];
    for (const r of results) for (const t of [total, groups[r.group] ??= zero(), ...(r.group === 'scalar-101' ? [scalars[r.scalar] ??= { ...zero(), returnMismatches: 0, maxSpineDriftPercent: 0, maxNeighbourPush: 0, firstFailure: null }] : [])]) {
      t.poses += r.poses;
      if (r.crashed) { t.crashed += r.poses; continue; }
      for (const k of Object.keys(r.counts)) t[k] += r.counts[k];
      if ('firstFailure' in t) {
        t.returnMismatches += r.returnMismatch; t.maxSpineDriftPercent = round(Math.max(t.maxSpineDriftPercent, r.maxDrift)); t.maxNeighbourPush = round(Math.max(t.maxNeighbourPush, r.maxPush));
        const f = r.failures.find((x) => x.dir === 'forward');
        if (f && !t.firstFailure) t.firstFailure = { value: f.value, code: f.code, text: f.text, witnessIds: f.ids, expected: f.expected, observed: f.observed, reproduce: command(r.id) };
      }
    }
    for (const r of results) { if (r.crashed) failures.push({ id: r.id, crashed: r.crashed, reproduce: command(r.id) }); else for (const f of r.failures) if (f.dir !== 'back') failures.push({ id: r.id, group: r.group, ...f, reproduce: command(r.id) }); }
    const done = new Set(results.map((r) => r.id));
    for (const c of cases) if (!done.has(c.id)) { total.skipped += c.poses.length; (groups[c.group] ??= zero()).skipped += c.poses.length; }
    const good = results.filter((r) => !r.crashed);
    const continuity = continuityScan();
    const report = {
      generatedBy: 'node scripts/sweeps.mjs', kind: 'sampled observations; nothing is claimed about values between the samples', seed: SEED,
      seconds: round((performance.now() - t0) / 1000, 1), workers, cases: cases.length, total, groups, scalars,
      okResultsRecheckedForCrossings: good.reduce((s, r) => s + r.rechecked, 0), okResultsWithCrossing: good.reduce((s, r) => s + r.okWithCrossing, 0),
      forwardBackMismatches: good.reduce((s, r) => s + r.returnMismatch, 0), maxSpineDriftPercent: round(Math.max(...good.map((r) => r.maxDrift))),
      thinnestShareOfRequestedThickness: { value: round(Math.min(...good.map((r) => r.minThickness))), id: good.reduce((a, r) => (r.minThickness < a.minThickness ? r : a)).id, note: 'every sixth ok pose; coarse facets at sharp folds near the tip' },
      continuity,
      refinement: good.filter((r) => r.refinement).map((r) => ({ id: r.id, ...r.refinement })),
      firstFailure: failures[0] || null, failures,
    };
    mkdirSync(path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'results'), { recursive: true });
    writeFileSync(path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'results', 'sweeps.json'), JSON.stringify(report, null, 1) + '\n');
    console.log(JSON.stringify({ total, groups }, null, 1));
    console.log(`ok results rechecked ${report.okResultsRecheckedForCrossings}, with a crossing ${report.okResultsWithCrossing}; forward/back mismatches ${report.forwardBackMismatches}; max spine drift ${report.maxSpineDriftPercent} %; ${report.seconds} s`);
    if (report.okResultsWithCrossing || report.forwardBackMismatches || total.crashed) process.exitCode = 1;
  }
}
