// npm run verify [-- --quick] [-- --case=<fixture or negative case>]
import { mkdirSync, writeFileSync } from 'node:fs';
import { cpus } from 'node:os';
import { VERSION } from '../src/core/index.js';
import { TARGETS, fileUrl } from './checks.js';
import { FIXTURES, SEED, negativeCases } from './suite.js';
import { runTasks } from './pool.js';
import { EVIDENCE, printEvidence, printFailures, printFixture, printRefusals, runFixtures, table, totals } from './run.js';

const args = process.argv.slice(2), quick = args.includes('--quick'), only = args.find((a) => a.startsWith('--case='))?.slice(7), t0 = performance.now();
const unknown = args.filter((a) => a !== '--quick' && !a.startsWith('--case=')); if (unknown.length) { console.error(`unknown option ${unknown.join(' ')}`); process.exit(2); }
const neg = negativeCases(), fixtures = Object.fromEntries(Object.entries(FIXTURES).filter(([n]) => !only || n === only)), cases = neg.filter((n) => !only || n === only || only === 'negative');
if (!Object.keys(fixtures).length && !cases.length) { console.error(`no case called "${only}". Known: ${[...Object.keys(FIXTURES), 'negative', ...neg].join(', ')}`); process.exit(2); }

const progress = (t, r) => { if (process.stderr.isTTY) process.stderr.write(`\r${t.kind} ${t.args.fixture ?? t.args.name} ${t.args.key ?? ''} ${r.seconds.toFixed(1)}s          `); };
const results = [...(Object.keys(fixtures).length ? await runFixtures(fixtures, { steps: quick ? 21 : 101, mixedCount: quick ? 40 : 200, onDone: progress }) : []), ...(cases.length ? await runTasks(cases.map((name) => ({ kind: 'negative', args: { name } })), { onDone: progress }) : [])];
if (process.stderr.isTTY) process.stderr.write('\n');

console.log(`Socket Designer verification, core ${VERSION}, node ${process.version}, ${cpus()[0].model} x${cpus().length}${quick ? ' (QUICK: 21-step sweeps, 40 mixed)' : ''}`);
for (const n of Object.keys(fixtures)) printFixture(n, results);
const nr = results.filter((r) => r.kind === 'negative');
if (nr.length) {
  console.log('\n== Damaged inputs =='); table(['case', 'expected', 'got', 'witness IDs', 'explicit repair'], nr.map((r) => [r.name ?? r.fixture, r.expected ? `${r.expected.status} ${r.expected.code ?? ''}` : '-', r.got ?? 'crashed', (r.witnessIds ?? []).slice(0, 3).join(','), r.repaired ?? '-']));
  console.log('\n Why a watertight-looking outside is not enough (tube measured on its own)'); table(['case', 'boundary loops', 'faces/edge', 'clashing', 'components', 'outside looks right', 'all edge tests pass', 'passage open'], nr.filter((r) => /^hidden/.test(r.name)).map((r) => [r.name, r.exterior.boundaryLoops, r.exterior.facesPerEdge, r.exterior.clashingEdges, r.exterior.components, r.exterior.outsideLooksRight, r.exterior.edgeTestsPass, r.exterior.passageOpen]));
}
printRefusals(results); printEvidence(); const failures = printFailures(results), sum = totals(results), seconds = (performance.now() - t0) / 1000;
const unresolved = results.flatMap((r) => r.refusals).filter((r) => r.status === 'numerical_failure' || r.status === 'unverified');
console.log(`\n${failures.length ? 'FAILED' : 'PASSED'}: ${sum.attempts} attempts ${JSON.stringify(sum.byStatus)}, ${sum.checkedMeshes} meshes measured, ${unresolved.reduce((s, r) => s + r.count, 0)} unresolved, ${seconds.toFixed(1)} s. Skipped: ${only || quick ? 'yes, partial run' : 'none'}.`);
mkdirSync(fileUrl('verify/out'), { recursive: true });
writeFileSync(fileUrl('verify/out/report.json'), JSON.stringify({ schema: 'socket-designer/verify-report@1', passed: !failures.length, partial: Boolean(only || quick), coreVersion: VERSION, node: process.version, cpu: cpus()[0].model, seconds, seed: SEED, targets: TARGETS, evidence: EVIDENCE, totals: sum, unresolved, failures, results }, null, 1));
console.log('wrote verify/out/report.json'); process.exit(failures.length ? 1 : 0);
