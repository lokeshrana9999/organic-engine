// npm run bench   Mesh size, cold build in fresh processes, 300 warm edits split into generation and
// validation. Browser numbers come from verify/out/browser.json when a browser run has written it.
import { execFileSync } from 'node:child_process';
import { readFileSync, writeFileSync, mkdirSync, existsSync } from 'node:fs';
import { cpus, totalmem, platform, release, loadavg, availableParallelism } from 'node:os';
import { build, createSession } from '../core/index.js';

const here = (p) => new URL(p, import.meta.url), core = here('../core/index.js').href, f = (v) => v.toFixed(1).padStart(8);
const stats = (a) => { const s = [...a].sort((x, y) => x - y), q = (p) => s[Math.min(s.length - 1, Math.ceil(p * s.length) - 1)]; return { p50: q(0.5), p95: q(0.95), worst: s.at(-1) }; };
const hardware = { cpu: cpus()[0]?.model.trim(), cores: availableParallelism(), clockMHz: cpus()[0]?.speed || null, memoryGB: +(totalmem() / 2 ** 30).toFixed(1), os: `${platform()} ${release()}`, node: process.version, loadBefore: loadavg()[0] };
const script = `const t0 = performance.now(); const { build } = await import(${JSON.stringify(core)}); const t1 = performance.now(); const r = build({}, {}); const t2 = performance.now(); console.log(JSON.stringify({ load: t1 - t0, build: t2 - t1, status: r.status, ...r.timings }));`;
const cold = Array.from({ length: 10 }, () => { const t = performance.now(), o = JSON.parse(execFileSync(process.execPath, ['--input-type=module', '-e', script], { encoding: 'utf8' })); return { ...o, process: performance.now() - t }; });
const coldReport = Object.fromEntries(['load', 'build', 'generation', 'validation', 'process'].map((k) => [k, stats(cold.map((c) => c[k]))]));

function warm(refine) { // 300 different edits of one session: ten controls in turn, each on a slow wave
  const s = createSession({ sampling: { refine } }, {}), wave = (i, a, b, p) => a + (b - a) * (0.5 + 0.5 * Math.sin(i * p)), edits = [
    (i) => ({ request: { route: { wrap: wave(i, 60, 200, 0.31) } } }), (i) => ({ request: { controls: { curlLeft: wave(i, -40, 60, 0.23) } } }), (i) => ({ request: { controls: { curlRight: wave(i, -40, 60, 0.19) } } }), (i) => ({ request: { controls: { cup: wave(i, 0, 40, 0.17) } } }), (i) => ({ request: { controls: { tipBend: wave(i, -60, 60, 0.29) } } }),
    (i) => ({ request: { controls: { rootBend: wave(i, -15, 15, 0.13) } } }), (i) => ({ fixture: { branch: { radius: wave(i, 10, 20, 0.11) } } }), (i) => ({ fixture: { branch: { yaw: wave(i, -12, 12, 0.27) } } }), (i) => ({ fixture: { branch: { center: [wave(i, 55, 70, 0.21), -22, 0] } } }), (i) => ({ fixture: { branch: { oval: wave(i, 0.75, 1, 0.07) } } }),
  ];
  for (let i = 0; i < 20; i++) s.edit(edits[i % 10](i + 1000)); // warm-up, not counted
  const total = [], generation = [], validation = [], status = {}; for (let i = 0; i < 300; i++) { const e = edits[i % 10](i), t = performance.now(), r = s.edit(e); total.push(performance.now() - t); generation.push(r.timings.generation); validation.push(r.timings.validation); status[r.status] = (status[r.status] || 0) + 1; }
  return { edits: 300, status, total: stats(total), generation: stats(generation), validation: stats(validation) };
}
const size = (refine) => { const m = build({ sampling: { refine } }, {}).mesh; return { topology: m.topology, vertices: m.positions.length / 3, triangles: m.indices.length / 3 }; };
const report = { version: 1, hardware, mesh: { baseline: size(1), doubleSampling: size(2) }, coldBuild: { runs: cold.length, milliseconds: coldReport }, warm: { baseline: warm(1), doubleSampling: warm(2) } };
let browser = 'unavailable'; if (existsSync(here('./out/browser.json'))) { try { browser = JSON.parse(readFileSync(here('./out/browser.json'), 'utf8')); } catch (e) { browser = `unavailable (verify/out/browser.json is unreadable: ${e.message})`; } }
Object.assign(report, { browser, hardware: { ...hardware, loadAfter: loadavg()[0] } }); mkdirSync(here('./out/'), { recursive: true }); writeFileSync(here('./out/bench.json'), JSON.stringify(report, null, 1));

console.log(`Hardware: ${hardware.cpu}, ${hardware.cores} cores, ${hardware.memoryGB} GB, ${hardware.os}, Node ${hardware.node}; load average ${hardware.loadBefore.toFixed(2)}`);
for (const [k, m] of Object.entries(report.mesh)) console.log(`Mesh ${k}: ${m.vertices} vertices, ${m.triangles} triangles (${m.topology})`);
const table = (title, rows) => { console.log(`\n${title}\n${'milliseconds'.padEnd(26)}     p50     p95   worst`); for (const [n, v] of rows) console.log(`  ${n.padEnd(24)}${f(v.p50)}${f(v.p95)}${f(v.worst)}`); };
table(`Cold, ${cold.length} fresh processes`, [['load the module', coldReport.load], ['first build', coldReport.build], ['  generation', coldReport.generation], ['  validation', coldReport.validation], ['whole Node process', coldReport.process]]);
for (const [k, w] of Object.entries(report.warm)) table(`300 warm edits, ${k} (${Object.entries(w.status).map((e) => e.reverse().join(' ')).join(', ')})`, [['whole edit', w.total], ['  generation', w.generation], ['  validation', w.validation]]);
console.log(`\nBrowser drawing and presentation: ${typeof browser === 'string' ? browser : `from verify/out/browser.json\n${JSON.stringify(browser, null, 1).slice(0, 3000)}`}`);
