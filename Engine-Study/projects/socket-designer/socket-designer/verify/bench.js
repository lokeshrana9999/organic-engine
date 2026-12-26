// node verify/bench.js   Mesh size, cold build and 300 warm edits, generation and validation apart. Writes verify/out/bench.json.
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { cpus, totalmem, platform, release } from 'node:os';
import { build, openSession, defaultRequest, importPart, VERSION } from '../src/core/index.js';
import { fileUrl } from './checks.js';
import { FIXTURES, exported, merge } from './suite.js';
import { table } from './run.js';

const EDITS = 300, COLD = 9;
export const stat = (xs) => { const s = xs.slice().sort((a, b) => a - b), q = (p) => s[Math.min(s.length - 1, Math.ceil(p * s.length) - 1)]; return { p50: q(0.5), p95: q(0.95), worst: s[s.length - 1], n: s.length }; };
const hw = { cpu: cpus()[0].model.trim(), logicalCpus: cpus().length, memoryGB: +(totalmem() / 2 ** 30).toFixed(1), os: `${platform()} ${release()}`, node: process.version };
console.log(`Hardware: ${hw.cpu}, ${hw.logicalCpus} logical CPUs, ${hw.memoryGB} GB, ${hw.os}, Node ${hw.node}; core ${VERSION}`);
const out = { schema: 'socket-designer/bench@1', hardware: hw, coreVersion: VERSION, edits: EDITS, fixtures: {} }, rows = [], ms = (x) => x.toFixed(2);

for (const [name, src] of Object.entries(FIXTURES)) {
  const text = [src.panel, src.tube].map((p) => readFileSync(fileUrl(p), 'utf8')), fresh = () => ({ panel: importPart(text[0]), tube: importPart(text[1]) }), one = (out.fixtures[name] = { cold: {}, warm: {} });
  for (const validation of ['full', 'fast']) {
    const cold = { totalMs: [], importMs: [], bindMs: [], generateMs: [], validateMs: [] }; let r;
    for (let i = 0; i < COLD; i++) { const a = performance.now(), fx = fresh(), b = performance.now(); r = build(merge(defaultRequest(fx), { validation }), fx); const c = performance.now(); if (!r.mesh) throw new Error(`${name}: default request was refused: ${r.status} ${r.reasons[0]?.code}`); cold.importMs.push(b - a); cold.totalMs.push(c - b); for (const k of ['bindMs', 'generateMs', 'validateMs']) cold[k].push(r.timings[k]); }
    one.mesh = { vertices: r.mesh.vertexIds.length, triangles: r.mesh.triangles.length / 3 }; one.cold[validation] = { firstInProcessMs: cold.totalMs[0], ...Object.fromEntries(Object.entries(cold).map(([k, v]) => [k, stat(v)])) };
    const fx = fresh(), d = defaultRequest(fx), s = openSession(fx, merge(d, { validation })), warm = { generateMs: [], validateMs: [], totalMs: [] }; let refused = 0, exportMs = [];
    for (let i = 0; i < EDITS; i++) { const a = (2 * Math.PI * i) / 60, patch = { sideBias: d.sideBias + 0.8 * Math.sin(a), tiltDeg: d.tiltDeg + 1.5 * Math.sin(1.7 * a), length: d.length + 0.8 * (1 - Math.cos(a)), flex: { amplitude: 0.5 * (1 - Math.cos(0.9 * a)), rockDeg: 0.5 * Math.sin(1.3 * a) } }, t = performance.now(), e = s.edit(patch); warm.totalMs.push(performance.now() - t); warm.generateMs.push(e.timings.generateMs); warm.validateMs.push(e.timings.validateMs); if (!e.mesh) refused++; else if (i % 30 === 0) { const x = performance.now(); exported(e); exportMs.push(performance.now() - x); } }
    one.warm[validation] = { ...Object.fromEntries(Object.entries(warm).map(([k, v]) => [k, stat(v)])), refused, snapshotRoundTripMs: stat(exportMs) };
    rows.push([name, one.mesh.vertices, one.mesh.triangles, validation, ms(one.cold[validation].firstInProcessMs), ms(one.cold[validation].totalMs.p50), ...['generateMs', 'validateMs', 'totalMs'].map((k) => { const q = one.warm[validation][k]; return `${ms(q.p50)} / ${ms(q.p95)} / ${ms(q.worst)}`; }), refused]);
  }
}
console.log(`\nTimes in ms. Warm columns are p50 / p95 / worst over ${EDITS} edits; cold p50 is over ${COLD} builds from fresh objects.`);
table(['fixture', 'vertices', 'triangles', 'validation', 'cold first', 'cold p50', 'warm generation', 'warm validation', 'warm whole edit', 'refused'], rows);

const file = fileUrl('verify/out/browser.json'); let b = null; if (existsSync(file)) try { b = JSON.parse(readFileSync(file, 'utf8')); } catch { /* unreadable counts as unavailable */ }
out.presentation = { source: b ? 'verify/out/browser.json' : null, drawMs: b?.drawMs ?? 'unavailable', presentedMs: b?.presentedMs ?? 'unavailable', renderer: b?.renderer ?? null, reportDate: b?.date ?? null, browserChecksPassed: b?.ok ?? null };
const show = (x) => (x && typeof x === 'object' && Number.isFinite(x.p50) ? `${ms(x.p50)} / ${ms(x.p95)} / ${ms(x.worst)}` : 'unavailable (run npm run test:browser first)');
console.log(`\nDrawing (browser, p50 / p95 / worst): ${show(b?.drawMs)}\nMeasured presentation (browser):      ${show(b?.presentedMs)}${b?.renderer ? `\nRenderer: ${b.renderer}` : ''}`);
if (b) console.log(`Browser report from ${b.date}${b.ok === false ? `; NOTE: that run had ${b.failed} failed checks, so its timings are provisional` : ''}`);
mkdirSync(fileUrl('verify/out'), { recursive: true }); writeFileSync(fileUrl('verify/out/bench.json'), JSON.stringify(out, null, 1)); console.log('wrote verify/out/bench.json');
