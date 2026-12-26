// Timing of the numerical core: node scripts/bench.mjs [--edits 300] [--out <file>]
// Writes results/bench.json. Generation and validation are timed separately. Drawing and
// presentation need a browser: they come from `npm run test:browser` and are marked unavailable here.
import { spawnSync } from 'node:child_process';
import { mkdirSync, writeFileSync } from 'node:fs';
import { cpus, freemem, loadavg, platform, release, totalmem, version } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { performance } from 'node:perf_hooks';
import { fileURLToPath } from 'node:url';
import { editAt } from './lib/edits.mjs';

const self = fileURLToPath(import.meta.url), root = resolve(dirname(self), '..');
const COLD_SAMPLES = 9;

/** A fresh process: load the modules, build once, inspect once, report the three times. */
async function cold() {
  const t0 = performance.now();
  const { build, inspect } = await import('../src/index.js');
  const t1 = performance.now(), built = build({}, { kind: process.argv[3] ?? 'flat' });
  const t2 = performance.now(), report = inspect(built.snapshot);
  const t3 = performance.now();
  process.stdout.write(JSON.stringify({ startMs: t0, importMs: t1 - t0, buildMs: t2 - t1, inspectMs: t3 - t2, verdict: report.verdict }));
}

const stats = (list) => {
  const s = list.slice().sort((a, b) => a - b), at = (p) => s[Math.min(s.length - 1, Math.max(0, Math.ceil(p * s.length) - 1))];
  const r = (x) => Number(x.toFixed(3));
  return { samples: s.length, p50: r(at(0.5)), p95: r(at(0.95)), worst: r(s.at(-1)), best: r(s[0]), unit: 'ms' };
};
const time = (f) => { const t = performance.now(), value = f(); return [performance.now() - t, value]; };
const load = () => (platform() === 'win32' ? 'unavailable' : loadavg().map((x) => Number(x.toFixed(2))));

const partial = (i) => { const { key, value } = editAt(i); return { [key]: value }; };

