// Editor state: the request being edited, its history, the last good leaf and the latest attempt.
import { defaultFixture, defaultRequest } from '../core/index.js';
import { Engine } from './engine.js';

const clone = (x) => structuredClone(x);
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const HISTORY_LIMIT = 200;

/** A muted layer is never shown; once any layer is soloed, only soloed layers are. Same rule as the core. */
export const isShown = (layer, layers) => layer.visible && (layer.solo || !layers.some((l) => l.solo));
const SETTLE_DELAY = 130; // ms of quiet before the full build

export class App extends EventTarget {
  engine = new Engine();
  fixture = defaultFixture();
  request = defaultRequest();
  title = null;         // name shown on the sheet label
  result = null;        // last valid result; this is what is displayed
  goodRequest = null;   // request that produced it, with its leaf and name
  goodFixture = null;
  goodTitle = null;
  attempt = null;       // latest finished build, which may have been refused
  rebind = null;        // quiet note about the last re-fit of the mesh
  phase = 'starting';   // starting | shaping | checking | idle
  layerId = null;
  branchId = null;
  view = {
    surface: 'geometry', look: 'natural', landmarks: true, compare: false, section: false, grazing: false, diagnostics: true, hold: false,
    lightAzimuth: 125, cut: { u: 0.45, v: 0, angle: 0, cutAway: false },
  };
  tool = 'move';
  brush = { mode: 'raised', radius: 2.5, height: 0.6 };
  timings = { live: [], settle: [] };

  #history = [];
  #at = -1;
  #revision = 0;
  #wantLive = false; #wantSettle = false; #running = false; #timer = 0; #fresh = false;
  #waiters = [];
  #saved = null;        // what was last saved or opened

  start() {
    this.layerId = this.#firstLayer();
    this.#push('Start');
    this.markSaved();
    this.#wantSettle = true;
    this.#pump();
  }

  emit(type, detail) { this.dispatchEvent(new CustomEvent(type, { detail })); }
  on(types, fn) { for (const t of types.split(' ')) this.addEventListener(t, fn); }

