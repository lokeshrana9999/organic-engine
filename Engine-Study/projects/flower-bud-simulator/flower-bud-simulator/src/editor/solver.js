// Talks to the workers. One worker answers pose requests; a second runs long background jobs
// (motion scan, curves, coverage) so that it can be stopped without disturbing the pose.
import { hashBytes } from './util.js';
import { makeWorker, solverMode } from './background.js';

export class Solver {
  constructor({ onPose, onBusy, onCrash }) {
    this.onPose = onPose; this.onBusy = onBusy; this.onCrash = onCrash;
    this.seq = 0; this.connections = new Map(); this.calls = new Map(); this.jobs = new Map(); this.waiters = [];
    this.cache = new Map(); this.docKeys = new WeakMap(); this.docCount = 0;
    this.stats = { requested: 0, solved: 0, coalesced: 0, cached: 0 };
    this.#startPose();
  }

  // ---------- poses ----------
  #startPose() {
    this.pose = makeWorker();
    this.pose.onmessage = (e) => this.#onPoseMessage(e.data);
    this.pose.onerror = (e) => { e.preventDefault?.(); this.#crashed(e.message || 'The solver stopped unexpectedly'); };
  }
  #crashed(text) {
    const lost = this.flight;
    this.pose.terminate(); this.flight = null; this.connections.clear();
    this.#startPose();
    for (const c of this.calls.values()) c.fail(new Error(text));
    this.calls.clear();
    this.onCrash?.(text, lost);
    this.#pump();
  }
  #key(doc) { let k = this.docKeys.get(doc); if (!k) this.docKeys.set(doc, k = ++this.docCount); return k; }

  /** Ask for a pose. Only the newest waiting request is kept, so dragging never builds a queue. */
  request(job) {
    this.stats.requested++;
    if (this.waiting) this.stats.coalesced++;
    const hit = this.cache.get(`${this.#key(job.request)}@${job.opening}`);
    if (hit) {
      this.waiting = null; this.stats.cached++;
      this.newest = ++this.seq;
      this.onPose({ ...hit, job, cached: true });
      if (!this.flight) this.#idle();
      return;
    }
    this.waiting = job;
    this.#pump();
  }
  #pump() {
    if (this.flight || !this.waiting) { if (!this.flight) this.#idle(); return; }
    const job = this.waiting; this.waiting = null;
    const seq = ++this.seq;
    this.flight = { job, seq, sent: performance.now() }; this.newest = seq;
    this.onBusy?.(true);
    this.pose.postMessage({ type: 'pose', seq, request: job.request, opening: job.opening, known: [...this.connections.keys()] });
  }
  #idle() { this.onBusy?.(false); for (const w of this.waiters.splice(0)) w(); }
  /** Resolves when nothing is being solved or waiting. */
  settled() { return this.flight || this.waiting ? new Promise((r) => this.waiters.push(r)) : Promise.resolve(); }

  #onPoseMessage(m) {
    if (m.type === 'reply') {
      const call = this.calls.get(m.id); this.calls.delete(m.id);
      this.#learn(m.conn);
      if (m.error) call?.fail(Object.assign(new Error(m.error.message), m.error)); else call?.done(m);
      return;
    }
    if (m.type !== 'pose') return;
    const { job, sent } = this.flight; this.flight = null; this.stats.solved++;
    const answer = this.#answer(m, performance.now() - sent);
    this.#remember(job, answer);
    if (m.seq === this.newest) this.onPose({ ...answer, job });   // a stored pose may have been shown since
    this.#pump();
  }
  #learn(conn) { if (conn && !this.connections.has(conn.hash)) this.connections.set(conn.hash, prepareConnectivity(conn)); }
  #answer(m, roundTrip) {
    this.#learn(m.conn);
    const conn = this.connections.get(m.connHash);
    return { ...m, roundTrip, bundle: m.positions && conn ? { conn, positions: m.positions, hash: hashBytes(m.positions), opening: m.opening } : null };
  }
  #remember(job, answer) {
    this.cache.set(`${this.#key(job.request)}@${job.opening}`, answer);
    if (this.cache.size > 320) this.cache.delete(this.cache.keys().next().value);
  }

  /** False where the page blocks workers and long jobs would freeze it. */
  get inBackground() { return solverMode() !== 'page'; }
  get mode() { return solverMode(); }

  /** Solve poses ahead of playback on spare workers, nearest first. Every pose is a normal, fully checked solve. */
  prefetch(doc, openings, onProgress) {
    this.stopPrefetch();
    if (!this.inBackground) { onProgress?.(); return; }
    const queue = openings.filter((o) => !this.cache.has(`${this.#key(doc)}@${o}`));
    if (!queue.length) { onProgress?.(); return; }
    const count = Math.min(3, Math.max(1, (navigator.hardwareConcurrency || 2) - 2));
    this.pool = Array.from({ length: count }, () => {
      const w = makeWorker(), known = [...this.connections.keys()];
      let current;
      const next = () => { current = queue.shift(); if (current === undefined) { w.terminate(); return; } w.postMessage({ type: 'pose', seq: 0, request: doc, opening: current, known }); };
      w.onmessage = ({ data }) => { this.#remember({ request: doc, opening: current }, this.#answer(data, 0)); onProgress?.(); next(); };
      w.onerror = (e) => { e.preventDefault?.(); w.terminate(); };
      next();
      return w;
    });
  }
  stopPrefetch() { for (const w of this.pool ?? []) w.terminate(); this.pool = null; }
  has(doc, opening) { return this.cache.has(`${this.#key(doc)}@${opening}`); }
  forget() { this.cache.clear(); }

  /** One-off question for the pose worker: snapshots, order report. */
  call(type, payload = {}) {
    const id = ++this.seq;
    return new Promise((done, fail) => {
      this.calls.set(id, { done: (m) => done(m.conn || m.positions ? { ...m, ...this.#answer(m, 0) } : m), fail });
      this.pose.postMessage({ type, id, known: [...this.connections.keys()], ...payload });
    });
  }

  // ---------- background jobs ----------
  /** Start a background job. Starting a job with the same name replaces the running one. */
  background(name, payload, { onProgress, slot = '' } = {}) {
    const type = name; this.cancel(name, slot); name += slot;
    const worker = makeWorker();
    return new Promise((done, fail) => {
      this.jobs.set(name, { worker, stop: () => fail(Object.assign(new Error('cancelled'), { cancelled: true })) });
      worker.onmessage = ({ data }) => {
        if (data.type === 'progress') { onProgress?.(data); return; }
        worker.terminate(); if (this.jobs.get(name)?.worker === worker) this.jobs.delete(name);
        if (data.error) fail(Object.assign(new Error(data.error.message), data.error)); else done(data);
      };
      worker.onerror = (e) => { e.preventDefault?.(); worker.terminate(); this.jobs.delete(name); fail(new Error(e.message || 'Background job failed')); };
      worker.postMessage({ type, id: 1, known: [], ...payload });
    });
  }
  cancel(name, slot = '') {
    name += slot;
    const job = this.jobs.get(name);
    if (!job) return false;
    job.worker.terminate(); this.jobs.delete(name); job.stop();
    return true;
  }
}

/** Data derived once per connectivity: owner of each vertex, rest coordinates (s, v, face), triangles grouped by material. */
function prepareConnectivity(c) {
  const nv = c.restPositions.length / 3, base = c.petals.length;
  const owner = new Uint16Array(nv).fill(base);
  const info = new Float32Array(nv * 3).fill(0);
  c.petals.forEach((p, k) => owner.fill(k, p.vertexStart, p.vertexStart + p.vertexCount));
  const outside = new Uint8Array(nv);
  for (let t = 0; t < c.triangleMaterial.length; t++) for (let i = 0; i < 3; i++) outside[c.indices[3 * t + i]] |= c.triangleMaterial[t] === 1 ? 1 : c.triangleMaterial[t] === 2 ? 2 : 0;
  const rest = c.restPositions;
  c.petals.forEach((p) => {
    // rest pose is the flat blade: x across, y along the spine, z through the thickness
    let y0 = Infinity, y1 = -Infinity, half = 0;
    for (let i = p.vertexStart; i < p.vertexStart + p.vertexCount; i++) { y0 = Math.min(y0, rest[3 * i + 1]); y1 = Math.max(y1, rest[3 * i + 1]); }
    const rows = 32, wide = new Float32Array(rows + 1);
    const row = (y) => Math.min(rows, Math.max(0, Math.round((y - y0) / (y1 - y0) * rows)));
    for (let i = p.vertexStart; i < p.vertexStart + p.vertexCount; i++) { const x = Math.abs(rest[3 * i]); half = Math.max(half, x); const r = row(rest[3 * i + 1]); wide[r] = Math.max(wide[r], x); }
    for (let r = 1; r <= rows; r++) if (!wide[r]) wide[r] = wide[r - 1];
    for (let i = p.vertexStart; i < p.vertexStart + p.vertexCount; i++) {
      info[3 * i] = (rest[3 * i + 1] - y0) / (y1 - y0);
      info[3 * i + 1] = Math.max(-1, Math.min(1, rest[3 * i] / (wide[row(rest[3 * i + 1])] || half || 1)));
      info[3 * i + 2] = outside[i] === 1 ? 0 : outside[i] === 2 ? 1 : 0.5;
    }
  });
  for (let i = 0; i < nv; i++) if (owner[i] === base) info[3 * i + 2] = -1;
  const order = Uint32Array.from(c.triangleMaterial.keys()).sort((a, b) => c.triangleMaterial[a] - c.triangleMaterial[b] || a - b);
  const indices = new Uint32Array(c.indices.length), material = new Uint16Array(order.length);
  order.forEach((t, i) => { material[i] = c.triangleMaterial[t]; for (let k = 0; k < 3; k++) indices[3 * i + k] = c.indices[3 * t + k]; });
  const ringIds = [...new Set(c.petals.map((p) => p.ring))];
  return { ...c, owner, info, sorted: { indices, material }, ringIds, ringCount: ringIds.length, ringOf: c.petals.map((p) => ringIds.indexOf(p.ring)) };
}
