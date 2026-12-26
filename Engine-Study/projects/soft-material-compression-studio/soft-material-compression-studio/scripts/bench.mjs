// Core timings: mesh size, cold build in a fresh process, 300 warm edits per sample and level.
//   node scripts/bench.mjs            core only; keeps a browser section already in reports/bench.json
//   node scripts/bench-browser.mjs    adds draw and presentation times from the built page
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { cpus, loadavg, release, totalmem } from 'node:os';
import { fileURLToPath } from 'node:url';

const script = fileURLToPath(import.meta.url), out = fileURLToPath(new URL('../reports/', import.meta.url));
const child = process.argv.indexOf('--cold');
if (child > 0) { console.log(JSON.stringify(await cold(process.argv[child + 1], Number(process.argv[child + 2])))); process.exit(0); }

const EDITS = 300, COLD_RUNS = 7, KINDS = ['rounded-block', 'pear'], LEVELS = [0, 1];
const { build, createSample, defaultRequest } = await import('../core/index.js');
const { seeded } = await import('./lib/random.mjs');

/** One fresh process: module load, sample, first prepare and first build, each on its own clock. */
async function cold(kind, level) {
  const t0 = performance.now();
  const core = await import('../core/index.js');
  const t1 = performance.now();
  const fixture = core.createSample(kind, { level });
  const t2 = performance.now();
  core.prepare(fixture);
  const t3 = performance.now();
  const result = core.build(core.defaultRequest({ compression: 0.3, press: { type: 'pad' } }), fixture, { validation: 'full' });
  const t4 = performance.now();
  return { status: result.status, loadModulesMs: t1 - t0, createSampleMs: t2 - t1, prepareMs: t3 - t2, firstFullBuildMs: t4 - t3, coldBuildMs: t4 - t2 };
}

const summary = (list) => {
  const s = [...list].sort((a, b) => a - b), at = (q) => s[Math.max(0, Math.ceil(q * s.length) - 1)];
  return { n: s.length, p50: at(0.5), p95: at(0.95), worst: s.at(-1) };
};

const rand = seeded(300);
const edits = Array.from({ length: EDITS }, (_, i) => {
  const type = ['pad', 'bar', 'broad'][Math.floor(i / 50) % 3], [lo, hi] = { pad: [15, 45], bar: [8, 30], broad: [80, 120] }[type];
  return defaultRequest({
    compression: rand.between(0.05, 0.4), base: i % 2 ? 'slide' : 'pinned', spread: rand.between(-0.5, 0.5),
    press: { type, x: rand.between(-20, 20), y: rand.between(-12, 12), tiltDeg: rand.between(-8, 8), width: rand.between(lo, hi), softness: rand.between(2, 8) },
    stops: i % 3 === 0 ? { left: { enabled: true, gap: rand.between(2, 10) } } : {},
  });
});

const rows = [];
for (const kind of KINDS) for (const level of LEVELS) {
  const runs = Array.from({ length: COLD_RUNS }, () => JSON.parse(execFileSync(process.execPath, [script, '--cold', kind, String(level)], { encoding: 'utf8' })));
  const middle = (key) => summary(runs.map((r) => r[key]));
  const fixture = createSample(kind, { level });
  for (let i = 0; i < 20; i++) build(edits[(i * 7) % EDITS], fixture, { validation: 'full' });
  const generation = [], full = [], outcomes = {};
  for (const request of edits) {
    let t = performance.now();
    build(request, fixture, { validation: 'fast' });
    generation.push(performance.now() - t);
    t = performance.now();
    const result = build(request, fixture, { validation: 'full' });
    full.push(performance.now() - t);
    const label = result.status === 'ok' ? 'ok' : result.failure.code;
    outcomes[label] = (outcomes[label] ?? 0) + 1;
  }
  rows.push({
    sample: kind, level, vertices: fixture.mesh.positions.length / 3, triangles: fixture.mesh.indices.length / 3, outcomes,
    coldMs: { runs: COLD_RUNS, coldBuild: middle('coldBuildMs'), prepare: middle('prepareMs'), firstFullBuild: middle('firstFullBuildMs'), loadModules: middle('loadModulesMs'), createSample: middle('createSampleMs') },
    warmMs: { generation: summary(generation), generationAndFullValidation: summary(full), fullValidationAlone: summary(full.map((v, i) => v - generation[i])) },
  });
}

mkdirSync(out, { recursive: true });
const file = `${out}bench.json`, before = existsSync(file) ? JSON.parse(readFileSync(file, 'utf8')) : {};
const report = {
  schema: 'smcs.bench/1', date: new Date().toISOString(),
  machine: { cpu: cpus()[0].model, cores: cpus().length, memoryGb: Math.round(totalmem() / 2 ** 30), os: `${process.platform} ${release()}`, node: process.version, loadAverageAtEnd: loadavg()[0] },
  method: {
    cold: 'Fresh Node process per run. Cold build = first prepare plus first build with full validation; module load and sample creation are listed separately.',
    warm: `${EDITS} seeded edits, all different: three presses in blocks of 50, every parameter changing. Generation is build() with fast validation, which still checks thickness, contact and volume. Full validation alone is the difference of the two runs of the same edit.`,
    percentiles: 'Nearest rank, milliseconds. With 7 cold runs p95 equals the worst run.',
  },
  core: rows, browser: before.browser ?? { status: 'not measured; run node scripts/bench-browser.mjs' },
};
writeFileSync(file, `${JSON.stringify(report, null, 1)}\n`);
const ms = (s) => `${s.p50.toFixed(1)} / ${s.p95.toFixed(1)} / ${s.worst.toFixed(1)}`;
console.log(`${report.machine.cpu}, ${report.machine.cores} cores, Node ${report.machine.node}, load ${report.machine.loadAverageAtEnd.toFixed(2)}\nMilliseconds, p50 / p95 / worst`);
for (const r of rows) {
  console.log(`${r.sample} level ${r.level}: ${r.vertices} vertices, ${r.triangles} triangles; outcomes ${JSON.stringify(r.outcomes)}`);
  console.log(`  cold build ${ms(r.coldMs.coldBuild)}   prepare ${ms(r.coldMs.prepare)}   first full build ${ms(r.coldMs.firstFullBuild)}`);
  console.log(`  warm edit: generation ${ms(r.warmMs.generation)}   with full validation ${ms(r.warmMs.generationAndFullValidation)}   validation alone ${ms(r.warmMs.fullValidationAlone)}`);
}
