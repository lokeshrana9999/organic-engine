// Mesh size, cold build time and 300 warm edits. Run: node verify/bench.mjs   Writes verify/bench.json.
import { spawnSync } from 'node:child_process';
import { writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { hardware, source } from './lib/report.mjs';

const CORE = new URL('../src/core/index.js', import.meta.url).href;
if (process.argv.includes('--cold')) {
  const t0 = performance.now(), core = await import(CORE), t1 = performance.now();
  const r = core.build(core.defaultRequest(), core.defaultFixture());
  console.log(JSON.stringify({ load: t1 - t0, build: performance.now() - t1, generate: r.timings.generate, validate: r.timings.validate }));
  process.exit(0);
}
const core = await import(CORE), fx = core.defaultFixture(), q = core.defaultRequest();
const stats = (a) => { const s = [...a].sort((x, y) => x - y), p = (f) => s[Math.min(s.length - 1, Math.ceil(f * s.length) - 1)]; return { p50: +p(0.5).toFixed(2), p95: +p(0.95).toFixed(2), worst: +s.at(-1).toFixed(2) }; };
const cold = Array.from({ length: 7 }, () => JSON.parse(spawnSync(process.execPath, [fileURLToPath(import.meta.url), '--cold'], { encoding: 'utf8' }).stdout));

// An edit sequence like dragging sliders: 30 steps on each of ten scalars, connectivity frozen.
const has = (type) => q.layers.findIndex((l) => l.type === type), v = has('veins');
const drag = [['tipCurl', (t) => 90 * t], ['widthRight', (t) => 23 + 15 * t], ['widthLeft', (t) => 23 - 5 * t], ['fullnessLeft', (t) => 0.5 * t], ['fullnessRight', (t) => -0.5 * t], ['waviness', (t) => 1.5 * t], ['length', (t) => 100 + 20 * t], ['angle', (t) => 40 + 10 * t], ['strength', (t) => 0.45 + 0.3 * t], ['spacingVariation', (t) => 0.5 * t]];
function edits(freeze, count) {
  let prev = core.build(q, fx); const total = [], generate = [], validate = []; let blocked = 0;
  for (let i = 0; i < count; i++) {
    const [name, f] = drag[Math.floor((i * drag.length) / count)], per = count / drag.length, t = Math.sin((Math.PI * ((i % per) + 1)) / (per + 1)), r = structuredClone(q), val = f(t);
    if (name === 'strength') r.layers[v].strength = val; else if (name === 'angle' || name === 'spacingVariation') r.layers[v].params[name] = val; else r.form[name] = val;
    const t0 = performance.now(), x = core.build(r, fx, freeze ? { previous: prev, freeze: true } : { previous: prev }); total.push(performance.now() - t0);
    generate.push(x.timings.generate); validate.push(x.timings.validate); if (x.mesh) prev = x; else blocked++;
  }
  return { edits: count, blocked, total: stats(total), generate: stats(generate), validate: stats(validate) };
}
const r = core.build(q, fx);
const report = {
  title: 'Benchmark of the core', date: new Date().toISOString(), source: source(), hardware: hardware(), units: 'ms',
  mesh: { request: 'defaultRequest()', status: r.status, vertices: r.mesh.positions.length / 3, triangles: r.mesh.indices.length / 3 },
  cold: { note: 'first build in a new process, 7 processes', loadModule: stats(cold.map((c) => c.load)), build: stats(cold.map((c) => c.build)), generate: stats(cold.map((c) => c.generate)), validate: stats(cold.map((c) => c.validate)) },
  warmFrozen: { note: '300 slider-like edits, connectivity frozen, one process', ...edits(true, 300) },
  warmRebuilt: { note: '60 of the same edits with new connectivity each time', ...edits(false, 60) },
  drawing: 'not measured here: see verify/browser-report.json', presentation: 'not measured here: see verify/browser-report.json',
};
writeFileSync(new URL('./bench.json', import.meta.url), JSON.stringify(report, null, 1) + '\n');
console.log(`${report.hardware.cpu}, ${report.hardware.threads} threads, ${report.hardware.memoryGB} GB, ${report.hardware.platform}, Node ${report.hardware.node}`);
console.log(`Mesh: ${report.mesh.vertices} vertices, ${report.mesh.triangles} triangles, status ${report.mesh.status}\n`);
const row = (n, s) => console.log(`${n.padEnd(34)}${[s.p50, s.p95, s.worst].map((x) => String(x).padStart(10)).join('')}`);
console.log(`${'milliseconds'.padEnd(34)}${['p50', 'p95', 'worst'].map((x) => x.padStart(10)).join('')}`);
for (const [n, g] of [['cold build', { total: report.cold.build, generate: report.cold.generate, validate: report.cold.validate }], [`${report.warmFrozen.edits} warm edits, frozen`, report.warmFrozen], [`${report.warmRebuilt.edits} warm edits, new connectivity`, report.warmRebuilt]]) { row(n, g.total); row('  generation', g.generate); row('  validation', g.validate); }
console.log(`\nBlocked edits: ${report.warmFrozen.blocked} frozen, ${report.warmRebuilt.blocked} rebuilt. Drawing and presentation: node verify/browser.mjs`);
