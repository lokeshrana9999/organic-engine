// Turns the design into core requests, builds poses while editing and verifies them once input settles.
import { build, createSample, defaultRequest, pressSurface, sampleKinds, sharedMotionRequest } from '../core/index.js';

const SETTLE_MS = 140;
export const SIDES = ['A', 'B'];

function sameMesh(a, b) {
  const equal = (p, q) => p.length === q.length && p.every((v, i) => v === q[i]);
  return equal(a.mesh.positions, b.mesh.positions) && equal(a.mesh.indices, b.mesh.indices);
}

/** Full validation in a module worker; from a single file the worker source is inlined. */
class Verifier {
  #worker = null;
  #sent = new WeakMap();
  #waiting = new Map();
  #count = 0;

  constructor() {
    try {
      this.#worker = typeof INLINE_WORKER === 'string'
        ? new Worker(URL.createObjectURL(new Blob([INLINE_WORKER], { type: 'text/javascript' })))
        : new Worker(new URL('./validate-worker.js', import.meta.url), { type: 'module' });
      this.#worker.onmessage = ({ data }) => {
        const { resolve, reject } = this.#waiting.get(data.id);
        this.#waiting.delete(data.id);
        if (data.error) reject(new Error(data.error));
        else resolve(data);
      };
      this.#worker.onerror = (event) => {
        event.preventDefault();
        this.#abandonWorker();
      };
    } catch {
      this.#worker = null;
    }
  }

  get place() {
    return this.#worker ? 'worker' : 'main thread';
  }

  /** Workers can be refused by the page's origin; finish outstanding jobs here instead. */
  #abandonWorker() {
    this.#worker = null;
    for (const job of this.#waiting.values()) this.#runHere(job.request, job.fixture).then(job.resolve, job.reject);
    this.#waiting.clear();
  }

  async #runHere(request, fixture) {
    await new Promise((resolve) => setTimeout(resolve, 20));
    const started = performance.now();
    const result = build(request, fixture, { validation: 'full' });
    return { result, ms: performance.now() - started };
  }

  run(request, fixture) {
    if (!this.#worker) return this.#runHere(request, fixture);
    if (!this.#sent.has(fixture)) {
      this.#sent.set(fixture, `f${++this.#count}`);
      this.#worker.postMessage({ key: this.#sent.get(fixture), fixture });
    }
    const id = ++this.#count;
    return new Promise((resolve, reject) => {
      this.#waiting.set(id, { resolve, reject, request, fixture });
      this.#worker.postMessage({ id, key: this.#sent.get(fixture), request });
    });
  }
}

export class Engine {
  #builtIn = new Map();
  #imported = new Map();
  #frame = 0;
  #settle = 0;
  #busy = false;
  #idle = [];

  constructor(onChange) {
    this.onChange = onChange;
    this.verifier = new Verifier();
    this.slots = Object.fromEntries(SIDES.map((name) => [name, { name, key: '', attempt: null, pose: null, verified: null, buildMs: null, verifyMs: null }]));
  }

