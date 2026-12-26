// Independent verification, no browser.  node verify/verify.mjs [--quick] [--only name] [--replay "mixed 48"]
import { createHash } from 'node:crypto';
import { readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { availableParallelism, cpus } from 'node:os';
import { fileURLToPath } from 'node:url';
import { Worker } from 'node:worker_threads';
import { SWEEPS, SCALARS, HOLD, VOCABULARY } from './scalars.mjs';
import { pairList, pairDesign, mixedDesign, judge } from './work.mjs';
import { recorder, failed } from './recorder.mjs';

const root = fileURLToPath(new URL('..', import.meta.url)), args = process.argv.slice(2), quick = args.includes('--quick');
const option = (name) => { const i = args.indexOf(name); return i < 0 ? null : args[i + 1] ?? ''; };
const only = option('--only'), replay = option('--replay'), SEED = 20260611;

export function coreHash() {
  const h = createHash('sha256');
  for (const f of readdirSync(`${root}/core`).filter((n) => n.endsWith('.js')).sort()) h.update(readFileSync(`${root}/core/${f}`));
  return h.digest('hex');
}

if (replay !== null) {
  const [kind, n] = replay.split(' '), k = Number(n), design = kind === 'pair' ? pairDesign(pairList()[k]) : mixedDesign(SEED, k);
  console.log(JSON.stringify({ case: replay, seed: kind === 'pair' ? null : SEED, design, verdict: judge(replay, design, { deep: true, finer: true }) }, null, 1));
  process.exit(0);
}

// ---------------------------------------------------------------- worker pool

const size = Math.max(1, Math.min(4, availableParallelism())), queue = [], idle = [];
const workers = Array.from({ length: size }, () => {
  const w = new Worker(new URL('./worker.mjs', import.meta.url));
  w.on('message', ({ result }) => { const { resolve } = w.job; w.job = null; resolve(result); idle.push(w); pump(); });
  w.on('error', (e) => { w.job?.reject(e); });
  idle.push(w); return w;
});
function pump() { while (idle.length && queue.length) { const w = idle.pop(); w.job = queue.shift(); w.postMessage({ task: w.job.task, args: w.job.args }); } }
const run = (task, a) => new Promise((resolve, reject) => { queue.push({ task, args: a, resolve, reject }); pump(); });
const chunks = (n, step) => Array.from({ length: Math.ceil(n / step) }, (_, i) => ({ from: i * step, to: Math.min(n, (i + 1) * step) }));

// ---------------------------------------------------------------- sections

const CASES = ['selfTests', 'straightCoupon', 'beamBypass', 'flatSection', 'invalidRoute', 'examples', 'samplings', 'refinement', 'snapshots', 'inputContract', 'adapters', 'frames', 'probeRemote', 'probeObstacle', 'probeCover', 'probeAreaHold'];
const count = (list, key) => list.reduce((a, v) => { const k = key(v); a[k] = (a[k] ?? 0) + 1; return a; }, {});
const merge = (list) => list.reduce((a, o) => { for (const [k, v] of Object.entries(o)) a[k] = (a[k] ?? 0) + v; return a; }, {});

async function sweeps() {
  const n = quick ? 21 : 101, r = recorder('scalar sweeps'), rows = await Promise.all(SWEEPS.map((_, index) => run('sweep', { index, count: n }))), every = (name, f) => { const bad = rows.filter((s) => !f(s)); r.check(name, bad.length === 0, bad.length ? { observed: bad.map((s) => s.id) } : {}); };
  if (quick) r.skip(`${101 - n} of 101 values per sweep`, '--quick');
  every('forward and backward agree bit for bit at every value (path independence)', (s) => s.mismatched.length === 0);
  every('connectivity, material IDs, regions and rest arrays stay the same objects', (s) => s.connectivityChanged === 0);
  every('no NaN or infinity in any position', (s) => s.nonFinite.length === 0);
  every('every status is in the documented vocabulary', (s) => s.vocabulary.length === 0);
  for (const s of rows) for (const j of s.jumps) r.finding('question', 'SWEEP_JUMP', `${s.id}: the wall moves ${j.step.toFixed(4)} du between ${j.between.map((v) => v.toFixed(4)).join(' and ')} (${j.medians === null ? 'median step 0' : `${j.medians.toFixed(1)} x the median step`}).`, { codes: j.codes, vertex: j.vertex, reproduce: 'node verify/verify.mjs --only sweeps' });
  r.data = { values: n, builds: rows.reduce((a, s) => a + s.builds, 0), outcomes: merge(rows.map((s) => s.outcomes)), rows };
  return r;
}

async function judged(kind) {
  const r = recorder(kind === 'pairs' ? 'paired extremes' : 'seeded mixed requests'), step = quick && kind === 'pairs' ? 13 : 1, deepEvery = kind === 'pairs' ? 3 : 2;
  const total = kind === 'pairs' ? Math.ceil(pairList().length / step) : quick ? 60 : 480;
  const rows = (await Promise.all(chunks(total, 20).map((c) => run(kind, { ...c, step, seed: SEED, deepEvery })))).flat(), index = (k) => (kind === 'pairs' ? `pair ${k * step}` : `mixed ${k}`);
  if (step > 1) r.skip(`${pairList().length - total} of ${pairList().length} pairs`, '--quick runs every 13th');
  if (kind === 'mixed' && quick) r.skip('420 of 480 mixed requests', '--quick');
  const ok = rows.filter((x) => x.status === 'ok'), rejected = rows.filter((x) => x.rejection), none = rows.filter((x) => x.unavailable), deep = rows.filter((x) => x.measured?.crossings !== undefined), bad = rows.filter((x) => x.disagreements.length);
  const max = (key) => rows.reduce((m, x) => Math.max(m, x.measured?.[key] ?? 0), 0);
  r.check(`${rows.length} requests answered without an exception`, rows.every((x) => x.code !== 'EXCEPTION'));
  r.check(`core and triangles agree on every judged case (${ok.length} ok, ${rejected.length} rejected by a sampled check)`, bad.length === 0, { observed: `${bad.length} disagree` });
  rows.forEach((x, k) => x.disagreements.forEach((d) => r.finding('defect', `DISAGREEMENT: ${d.kind}`, `${x.name}: ${d.kind}`, { status: x.code, ...d, reproduce: `node verify/verify.mjs --replay "${index(k)}"` })));
  const lost = count(none, (x) => x.code), unresolved = rows.flatMap((x, k) => x.unresolved.map((u) => ({ case: index(k), name: x.name, ...u })));
  if (none.length) r.skip(`${none.length} requests have no geometry to judge`, `the core refused them before meshing: ${JSON.stringify(lost)}`);
  if (rows.length > deep.length) r.skip(`self-intersection on ${rows.length - none.length - deep.length} meshes`, `run on every ${deepEvery}th case and on every sampled rejection`);
  r.data = { seed: kind === 'mixed' ? SEED : undefined, scalars: kind === 'pairs' ? [...SCALARS, HOLD].map(({ id, lo, hi }) => ({ id, lo, hi })) : undefined, requests: rows.length, outcomes: count(rows, (x) => x.code), judgedForSelfIntersection: deep.length, okJudgedForSelfIntersection: deep.filter((x) => x.status === 'ok').length, rejections: count(rejected, (x) => x.rejection.confirmed ?? 'unconfirmed'),
    finerMeshClearance: rows.filter((x) => x.measured?.fineClearance !== undefined).length, unresolved, largest: { clearanceDifference: max('clearanceGap'), chordError: max('chordError') } };
  return r;
}

const SECTIONS = { ...Object.fromEntries(CASES.map((name) => [name, () => run('case', { name, quick })])), sweeps, pairs: () => judged('pairs'), mixed: () => judged('mixed') };
const names = Object.keys(SECTIONS).filter((n) => !only || n === only);
if (!names.length) { console.error(`Unknown section "${only}". Choose one of: ${Object.keys(SECTIONS).join(', ')}`); process.exit(2); }

const started = performance.now(), results = await Promise.all(names.map(async (n) => ({ name: n, ...(await SECTIONS[n]()) })));
await Promise.all(workers.map((w) => w.terminate()));
const seconds = (performance.now() - started) / 1000;

// ---------------------------------------------------------------- report

const EVIDENCE = {
  guarantees: [
    'Triangle to box distance is exact for the exported triangles (floating point aside): all pairs whose bounding boxes allow it are evaluated in closed form.',
    'Self-intersection covers every triangle pair of a judged mesh except pairs that share an edge (pairs sharing one corner are tested away from it); a reported 0 holds for that mesh, not for the smooth surface.',
    'Manifold, orientation, boundary and parentage results cover every edge, vertex and triangle of the meshes listed.',
    'Bitwise path independence holds for the sweep values that were run.',
  ],
  observations: [
    'Sweeps, pairs and mixed requests are samples of the parameter space. Values in between were not tested.',
    'Perimeter and area are measured at mesh rings and at the listed offset cuts. Between them the smooth section is only sampled.',
    'Smoothness, convergence order and frame agreement are measured at finite resolution.',
    'Rejections marked "on the smooth wall only" are confirmed by finite differences of the core evaluator, since the fold is narrower than a mesh cell.',
  ],
};
const checks = results.reduce((a, r) => a + r.checks.length, 0), failures = results.reduce((a, r) => a + failed(r), 0), hash = coreHash();
const short = (v, n = 150) => { const s = typeof v === 'string' ? v : JSON.stringify(v, (_, x) => (typeof x === 'number' ? Number(x.toPrecision(6)) : x)); return s && s.length > n ? `${s.slice(0, n)}...` : s; };
console.log(`Duct verification${quick ? ' (quick)' : ''}  core sha256 ${hash.slice(0, 16)}  statuses: ${[...VOCABULARY].join(', ')}\n`);
for (const r of results) {
  const bad = r.checks.filter((c) => !c.pass);
  console.log(`${failed(r) ? 'FAIL' : 'pass'}  ${r.name.padEnd(15)} ${r.section}: ${r.checks.length - bad.length}/${r.checks.length} checks${r.findings.length ? `, ${r.findings.length} findings` : ''}`);
  for (const c of bad) console.log(`        x ${c.name}${c.observed !== undefined ? `\n          observed ${short(c.observed)}` : ''}${c.expected !== undefined ? `, expected ${short(c.expected)}` : ''}`);
  for (const f of r.findings.slice(0, 8)) console.log(`        ${f.severity === 'defect' ? '!' : '?'} ${f.code}: ${short(f.message, 260)}\n          ${f.reproduce ?? ''}`);
  if (r.findings.length > 8) console.log(`        ... ${r.findings.length - 8} more in verify/report.json`);
  if (r.data?.outcomes) console.log(`        outcomes ${Object.entries(r.data.outcomes).map(([k, v]) => `${k} ${v}`).join('; ')}`);
  if (r.data?.rejections) console.log(`        sampled rejections confirmed ${JSON.stringify(r.data.rejections)}; unresolved ${r.data.unresolved.length}`);
  for (const s of r.skipped) console.log(`        - skipped ${s.what}: ${short(s.why, 400)}`);
}
console.log('\nGuaranteed for the tested meshes:'); EVIDENCE.guarantees.forEach((g) => console.log(`  - ${g}`));
console.log('Sampled observations only:'); EVIDENCE.observations.forEach((g) => console.log(`  - ${g}`));
console.log(`\n${failures ? `${failures} FAILURES` : 'ALL PASSED'}: ${checks} checks in ${seconds.toFixed(1)} s on ${size} workers (${cpus()[0]?.model ?? 'unknown CPU'}), seed ${SEED}`);
if (!only) {
  writeFileSync(`${root}/verify/report.json`, `${JSON.stringify({ schema: 'duct-verification/1', quick, passed: failures === 0, failures, checks, coreSha256: hash, node: process.version, cpu: cpus()[0]?.model, workers: size, seconds, seed: SEED, evidence: EVIDENCE, sections: results }, null, 1)}\n`);
  console.log('Wrote verify/report.json');
}
process.exitCode = failures ? 1 : 0;
