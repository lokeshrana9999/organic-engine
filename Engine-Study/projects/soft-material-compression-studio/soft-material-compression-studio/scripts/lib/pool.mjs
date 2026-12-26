import { Worker } from 'node:worker_threads';

/** Runs `{job, args}` items over worker threads; results come back in input order. */
export function runAll(jobs, threads, onDone = () => {}) {
  return new Promise((resolve, reject) => {
    const results = new Array(jobs.length);
    let next = 0, done = 0;
    if (!jobs.length) { resolve(results); return; }
    const workers = Array.from({ length: Math.min(threads, jobs.length) }, () => new Worker(new URL('./worker.mjs', import.meta.url)));
    const stop = () => workers.forEach((w) => w.terminate());
    const feed = (worker) => { if (next < jobs.length) { const id = next++; worker.postMessage({ id, ...jobs[id] }); } };
    for (const worker of workers) {
      worker.on('message', ({ id, value, error }) => {
        // A job that throws is a result of its own, never dropped.
        results[id] = error ? { crashed: error } : value;
        onDone(++done, jobs.length, jobs[id], results[id]);
        if (done === jobs.length) { stop(); resolve(results); } else feed(worker);
      });
      worker.on('error', (error) => { stop(); reject(error); });
      feed(worker);
    }
  });
}