async function main() {
  const option = (name, fallback) => { const i = process.argv.indexOf(name); return i > 0 ? process.argv[i + 1] : fallback; };
  const EDITS = Number(option('--edits', 300)), target = resolve(option('--out', join(root, 'results', 'bench.json')));
  if (!Number.isInteger(EDITS) || EDITS < 1) { console.error('--edits needs a positive whole number'); return 2; }
  const loadBefore = load();
  const { build, inspect, inspectTrajectory, defaultPolicy, loadSnapshot, serializeSnapshot } = await import('../src/index.js');
  const { motionKeyframes } = await import('../src/build/index.js');
  const { EditSession } = await import('../src/build/session.js');
  const out = {
    schema: 'gasket-closure-bench', version: '1.0.0', date: new Date().toISOString(),
    hardware: { cpu: cpus()[0]?.model?.trim() || 'unavailable', cores: cpus().length, memoryGB: Number((totalmem() / 2 ** 30).toFixed(1)), freeMemoryGB: Number((freemem() / 2 ** 30).toFixed(1)), os: `${platform()} ${release()} ${process.arch}`, osVersion: version(), node: process.version },
    loadAverage: { before: loadBefore, after: null, note: 'other processes on the machine during the run raise p95 and worst' }, threads: 1, meshes: {}, cold: {}, warm: {}, refined: null, json: {}, interval: {},
    drawing: 'unavailable: needs a browser, see results/browser.json', presentation: 'unavailable: needs a browser, see results/browser.json',
  };

  for (const kind of ['flat', 'curved20']) {
    const { snapshot } = build({}, { kind });
    out.meshes[kind] = { vertices: snapshot.arrays.positions.data.length / 3, triangles: snapshot.arrays.materialIds.data.length };
    const runs = [];
    for (let i = 0; i < COLD_SAMPLES; i++) {
      const [ms, child] = time(() => spawnSync(process.execPath, [self, '--cold', kind], { encoding: 'utf8' }));
      if (child.status !== 0) throw new Error(`cold run failed: ${child.stderr}`);
      runs.push({ ...JSON.parse(child.stdout), processMs: ms });
    }
    out.cold[kind] = { note: 'each sample is a new Node process; the first build includes compiling and creating the connectivity', moduleLoad: stats(runs.map((r) => r.importMs)), firstBuild: stats(runs.map((r) => r.buildMs)), firstInspection: stats(runs.map((r) => r.inspectMs)), wholeProcess: stats(runs.map((r) => r.processMs)) };
  }

  for (const kind of ['flat', 'curved20']) {
    const session = new EditSession({ fixture: { kind } }), generation = [], validation = [], verdicts = {};
    for (let i = 0; i < 20; i++) { session.apply(partial(i + 7)); inspect(session.current.snapshot); } // warm up, not recorded
    let refused = 0;
    for (let i = 0; i < EDITS; i++) {
      const [ms, attempt] = time(() => session.apply(partial(i)));
      if (!attempt.ok) { refused++; continue; }
      const [checkMs, report] = time(() => inspect(session.current.snapshot));
      generation.push(ms); validation.push(checkMs); verdicts[report.verdict] = (verdicts[report.verdict] ?? 0) + 1;
    }
    out.warm[kind] = { edits: EDITS, refused, generation: stats(generation), validation: stats(validation), verdicts };
  }

  { // double linear sampling
    const session = new EditSession({ request: { sampling: 2 } }), generation = [], validation = [];
    for (let i = 0; i < 33; i++) { const [a] = time(() => session.apply(partial(i))), [b] = time(() => inspect(session.current.snapshot)); if (i > 2) { generation.push(a); validation.push(b); } }
    out.refined = { sampling: 2, triangles: session.current.snapshot.arrays.materialIds.data.length, generation: stats(generation), validation: stats(validation) };
  }

  const { snapshot } = build(), exported = [], loaded = [];
  let text = '';
  for (let i = 0; i < 25; i++) {
    const [a, s] = time(() => JSON.stringify(serializeSnapshot(snapshot))), [b] = time(() => loadSnapshot(s));
    text = s;
    if (i > 4) { exported.push(a); loaded.push(b); }
  }
  out.json = { bytes: Buffer.byteLength(text), export: stats(exported), load: stats(loaded) };

  for (const [name, from, to] of [['approach 0.3 to 0.7, linear', { approach: 0.3 }, { approach: 0.7 }], ['open skew 0 to 2 deg, bounded', { approach: 0.4 }, { approach: 0.4, skewDeg: 2 }]]) {
    const k = motionKeyframes(from, to), runs = [];
    let report;
    for (let i = 0; i < 6; i++) { const [ms, r] = time(() => inspectTrajectory(k.keyframes, defaultPolicy(k.keyframes[0].snapshot), k.motion)); report = r; if (i) runs.push(ms); }
    out.interval[name] = { keyframes: k.keyframes.length, motion: k.motion.type, verdict: report.verdict, ...stats(runs) };
  }
  out.loadAverage.after = load();

  const refused = out.warm.flat.refused + out.warm.curved20.refused;
  if (refused) throw new Error(`${refused} edits were refused, the timing would not cover ${EDITS} edits`);
  mkdirSync(dirname(target), { recursive: true });
  writeFileSync(target, JSON.stringify(out, null, 1) + '\n');
  const line = (name, s) => console.log(`  ${name.padEnd(44)} ${[s.p50, s.p95, s.worst].map((x) => x.toFixed(1).padStart(9)).join('')}   n = ${s.samples}`);
  console.log(`${out.hardware.cpu}, ${out.hardware.cores} cores, ${out.hardware.memoryGB} GB, ${out.hardware.os}, Node ${out.hardware.node}`);
  console.log(`Load average before ${JSON.stringify(loadBefore)}, after ${JSON.stringify(out.loadAverage.after)}`);
  console.log(`\n  ${'ms'.padEnd(44)}       p50      p95    worst`);
  for (const kind of ['flat', 'curved20']) {
    const m = out.meshes[kind], w = out.warm[kind];
    console.log(`  ${kind}: ${m.vertices} vertices, ${m.triangles} triangles`);
    line('cold build, new process', out.cold[kind].firstBuild); line('cold inspection, new process', out.cold[kind].firstInspection);
    line('warm generation', w.generation); line('warm validation (inspect)', w.validation);
  }
  line(`2x sampling (${out.refined.triangles} triangles), generation`, out.refined.generation); line('2x sampling, validation', out.refined.validation);
  line(`JSON export (${(out.json.bytes / 1e6).toFixed(1)} MB)`, out.json.export); line('JSON load', out.json.load);
  for (const [name, s] of Object.entries(out.interval)) line(`interval: ${name}`, s);
  console.log(`  drawing, presentation: ${out.drawing}\nWritten: ${target}`);
  return 0;
}

if (process.argv[2] === '--cold') await cold(); else process.exitCode = await main();
