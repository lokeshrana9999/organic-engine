// Everything that touches the clay session. Runs in a worker, or on the main thread when workers are blocked.
import * as core from '../core/index.js';
import * as metrics from '../metrics/index.js';

const now = () => performance.now();
export const AUTO_BUDGET_LIMIT = 500000; // beyond this a commit takes many seconds, so the person decides
const DISPLAY_FIELDS = ['positions', 'indices', 'cornerBary', 'faceId', 'faceParent', 'faceRoot', 'faceDepth', 'faceMaterial', 'faceRegion',
  'faceComponent', 'protectedEdges', 'faceError', 'anchorId', 'anchorFace', 'anchorBary', 'height'];

// Chart seams as anchor pairs: edges between two vertices that the fixture declares identical to two others.
function seamEdges(fx) {
  const paired = new Set((fx.identifications ?? []).flat()), out = [];
  let root = 0;
  for (const f of fx.faces) {
    for (const tri of f.length === 4 ? [[f[0], f[1], f[2]], [f[0], f[2], f[3]]] : [f]) {
      for (let k = 0; k < 3; k++) if (paired.has(tri[k]) && paired.has(tri[(k + 1) % 3])) {
        const a = [0, 0, 0], b = [0, 0, 0]; a[k] = 1; b[(k + 1) % 3] = 1;
        out.push([{ face: root, bary: a }, { face: root, bary: b }]);
      }
      root++;
    }
  }
  return out;
}

