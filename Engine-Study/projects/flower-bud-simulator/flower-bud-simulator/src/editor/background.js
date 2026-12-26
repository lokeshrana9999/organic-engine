// Starts the solver in the background. Some pages that embed the editor, such as file previews, block workers made
// from a blob or block workers altogether, so each way is tried in turn; the last one solves on the page itself.
import { createHost } from './host.js';

const READY_WITHIN = 5000;
const source = () => globalThis.__FLOWER_WORKER_SOURCE__;

function fromBlob() {
  const url = URL.createObjectURL(new Blob([source()], { type: 'text/javascript' }));
  try { return new Worker(url); } finally { URL.revokeObjectURL(url); }
}
const fromData = () => new Worker(`data:text/javascript;charset=utf-8,${encodeURIComponent(source())}`);
const fromFile = () => new Worker(new URL('./worker.js', import.meta.url), { type: 'module' });

/** Same interface as a Worker. Each message waits its turn so that the page can redraw in between. */
function onPage() {
  let alive = true;
  const w = { postMessage(m) { const copy = structuredClone(m); setTimeout(() => { if (alive) answer(copy); }); }, terminate() { alive = false; } };
  const send = (data) => setTimeout(() => { if (alive) w.onmessage?.({ data }); });
  const answer = createHost(send);
  send({ type: 'ready' });
  return w;
}

const ways = source() ? [['blob', fromBlob], ['data', fromData], ['page', onPage]] : [['file', fromFile], ['page', onPage]];
let current = 0;

/** How the solver runs: 'file', 'blob' or 'data' in a worker, 'page' without one. */
export const solverMode = () => ways[current][0];

export function makeWorker() {
  let inner = null, ready = false, dead = false, waiting = [], timer;
  const outer = {
    onmessage: null, onerror: null,
    postMessage(m) { if (ready) inner.postMessage(m); else waiting.push(m); },
    terminate() { dead = true; clearTimeout(timer); inner?.terminate(); },
  };
  const start = (way) => {
    current = Math.max(current, way); way = current;
    const next = () => { clearTimeout(timer); inner?.terminate(); inner = null; start(way + 1); };
    const last = way === ways.length - 1;
    try { inner = ways[way][1](); } catch (e) { if (last) throw e; next(); return; }
    const mine = inner;
    if (!last) timer = setTimeout(() => { if (mine === inner && !ready) next(); }, READY_WITHIN);
    mine.onmessage = (e) => {
      if (dead || mine !== inner) return;
      if (e.data.type !== 'ready') { outer.onmessage?.(e); return; }
      clearTimeout(timer); ready = true;
      for (const m of waiting.splice(0)) mine.postMessage(m);
    };
    mine.onerror = (e) => {
      if (dead || mine !== inner) return;
      if (ready || last) { outer.onerror?.(e); return; }
      e.preventDefault?.(); next();
    };
  };
  start(current);
  return outer;
}
