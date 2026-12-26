// Editing state: fixture, session, last valid result, undo history, presets and snapshots.
// No DOM and no Three.js here; the UI listens for "change" events.
import * as core from '../src/core/index.js';

export const BIND_FIELDS = ['correspondence', 'sampling', 'repair'];
export const PRESET_SCHEMA = 'socket-designer/preset@1';
export const CASE_SCHEMA = 'socket-designer/case@1';
const STORAGE_KEY = 'socket-designer.presets';

export const FIXTURES = {
  round: { label: 'Round', note: 'Matching sample counts', panel: 'fixtures/round.panel.json', tube: 'fixtures/round.tube.json' },
  oblique: { label: 'Oblique 47/64', note: 'Unequal counts, shifted seam', panel: 'fixtures/oblique.panel.json', tube: 'fixtures/oblique.tube.json' },
  transfer: { label: 'Transfer', note: 'Tilted oval mount, offset fixed outlet', panel: 'fixtures/round.panel.json', tube: 'fixtures/transfer.tube.json' },
};

const clone = (value) => (value === undefined ? undefined : JSON.parse(JSON.stringify(value)));
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const isValid = (result) => result?.status === 'ok' || result?.status === 'unverified';

/** Reads "flex.amplitude" style keys. */
export const getKey = (object, key) => key.split('.').reduce((o, k) => o?.[k], object);

/** Returns a copy with a patch merged in. Patch keys may be nested objects or dotted. */
export function merge(request, patch) {
  const out = clone(request);
  for (const [key, value] of Object.entries(patch ?? {})) {
    const parts = key.split('.'), last = parts.pop();
    let target = out;
    for (const part of parts) target = target[part] = { ...target[part] };
    const plain = value && typeof value === 'object' && !Array.isArray(value);
    target[last] = plain && target[last] && typeof target[last] === 'object' ? merge(target[last], value) : clone(value);
  }
  return out;
}

/** The single-file build carries its JSON files in the page; the served editor fetches them. */
let packed = null;
function packedFiles() {
  const element = globalThis.document?.getElementById('files');
  return (packed ??= element ? JSON.parse(element.textContent) : {});
}

async function fetchJson(path) {
  if (packedFiles()[path]) return clone(packedFiles()[path]);
  const response = await fetch(`../${path}`);
  if (!response.ok) throw new Error(`${path} could not be loaded (HTTP ${response.status}).`);
  return response.json();
}

/** Joins a case file's part path with the folder of the case. */
function resolvePath(base, relative) {
  const parts = base.split('/').slice(0, -1);
  for (const piece of relative.split('/')) {
    if (piece === '..') parts.pop();
    else if (piece && piece !== '.') parts.push(piece);
  }
  return parts.join('/');
}

function failure(error, request, status = 'numerical_failure') {
  const known = typeof error.code === 'string';
  return {
    status: known ? 'rejected' : status,
    reasons: [{ code: error.code ?? 'EXCEPTION', message: error.message, expected: error.expected, observed: error.observed, unit: error.unit, witnessIds: error.witnessIds ?? [] }],
    repairs: [], request, mesh: null, solid: null, model: null, diagnostics: null, timings: null,
  };
}

export class Workbench extends EventTarget {
  constructor() {
    super();
    this.catalog = { negative: [], presets: [] };
    this.history = [];
    this.cursor = -1;
    this.mode = 'edit';
    this.version = core.VERSION;
  }

  emit(cause) { this.dispatchEvent(new CustomEvent('change', { detail: { cause } })); }

  async init() { this.catalog = await fetchJson('catalog.json'); }

  // ---- fixtures -------------------------------------------------------------

  /** name: round | oblique | transfer | negative/<file>. */
  async loadFixture(name, request = null) {
    if (name.startsWith('negative/')) return this.loadCase(name);
    const entry = FIXTURES[name];
    if (!entry) throw new Error(`Unknown fixture "${name}".`);
    const [panel, tube] = await Promise.all([fetchJson(entry.panel), fetchJson(entry.tube)]);
    this.open({ name, label: entry.label, panel, tube, request });
  }

  async loadCase(name) {
    const path = `fixtures/${name.endsWith('.json') ? name : `${name}.json`}`, data = await fetchJson(path);
    if (data.schema !== CASE_SCHEMA) throw new Error(`${path} is not a ${CASE_SCHEMA} file.`);
    const part = (p) => (typeof p === 'string' ? fetchJson(resolvePath(path, p)) : p);
    const [panel, tube] = await Promise.all([part(data.panel), part(data.tube)]);
    this.open({ name, label: data.name, panel, tube, request: data.request, caseInfo: data });
  }

