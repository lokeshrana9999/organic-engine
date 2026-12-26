// Editor state. `doc` is the authored request (undoable); everything else is view state (not undoable).
import { clone, same } from './util.js';

export function createStore(initial) {
  let state = initial;
  const listeners = new Set();
  let undoStack = [], redoStack = [], gesture = null;

  function set(patch) {
    const changed = new Set();
    for (const k of Object.keys(patch)) if (state[k] !== patch[k]) changed.add(k);
    if (!changed.size) return;
    state = { ...state, ...patch };
    for (const fn of listeners) fn(state, changed);
  }

  /**
   * Change the authored request. `mutate` edits a copy. Edits with the same `key` inside one
   * gesture (a slider drag) become one undo step; `endGesture` closes the step.
   */
  function edit(label, mutate, { key = null } = {}) {
    const next = clone(state.doc);
    mutate(next);
    if (same(next, state.doc)) return false;
    if (!(key && gesture === key)) undoStack.push({ doc: state.doc, label, saved: state.saved });
    if (undoStack.length > 200) undoStack.shift();
    gesture = key;
    redoStack = [];
    set({ doc: next, history: summary() });
    return true;
  }
  const endGesture = () => { gesture = null; };
  const summary = () => ({ undo: undoStack.at(-1)?.label ?? null, redo: redoStack.at(-1)?.label ?? null, depth: undoStack.length });

  function step(from, to) {
    const entry = from.pop();
    if (!entry) return null;
    gesture = null;
    to.push({ doc: state.doc, label: entry.label, saved: state.saved });
    set({ doc: entry.doc, saved: entry.saved, history: summary() });
    return entry.label;
  }

  return {
    get state() { return state; },
    set, edit, endGesture,
    undo: () => step(undoStack, redoStack),
    redo: () => step(redoStack, undoStack),
    /** Replace the document and forget nothing: loading a preset is itself undoable. */
    replace(label, doc) { return edit(label, (d) => { for (const k of Object.keys(d)) delete d[k]; Object.assign(d, clone(doc)); }); },
    subscribe(fn) { listeners.add(fn); return () => listeners.delete(fn); },
  };
}

const petalDefaults = { lengthScale: 1, widthScale: 1, sideBias: 0, cup: 0, edgeRoll: 0, tipCurl: 0, azimuthShift: 0 };

/** Ring index and petal index for an id such as "R1P4". */
export function locate(doc, id) {
  if (!id) return null;
  for (let r = 0; r < doc.rings.length; r++) {
    const ring = doc.rings[r];
    const prefix = `${ring.id}P`;
    if (id.startsWith(prefix)) {
      const index = Number(id.slice(prefix.length));
      if (Number.isInteger(index) && index < ring.count) return { ringIndex: r, ring, index };
    }
  }
  return null;
}
export function petalValue(doc, id, name) {
  const own = doc.petals?.[id]?.[name];
  if (own !== undefined) return own;
  if (name === 'thickness') return locate(doc, id)?.ring.petal.thickness;
  return petalDefaults[name];
}
/** Set one petal value; a value equal to the ring default is removed so that requests stay sparse. */
export function setPetalValue(doc, id, name, value) {
  doc.petals ??= {};
  const own = (doc.petals[id] ??= {});
  const fallback = name === 'thickness' ? locate(doc, id)?.ring.petal.thickness : petalDefaults[name];
  if (value === fallback) delete own[name]; else own[name] = value;
  if (!Object.keys(own).length) delete doc.petals[id];
}
export const allPetalIds = (doc) => doc.rings.flatMap((r) => Array.from({ length: r.count }, (_, i) => `${r.id}P${i}`));
export const getPath = (obj, path) => path.split('.').reduce((o, k) => o?.[k], obj);
export function setPath(obj, path, value) {
  const keys = path.split('.');
  const last = keys.pop();
  let o = obj;
  for (const k of keys) o = (o[k] ??= {});
  o[last] = value;
}
