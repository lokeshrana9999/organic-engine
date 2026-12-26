// Core timings: cold build in fresh processes, then 300 warm edits. Run: node scripts/bench.mjs
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { cpus, totalmem } from 'node:os';
import { fileURLToPath } from 'node:url';
import { build } from '../core/index.js';

const root = fileURLToPath(new URL('..', import.meta.url)), load = (name) => JSON.parse(readFileSync(`${root}examples/${name}.json`, 'utf8'));
const pick = (list) => { const s = [...list].sort((a, b) => a - b), q = (p) => +s[Math.min(s.length - 1, Math.ceil(p * s.length) - 1)].toFixed(2); return { p50: q(0.5), p95: q(0.95), worst: q(1) }; };

const coldCode = `const t0 = performance.now(); const { build } = await import(${JSON.stringify(new URL('../core/index.js', import.meta.url).href)});
const d = JSON.parse((await import('node:fs')).readFileSync(${JSON.stringify(`${root}examples/02-beam-bypass.json`)}, 'utf8')); const t1 = performance.now();
const r = build(d.request, d.fixture); console.log(JSON.stringify({ importAndRead: t1 - t0, build: performance.now() - t1, status: r.status }));`;
const cold = Array.from({ length: 7 }, () => JSON.parse(execFileSync(process.execPath, ['--input-type=module', '-e', coldCode], { encoding: 'utf8' })));

function warm(name, sampling) {
  const d = load(name), at = (i) => { const z = -1.1 - 0.4 * Math.sin((2 * Math.PI * i) / 75), q = structuredClone(d.request); q.sampling = sampling; q.route.handles[0][2] = z; q.stations[2].aspect = 1.6 + 0.8 * Math.cos((2 * Math.PI * i) / 50); return q; };
  for (let i = 0; i < 40; i++) build(at(i), d.fixture);
  const rows = [], status = {};
  let mesh = null;
  for (let i = 0; i < 300; i++) { const r = build(at(i), d.fixture); rows.push(r.timing); status[r.status] = (status[r.status] ?? 0) + 1; mesh = r.mesh ?? mesh; }
  return { example: name, sampling, vertices: mesh.positions.length / 3, triangles: mesh.indices.length / 3, edits: rows.length, status,
    ms: { routeSolve: pick(rows.map((t) => t.solve)), meshGeneration: pick(rows.map((t) => t.mesh)), validation: pick(rows.map((t) => t.validate)), measurement: pick(rows.map((t) => t.measure)), total: pick(rows.map((t) => t.total)) } };
}
const report = {
  hardware: { cpu: cpus()[0].model.trim(), logicalCores: cpus().length, memoryGiB: +(totalmem() / 2 ** 30).toFixed(1), node: process.version, platform: `${process.platform} ${process.arch}`, note: 'shared cloud container, no GPU' },
  coldBuildMs: { processes: cold.length, importAndRead: pick(cold.map((c) => c.importAndRead)), build: pick(cold.map((c) => c.build)) },
  warm: [warm('02-beam-bypass', { stations: 80, around: 64 }), warm('06-inspection-cover', { stations: 80, around: 64 }), warm('02-beam-bypass', { stations: 160, around: 128 })],
  drawingAndPresentation: 'Not available in Node. See docs/browser-report.json.',
};
writeFileSync(`${root}docs/bench.json`, `${JSON.stringify(report, null, 1)}\n`);
console.log(JSON.stringify(report.hardware)); console.log('cold', JSON.stringify(report.coldBuildMs));
for (const w of report.warm) console.log(w.example, w.sampling.stations, 'x', w.sampling.around, w.vertices, 'vertices', w.triangles, 'triangles', JSON.stringify(w.status), JSON.stringify(w.ms));
if (!existsSync(`${root}docs/browser-report.json`)) console.log('Run node scripts/browser-check.mjs for drawing and presentation times.');
