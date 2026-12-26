// Worker client. One lane holds one running job and at most one waiting job.
// A newer job replaces the waiting one, and the answer of an outdated job is dropped.

export class Lane {
  constructor({ onBusy = () => {}, patience = 1200 } = {}) { this.onBusy = onBusy; this.patience = patience; this.serial = 0; this.running = null; this.waiting = null; this.dropped = 0; }

  /** Resolves to { ok, result, ms } or { stale: true } when a newer job took over. */
  run(kind, payload) {
    const job = { id: ++this.serial, kind, payload };
    const answer = new Promise((resolve) => { job.resolve = resolve; });
    if (this.waiting) this.#drop(this.waiting);
    this.waiting = job;
    if (!this.running) this.#next();
    else {
      this.running.outdated = true;
      // A synchronous inspection cannot be interrupted: a slow one is stopped with its worker.
      clearTimeout(this.timer);
      this.timer = setTimeout(() => { if (this.running?.outdated) { const old = this.running; this.#stop(); this.#drop(old); this.#next(); } }, Math.max(0, this.patience - (performance.now() - this.running.started)));
    }
    this.onBusy(true);
    return answer;
  }

  cancel() {
    if (this.waiting) this.#drop(this.waiting);
    this.waiting = null;
    if (this.running) { const old = this.running; this.#stop(); this.#drop(old); }
    this.onBusy(false);
  }

  get busy() { return !!(this.running || this.waiting); }

  #drop(job) { this.dropped++; job.resolve({ stale: true }); }
  #stop() { this.worker?.terminate(); this.worker = null; this.running = null; }

  #start() {
    const worker = this.worker = new Worker(new URL('./worker.js', import.meta.url), { type: 'module' });
    worker.onmessage = ({ data }) => { if (data.id === this.running?.id) this.#finish(data); };
    worker.onerror = (event) => { event.preventDefault?.(); const message = event.message || 'the inspection worker could not start'; const job = this.running; this.#stop(); if (job) { this.running = job; this.#finish({ ok: false, error: message, ms: null }); } };
  }

  #next() {
    clearTimeout(this.timer);
    const job = this.waiting;
    this.waiting = null;
    if (!job) { this.onBusy(false); return; }
    if (!this.worker) this.#start();
    this.running = job;
    job.started = performance.now();
    this.worker.postMessage({ id: job.id, kind: job.kind, payload: job.payload });
  }

  #finish(data) {
    const job = this.running;
    this.running = null;
    if (job.outdated) this.#drop(job); else job.resolve(data);
    this.#next();
  }
}