export function createHost() {
  let session = null, fixture = null, topology = null, sent = { A: null, B: null }, refCache = {};

  // The meshes on screen come from the last valid result; a failed request only changes the report beside them.
  function shown() {
    const r = session.result;
    return usable(r) ? r : session.lastValid ?? r;
  }
  const usable = (r) => r?.status === 'ok' && r.meshes?.A && r.meshes?.B;

  function pack(mesh) {
    const out = { normals: Float32Array.from(mesh.normals) };
    for (const k of DISPLAY_FIELDS) out[k] = mesh[k]?.slice?.() ?? mesh[k];
    return out;
  }

  function state(extra = {}, all = false) {
    const t0 = now(), r = session.result, live = shown(), meshes = {}, hash = {}, transfer = [];
    for (const which of ['A', 'B']) {
      const mesh = live.meshes?.[which];
      if (!mesh) continue;
      hash[which] = core.hashMesh(mesh);
      if (!all && hash[which] === sent[which]) continue;
      sent[which] = hash[which];
      meshes[which] = pack(mesh);
      for (const a of Object.values(meshes[which])) if (ArrayBuffer.isView(a)) transfer.push(a.buffer);
    }
    const { meshes: _, ...report } = r;
    if (all) refCache = {};
    return {
      report: JSON.parse(JSON.stringify(report, (k, v) => ArrayBuffer.isView(v) ? undefined : v === Infinity ? 'Infinity' : v)),
      liveDisplays: JSON.parse(JSON.stringify(live.displays ?? null)), liveRequest: live.request, stale: live !== r,
      meshes, hash, counts: Object.fromEntries(['eval', 'work', 'A', 'B'].map((k) => [k, live.meshes?.[k] ? { triangles: live.meshes[k].indices.length / 3, vertices: live.meshes[k].positions.length / 3 } : null])),
      canUndo: session.canUndo || failed(), canRedo: session.canRedo && !failed(), paths: strokePaths(r.request?.strokes ?? []),
      packMs: now() - t0, transfer, ...extra,
    };
  }

  // Centrelines come from the core's own path tracer in rest coordinates, returned as anchors that the viewport
  // places on whichever mesh is on screen.
  function strokePaths(strokes) {
    return Object.fromEntries(strokes.map((s) => [s.id, s.points]));
  }

  const apply = (op, strokes) => {
    if (op.type === 'add') return [...strokes, ...(op.strokes ?? [op.stroke])];
    if (op.type === 'replace') return strokes.map((s) => s.id === op.stroke.id ? op.stroke : s);
    if (op.type === 'remove') return strokes.filter((s) => s.id !== op.id);
    return op.strokes;
  };

  const failed = () => session.result.status !== 'ok' && Boolean(session.lastValid);
  // The session merges a patch into the last valid request. After a failure the person is looking at the failed
  // request, so the patch goes on top of that one; otherwise fixing the budget would drop the stroke that needed it.
  const commit = (patch, steps) => {
    if (!failed()) return session.commit(patch, { steps });
    const base = session.result.request, next = { ...base, ...patch };
    if (patch.display) next.display = { ...base.display, ...patch.display };
    return session.commit(next, { steps });
  };

  const raise = (from) => { const to = session.result.request.budget.triangles; return to > from ? { raised: { from, to } } : {}; };
  const roomFor = (need) => Math.min(AUTO_BUDGET_LIMIT, Math.ceil(need * 1.3 / 5000) * 5000);

  // Returns { refused } when the strokes were put back, {} or { relaxed } when they are in.
  function commitStrokes(strokes, patch, auto, keepFailure, steps) {
    const wasFailed = failed(), base = session.result.request, wanted = { ...(patch ?? {}), strokes };
    if (auto) {
      const need = session.need({ ...base, ...wanted }, AUTO_BUDGET_LIMIT).triangles;
      if (need > base.budget.triangles && need <= AUTO_BUDGET_LIMIT) wanted.budget = { ...base.budget, triangles: roomFor(need) };
      // A lighter display keeps up with the strokes too, instead of being rejected for the size it had before them.
      for (const w of ['A', 'B']) {
        const spec = base.display[w];
        if (need <= AUTO_BUDGET_LIMIT && spec.mode === 'proxy' && spec.policy === 'enforce' && need > spec.triangles) wanted.display = { ...base.display, ...wanted.display, [w]: { ...spec, triangles: roomFor(need) } };
      }
    }
    commit(wanted, steps);
    const relaxed = [], missed = () => auto && session.result.code === 'display-limits';
    if (missed()) {
      // The strokes are fine but the picture of them misses a limit. Keep them and show the miss, which is what
      // "inspect" means, rather than throw the drawing away.
      while (missed() && relaxed.length < 2) {
        const w = /^display ([AB])/.exec(session.result.message)?.[1];
        if (!w || relaxed.includes(w)) break;
        relaxed.push(w);
        wanted.display = { ...base.display, ...wanted.display, [w]: { ...base.display[w], ...wanted.display?.[w], policy: 'inspect' } };
        commit(wanted, steps);
      }
    }
    const { status, code, message, witnesses } = session.result;
    if (status === 'ok' || keepFailure) return relaxed.length ? { relaxed } : {};
    // Back to where the person was, including an earlier failed request that they may still be repairing.
    session.commit(wasFailed ? base : session.lastValid?.request ?? base);
    return { refused: JSON.parse(JSON.stringify({ status, code, message, witnesses: witnesses?.slice(0, 2) ?? [] })) };
  }

  // Strokes painted while the previous ones were being built arrive together and cost one build. If they do not go in as
  // a group, each is tried alone so that only the one at fault is lost.
  function addAll(strokes, auto) {
    const from = session.result.request.budget.triangles, settled = strokes.map((s) => s.id);
    const base = session.result.request.strokes, steps = strokes.slice(1).map((_, i) => [...base, ...strokes.slice(0, i + 1)]);
    let out = commitStrokes([...base, ...strokes], null, auto, false, steps);
    if (out.refused && strokes.length > 1) {
      let refused = null; const relaxed = [];
      for (const s of strokes) { const one = commitStrokes([...session.result.request.strokes, s], null, auto, false); refused ??= one.refused ?? null; relaxed.push(...(one.relaxed ?? [])); }
      out = { ...(refused && { refused }), ...(relaxed.length && { relaxed }) };
    }
    return { ...out, settled, ...raise(from) };
  }

  const start = (fx, request) => {
    const next = core.createSession(fx, request);
    if (!next.lastValid && !next.result.meshes?.work) return next.result; // nothing to show: keep the bench as it is
    session = next; fixture = fx; topology = null; sent = { A: null, B: null }; refCache = {};
  };

  const ops = {
    ping: () => ({ ok: true }),
    presets: () => ({ names: Object.keys(core.presets) }),

    open({ fixture: json, scene, request, preset }) {
      let fx = null, topo = null, warnings = [];
      if (preset) {
        const p = typeof core.presets[preset] === 'function' ? core.presets[preset]() : core.presets[preset];
        request = structuredClone(p.request ?? p); fx = p.fixture ?? null;
      }
      if (!fx) {
        if (json) {
          const imported = core.importFixture(json);
          if (imported.status !== 'ok') return { failed: imported };
          fx = imported.fixture; topo = imported.topology; warnings = imported.warnings ?? [];
        } else fx = scene === 'minimal' ? core.createMinimalScene() : core.createDefaultScene();
      }
      const bad = start(fx, request ?? core.defaultRequest(fx));
      if (bad) return { failed: bad };
      return state({ fixtureName: fx.name, topology: topo, warnings, seams: seamEdges(fx), materials: fx.materials, regions: fx.regions }, true);
    },

    // Strokes drawn or edited by hand. With `auto` the triangle budget follows what the strokes need, and the raise is
    // reported. A stroke that cannot be made at any budget is refused and leaves nothing behind; keeping it in the
    // request would make every later stroke fail with it.
    commit({ op, patch, auto = false }) {
      const t0 = now(), done = (extra) => state({ ...extra, commitMs: now() - t0 });
      if (!op) { commit(patch); return done({}); }
      if (op.type === 'add' && op.strokes) return done(addAll(op.strokes, auto));
      const from = session.result.request.budget.triangles, refused = commitStrokes(apply(op, session.result.request.strokes), patch, auto && op.type !== 'remove', op.type === 'remove');
      return done({ ...refused, ...raise(from) });
    },
    display({ which, spec }) {
      const t0 = now();
      commit({ display: { [which]: spec } });
      return state({ commitMs: now() - t0 });
    },
    // A failed request never entered the history, so the first undo only drops it.
    undo: () => { if (failed()) session.commit(session.lastValid.request); else session.undo(); return state(); },
    redo: () => { session.redo(); return state(); },
    reset: () => { session.reset(); return state(); },

    preview({ op, which }) {
      const t0 = now(), base = shown(), strokes = apply(op, base.request.strokes), out = {}, transfer = [];
      for (const w of which) {
        const p = session.preview(strokes, w);
        if (p.status && p.status !== 'ok') return { failed: { status: p.status, message: p.message } };
        out[w] = { positions: Float64Array.from(p.positions), normals: Float32Array.from(p.normals), changed: p.changedCount };
        transfer.push(out[w].positions.buffer, out[w].normals.buffer);
      }
      return { out, hash: { ...sent }, previewMs: now() - t0, transfer };
    },

    // The dense reference samples the same true surface as every display; its signed distance to a display is
    // therefore the error of that display, measured on triangles and not derived from the indicators.
    reference({ which }) {
      const live = shown(), key = `${sent[which]}`;
      if (!refCache[which] || refCache[which].key !== key) {
        const ref = live.meshes.eval, mesh = live.meshes[which], index = metrics.createTriangleIndex(mesh);
        const n = ref.positions.length / 3, signed = new Float32Array(n);
        for (let v = 0; v < n; v++) {
          const c = index.closest([ref.positions[3 * v], ref.positions[3 * v + 1], ref.positions[3 * v + 2]]);
          // Positive where the true surface stands proud of the display, along the display's own normal.
          signed[v] = typeof c.signed === 'number' ? c.signed : c.distance;
        }
        refCache[which] = { key, signed };
      }
      const ref = live.meshes.eval, positions = Float32Array.from(ref.positions), normals = Float32Array.from(ref.normals), indices = ref.indices.slice(), signed = refCache[which].signed.slice();
      return { positions, normals, indices, signed, level: live.request.evalLevel, transfer: [positions.buffer, normals.buffer, indices.buffer, signed.buffer] };
    },

    section({ point, normal }) {
      const live = shown(), plane = { point, normal }, ref = metrics.sectionMesh(live.meshes.eval, plane), out = {};
      for (const w of ['A', 'B']) {
        const s = metrics.sectionMesh(live.meshes[w], plane);
        out[w] = s.segmentCount && ref.segmentCount ? metrics.compareSections(s, ref, { spacing: 0.002 }) : null;
      }
      return { ref: ref.polylines.map((p) => ({ closed: p.closed, points: p.points })), compare: JSON.parse(JSON.stringify(out)), level: live.request.evalLevel, hash: { ...sent } };
    },

    exportSnapshot: () => ({ text: JSON.stringify(core.exportSnapshot(shown(), fixture, { meshes: ['work', 'A', 'B'] })) }),
    exportPreset: () => ({ preset: { schema: 'clay-preset/1', fixture, request: session.result.request } }),
    importSnapshot({ json }) {
      const s = core.loadSnapshot(json);
      if (s.status !== 'ok') return { failed: s };
      const bad = start(s.fixture, s.request);
      if (bad) return { failed: bad };
      return state({ fixtureName: s.fixture.name, seams: seamEdges(s.fixture), materials: s.fixture.materials, regions: s.fixture.regions }, true);
    },
  };

  return (name, args) => {
    const t0 = now(), result = ops[name](args ?? {});
    result.hostMs = now() - t0;
    return result;
  };
}