  /** Opens a session on a panel and tube. A failing request still leaves a usable session. */
  open({ name, label, panel, tube, request = null, caseInfo = null }) {
    this.mode = 'edit';
    this.snapshot = null;
    this.fixtureName = name;
    this.fixtureLabel = label;
    this.caseInfo = caseInfo;
    this.raw = { panel, tube };
    this.session = this.shown = this.attempt = this.lastGood = null;
    this.preview = false;
    this.history = [];
    this.cursor = -1;
    this.spec = [];
    this.defaults = null;
    try {
      this.fixture = { panel: core.importPart(panel), tube: core.importPart(tube) };
    } catch (error) {
      this.fixture = null;
      this.request = clone(request ?? {});
      this.attempt = failure(error, this.request, 'rejected');
      this.emit('fixture');
      return;
    }
    try {
      this.defaults = core.defaultRequest(this.fixture);
      this.spec = core.parameterSpec(this.fixture);
    } catch (error) {
      this.request = clone(request ?? {});
      this.attempt = failure(error, this.request);
      this.emit('fixture');
      return;
    }
    const wanted = merge(this.defaults, { validation: 'full', ...request });
    this.request = wanted;
    this.start(wanted);
    // A valid fixture with a failing request: open on the defaults, so there is a last valid mesh to keep.
    if (!isValid(this.attempt) && this.attempt.status !== 'rejected' && request) {
      const failed = this.attempt, base = { ...clone(this.defaults), validation: 'full' };
      for (const key of BIND_FIELDS) base[key] = clone(wanted[key]);
      this.start(base);
      if (isValid(this.attempt)) {
        this.history = [clone(base)];
        this.request = wanted;
        this.run(wanted);
      } else this.attempt = failed;
    }
    this.history.push(clone(this.request));
    this.cursor = this.history.length - 1;
    this.emit('fixture');
  }

  start(request) {
    const t0 = performance.now();
    try {
      this.session = core.openSession(this.fixture, request);
      this.attempt = this.session.last;
    } catch (error) {
      this.session = null;
      this.attempt = failure(error, request);
    }
    this.bound = Object.fromEntries(BIND_FIELDS.map((k) => [k, clone(request[k])]));
    if (isValid(this.attempt)) this.shown = this.lastGood = this.attempt;
    this.startedAt = t0;
  }

  // ---- editing ---------------------------------------------------------------

  bindChanged(request) { return BIND_FIELDS.filter((key) => !same(request[key], this.bound?.[key])); }

  /** Sends a request to the core and keeps the last valid result when it fails. */
  run(request, reason = 'edit') {
    this.startedAt = performance.now();
    const changed = this.bindChanged(request);
    let result;
    try {
      if (!this.session) {
        this.start(request);
        return this.attempt;
      }
      result = changed.length ? this.session.rebind(request, reason) : this.session.edit(request);
    } catch (error) {
      result = failure(error, request);
    }
    this.attempt = result;
    if (changed.length && isValid(result)) this.bound = Object.fromEntries(BIND_FIELDS.map((k) => [k, clone(request[k])]));
    return result;
  }

  /** Live feedback while a slider moves: fast checks only, never added to history. */
  previewEdit(patch) {
    if (this.mode !== 'edit' || !this.defaults) return;
    this.request = merge(this.request, { ...patch, validation: 'full' });
    const result = this.run({ ...this.request, validation: 'fast' });
    this.preview = true;
    if (isValid(result)) this.shown = result;
    this.emit('preview');
  }

  /** Full validation, recorded in history. On failure the last fully checked mesh comes back. */
  commit(patch, { reason = 'edit', record = true, cause = 'edit' } = {}) {
    if (this.mode !== 'edit' || !this.defaults) return null;
    const request = merge(this.request, { ...patch, validation: 'full' });
    const result = this.run(request, reason);
    this.request = request;
    this.preview = false;
    if (isValid(result)) this.shown = this.lastGood = result;
    else this.shown = this.lastGood; // drops an unverified drag preview
    if (record && !same(this.history[this.cursor], request)) {
      this.history.splice(this.cursor + 1);
      this.history.push(clone(request));
      if (this.history.length > 200) this.history.shift();
      this.cursor = this.history.length - 1;
    }
    this.emit(cause);
    return result;
  }

