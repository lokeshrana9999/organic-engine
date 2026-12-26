// Independent verification of the numerical core.
//   node scripts/verify.mjs                 all cases, sweeps, extremes, mixed requests, known failures
//   node scripts/verify.mjs --quick         fewer steps (about a tenth of the work)
//   node scripts/verify.mjs --case 3        one part: 1..5, sampling, examples, sweeps, extremes, mixed, known
//   node scripts/verify.mjs --repro <id>    rebuild one stored failure
// Shapes are read back from the export and measured with scripts/lib/; core helpers appear only in lines
// marked as a cross-check. Writes reports/verification.json (partial runs: verification-partial.json).
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { cpus, totalmem } from 'node:os';
import { SCALARS, SETUPS, extremeRequests, mixedRequests, replay } from './lib/campaigns.mjs';
import { pinch } from './lib/cases.mjs';
import { runAll } from './lib/pool.mjs';
import { ROOT, failureRecord } from './lib/run.mjs';
import { selftest } from './lib/selftest.mjs';

const SEED = 20240611;
const args = process.argv.slice(2);
const option = (name) => (args.includes(name) ? args[args.indexOf(name) + 1] : null);
const quick = args.includes('--quick'), only = option('--case');
const reports = `${ROOT}reports/`, knownFile = `${reports}known-failures.json`, failureFile = `${reports}failures.json`;
mkdirSync(reports, { recursive: true });
const readList = (file) => (existsSync(file) ? JSON.parse(readFileSync(file, 'utf8')).cases : []);

if (args.includes('--repro')) process.exit(reproduce(option('--repro')));
const PARTS = ['1', '2', '3', '4', '5', 'sampling', 'examples', 'sweeps', 'extremes', 'mixed', 'known'];
if (only !== null && !PARTS.includes(only)) { console.error(`--case takes one of: ${PARTS.join(', ')}`); process.exit(2); }

const wants = (part) => only === null || only === part;
const threads = Math.max(1, Math.min(8, cpus().length));
const plan = { sweepValues: quick ? 21 : 101, auditEvery: quick ? 4 : 5, mixed: quick ? 60 : 480, pinchSteps: quick ? 10 : 25 };
const started = performance.now();
const say = (text = '') => console.log(text);
const show = (v) => (typeof v === 'number' ? (Number.isInteger(v) ? String(v) : Math.abs(v) < 1e-3 || Math.abs(v) >= 1e6 ? v.toExponential(2) : v.toFixed(4).replace(/\.?0+$/, '')) : typeof v === 'string' ? v : JSON.stringify(v, (k, x) => (typeof x === 'number' ? Number(x.toPrecision(5)) : x)));

const checkers = selftest();
say(`Checkers on known-bad and known-good input: ${checkers.tests.filter((t) => t.ok).length} of ${checkers.tests.length} as expected`);
for (const t of checkers.tests.filter((t) => !t.ok)) say(`  FAIL ${t.name} (${t.detail})`);

// One job list, so the threads stay busy whatever the parts cost.
const jobs = [];
const add = (part, job, jobArgs) => jobs.push({ part, job, args: jobArgs });
for (const [part, job] of [['1', 'calibration'], ['2', 'centreAndOffset'], ['3', 'stopsAndEnclosure'], ['5', 'release'], ['sampling', 'sampling'], ['examples', 'examples']]) if (wants(part)) add(part, job);
if (wants('4')) for (const entry of pinch.sweeps) add('4', 'pinchRow', { entry, steps: plan.pinchSteps });
if (wants('sweeps')) SETUPS.forEach((_, setup) => Object.keys(SCALARS).forEach((scalar) => add('sweeps', 'sweep', { setup, scalar, steps: plan.sweepValues, auditEvery: plan.auditEvery })));
const chunked = (part, specs) => { for (let i = 0; i < specs.length; i += 12) add(part, 'batch', { specs: specs.slice(i, i + 12) }); };
if (wants('extremes')) chunked('extremes', quick ? extremeRequests().filter((_, i) => i % 7 === 0) : extremeRequests());
if (wants('mixed')) chunked('mixed', mixedRequests(plan.mixed, SEED));
const known = readList(knownFile);
if (wants('known')) for (const record of known) add('known', 'replay', { record });

