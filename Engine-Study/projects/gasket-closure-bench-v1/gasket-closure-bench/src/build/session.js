// Edit session: last valid result, history, presets and explicit rebinds. No DOM.
//
// A failed attempt never replaces `current`. While segments, sampling and fixture kind stay
// the same only positions move. Any other change is a rebind: it is recorded in the snapshot
// (`topology.rebind`), in the attempt and in `rebinds`, with a map from new vertices to old anchors.
import { buildPose, DEFAULT_REQUEST, DEFAULT_FIXTURE } from './index.js';

export const PRESET_SCHEMA = 'gasket-closure-preset';
export const PRESET_VERSION = '1.0.0';
const NO_ANCHOR = 0xffffffff;

/** New vertex -> old anchor ID at the same rest coordinate (within 1e-9 D), 0xffffffff where there is none. */
export function mapByRestCoordinate(from, to) {
  const key = (rest, i, unit) => `${Math.round(rest[i] / unit)},${Math.round(rest[i + 1] / unit)},${Math.round(rest[i + 2] / unit)}`;
  const oldRest = from.arrays.restCoordinates.data, newRest = to.arrays.restCoordinates.data;
  const oldUnit = 1e-9 * from.referenceHalfWidth, newUnit = 1e-9 * to.referenceHalfWidth;
  const known = new Map();
  from.arrays.anchorIds.data.forEach((id, v) => known.set(key(oldRest, 3 * v, oldUnit), id));
  return Uint32Array.from({ length: newRest.length / 3 }, (_, v) => known.get(key(newRest, 3 * v, newUnit)) ?? NO_ANCHOR);
}

export class EditSession {
  #initial; #past = []; #future = []; #presets = new Map(); #verify; #historyLimit; #coalesceKey = null;

  /**
   * `verify(result)` is optional. It may return true, or anything else / throw when it cannot
   * confirm the pose; the attempt is then `unverified` and the last valid result stays.
   */
  constructor({ request = {}, fixture = {}, verify = null, historyLimit = 500 } = {}) {
    this.#verify = verify;
    this.#historyLimit = historyLimit;
    this.current = null;     // last valid build result
    this.lastAttempt = null; // { action, ok, status, code, message, violations, request, fixture, requested, achieved, rebind }
    this.rebinds = [];       // log of topology changes: { from, to, action, matched, added }
    this.#initial = { request: { ...DEFAULT_REQUEST, ...request }, fixture: { ...DEFAULT_FIXTURE, ...fixture } };
    this.#attempt('initial', this.#initial.request, this.#initial.fixture);
  }

