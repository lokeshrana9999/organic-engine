// Answers the editor's questions with the numerical core. Runs in a worker, or on the page itself where workers are blocked.
import * as core from '../core/index.js';

/** @param {(message: object, transfer?: Transferable[]) => void} postMessage receives the answers
 *  @returns {(message: object) => void} takes the questions */
export function createHost(postMessage) {
let prepared = null, layout = null, idMap = null;
const layoutOf = (r) => JSON.stringify([r.rings?.map((g) => [g.id, g.count]), r.resolution]);

/** A changed petal count only reaches this point through the Rebuild button, a loaded file, or undo of either. */
function solvePose(request, opening) {
  const full = { ...request, opening }, key = layoutOf(full);
  if (!prepared) {
    const p = core.prepare(full);
    if (!p.prepared) return p;
    prepared = p; layout = key;
  } else if (key !== layout) {
    const next = core.rebind(prepared, full);
    if (!next.prepared.prepared) return next.prepared;
    prepared = next.prepared; layout = key; idMap = next.idMap;
  }
  return core.solve(prepared, { request: full });
}

const connectivity = (r) => ({ hash: r.mesh.connectivityHash, indices: r.mesh.indices, triangleMaterial: r.mesh.triangleMaterial, restPositions: r.mesh.restPositions, petals: r.petals, base: r.base });
function pack(result, known) {
  const out = { status: result.status, messages: result.messages ?? [], timings: result.timings ?? {}, fit: result.fit };
  if (!result.mesh?.positions?.length) return out;
  const t = performance.now();
  out.positions = result.mesh.positions.slice();
  out.connHash = result.mesh.connectivityHash;
  if (!known.includes(out.connHash)) out.conn = connectivity(result);
  if (result.status !== 'numerical-failure') out.measure = core.measure(result, { gaps: false }).petals;
  out.shape = result.achieved?.petals;
  if (idMap) { out.idMap = { added: idMap.added, removed: idMap.removed }; idMap = null; }
  out.timings = { ...out.timings, measureMs: performance.now() - t };
  return out;
}
const send = (m) => postMessage(m, m.positions ? [m.positions.buffer] : []);
const progress = (value, extra) => postMessage({ type: 'progress', value, ...extra });
const need = (r) => { if (!r.mesh) throw Object.assign(new Error(r.messages?.[0]?.text ?? 'No mesh for this request'), { code: r.messages?.[0]?.code }); return r; };

const handlers = {
  scan({ request, from, to, samples }) {
    const p = core.prepare({ ...request, opening: from });
    if (!p.prepared) throw new Error(p.messages[0].text);
    return { scan: core.scanMotion(p, { from, to, samples, onProgress: (v, sample) => progress(v, { sample }) }) };
  },
  order: ({ request }) => core.orderReport(request),
  coverage({ request, opening, radius }) {
    const r = need(solvePose(request, opening));
    return { coverage: core.coverage(r, { targetRadius: radius, samples: 600 }), status: r.status };
  },
  /** Tightest gap of every petal, with the two closest points. */
  gaps({ request, opening }) {
    const r = need(solvePose(request, opening));
    return { gaps: r.petals.map((p, i) => {
      const g = core.minimumGap(r, { of: p.id, bound: 1e6 });
      progress((i + 1) / r.petals.length);
      return g && { id: p.id, distance: g.distance, neighbour: g.a === p.id ? g.b : g.a, a: g.pointA, b: g.pointB };
    }).filter(Boolean) };
  },
  curves({ request, count }) {
    const samples = [];
    for (let i = 0; i < count; i++) {
      const opening = i / (count - 1), r = solvePose(request, opening);
      if (r.mesh) samples.push({ opening, status: r.status, petals: Object.fromEntries(core.measure(r, { gaps: false }).petals.map((m) => [m.id, { spineLength: m.achieved.spineLength, area: m.achieved.surfaceArea, minThickness: m.achieved.thicknessMin, asked: m.requested }])) });
      else samples.push({ opening, status: r.status, petals: {} });
      progress((i + 1) / count);
    }
    return { samples };
  },
  /** Snapshot of the pose on screen; solved again from the authored request, which gives the same bits. */
  snapshot({ request, opening }) { const r = need(solvePose(request, opening)); return { text: JSON.stringify(core.toSnapshot(r)) }; },
  load({ text, known }) {
    const r = core.loadSnapshot(text);
    const v = core.validateRequest(r.request);
    if (!v.ok) throw new Error(`The request inside the snapshot is not valid. ${v.errors[0].text}`);
    return { ...pack(r, known), opening: r.opening, request: v.request };
  },
  validate({ request }) { const v = core.validateRequest(request); return { ok: v.ok, request: v.request, errors: v.errors }; },
};

return (m) => {
  if (m.type === 'pose') {
    let result;
    try { result = solvePose(m.request, m.opening); } catch (e) { result = { status: 'numerical-failure', messages: [{ level: 'error', code: 'EXCEPTION', text: `the solver stopped with an error: ${e.message}`, ids: [] }] }; }
    send({ type: 'pose', seq: m.seq, opening: m.opening, ...pack(result, m.known) });
    return;
  }
  try { send({ type: 'reply', id: m.id, ...handlers[m.type](m) }); } catch (e) { postMessage({ type: 'reply', id: m.id, error: { message: e.message, code: e.code, name: e.name } }); }
};
}