  #content() { return JSON.stringify([this.request, this.fixture]); }
  markSaved() { this.#saved = this.#content(); }
  get unsaved() { return this.#saved !== null && this.#content() !== this.#saved; }
  /** False while the leaf on screen is still the previous one, because the new one was refused. */
  get showsOwnLeaf() { return !this.goodFixture || this.goodFixture === this.fixture; }
  get shownTitle() { return this.goodRequest ? this.goodTitle ?? this.goodFixture.name : this.title ?? this.fixture.name; }

  // ---- edits -------------------------------------------------------------

  /** Preview while a control is held. Connectivity stays frozen. */
  live(change) {
    const next = clone(this.request);
    change(next);
    this.request = next;
    this.#revision++;
    this.#wantLive = true; this.#wantSettle = false;
    clearTimeout(this.#timer);
    this.phase = 'shaping';
    this.emit('request');
    this.#pump();
    return this;
  }

  /** Finish a change: one undo step, then a full build with every check. */
  commit(label, change = () => {}) {
    const next = clone(this.request);
    change(next);
    this.request = next;
    this.#revision++;
    this.#push(label);
    return this.#settleSoon();
  }

  #push(label) {
    const top = this.#history[this.#at];
    if (top && same(top.request, this.request) && top.fixture === this.fixture) return;
    this.#history.length = this.#at + 1;
    this.#history.push({ label, request: clone(this.request), fixture: this.fixture, title: this.title });
    if (this.#history.length > HISTORY_LIMIT) this.#history.shift();
    this.#at = this.#history.length - 1;
  }

  #settleSoon(delay = SETTLE_DELAY) {
    this.#wantLive = false;
    this.phase = 'checking';
    clearTimeout(this.#timer);
    this.#timer = setTimeout(() => { this.#wantSettle = true; this.#pump(); }, delay);
    this.#tidySelection();
    this.emit('request'); this.emit('history');
    return this.settled();
  }

  /** Resolves once the latest edit has been built and checked. */
  settled() { return this.phase === 'idle' ? Promise.resolve(this.attempt) : new Promise((r) => this.#waiters.push(r)); }

  get canUndo() { return this.#at > 0; }
  get canRedo() { return this.#at < this.#history.length - 1; }
  get undoLabel() { return this.canUndo ? this.#history[this.#at].label : null; }
  get redoLabel() { return this.canRedo ? this.#history[this.#at + 1].label : null; }

  undo() { if (this.canUndo) { this.#at--; return this.#restore(); } }
  redo() { if (this.canRedo) { this.#at++; return this.#restore(); } }

  #restore() {
    const entry = this.#history[this.#at];
    const changedLeaf = entry.fixture !== this.fixture;
    this.request = clone(entry.request);
    this.fixture = entry.fixture;
    this.title = entry.title;
    this.#revision++;
    if (changedLeaf) { this.#fresh = true; this.emit('fixture'); }
    return this.#settleSoon(0);
  }

  /** Replace leaf and recipe together, as one undo step. */
  load({ request, fixture = this.fixture, title = null, label = 'Open' }) {
    const changedLeaf = !same(fixture, this.fixture), clean = !this.unsaved;
    this.request = clone(request);
    if (changedLeaf) { this.fixture = clone(fixture); this.#fresh = true; }
    this.title = title;
    this.layerId = this.#firstLayer(); this.branchId = null;
    this.#revision++;
    this.#push(label);
    if (clean) this.markSaved(); // nothing of the user's own is at stake
    if (changedLeaf) this.emit('fixture');
    this.emit('selection');
    return this.#settleSoon(0);
  }

  /** Go back to the settings of the leaf that is still on screen. */
  backToGood() {
    if (!this.goodRequest) return undefined;
    if (!this.showsOwnLeaf) return this.load({ request: this.goodRequest, fixture: this.goodFixture, title: this.goodTitle, label: 'Return to last good leaf' });
    this.title = this.goodTitle;
    return this.commit('Return to last good leaf', (r) => { for (const k of Object.keys(r)) delete r[k]; Object.assign(r, clone(this.goodRequest)); });
  }

  // ---- building ----------------------------------------------------------

  async #pump() {
    if (this.#running || !(this.#wantLive || this.#wantSettle)) return;
    this.#running = true;
    const live = this.#wantLive && !this.#wantSettle && !this.#fresh;
    if (this.#wantLive && !live && !this.#wantSettle) this.#wantSettle = true;
    const revision = this.#revision;
    this.#wantLive = false;
    if (!live) this.#wantSettle = false;
    const request = live ? { ...this.request, checks: { ...this.request.checks, selfIntersection: false } } : clone(this.request);
    const asked = clone(this.request), fixture = this.fixture, title = this.title, fresh = this.#fresh;
    this.#fresh = false;
    const t0 = performance.now();
    let result;
    try {
      result = await this.engine.build(request, fixture, live ? { freeze: true } : { fresh });
    } catch (err) {
      result = { status: 'numerical-failure', ok: false, mesh: null, rejected: null, diagnostics: [{ code: 'STOPPED', severity: 'error', message: err.message, layers: [], witness: {} }], metrics: {}, networks: {}, landmarks: [], timings: {} };
    }
    const ms = performance.now() - t0;
    const log = this.timings[live ? 'live' : 'settle'];
    log.push(ms); if (log.length > 300) log.shift();
    this.#running = false;

    if (fixture === this.fixture && (live || revision === this.#revision)) {
      this.attempt = { ...result, live };
      if (result.ok && result.mesh) {
        this.result = result; this.goodRequest = asked; this.goodFixture = fixture; this.goodTitle = title;
        if (!live) this.rebind = result.rebinds ?? null;
      }
      const done = !this.#wantLive && !this.#wantSettle && revision === this.#revision && !live;
      if (done) this.phase = 'idle';
      this.emit('result', { live, ok: !!result.ok });
      if (done) for (const r of this.#waiters.splice(0)) r(this.attempt);
    }
    this.#pump();
  }

  // ---- selection and view ------------------------------------------------

  layer(id = this.layerId, request = this.request) { return request.layers.find((l) => l.id === id) ?? null; }
  layerName = (id) => this.layer(id)?.name ?? id;

  #firstLayer() { const { layers } = this.request; return (layers.find((l) => l.type === 'veins') ?? layers[0])?.id ?? null; }

  #tidySelection() {
    if (!this.layer()) { this.layerId = this.#firstLayer(); this.branchId = null; this.emit('selection'); }
  }

  select(layerId, branchId = null) {
    if (layerId === this.layerId && branchId === this.branchId) return;
    this.layerId = layerId; this.branchId = branchId;
    this.emit('selection');
  }

  setView(patch) { this.view = { ...this.view, ...patch, cut: { ...this.view.cut, ...patch.cut } }; this.emit('view', patch); }
  setTool(tool) { if (tool !== this.tool) { this.tool = tool; this.emit('tool'); } }
}
