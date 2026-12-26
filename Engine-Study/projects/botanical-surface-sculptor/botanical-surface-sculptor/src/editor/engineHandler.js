// Runs core calls for the editor. Used inside the worker, and directly when no worker is available.
import * as core from '../core/index.js';

/** Mesh arrays that cannot change while connectivity is frozen; sent once per topology. */
export const STATIC_KEYS = ['indices', 'materialIds', 'materials', 'addresses', 'regionIds', 'anchorIds', 'parentage', 'boundaryLoops', 'regions'];

const CALLS = {
  bake: core.bakeShadingDetail,
  transferRecipe: core.transferRecipe,
  openSnapshot,
};

/** Reads a snapshot, then rebuilds it on its own connectivity and compares every stored value. */
function openSnapshot(text) {
  const stored = core.loadSnapshot(text);
  const again = core.build(stored.request, stored.fixture, { previous: stored, freeze: true });
  return { request: stored.request, fixture: stored.fixture, topologyId: (stored.mesh ?? stored.rejected)?.topologyId ?? null, ...core.compareResults(stored, again, { tolerance: 1e-9 }) };
}

const KEEP = 5; // finished builds kept so that undo, redo and reset are immediate

/** Vertex counts between two meshes, by permanent vertex ID. */
function countRebinds(from, to) {
  const old = new Set(from.anchorIds);
  let kept = 0;
  for (const id of to.anchorIds) if (old.has(id)) kept++;
  return { from: from.topologyId, to: to.topologyId, vertices: { added: to.anchorIds.length - kept, removed: old.size - kept, kept } };
}

export function createHandler() {
  let previous = null; // last good result, the source of frozen connectivity
  const finished = new Map(); // request and leaf -> result; the core is deterministic, so a repeat is identical
  let sentTopology = null;

  return function handle({ op, args }) {
    if (op === 'build') {
      const { request, fixture, freeze, fresh, resend } = args;
      const options = {};
      if (previous && !fresh) options.previous = previous;
      if (freeze && options.previous) options.freeze = true;
      const key = options.freeze ? null : JSON.stringify([request, fixture]);
      let result = key && finished.get(key);
      if (result) {
        finished.delete(key); finished.set(key, result); // most recent last
        if (result.mesh) result = { ...result, rebinds: options.previous ? countRebinds(previous.mesh, result.mesh) : null };
      } else {
        result = core.build(request, fixture, options);
        if (key && result.mesh) { finished.set(key, result); if (finished.size > KEEP) finished.delete(finished.keys().next().value); }
      }
      if (resend || fresh) sentTopology = null;
      if (!result.mesh) return result;
      previous = result;
      if (result.mesh.topologyId === sentTopology) {
        const mesh = { ...result.mesh };
        for (const key of STATIC_KEYS) delete mesh[key];
        return { ...result, mesh, sharedTopology: true };
      }
      sentTopology = result.mesh.topologyId;
      return result;
    }
    const fn = CALLS[op];
    if (!fn) throw new Error(`Unknown engine call "${op}"`);
    return fn(...args);
  };
}
