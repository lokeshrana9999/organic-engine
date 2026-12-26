// DOM-free editing state: undo, redo, reset, presets and the last valid result.
import { build } from './build.js';

export const PRESET_SCHEMA = 'duct-preset/1';
const copy = (v) => JSON.parse(JSON.stringify(v));

export function createSession(request, fixture) {
  const start = copy({ request, fixture });
  let doc = copy(start), undo = [], redo = [], open = null;
  const s = { attempt: null, valid: null, builds: 0 };
  const run = (rebind) => {
    s.attempt = build(doc.request, doc.fixture, { previous: s.valid, rebind });
    s.builds++;
    if (s.attempt.status === 'ok') s.valid = s.attempt;
    return s.attempt;
  };
  // Property descriptors, not Object.assign, which would freeze the getters at their first value.
  Object.defineProperties(s, Object.getOwnPropertyDescriptors({
    get request() { return doc.request; },
    get fixture() { return doc.fixture; },
    get stale() { return s.attempt !== s.valid; },
    get canUndo() { return undo.length > 0; },
    get canRedo() { return redo.length > 0; },
    /** Apply fn(document). Edits sharing a `group` (one drag) collapse into one undo step. */
    edit(fn, { group = null, rebind = false } = {}) {
      if (group === null || group !== open) { undo.push(copy(doc)); if (undo.length > 200) undo.shift(); }
      open = group; redo = [];
      const next = copy(doc); fn(next); doc = next;
      return run(rebind);
    },
    endGroup() { open = null; },
    undo() { if (!undo.length) return null; redo.push(doc); doc = undo.pop(); open = null; return run(true); },
    redo() { if (!redo.length) return null; undo.push(doc); doc = redo.pop(); open = null; return run(true); },
    reset() { undo.push(copy(doc)); redo = []; doc = copy(start); open = null; return run(true); },
    load(next) { undo.push(copy(doc)); redo = []; doc = copy({ request: next.request, fixture: next.fixture }); open = null; return run(true); },
    preset: (name) => copy({ schema: PRESET_SCHEMA, name, request: doc.request, fixture: doc.fixture }),
    loadPreset(p) { if (p?.schema !== PRESET_SCHEMA) throw new Error(`Expected ${PRESET_SCHEMA}, got ${p?.schema}`); return s.load(p); },
  }));
  run(true);
  return s;
}