  get request() { return { ...(this.current ?? this.#initial).request }; }
  get fixture() { return { ...(this.current ?? this.#initial).fixture }; }
  get topologyId() { return this.current?.snapshot.topology.id ?? null; }
  get canUndo() { return this.#past.length > 0; }
  get canRedo() { return this.#future.length > 0; }
  get presetNames() { return [...this.#presets.keys()]; }

  /**
   * Merge a partial request into the last valid one. Returns the attempt.
   * Consecutive calls with the same `coalesce` key (one slider drag) share one undo step.
   */
  apply(partial, { coalesce = null } = {}) {
    return this.#edit('apply', { ...this.request, ...partial }, this.fixture, coalesce);
  }
  setFixture(fixture, { coalesce = null } = {}) {
    const partial = typeof fixture === 'string' ? { kind: fixture } : fixture;
    return this.#edit('set-fixture', this.request, { ...this.fixture, ...partial }, coalesce);
  }
  refine(sampling) { return this.#edit('refine', { ...this.request, sampling }, this.fixture); }
  /** Back to the request the session started with. This is itself an undoable edit. */
  reset() { return this.#edit('reset', this.#initial.request, this.#initial.fixture); }

  undo() { return this.#step('undo', this.#past, this.#future); }
  redo() { return this.#step('redo', this.#future, this.#past); }

  // --- presets -------------------------------------------------------------------------------
  /** Store the last valid request under a name and return the preset object. */
  savePreset(name, { description = '' } = {}) {
    if (typeof name !== 'string' || !name.trim()) throw new TypeError('a preset needs a name');
    if (!this.current) throw new Error('there is no valid result to save');
    const preset = { schema: PRESET_SCHEMA, version: PRESET_VERSION, name, description, request: this.request, fixture: this.fixture };
    this.#presets.set(name, preset);
    return structuredClone(preset);
  }
  loadPreset(nameOrObject) {
    const preset = typeof nameOrObject === 'string' ? this.#presets.get(nameOrObject) : nameOrObject;
    const fault = preset === undefined ? ['unknown-preset', `no preset named ${nameOrObject}`] : presetFault(preset);
    if (fault) return this.#record('load-preset', { ok: false, status: 'infeasible', code: fault[0], message: fault[1], violations: [], requested: null, achieved: null }, null, null);
    return this.#edit('load-preset', { ...DEFAULT_REQUEST, ...preset.request }, { ...DEFAULT_FIXTURE, ...preset.fixture });
  }
  /** JSON text of a stored preset, or of the current request when no name is given. */
  exportPreset(name) {
    if (name === undefined) return JSON.stringify({ schema: PRESET_SCHEMA, version: PRESET_VERSION, name: 'current', description: '', request: this.request, fixture: this.fixture }, null, 2);
    const preset = this.#presets.get(name);
    if (!preset) throw new Error(`no preset named ${name}`);
    return JSON.stringify(preset, null, 2);
  }
  /** Store a preset from JSON text or an object without applying it. Returns its name. Throws on a malformed preset. */
  importPreset(json) {
    const preset = typeof json === 'string' ? JSON.parse(json) : structuredClone(json);
    const fault = presetFault(preset);
    if (fault) throw Object.assign(new Error(fault[1]), { code: fault[0] });
    this.#presets.set(preset.name, preset);
    return preset.name;
  }

  // --- internals -----------------------------------------------------------------------------
  #edit(action, request, fixture, coalesce = null) {
    const before = this.current;
    const attempt = this.#attempt(action, request, fixture);
    if (!attempt.ok || !before || sameState(before, this.current)) return attempt;
    if (coalesce === null || coalesce !== this.#coalesceKey) {
      this.#past.push(stateOf(before));
      if (this.#past.length > this.#historyLimit) this.#past.shift();
    }
    this.#future.length = 0;
    this.#coalesceKey = coalesce;
    return attempt;
  }

  /** History holds requests, not meshes: a build is deterministic, so replaying one restores it bit for bit. */
  #step(action, from, to) {
    if (!from.length) return this.#record(action, { ok: false, status: 'infeasible', code: `nothing-to-${action}`, message: `nothing to ${action}`, violations: [], requested: null, achieved: null }, null, null);
    const before = stateOf(this.current), target = from.at(-1);
    const attempt = this.#attempt(action, target.request, target.fixture, target.rebind);
    if (attempt.ok) { from.pop(); to.push(before); this.#coalesceKey = null; }
    return attempt;
  }

  #attempt(action, request, fixture, restoredRebind) {
    const previous = this.current?.snapshot ?? null;
    let result = buildPose(request, fixture);
    let change = null;
    if (result.ok) {
      const { snapshot } = result;
      if (previous && previous.topology.id !== snapshot.topology.id) change = this.#rebind(previous, snapshot, action);
      // The record stays with the topology until the next rebind; undo and redo restore the one stored with that state.
      snapshot.topology.rebind = restoredRebind !== undefined ? restoredRebind : change?.record ?? previous?.topology.rebind ?? null;
      const doubt = this.#doubt(result);
      if (doubt) result = { ...result, ok: false, status: 'unverified', code: 'unverified', message: doubt };
    }
    if (result.ok) {
      this.current = result;
      if (change) this.rebinds.push(change.log);
    }
    return this.#record(action, result, result.ok ? change?.log ?? null : null, result);
  }

  #doubt(result) {
    if (!this.#verify) return null;
    try {
      const answer = this.#verify(result);
      return answer === true ? null : answer?.message ?? 'the verifier did not confirm this pose';
    } catch (error) {
      return `the verifier failed: ${error.message}`;
    }
  }

  #rebind(from, to, action) {
    const data = mapByRestCoordinate(from, to);
    const matched = data.reduce((n, id) => n + (id !== NO_ANCHOR), 0);
    const ids = { from: from.topology.id, to: to.topology.id };
    return {
      record: { ...ids, vertexMap: { type: 'Uint32Array', itemSize: 1, data }, note: `new vertex -> anchor ID in ${ids.from} at the same rest coordinate; ${NO_ANCHOR} = no counterpart` },
      log: { ...ids, action, matched, added: data.length - matched },
    };
  }

  #record(action, r, rebind, result) {
    this.lastAttempt = { action, ok: r.ok, status: r.status, code: r.code, message: r.message, violations: r.violations,
      request: result ? { ...result.request } : null, fixture: result ? { ...result.fixture } : null,
      requested: r.requested, achieved: r.achieved, rebind };
    return this.lastAttempt;
  }
}

const stateOf = (result) => ({ request: { ...result.request }, fixture: { ...result.fixture }, rebind: result.snapshot.topology.rebind });
const sameState = (a, b) => ['request', 'fixture'].every((part) => Object.keys(b[part]).every((k) => a[part][k] === b[part][k]));

function presetFault(p) {
  if (!p || typeof p !== 'object') return ['bad-preset', 'a preset must be an object'];
  if (p.schema !== PRESET_SCHEMA) return ['bad-preset', `unknown preset schema ${p.schema}`];
  if (String(p.version).split('.')[0] !== PRESET_VERSION.split('.')[0]) return ['bad-preset', `unsupported preset version ${p.version}`];
  if (typeof p.name !== 'string' || !p.name.trim()) return ['bad-preset', 'a preset needs a name'];
  if (!p.request || typeof p.request !== 'object' || !p.fixture || typeof p.fixture !== 'object') return ['bad-preset', 'a preset needs a request and a fixture'];
  return null;
}
