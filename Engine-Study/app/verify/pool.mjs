// Runs named jobs from verify/jobs.mjs on worker threads. Order of results follows the order of requests.
import { Worker, isMainThread, parentPort } from 'node:worker_threads'; import os from 'node:os'; import { fileURLToPath } from 'node:url';
const me = fileURLToPath(import.meta.url);
if (!isMainThread) { const J = await import('./jobs.mjs'); parentPort.on('message', ({ i, job, arg }) => { const t = performance.now(); try { parentPort.postMessage({ i, ok: J[job](arg), ms: performance.now() - t, rss: process.memoryUsage().rss }); } catch (e) { parentPort.postMessage({ i, error: String(e.stack ?? e).slice(0, 1200) }); } }); }
export function run(list, { size = Math.min(8, Math.max(1, os.cpus().length - 4)), onDone } = {}) {
  return new Promise((ok) => { const out = new Array(list.length); let next = 0, done = 0; const N = Math.min(size, list.length); if (!N) return ok(out);
    for (let w = 0; w < N; w++) { const W = new Worker(me); const give = () => { if (next < list.length) { const i = next++; W.postMessage({ i, ...list[i] }); } else W.terminate(); }; W.on('message', (m) => { out[m.i] = m.error ? { error: m.error } : { ...m.ok, ms: Math.round(m.ms), rss: m.rss }; done++; onDone?.(done, list.length, m); give(); if (done === list.length) ok(out); }); W.on('error', (e) => { console.error('worker failed', e); process.exitCode = 1; }); give(); } });
}