const values = await runAll(jobs, threads, (done, total) => { if (process.stderr.isTTY) process.stderr.write(`\r${done}/${total} jobs`); });
if (process.stderr.isTTY) process.stderr.write('\r');
const of = (part) => jobs.flatMap((job, i) => (job.part === part ? [values[i]] : []));
const crashes = jobs.flatMap((job, i) => (values[i]?.crashed ? [{ part: job.part, job: job.job, args: job.args, error: values[i].crashed }] : []));

// ---- Review cases ----
const failures = [];
const reportsOfCases = [];
if (wants('4')) { const rows = of('4').filter((r) => !r.crashed); values[jobs.findIndex((j) => j.part === '4')] = pinch(rows); }
for (const part of ['1', '2', '3', '4', '5', 'sampling', 'examples']) {
  if (!wants(part)) continue;
  const [report] = of(part);
  if (report.crashed) continue;
  const poses = report.runs, bad = poses.filter((r) => !['ok', 'infeasible'].includes(r.outcome));
  for (const run of bad) failures.push(failureRecord(run, `case ${part}`));
  const outcomes = tally(poses.map((r) => r.outcome));
  reportsOfCases.push({ id: report.id, title: report.title, targets: report.targets, observations: report.observations, data: report.data, refusals: outcomes });
  say(`\n${/^\d$/.test(report.id) ? `Case ${report.id}: ` : ''}${report.title}`);
  for (const t of report.targets) say(`  ${t.ok ? 'pass' : t.mandatory ? 'FAIL' : 'note'}  ${t.name}: ${show(t.measured)}${t.limit === 'all checks' ? '' : `   [target ${show(t.limit)}${t.unit ? ` ${t.unit}` : ''}]`}`);
  for (const o of report.observations) say(`  ·     ${o.text}${o.data ? ` ${show(o.data)}` : ''}`);
}