  /** Register a loaded fixture and return its shape name. A different mesh with a known ID gets its own entry. */
  importFixture(fixture) {
    let key = fixture.id;
    for (let n = 2; this.#imported.has(key) && !sameMesh(this.#imported.get(key), fixture); n++) key = `${fixture.id} (${n})`;
    if (!this.#imported.has(key)) this.#imported.set(key, fixture);
    return `import:${key}`;
  }

  /** [shape name, fixture] for everything imported so far. */
  importedFixtures() {
    return [...this.#imported].map(([key, fixture]) => [`import:${key}`, fixture]);
  }

  /** Shape choice for a loaded fixture: the matching built-in sample, or a new import. */
  shapeOf(fixture) {
    const level = fixture.refinement?.level ?? 0;
    const shape = fixture.id.replace(/-L\d+$/, '');
    if (sampleKinds.includes(shape) && level <= 1) {
      if (sameMesh(this.fixtureFor({ shape, level }), fixture)) return { shape, level };
    }
    return { shape: this.importFixture(fixture), level: 0 };
  }

  /** The fixture a sample design refers to. */
  fixtureFor(sample) {
    if (sample.shape.startsWith('import:')) return this.#imported.get(sample.shape.slice(7));
    const key = `${sample.shape}/${sample.level}`;
    if (!this.#builtIn.has(key)) this.#builtIn.set(key, createSample(sample.shape, { level: sample.level }));
    return this.#builtIn.get(key);
  }

  setDesign(design) {
    this.design = design;
    if (!this.#frame) this.#frame = requestAnimationFrame(() => this.#buildAll());
  }

  /** Requests for both samples at one phase: the press travels the same distance in mm for A and B. */
  requests(design = this.design, phase = design.motion.phase) {
    const fixtures = Object.fromEntries(SIDES.map((name) => [name, this.fixtureFor(design.samples[name])]));
    const own = (name) => {
      const { model, base, spread, stops, volume, recovery, minThickness } = design.samples[name];
      return defaultRequest({ ...design.motion, phase, model, base, spread, stops, volume, recovery, minThickness });
    };
    const a = own('A');
    const shared = sharedMotionRequest(a, fixtures.A, fixtures.B).b;
    return { A: { request: a, fixture: fixtures.A }, B: { request: { ...own('B'), compression: shared.compression }, fixture: fixtures.B } };
  }

  #buildAll() {
    this.#frame = 0;
    const requests = this.requests();
    for (const name of SIDES) this.#build(this.slots[name], requests[name]);
    this.onChange();
    clearTimeout(this.#settle);
    this.#settle = setTimeout(() => this.#verify(), SETTLE_MS);
  }

  #build(slot, { request, fixture }) {
    const key = JSON.stringify(request);
    if (slot.key === key && slot.fixture === fixture) return;
    slot.key = key;
    slot.fixture = fixture;
    const started = performance.now();
    const result = build(request, fixture, { validation: 'fast' });
    slot.buildMs = performance.now() - started;
    slot.verifyMs = null;
    this.#accept(slot, result, fixture);
  }

  /** Adopt a result. A failed one is reported while the last valid pose stays on display. */
  #accept(slot, result, fixture) {
    slot.attempt = result;
    if (result.status === 'ok') {
      slot.pose = { result, fixture, press: pressSurface(result.request, fixture), stale: false };
      if (result.verification === 'verified') slot.verified = slot.pose;
    } else if (slot.pose) slot.pose = { ...slot.pose, stale: true };
  }

  /** Verify whatever is on display, one job at a time, until nothing is left unverified. */
  async #verify() {
    if (this.#busy) return;
    this.#busy = true;
    try {
      for (let next = this.#unverified(); next; next = this.#unverified()) await this.#verifyPose(next.slot, next.pose);
    } finally {
      this.#busy = false;
    }
    if (this.idle) for (const resolve of this.#idle.splice(0)) resolve();
  }

  async #verifyPose(slot, pose) {
    const { result, ms } = await this.verifier.run(pose.result.request, pose.fixture);
    if (slot.pose !== pose) return; // Newer input replaced this pose while it was being checked.
    if (!pose.stale) {
      slot.verifyMs = ms;
      this.#accept(slot, result, pose.fixture);
    } else if (result.status === 'ok') slot.pose = slot.verified = { ...pose, result };
    // A pose that fails its full check is not valid either: go back to the last verified one.
    if (result.status !== 'ok') slot.pose = slot.verified && { ...slot.verified, stale: true };
    this.onChange();
  }

  #unverified() {
    for (const slot of Object.values(this.slots)) {
      if (slot.pose && slot.pose.result.verification === 'unverified') return { slot, pose: slot.pose };
    }
    return null;
  }

  get idle() {
    return !this.#frame && !this.#busy && !this.#unverified();
  }

  whenIdle() {
    return this.idle ? Promise.resolve() : new Promise((resolve) => this.#idle.push(resolve));
  }

  /** One full build away from the interface. */
  verify(request, fixture) {
    return this.verifier.run(request, fixture);
  }

  /** Fully checked results for both samples over a list of phases of the current design. */
  async sweep(phases, onProgress) {
    const { design } = this;
    const out = [];
    for (const [i, phase] of phases.entries()) {
      const requests = this.requests(design, phase);
      const entry = { phase };
      for (const name of SIDES) {
        const { request, fixture } = requests[name];
        entry[name] = { request, result: (await this.verify(request, fixture)).result };
      }
      out.push(entry);
      onProgress((i + 1) / phases.length);
    }
    return out;
  }
}
