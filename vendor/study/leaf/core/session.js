// Editing session: undo, redo, reset, and the last valid pose. A failed edit
// is recorded and shown, but `valid` keeps pointing at the last pose that passed.
import { build, toFree } from './index.js';
import { merge, normalize } from './schema.js';

export function createSession(request, fixture, options = {}) {
  const first = build(request, fixture, options.build);
  // Each entry keeps the result shown at that point and the last valid pose then.
  const history = [{ result: first, valid: first.status === 'ok' ? first : null }];
  let at = 0, coalesce = null;
  const push = (result, key) => {
    const entry = { result, valid: result.status === 'ok' ? result : history[at].valid };
    if (key && key === coalesce && at > 0) history.splice(at, history.length, entry); // same drag: one undo step
    else { history.splice(at + 1, history.length, entry); at++; if (history.length > 400) { history.shift(); at--; } }
    coalesce = key || null; return result;
  };
  return {
    get current() { return history[at].result; }, get valid() { return history[at].valid; }, get canUndo() { return at > 0; }, get canRedo() { return at + 1 < history.length; },
    /** Apply { request?, fixture? } patches. `key` groups the steps of one drag. */
    edit(patch, key) { const c = history[at].result; return push(build(merge(c.request, patch.request), merge(c.fixture, patch.fixture), options.build), key); },
    replace(req, fix) { const n = normalize(req, fix); return push(build(n.request, n.fixture, options.build)); },
    endDrag() { coalesce = null; },
    /** Free posing starts from the last valid shape, so nothing moves. */
    toFree() { const c = history[at].result, v = history[at].valid || c; if (!v.mesh || c.request.mode === 'free') return c; return push(build(v.request.mode === 'free' ? v.request : toFree(v), v.fixture, options.build)); },
    toFollow() { const c = history[at].result; return push(build({ ...c.request, mode: 'follow', basePose: null }, c.fixture, options.build)); },
    undo() { if (at > 0) at--; coalesce = null; return history[at].result; },
    redo() { if (at + 1 < history.length) at++; coalesce = null; return history[at].result; },
    reset() { return push(build(request, fixture, options.build)); },
  };
}