// ---- Campaigns ----
const odd = [], campaigns = {};
if (wants('sweeps')) {
  const rows = of('sweeps').filter((r) => !r.crashed);
  for (const row of rows) { failures.push(...row.failures); odd.push(...row.odd); }
  const outcomes = merge(rows.map((r) => r.outcomes)), posesInSweeps = rows.reduce((s, r) => s + r.values, 0);
  const audited = rows.reduce((s, r) => s + r.audited, 0), accepted = outcomes.ok ?? 0;
  const mismatches = rows.reduce((s, r) => s + r.mismatches, 0), drift = Math.max(...rows.map((r) => r.volumeDriftPct));
  campaigns.sweeps = {
    poses: posesInSweeps, builds: 2 * posesInSweeps, outcomes, mismatches, worstVolumeDriftPct: drift, auditedPoses: audited, skipped: { fullAuditSkippedOnAcceptedPoses: `every accepted pose has its volume and outline measured; the full audit ran on every ${plan.auditEvery}th value` },
    rows: rows.map(({ failures: f, odd: o, series, ...r }) => ({ ...r, failures: f.length })),
  };
  writeFileSync(`${reports}${only || quick ? 'sweeps-partial' : 'sweeps'}.json`, JSON.stringify({ schema: 'smcs.sweeps/1', columns: ['value', 'outcome', 'volumeMm3', 'heightAtPressMm', 'left', 'right', 'front', 'back', 'largestMoveMm'], rows: rows.map((r) => ({ setup: r.setup, scalar: r.scalar, unit: r.unit, series: r.series })) }));
  say(`\nSweeps: ${rows.length} sweeps of ${plan.sweepValues} values, forward and back, ${2 * posesInSweeps} builds, ${audited} of ${accepted} accepted poses fully audited`);
  say(`  outcomes ${show(outcomes)}; forward/back differences ${mismatches}; largest volume error ${show(drift)}%`);
  for (const r of rows) {
    const ratio = r.largestJump && r.medianJumpMm > 1e-3 ? r.largestJump.mm / r.medianJumpMm : null;
    const breaks = r.halvedJump && r.halvedJump.share > 0.25;
    if (breaks) odd.push({ kind: 'shape jumps between neighbouring values and the jump does not shrink with the step', value: r.halvedJump.mm, unit: `mm at ${r.scalar} ${show(r.halvedJump.from)}→${show(r.halvedJump.to)}`, fixture: { kind: SETUPS.find((x) => x[0] === r.setup)[1], level: 0 }, request: { setup: r.setup }, source: `sweep of ${r.scalar}` });
    say(`  ${r.scalar.padEnd(12)} ${r.setup.slice(0, 44).padEnd(44)} ${r.largestJump ? `largest step ${r.largestJump.mm.toFixed(3)} mm at ${show(r.largestJump.from)}→${show(r.largestJump.to)}${ratio ? ` (${ratio.toFixed(1)}× median)` : ''}${breaks ? ' DISCONTINUOUS' : ''}` : 'no neighbours'}${r.pattern.replaceAll('.', '') ? `  ${compact(r.pattern)}` : ''}`);
  }
}
for (const part of ['extremes', 'mixed']) {
  if (!wants(part)) continue;
  const rows = of(part).filter((r) => !r.crashed).flat();
  failures.push(...rows.flatMap((r) => (r.failure ? [r.failure] : [])));
  odd.push(...rows.flatMap((r) => r.odd));
  const split = (key) => Object.fromEntries([...new Set(rows.map((r) => r[key]))].sort().map((v) => [v, tally(rows.filter((r) => r[key] === v).map((r) => r.outcome))]));
  const accepted = rows.filter((r) => r.outcome === 'ok');
  const outcomes = tally(rows.map((r) => r.outcome));
  campaigns[part] = {
    requests: rows.length, ...(part === 'mixed' && { seed: SEED }), outcomes, codes: tally(rows.filter((r) => r.code).map((r) => r.code)), boundKinds: tally(rows.filter((r) => r.boundKind).map((r) => r.boundKind)),
    skipped: 0, auditedPoses: accepted.length, worstVolumeDriftPct: Math.max(0, ...accepted.map((r) => Math.abs(r.drift))), deepestFacetMm: Math.max(0, ...accepted.map((r) => r.facets)), deepestFacetByCoreMm: Math.max(0, ...accepted.map((r) => r.coreFacets)),
    largestBulgeDifferenceToCoreMm: accepted.reduce((m, r) => (r.bulgeGap > (m?.mm ?? -1) ? { mm: r.bulgeGap, source: r.source } : m), null), byPress: split('press'), byBase: split('base'), byStops: split('stops'), byFixture: tally2(rows),
  };
  say(`\n${part === 'extremes' ? 'Paired extremes' : `Seeded mixed requests (seed ${SEED})`}: ${rows.length} requests, every accepted pose fully audited`);
  say(`  outcomes ${show(outcomes)}; codes ${show(campaigns[part].codes)}`);
  say(`  worst volume drift ${show(campaigns[part].worstVolumeDriftPct)}%; deepest facet inside the press edge ${show(campaigns[part].deepestFacetMm)} mm here, ${show(campaigns[part].deepestFacetByCoreMm)} mm by the core`);
  say(`  by press ${show(campaigns[part].byPress)}`);
  say(`  by number of stops ${show(campaigns[part].byStops)}`);
}