  rebind(fields, reason = 'manual rebind') { return this.commit(fields, { reason, cause: 'rebind' }); }
  repair(patch) { return this.commit(patch, { reason: 'repair', cause: 'repair' }); }

  /** Replaces the whole request, not a merge. */
  replace(request, options) {
    this.request = clone(request);
    return this.commit({}, options);
  }

  get canUndo() { return this.mode === 'edit' && this.cursor > 0; }
  get canRedo() { return this.mode === 'edit' && this.cursor < this.history.length - 1; }
  undo() { if (this.canUndo) this.replace(this.history[--this.cursor], { reason: 'undo', record: false, cause: 'undo' }); }
  redo() { if (this.canRedo) this.replace(this.history[++this.cursor], { reason: 'redo', record: false, cause: 'redo' }); }
  reset() {
    if (this.mode === 'edit' && this.defaults) this.replace({ ...clone(this.defaults), validation: 'full' }, { reason: 'reset', cause: 'reset' });
  }

  get failed() { return this.mode === 'edit' && !!this.attempt && !isValid(this.attempt); }

  /** Parameters whose attempted value differs from the shown mesh's request. */
  failedChanges() {
    if (!this.shown?.request) return [];
    return this.spec.filter(({ key }) => !same(getKey(this.request, key), getKey(this.shown.request, key)))
      .map((p) => ({ ...p, attempted: getKey(this.request, p.key), shown: getKey(this.shown.request, p.key) }))
      .concat(BIND_FIELDS.filter((k) => !same(this.request[k], this.shown.request[k]))
        .map((k) => ({ key: k, label: k, attempted: this.request[k], shown: this.shown.request[k] })));
  }

  // ---- parts, presets, snapshots -----------------------------------------------

  /** Replaces one part of the fixture with an imported file. Throws CoreError when unreadable. */
  importPart(json, filename = 'imported part') {
    const data = typeof json === 'string' ? JSON.parse(json) : json, part = core.importPart(data);
    const raw = { ...this.raw, [part.kind]: data };
    this.open({ name: 'custom', label: `Imported ${part.kind}: ${part.name ?? filename}`, ...raw });
    return part;
  }

  savedPresets() {
    try { return JSON.parse(localStorage.getItem(STORAGE_KEY)) ?? []; } catch { return []; }
  }

  makePreset(name) {
    const { validation, ...request } = clone(this.request);
    const preset = { schema: PRESET_SCHEMA, name, fixture: this.fixtureName, request };
    if (this.fixtureName === 'custom') preset.parts = clone(this.raw);
    return preset;
  }

  savePreset(name) {
    const preset = this.makePreset(name);
    localStorage.setItem(STORAGE_KEY, JSON.stringify([...this.savedPresets().filter((p) => p.name !== name), preset]));
    return preset;
  }

  deletePreset(name) { localStorage.setItem(STORAGE_KEY, JSON.stringify(this.savedPresets().filter((p) => p.name !== name))); }

  async loadPresetFile(path) { return this.applyPreset(await fetchJson(path)); }

  async applyPreset(preset) {
    if (preset?.schema !== PRESET_SCHEMA) throw new Error(`Not a ${PRESET_SCHEMA} file.`);
    if (preset.fixture === 'custom') {
      if (!preset.parts) throw new Error('This preset refers to imported parts but does not contain them.');
      this.open({ name: 'custom', label: preset.name, ...preset.parts, request: preset.request });
    } else if (preset.fixture.startsWith('negative/')) {
      await this.loadCase(preset.fixture);
      this.commit(preset.request, { reason: 'preset', cause: 'preset' });
    } else await this.loadFixture(preset.fixture, preset.request);
  }

  exportSnapshot() {
    if (this.mode === 'snapshot') return this.snapshotJson;
    if (!this.shown) throw new Error('There is no valid mesh to export.');
    return core.toSnapshot(this.shown);
  }

  /** Shows a snapshot read-only. The editing session stays untouched behind it. */
  openSnapshot(json, name = 'snapshot') {
    const data = typeof json === 'string' ? JSON.parse(json) : json;
    this.snapshot = { ...core.loadSnapshot(data), name };
    this.snapshotJson = data;
    this.mode = 'snapshot';
    this.emit('snapshot');
  }

  closeSnapshot() {
    this.mode = 'edit';
    this.snapshot = this.snapshotJson = null;
    this.emit('return');
  }

  /** What the viewport shows: a snapshot, the last valid result, or null (then only input parts exist). */
  get visible() { return this.mode === 'snapshot' ? this.snapshot : this.shown; }
}

export { core };
