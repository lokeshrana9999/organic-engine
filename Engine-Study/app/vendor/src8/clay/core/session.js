import { build, createContext, measureNeed, pinFixture, previewMesh } from './build.js';
import { exportSnapshot } from './snapshot.js';
import { relateMeshes } from './transfer.js';
import { canonicalJSON } from './hash.js';

const clone = (x) => JSON.parse(JSON.stringify(x));
const MAX_KEPT_RESULTS = 6; // older history entries keep only their request and are rebuilt on demand

/**
 * Editing session. `result` is the latest attempt (possibly failed), `lastValid` the latest usable one.
 * Only valid results enter the undo history; a failed commit leaves history, meshes and previews untouched.
 */
export function createSession(fixture, request, opts = {}) {
  const ctx = opts.ctx ?? createContext(), fx = clone(fixture), firstRequest = clone(request);
  if (!ctx.memo) Object.assign(ctx, createContext());
  pinFixture(ctx, fx);
  const entries = []; // { request, result|null, bindingId }
  let at = -1, attempt = null;

  const resultAt = (i) => {
    const e = entries[i];
    if (!e.result) e.result = bind(build(e.request, fx, ctx), null);
    return e.result;
  };
  const bind = (r, parent) => {
    if (parent && r.binding && parent.binding) {
      r.binding = { ...r.binding, parentBinding: parent.binding.bindingId, map: relateMeshes(parent.meshes.work, r.meshes.work) };
    }
    return r;
  };
  const trim = () => { for (let i = 0; i < entries.length; i++) if (Math.abs(i - at) > MAX_KEPT_RESULTS) entries[i].result = null; };

  const attemptBuild = (req, steps = []) => {
    const prev = at >= 0 ? resultAt(at) : null;
    const r = build(req, fx, ctx);
    attempt = r;
    if (r.status !== 'ok') return r;
    if (prev) {
      if (canonicalJSON(prev.request) === canonicalJSON(r.request)) { attempt = prev; return prev; } // nothing changed: same binding
      bind(r, prev);
    }
    entries.length = at + 1;
    for (const strokes of steps) entries.push({ request: { ...r.request, strokes: clone(strokes) }, result: null, bindingId: null });
    entries.push({ request: r.request, result: r, bindingId: r.binding.bindingId });
    at = entries.length - 1;
    trim();
    return r;
  };

  attemptBuild(firstRequest);

  const merged = (patch) => {
    const cur = at >= 0 ? entries[at].request : attempt.request ?? firstRequest;
    const p = Array.isArray(patch) ? { strokes: patch } : patch ?? {};
    const next = { ...cur, ...clone(p) };
    for (const k of ['budget', 'display', 'requirements', 'contact']) if (p[k]) next[k] = { ...cur[k], ...clone(p[k]) };
    return next;
  };

  const session = {
    get result() { return attempt; },
    get lastValid() { return at >= 0 ? resultAt(at) : null; },
    get canUndo() { return at > 0; },
    get canRedo() { return at < entries.length - 1; },
    get history() { return entries.map((e, i) => ({ index: i, current: i === at, bindingId: e.bindingId, strokes: e.request.strokes.length })); },
    // Accepts a stroke list or a partial request; display merges per window, other nested fields per key.
    // `steps` are stroke lists on the way to the patch. Each becomes an undo step of its own and is only built when
    // someone returns to it, so several strokes can share one build and still be undone one by one.
    commit: (patch, { steps } = {}) => attemptBuild(merged(patch), steps),
    // Triangles the strokes of such a patch would need; see measureNeed. Changes nothing.
    need: (patch, limit) => measureNeed(merged(patch), fx, ctx, limit),
    setDisplay(which, spec) {
      if (which !== 'A' && which !== 'B') throw new RangeError('display must be "A" or "B"');
      return session.commit({ display: { [which]: spec } });
    },
    undo() { if (at > 0) { at--; attempt = resultAt(at); trim(); } return attempt; },
    redo() { if (at < entries.length - 1) { at++; attempt = resultAt(at); trim(); } return attempt; },
    reset() { entries.length = 0; at = -1; return attemptBuild(firstRequest); },
    // Same connectivity and identities as the bound mesh; only positions and normals follow the strokes.
    preview(strokes, which = 'work') {
      const base = session.lastValid;
      if (!base) return { status: 'unverified', code: 'no-valid-result', message: 'nothing valid to preview on', stage: 'preview', witnesses: [], positions: null, normals: null, height: null, changedCount: 0 };
      const mesh = base.meshes[which];
      if (!mesh) throw new RangeError(`no mesh "${which}"`);
      return previewMesh(mesh, strokes, base.request, fx, ctx);
    },
    snapshot(options) { return exportSnapshot(session.lastValid, fx, options); },
  };
  return session;
}
