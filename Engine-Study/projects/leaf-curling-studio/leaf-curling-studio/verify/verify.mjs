// npm run verify            all review cases, sweeps, corner pairs and seeded mixed requests
// npm run verify -- --seed 11 --mixed 400
// Exit code 1 if any check fails. Writes verify/out/results.json and one JSON file per failure.
import { Worker, isMainThread, parentPort } from 'node:worker_threads';
import { mkdirSync, writeFileSync, rmSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { cpus, availableParallelism } from 'node:os';
import * as cases from './cases.mjs';
import * as sweeps from './sweeps.mjs';

const run = (job) => {
  if (job.kind !== 'case') return sweeps[job.kind](job);
  const checks = []; try { cases[job.name]((name, pass, data = {}) => checks.push({ name, pass: !!pass, ...data })); } catch (e) { checks.push({ name: `${job.name} stopped`, pass: false, note: e.stack }); }
  return { checks };
};
if (!isMainThread) parentPort.on('message', (job) => { const t = performance.now(); let out; try { out = run(job); } catch (e) { out = { error: e.stack }; } parentPort.postMessage({ job, out, ms: performance.now() - t }); });
else await main();

async function main() {
  const arg = (k, d) => { const i = process.argv.indexOf(`--${k}`); return i > 0 ? Number(process.argv[i + 1]) : d; }, seed = arg('seed', 20260), mixed = arg('mixed', 400), t0 = performance.now();
  const chunks = 16, jobs = [
    ...['instruments', 'case4', 'freeFollow', 'case1', 'case2', 'case3', 'meshAndIds', 'negatives', 'sampling', 'verdict', 'coarse'].map((name) => ({ kind: 'case', name })), ...sweeps.SWEEPS.map((q) => ({ kind: 'sweep', ...q })),
    ...Array.from({ length: 12 }, (_, part) => ({ kind: 'pairs', part, parts: 12 })), ...Array.from({ length: chunks }, (_, i) => ({ kind: 'random', seed, from: Math.floor(mixed * i / chunks), to: Math.floor(mixed * (i + 1) / chunks) })),
  ];
  const size = Math.max(1, Math.min(availableParallelism(), 8)), done = [], queue = [...jobs]; console.log(`Leaf Curling Studio verification: ${jobs.length} jobs on ${size} threads, seed ${seed}`);
  await Promise.all(Array.from({ length: size }, () => new Promise((resolve, reject) => {
    const w = new Worker(fileURLToPath(import.meta.url)), next = () => { const j = queue.shift(); if (j) w.postMessage(j); else { w.terminate(); resolve(); } };
    w.on('message', (m) => { done.push(m); if (done.length % 10 === 0 || done.length === jobs.length) console.log(`  ${done.length}/${jobs.length} jobs, ${((performance.now() - t0) / 1000).toFixed(0)} s`); next(); }); w.on('error', reject); next();
  })));
  const of = (kind) => jobs.filter((j) => j.kind === kind).map((j) => ({ ...done.find((d) => d.job === j || JSON.stringify(d.job) === JSON.stringify(j)) })), checks = [], failures = [];
  const add = (group, c) => { checks.push({ group, ...c }); if (!c.pass) failures.push({ group, ...c }); };
  for (const d of done.filter((q) => q.out.error)) add('harness', { name: JSON.stringify(d.job), pass: false, note: d.out.error });
  for (const d of of('case')) for (const c of d.out.checks ?? []) add(d.job.name, c);

  // ---- report ----
  const fmt = (v) => (v === undefined || v === null ? '' : typeof v !== 'number' ? String(v) : Number.isInteger(v) ? String(v) : Math.abs(v) >= 1e-3 ? v.toFixed(4) : v === 0 ? '0' : v.toExponential(1));
  let group = null; console.log('\nREVIEW CASES AND GENERAL CHECKS (measured on exported triangles)');
  for (const c of checks) { if (c.group !== group) console.log(`\n[${group = c.group}]`); console.log(`  ${c.pass ? 'pass' : 'FAIL'}  ${c.name}${c.value !== undefined ? `: ${fmt(c.value)} ${c.unit ?? ''}` : ''}${c.limit ? ` (${c.limit})` : ''}${c.note ? `  - ${c.note}` : ''}`); }

  const swept = of('sweep').filter((d) => !d.out.error).map((d) => d.out), total = { ok: 0, infeasible: 0, 'numerical-failure': 0, unverified: 0, skipped: 0, codes: {}, measuredOk: 0, crossingChecked: 0, conservative: 0 }, against = [];
  const addCounts = (t, c) => { for (const k of Object.keys(t)) if (k !== 'codes') t[k] += c[k]; for (const [k, n] of Object.entries(c.codes)) t.codes[k] = (t.codes[k] || 0) + n; };
  const worst = { clearance: Infinity, stretch: 0, contactDrift: 0, root: 0, length: 0 }, addWorst = (w) => { worst.clearance = Math.min(worst.clearance, w.clearance ?? Infinity); for (const k of ['stretch', 'contactDrift', 'root', 'length']) worst[k] = Math.max(worst[k], w[k]); };
  console.log(`\nSWEEPS: 101 values forward and back, everything else at its default\n${'  scalar'.padEnd(34)}${'ok'.padStart(4)}${'inf'.padStart(5)}${'num'.padStart(5)}${'clear mm'.padStart(10)}${'stretch%'.padStart(9)}${'root mm'.padStart(9)}${'len mm'.padStart(9)}${'tip step'.padStart(9)}${'back'.padStart(6)}  first refusal`);
  for (const s of swept) {
    addCounts(total, s.counts); addWorst(s.worst); against.push(...s.against); const label = `${s.mode} ${s.scalar.replace('request.', '').replace('fixture.', '')}`;
    console.log(`  ${label.padEnd(32)}${String(s.counts.ok).padStart(4)}${String(s.counts.infeasible).padStart(5)}${String(s.counts['numerical-failure']).padStart(5)}${(s.worst.clearance === Infinity || s.worst.clearance === null ? '-' : s.worst.clearance.toFixed(4)).padStart(10)}${(100 * s.worst.stretch).toFixed(2).padStart(9)}${fmt(s.worst.root).padStart(9)}${fmt(s.worst.length).padStart(9)}${s.jump.step.toFixed(1).padStart(9)}${(s.sameBack ? 'same' : 'DIFF').padStart(6)}  ${s.first ? `${+s.first.value.toFixed(4)}: ${s.first.codes.join('+')}` : 'none'}`);
    add('sweeps', { name: `sweep ${label}: forward and back agree`, pass: s.sameBack }); add('sweeps', { name: `sweep ${label}: tip moves without a jump`, pass: s.jump.continuous, value: s.jump.step, unit: 'mm largest step' }); add('sweeps', { name: `sweep ${label}: no claim contradicted`, pass: !s.against.length, value: s.against.length });
  }
  const jumps = swept.map((s) => ({ sweep: `${s.mode} ${s.scalar}`, ...s.jump })).sort((a, b) => b.step - a.step);
  console.log(`\n  Every 10th accepted value rebuilt at double sampling: ${swept.reduce((a, q) => a + q.refined, 0)} rebuilt, ${swept.reduce((a, q) => a + q.flips, 0)} verdicts changed`);
  console.log('\n  Largest tip steps between neighbouring ok samples. Halving the interval 10 times tells a fast motion from a jump:'); for (const j of jumps.slice(0, 6)) console.log(`    ${j.sweep}: ${j.step.toFixed(1)} mm from ${+j.from.toFixed(4)} to ${+j.to.toFixed(4)}, then ${j.after10Halvings === null ? `a refused value at ${+j.gapAt.toFixed(4)}` : `${j.after10Halvings.toFixed(4)} mm`}: ${j.continuous ? 'continuous' : 'JUMP'}`);
  const strips = swept.filter((s) => s.stripMove !== null), strip = Math.max(...strips.map((s) => s.stripMove)); add('sweeps', { name: 'pinned strip (first 5 mm, spine and both edges) stays put through every sweep that does not move the base', pass: strip <= 0.001, value: strip, unit: 'mm', limit: '<= 0.001' });
  const block = (title, kind) => {
    const t = { ok: 0, infeasible: 0, 'numerical-failure': 0, unverified: 0, skipped: 0, codes: {}, measuredOk: 0, crossingChecked: 0, conservative: 0 }, list = of(kind).filter((d) => !d.out.error).map((d) => d.out), bad = list.flatMap((o) => o.against), n = list.reduce((a, o) => a + o.samples, 0);
    for (const o of list) { addCounts(t, o.counts); addWorst(o.worst); } addCounts(total, t); against.push(...bad); add(kind, { name: `${title}: no claim contradicted`, pass: !bad.length, value: bad.length });
    console.log(`\n${title}: ${n} requests. ok ${t.ok}, infeasible ${t.infeasible}, numerical failure ${t['numerical-failure']}, unverified ${t.unverified}, skipped ${t.skipped}\n  codes: ${Object.entries(t.codes).map(([k, v]) => `${k} ${v}`).join(', ')}\n  ok shapes measured independently: ${t.measuredOk}; contradictions ${bad.length}`); return { samples: n, counts: t, contradictions: bad.length, numerical: list.flatMap((o) => o.numerical ?? []) };
  };
  const pairReport = block('CORNER PAIRS of all primary scalars', 'pairs'), mixedReport = block(`SEEDED MIXED REQUESTS, seed ${seed}`, 'random');
  add('sweeps', { name: 'root centre sits on base.position in every sampled shape', pass: worst.root <= 0.001, value: worst.root, unit: 'mm', limit: '<= 0.001' });

  const out = fileURLToPath(new URL('./out/', import.meta.url)); rmSync(`${out}cases`, { recursive: true, force: true }); mkdirSync(`${out}cases`, { recursive: true });
  const cased = [...failures.filter((f) => f.repro).map((f) => ({ what: 'penetration', ...f.repro, name: f.name, expected: f.limit ?? 'ok, as at baseline', observed: f.value })), ...against].map((c, i) => { const file = `verify/out/cases/${String(i + 1).padStart(3, '0')}.json`; writeFileSync(new URL(`../${file}`, import.meta.url), JSON.stringify(c, null, 1)); return { ...c, reproduce: `node verify/repro.mjs ${file}` }; });
  if (cased.length) { console.log(`\nCONTRADICTIONS AND FAILED SHAPES (${cased.length})`); for (const c of cased.slice(0, 40)) console.log(`  ${c.name}: ${c.what}, expected ${c.expected}, observed ${fmt(c.observed)}${c.s !== undefined ? ` at s ${c.s.toFixed?.(1) ?? c.s} mm, ids ${c.ids}` : ''}\n    ${c.reproduce}`); if (cased.length > 40) console.log(`  and ${cased.length - 40} more in verify/out/results.json`); }

  const failed = checks.filter((c) => !c.pass), seconds = (performance.now() - t0) / 1000;
  const scope = {
    sampledObservations: ['clearance: mesh vertices, triangle edge midpoints and centroids of the sampled shapes', 'stretch: every mid-surface triangle of the sampled shapes', 'self-crossing: all triangle pairs without a common vertex; every 5th forward sweep value, every refusal that claims a crossing, all pairs and mixed requests', 'values between two samples of a sweep are not covered', 'transitions: 201 branch positions'],
    guaranteed: ['closed and oriented mesh, frozen connectivity and ids: exact integer checks on the shapes built', 'same input, same digest: exact comparison on the shapes rebuilt', 'transition "clear" for a still blade and a rigid branch: motion bound in the core, confirmed here by sampling only'],
    notIndependentlyConfirmed: ['refusals no-tangent-route, approach-too-short, approach-not-converged, margin-blocked and route-leaves-branch are counted, not re-derived'],
  };
  console.log(`\nALL SAMPLED SHAPES (sweeps forward, pairs, mixed): ok ${total.ok}, infeasible ${total.infeasible}, numerical failure ${total['numerical-failure']}, unverified ${total.unverified}, skipped ${total.skipped}\n  conservative refusals: ${total.conservative} (the core sees a stretch peak over the limit that my per-triangle average, at double sampling, keeps under it)\n  worst over ok shapes: clearance ${worst.clearance.toFixed(4)} mm, stretch ${(100 * worst.stretch).toFixed(2)}%, contact drift ${worst.contactDrift.toExponential(1)} mm\n  worst over all shapes: root ${worst.root.toExponential(1)} mm, spine length ${worst.length.toExponential(1)} mm`);
  console.log('\nSampled observation, not a guarantee:'); scope.sampledObservations.forEach((s) => console.log(`  - ${s}`)); console.log('Exact or bounded:'); scope.guaranteed.forEach((s) => console.log(`  - ${s}`)); console.log('Counted only:'); scope.notIndependentlyConfirmed.forEach((s) => console.log(`  - ${s}`));
  if (failed.length) { console.log('\nFAILED CHECKS'); failed.forEach((c) => console.log(`  [${c.group}] ${c.name}${c.value !== undefined ? `: ${fmt(c.value)} ${c.unit ?? ''}` : ''}${c.limit ? ` (${c.limit})` : ''}`)); }
  console.log(`\n${checks.length - failed.length} of ${checks.length} checks pass, ${failed.length} fail, ${seconds.toFixed(1)} s`);
  writeFileSync(`${out}results.json`, JSON.stringify({ version: 1, node: process.version, cpu: cpus()[0]?.model, threads: size, seconds, seed, passed: checks.length - failed.length, failed: failed.length, checks, sweeps: swept, tipSteps: jumps, pairs: pairReport, mixed: mixedReport, total, worst, contradictions: cased, scope, slowestJobs: done.sort((a, b) => b.ms - a.ms).slice(0, 8).map((d) => ({ job: d.job, ms: Math.round(d.ms) })) }, null, 1));
  process.exitCode = failed.length ? 1 : 0;
}