// ---- Failure records and the persistent list ----
const unique = [...new Map(failures.map((f) => [f.id, f])).values()];
const seen = new Map(known.map((k) => [k.id, k]));
const replays = wants('known') ? of('known').filter((r) => !r.crashed) : [];
const today = new Date().toISOString().slice(0, 10);
for (const r of replays) {
  const entry = seen.get(r.id);
  // A violation is a bad shape the core called valid. Refusing it closes the violation; the pose itself stays unsolved.
  const now = r.outcome === 'ok' ? 'fixed' : r.outcome === 'infeasible' ? 'now refused with a bound'
    : entry.kind === 'violation' && r.outcome === 'numerical-failure' ? 'no longer accepted, still a numerical failure' : 'open';
  if (entry.state !== now) (entry.history ??= []).push({ date: today, from: entry.state, to: now });
  entry.state = now;
  entry.latest = { outcome: r.outcome, code: r.code, observed: r.observed };
}
// One entry per kind of failure keeps the list replayable; reports/failures.json holds all of them.
const family = (f) => [f.kind, f.code, f.fixture.kind, f.request.press?.type, f.request.base, Object.values(f.request.stops ?? {}).filter((s) => s.enabled).length > 1].join('|');
const families = new Set(known.map(family));
let added = 0;
for (const f of unique) if (['violation', 'disputed-bound', 'crash', 'history'].includes(f.kind) || (f.kind === 'numerical-failure' && !families.has(family(f)))) {
  if (seen.has(f.id)) continue;
  families.add(family(f));
  seen.set(f.id, { ...f, firstSeen: today, state: 'open' });
  added++;
}
writeFileSync(knownFile, `${JSON.stringify({ schema: 'smcs.known-failures/1', rule: 'Every violation, plus the first numerical failure of each combination of code, sample, press, base and stops (at most one, or several). Replayed on every run. Entries stay after a fix.', cases: [...seen.values()] }, null, 1)}\n`);
if (only === null) writeFileSync(quick ? `${reports}failures-partial.json` : failureFile, `${JSON.stringify({ schema: 'smcs.failures/1', cases: unique }, null, 1)}\n`);
const states = tally([...seen.values()].map((k) => k.state));
if (wants('known')) {
  say(`\nKnown failures: ${known.length} replayed, ${added} added; ${show(states)}`);
  for (const k of [...seen.values()]) if (k.kind !== 'numerical-failure' || only === 'known') say(`  ${k.state.padEnd(8)} ${k.id} ${k.kind} ${k.code}: ${String(k.latest?.observed ?? k.observed).slice(0, 110)}`);
}

const oddKinds = {};
for (const o of odd) (oddKinds[o.kind] ??= []).push(o);
const suspicious = Object.fromEntries(Object.entries(oddKinds).map(([kind, list]) => {
  const low = kind.startsWith('thinner') || kind.startsWith('sliver');
  list.sort((a, b) => (low ? a.value - b.value : Math.abs(b.value) - Math.abs(a.value)));
  return [kind, { count: list.length, worst: list.slice(0, 5) }];
}));
if (odd.length) {
  say('\nAccepted shapes worth a second look (all checks passed):');
  for (const [kind, { count, worst }] of Object.entries(suspicious)) say(`  ${count} × ${kind}; worst ${show(worst[0].value)} ${worst[0].unit}: ${worst[0].fixture.kind} ${show(worst[0].request)}`);
}

