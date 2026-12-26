// Promise interface to the geometry core. Builds run in a worker so the page stays responsive;
// if a worker cannot start (some file:// setups) the same handler runs on the page.
import { createHandler, STATIC_KEYS } from './engineHandler.js';

/* global __BSS_WORKER_SOURCE__ */
function startWorker() {
  if (typeof __BSS_WORKER_SOURCE__ === 'string') {
    const url = URL.createObjectURL(new Blob([__BSS_WORKER_SOURCE__], { type: 'text/javascript' }));
    const worker = new Worker(url);
    return worker;
  }
  return new Worker(new URL('./worker.js', import.meta.url), { type: 'module' });
}

export class Engine {
  mode = 'page';
  #worker = null;
  #local = null;
  #waiting = new Map();
  #next = 1;
  #ready;
  #staticParts = null; // {topologyId, parts}

  constructor() {
    this.#ready = new Promise((done) => {
      const fallback = () => {
        if (this.mode === 'worker') return;
        this.#worker?.terminate();
        this.#worker = null;
        this.#local ??= createHandler();
        done();
      };
      try {
        const worker = startWorker();
        this.#worker = worker;
        const timer = setTimeout(fallback, 8000);
        worker.onmessage = ({ data }) => {
          if (data.ready) { clearTimeout(timer); this.mode = 'worker'; done(); return; }
          const job = this.#waiting.get(data.id);
          this.#waiting.delete(data.id);
          if (data.error) job?.reject(new Error(data.error)); else job?.resolve(data.value);
        };
        worker.onerror = (e) => {
          e.preventDefault?.();
          if (this.mode !== 'worker') { clearTimeout(timer); fallback(); return; }
          for (const job of this.#waiting.values()) job.reject(new Error(e.message || 'The geometry worker stopped'));
          this.#waiting.clear();
        };
      } catch { fallback(); }
    });
  }

  async call(op, args) {
    await this.#ready;
    if (this.#local) {
      await new Promise((r) => setTimeout(r)); // let the page paint first
      return this.#local({ op, args });
    }
    const id = this.#next++;
    return new Promise((resolve, reject) => {
      this.#waiting.set(id, { resolve, reject });
      this.#worker.postMessage({ id, op, args });
    });
  }

  /** @param {{freeze?:boolean, fresh?:boolean}} options */
  async build(request, fixture, options = {}) {
    let result = await this.call('build', { request, fixture, ...options });
    if (result.sharedTopology) {
      if (this.#staticParts?.topologyId !== result.mesh.topologyId) {
        result = await this.call('build', { request, fixture, ...options, resend: true });
      } else {
        Object.assign(result.mesh, this.#staticParts.parts);
      }
      delete result.sharedTopology;
    }
    if (result.mesh) {
      const parts = Object.fromEntries(STATIC_KEYS.map((k) => [k, result.mesh[k]]));
      this.#staticParts = { topologyId: result.mesh.topologyId, parts };
    }
    return result;
  }
}
