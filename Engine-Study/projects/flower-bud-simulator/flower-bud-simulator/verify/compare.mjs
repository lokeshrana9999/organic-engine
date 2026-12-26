// Compares two exported snapshots: repeat of one pose, a different pose, or double resolution.
import { idTable, fnv } from './topology.mjs';
import { maxMove } from './measure.mjs';
import { TOL } from './tolerances.mjs';

const stable = (x) => (Array.isArray(x) ? `[${x.map(stable)}]` : x && typeof x === 'object' ? `{${Object.keys(x).sort().map((k) => `${k}:${stable(x[k])}`)}}` : JSON.stringify(x));
const without = (o, keys) => Object.fromEntries(Object.entries(o ?? {}).filter(([k]) => !keys.includes(k)));
const list = (p) => Array.from({ length: p.vertexCount }, (_, i) => p.vertexStart + i);

/** A and B are {snap, report}. A is the baseline. */
export function compare(A, B) {
  const a = A.snap, b = B.snap, defects = [], add = (code, text, ids = []) => defects.push({ code, text, ids });
  const idsSame = stable(a.petals.map((p) => p.id)) === stable(b.petals.map((p) => p.id));
  const hashA = fnv(a.I, idTable(a)), hashB = fnv(b.I, idTable(b)), sameConn = hashA === hashB && a.nv === b.nv;
  const sameRest = stable(without(a.request, ['opening', 'resolution', 'name'])) === stable(without(b.request, ['opening', 'resolution', 'name']));
  const resA = a.request.resolution, resB = b.request.resolution, sameRes = stable(resA) === stable(resB), sameOpening = a.opening === b.opening;
  const mode = sameConn ? (sameRest && sameOpening ? 'repeat' : 'pose-change') : (!sameRes || a.nt !== b.nt) && sameRest && sameOpening && idsSame ? 'refinement' : 'different-flowers';
  const out = { mode, idsUnchanged: idsSame, connectivityHash: [hashA, hashB], claimedHash: [a.hash, b.hash], sameRequest: sameRest, openings: [a.opening, b.opening], defects };
  if (sameConn !== (a.hash === b.hash)) add('HASH_CLAIM', `claimed connectivity hashes ${a.hash === b.hash ? 'agree' : 'differ'} but the index buffers and id blocks ${sameConn ? 'agree' : 'differ'}`);
  if (sameRest && sameRes && !sameConn) add('CONNECTIVITY_CHANGED', 'same request and resolution, but ids or triangles changed');
  if (!idsSame && sameRest) add('IDS_CHANGED', 'petal ids changed although the request did not');
  if (sameConn) {
    out.petals = a.petals.map((p) => ({ id: p.id, maxVertexMove: maxMove(a.P, b.P, list(p)), stripMove: maxMove(a.P, b.P, p.anchorVertices) }));
    out.maxVertexMove = Math.max(...out.petals.map((p) => p.maxVertexMove)); out.maxStripMove = Math.max(...out.petals.map((p) => p.stripMove));
    out.restMove = maxMove(a.rest, b.rest, Array.from({ length: a.nv }, (_, i) => i));
    if (a.base) out.baseMove = maxMove(a.P, b.P, list(a.base));
    if (mode === 'repeat' && out.maxVertexMove > TOL.fixed) add('NOT_REPRODUCED', `same request and opening, but a vertex differs by ${out.maxVertexMove.toExponential(2)} mm`);
    if (sameRest && out.maxStripMove > TOL.fixed) add('STRIP_MOVED', `attachment strip moved ${out.maxStripMove.toExponential(2)} mm between openings`, out.petals.filter((p) => p.stripMove > TOL.fixed).map((p) => p.id));
    if (sameRest && out.baseMove > TOL.fixed) add('BASE_MOVED', `base moved ${out.baseMove.toExponential(2)} mm`);
  } else if (mode === 'refinement') {
    const pct = (x, y) => 100 * (y / x - 1), ra = A.report, rb = B.report;
    if (!ra.petals || !rb.petals) { add('REFINEMENT_UNMEASURED', 'one of the two meshes could not be measured'); return out; }
    out.triangles = [a.nt, b.nt];
    out.petals = ra.petals.map((p, i) => { const q = rb.petals[i]; return { id: p.id, length: [p.length, q.length], lengthPct: pct(p.length, q.length), area: [p.area, q.area], areaPct: pct(p.area, q.area), minThickness: [p.thickness.min, q.thickness.min] }; });
    out.maxLengthPct = Math.max(...out.petals.map((p) => Math.abs(p.lengthPct))); out.maxAreaPct = Math.max(...out.petals.map((p) => Math.abs(p.areaPct)));
    out.minDistance = [ra.summary.minDistance, rb.summary.minDistance]; out.crossingPairs = [ra.summary.crossingPairs, rb.summary.crossingPairs];
    const changed = ra.pairs.filter((p, i) => p.crossing !== rb.pairs[i].crossing).map((p) => `${p.a}-${p.b}`); out.pairsThatChangedVerdict = changed;
    if (out.maxLengthPct > TOL.refineLengthPct) add('LENGTH_NOT_CONVERGED', `spine length changes ${out.maxLengthPct.toFixed(3)}% at the other resolution (limit ${TOL.refineLengthPct}%)`);
    if (out.maxAreaPct > TOL.refineAreaPct) add('AREA_NOT_CONVERGED', `area changes ${out.maxAreaPct.toFixed(3)}% at the other resolution (limit ${TOL.refineAreaPct}%)`);
    if (changed.length) add('VERDICT_NOT_CONVERGED', `crossing verdict differs between resolutions for ${changed.join(', ')}`, changed);
    if (a.status !== b.status) add('STATUS_NOT_CONVERGED', `claimed status is ${a.status} at one resolution and ${b.status} at the other`);
    const f = b.refinement?.coarseToFine ? [a, b] : a.refinement?.coarseToFine ? [b, a] : null;
    if (f) {
      const [c, d] = f, map = d.refinement.coarseToFine?.data ?? d.refinement.coarseToFine; let m = 0, s = 0, n = 0, bad = 0;
      if (d.refinement.parentHash !== c.hash) add('PARENT_HASH', `fine mesh names parent ${d.refinement.parentHash}, the coarse mesh is ${c.hash}`);
      for (let v = 0; v < c.nv; v++) { const w = map[v]; if (w === undefined || w === null || w < 0) continue; if (!(Number.isInteger(w) && w < d.nv)) { bad++; continue; } const e = Math.hypot(c.P[3 * v] - d.P[3 * w], c.P[3 * v + 1] - d.P[3 * w + 1], c.P[3 * v + 2] - d.P[3 * w + 2]); m = Math.max(m, e); s += e; n++; }
      out.parentage = { mapped: n, of: c.nv, meanMove: s / n, maxMove: m }; if (bad) add('PARENT_RANGE', `${bad} coarse-to-fine entries are out of range`);
    }
  }
  return out;
}