// ---- Verdict ----
const hard = unique.filter((f) => f.kind !== 'numerical-failure');
const soft = unique.length - hard.length;
const mandatory = [
  { name: 'checkers behave on known input', ok: checkers.ok },
  ...reportsOfCases.flatMap((r) => r.targets.filter((t) => t.mandatory).map((t) => ({ name: `${r.id}: ${t.name}`, ok: t.ok }))),
  { name: 'no accepted pose fails an independent check, no disputed bound, no crash, no dependence on history', ok: hard.length === 0 && crashes.length === 0 },
  { name: 'no known violation is open', ok: ![...seen.values()].some((k) => k.kind !== 'numerical-failure' && k.state === 'open') },
];
const failed = mandatory.filter((m) => !m.ok);
const report = {
  schema: 'smcs.verification/1', date: today, mode: quick ? 'quick' : only ? `case ${only}` : 'full', seconds: (performance.now() - started) / 1000,
  machine: { node: process.version, cpu: cpus()[0].model, cores: cpus().length, memoryGb: Math.round(totalmem() / 2 ** 30), threads },
  verdict: failed.length ? 'mandatory targets failed' : 'all mandatory targets met', failedTargets: failed.map((f) => f.name),
  scope: [
    'Sweeps, extremes and mixed requests are samples. They say nothing certain about values between the samples.',
    'Surface checks (crossings, orientation, thickness, contact) apply to the exported triangles. The core also checks orientation inside the volume; that cannot be read from an export and is not confirmed here.',
    'Thickness comes from vertical rays through a grid and all low vertices; the inside-out test looks at one point just off each face.',
    'The model has no history, so a zero residual after release is by construction.',
    'Thresholds are software test targets, not material or safety limits.',
  ],
  checkers, cases: reportsOfCases, campaigns, crashes, suspicious,
  failures: { total: unique.length, byKind: tally(unique.map((f) => f.kind)), byCode: tally(unique.map((f) => f.code)), stored: 'reports/failures.json', first: unique[0] ?? null, violations: hard },
  knownFailures: { total: seen.size, states, file: 'reports/known-failures.json' },
};
writeFileSync(`${reports}${only || quick ? 'verification-partial' : 'verification'}.json`, `${JSON.stringify(report, (k, v) => (v === Infinity || v === -Infinity ? null : v), 1)}\n`);

for (const c of crashes) say(`CRASH in ${c.part} ${c.job}: ${c.error.split('\n').slice(0, 3).join(' ')}`);
for (const f of hard.slice(0, 20)) say(`\nVIOLATION ${f.id} (${f.source})\n  ${f.kind} ${f.code}\n  expected ${f.expected}\n  observed ${f.observed}\n  ${f.reproduce}`);
say(`\n${mandatory.length - failed.length} of ${mandatory.length} mandatory targets met; ${soft} distinct numerical failures recorded; ${((performance.now() - started) / 1000).toFixed(0)} s`);
for (const f of failed) say(`  FAILED ${f.name}`);
process.exitCode = failed.length ? 1 : 0;

function tally(list) { return list.reduce((c, k) => { c[k] = (c[k] ?? 0) + 1; return c; }, {}); }
function merge(list) { return list.reduce((sum, c) => { for (const [k, v] of Object.entries(c)) sum[k] = (sum[k] ?? 0) + v; return sum; }, {}); }
function tally2(rows) { return Object.fromEntries([...new Set(rows.map((r) => `${r.fixture.kind} level ${r.fixture.level}`))].sort().map((key) => [key, tally(rows.filter((r) => `${r.fixture.kind} level ${r.fixture.level}` === key).map((r) => r.outcome))])); }
/** "...NNN." → "3 ok, 3 N, 1 ok", for the console. */
function compact(pattern) { return pattern.match(/(.)\1*/g).map((run) => `${run.length}${run[0] === '.' ? 'ok' : run[0]}`).join(' '); }

function reproduce(id) {
  const stored = [...readList(knownFile), ...readList(failureFile), ...readList(`${reports}failures-partial.json`)].find((c) => c.id === id);
  if (!stored) { console.error(`No stored failure ${id}`); return 2; }
  const now = replay({ record: stored });
  console.log(JSON.stringify({ id, source: stored.source, fixture: stored.fixture, parameters: stored.parameters, then: { kind: stored.kind, code: stored.code, expected: stored.expected, observed: stored.observed, witnesses: stored.witnesses }, now }, null, 2));
  const open = !['ok', 'infeasible'].includes(now.outcome);
  console.log(open ? 'Still fails.' : 'No longer fails.');
  return open ? 1 : 0;
}
