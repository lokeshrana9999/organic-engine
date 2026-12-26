// Runs suite tasks on worker threads and collects their plain results. A crash is reported as a failure, not dropped.
import { Worker, isMainThread, parentPort, workerData } from 'node:worker_threads';
import { availableParallelism } from 'node:os';
import { fileURLToPath } from 'node:url';

if (!isMainThread && workerData?.suiteWorker) {
  const { RUN, reproLine } = await import('./suite.js');
  parentPort.on('message', ({ i, kind, args }) => {
    const t = performance.now(); let result;
    try { result = RUN[kind](args); }
    catch (e) { result = { fixture: args.fixture ?? `negative/${args.name}`, failures: [{ fixture: args.fixture ?? args.name, check: `${kind} trial ran`, count: 1, parameters: { key: args.key }, expected: 'no exception', observed: e.stack?.split('\n').slice(0, 4).join(' | ') ?? String(e), witnessIds: [], repro: reproLine(args.src ?? { case: args.name }) }], refusals: [], checked: 0, edits: 0, byStatus: {} }; }
    parentPort.postMessage({ i, result: { kind, ...result, seconds: (performance.now() - t) / 1000 } });
  });
}
export async function runTasks(tasks, { onDone = () => {} } = {}) {
  const out = new Array(tasks.length), size = Math.max(1, Math.min(tasks.length, availableParallelism())); let next = 0;
  await Promise.all(Array.from({ length: size }, () => new Promise((resolve, reject) => {
    const w = new Worker(fileURLToPath(import.meta.url), { workerData: { suiteWorker: true } }), give = () => { if (next >= tasks.length) { w.terminate().then(resolve, reject); return; } const i = next++; w.postMessage({ i, ...tasks[i] }); };
    w.on('message', ({ i, result }) => { out[i] = result; onDone(tasks[i], result); give(); }); w.on('error', reject); give();
  })));
  return out;
}
