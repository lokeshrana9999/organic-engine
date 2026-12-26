// Transfer trial through the public API only: no viewer, no branch on the fixture's shape.
// `node scripts/transfer.mjs [fixture ...]` ; the first real failure ever seen stays in results/failure-log.json (--dry runs without touching it).
import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import * as core from '../src/core/index.js';
import { Report, fixture, ROOT, safe } from './verify/lib/harness.mjs';
import { at, sub, len, topology, meshRawHash, rawHash } from './verify/lib/mesh.mjs';
import { heights, restOf, attributeErrors, rootCoverage, placeAnchor, parentMapErrors } from './verify/lib/measures.mjs';
import { clone, triangles, reach, REACH_TOL } from './verify/lib/trial.mjs';

const names = process.argv.slice(2).filter(a => !a.startsWith('--')), LOG = ROOT + 'results/failure-log.json', log = existsSync(LOG) ? JSON.parse(readFileSync(LOG, 'utf8')) : { schema: 'clay-failure-log/1', policy: 'Entries are written by scripts/transfer.mjs when a check fails for the first time. They are never removed; laterStatus is appended.', entries: [] };
const dry = process.argv.includes('--dry'), R = new Report('transfer'), seen = new Map();
function check(fx, params, op, name, pass, o) {
  const id = `${fx.name} / ${op} / ${name}`; R.check(op, `${fx.name}: ${name}`, pass, o); seen.set(id, pass);
  if (!dry && pass === false && !log.entries.some(e => e.id === id)) log.entries.push({ id, first: log.entries.length === 0, observedAt: new Date().toISOString(), fixture: fx.name, parameters: params, operation: op, witness: o?.witness ?? null, expected: o?.requested ?? 'pass', observed: o?.achieved ?? 'fail', reproduce: `node scripts/transfer.mjs ${currentFile}`, laterStatus: [] });
}
let currentFile = '';
const lerp = (a, b, t) => a + (b - a) * t;
for (const file of names.length ? names : ['transfer-sleeve', 'transfer-sleeve-ringloop']) {
  currentFile = file; const fx = fixture(file); let params = null; const C = (...a) => check(fx, params, ...a);
  const imp = R.attempt('import', `${file} importFixture`, () => core.importFixture(fx)); C('import', 'accepted', imp?.status === 'ok', { requested: 'ok', achieved: imp ? `${imp.status} ${imp.message ?? ''}` : 'threw', witness: imp?.witnesses }); if (imp?.status !== 'ok') continue;
  // Expected topology from the file itself, merging declared pairs only.
  const weld = fx.vertices.map((_, i) => i); for (const [a, b] of fx.identifications ?? []) { const m = Math.min(weld[a], weld[b]); weld[a] = weld[b] = m; }
  const want = topology({ positions: Float64Array.from(fx.vertices.flat()), indices: Uint32Array.from(fx.faces.flat().map(v => weld[v])) }), wantTopo = { components: want.components, euler: want.euler, loops: want.boundaryLoops };
  C('import', 'reported topology equals own count', imp.topology.components === want.components && JSON.stringify(imp.topology.boundaryLoops?.length ?? imp.topology.boundaryLoops) === String(want.boundaryLoops), { requested: JSON.stringify(wantTopo), achieved: JSON.stringify({ components: imp.topology.components, loops: imp.topology.boundaryLoops?.length ?? imp.topology.boundaryLoops, eulers: imp.topology.eulers }) });
  // Seam edges: a declared pair on each of two faces. Everything about the seam is derived from the declaration.
  const partner = new Map(); for (const [a, b] of fx.identifications) { partner.set(a, b); partner.set(b, a); }
  const seamSide = []; fx.faces.forEach((f, r) => { for (let k = 0; k < 3; k++) if (partner.has(f[k]) && partner.has(f[(k + 1) % 3])) seamSide.push({ root: r, k, a: f[k], b: f[(k + 1) % 3] }); });
  const seamPairs = seamSide.flatMap(s => { const t = seamSide.find(q => q.a === partner.get(s.b) && q.b === partner.get(s.a)); return t && s.root < t.root ? [[s, t]] : []; }), onEdge = (m, f, c, s) => m.faceRoot[f] === s.root && m.cornerBary[9 * f + 3 * c + (s.k + 2) % 3] === 0;
  const loopV = fx.protectedLoops[0].vertices, cornerOf = v => { const r = fx.faces.findIndex(f => f.includes(v)); return { r, k: fx.faces[r].indexOf(v) }; };
  const base = core.defaultRequest(fx), mid = seamPairs.map(([s]) => s).sort((p, q) => Math.abs(fx.vertices[p.a][1] + fx.vertices[p.b][1]) - Math.abs(fx.vertices[q.a][1] + fx.vertices[q.b][1]))[0];
  // Stroke path: from the third corner on one side of a seam edge to the third corner on the other side.
  const other = seamPairs.find(p => p.includes(mid) || p.some(s => s.root === mid.root && s.k === mid.k)), inside = s => { const b = [0.2, 0.2, 0.2]; b[(s.k + 2) % 3] = 0.6; return { face: s.root, bary: b }; }, onSeam = s => { const b = [0, 0, 0]; b[s.k] = 0.5; b[(s.k + 1) % 3] = 0.5; return { face: s.root, bary: b }; };
  const strokes = [{ id: 'seam-dimple', kind: 'stamp', stamp: 'dimple', points: [onSeam(other[0])], radius: 0.14, strength: 0.03, falloff: 0.9, spacing: 0.1 }, { id: 'seam-groove', kind: 'groove', points: [inside(other[0]), inside(other[1])], radius: 0.05, strength: 0.015, falloff: 0.9, spacing: 0.04 }];
  { const c = cornerOf(loopV[2]), b = [0.1, 0.1, 0.1]; b[c.k] = 0.8; strokes.push({ id: 'loop-ring', kind: 'stamp', stamp: 'ring', points: [{ face: c.r, bary: b }], radius: 0.16, strength: 0.025, falloff: 1, spacing: 0.1 }); }
  const slope = 1.875 * strokes.reduce((s, q) => s + q.strength / (q.radius * q.falloff * (q.stamp === 'ring' ? 0.38 : 1)), 0); // steepest possible |dh/ds| of the summed profiles
  let loopPos = null, restAt = new Map();
  const battery = (op, r, expect = 'ok') => {
    C(op, 'status', r.status === expect, { requested: expect, achieved: `${r.status} ${r.message ?? ''}`, witness: r.status === expect ? null : r.witnesses }); if (!r.meshes?.work) return;
    for (const k of ['eval', 'work', 'A', 'B']) {
      const m = r.meshes[k], n = s => `${k} ${s}`; if (!m) { C(op, n('exists'), false, { requested: 'mesh', achieved: 'missing' }); continue; }
      const t = topology(m), I = m.indices, F = triangles(m), h = heights(m), V = h.length; C(op, n('topology'), t.failures === 0 && t.components === want.components && t.euler === want.euler && t.boundaryLoops === want.boundaryLoops, { requested: JSON.stringify(wantTopo), achieved: JSON.stringify({ components: t.components, euler: t.euler, loops: t.boundaryLoops, faults: t.failures }), witness: t.failures ? Object.values(t.witnesses).flat().slice(0, 4) : null });
      const cov = rootCoverage(m, fx.faces.length); C(op, n('leaves tile every root exactly (parentage)'), cov.length === 0, { requested: 0, achieved: cov.length, witness: cov.slice(0, 3) });
      const a = attributeErrors(m, fx); C(op, n('material, region and corner UV follow the root'), !a.material.length && !a.region.length && !a.uv.length, { requested: 0, achieved: a.material.length + a.region.length + a.uv.length, witness: (a.uv[0] ?? a.material[0] ?? a.region[0]) !== undefined ? { uv: a.uv[0], material: a.material[0], region: a.region[0] } : null });
      // Seam: every refined seam edge must join a face from each side at the same two vertices, with a UV jump there.
      const half = new Map(); for (let f = 0; f < F; f++) for (let c = 0; c < 3; c++) half.set(I[3 * f + c] * V + I[3 * f + (c + 1) % 3], 3 * f + c); let edges = 0, open = 0, jump = 0, displaced = 0, wit = null, uvBad = 0;
      const sides = new Map(seamPairs.flatMap(([s, q]) => [[s.root, []], [q.root, []]])); for (const [s, q] of seamPairs) { sides.get(s.root).push(s); sides.get(q.root).push(q); }
      for (let f = 0; f < F; f++) for (const s of sides.get(m.faceRoot[f]) ?? []) for (let c = 0; c < 3; c++) { if (!onEdge(m, f, c, s) || !onEdge(m, f, (c + 1) % 3, s)) continue; edges++; const u = I[3 * f + c], v = I[3 * f + (c + 1) % 3], o = half.get(v * V + u); if (h[u] || h[v]) displaced++; if (o === undefined) { open++; wit ??= { face: m.faceId[f], vertices: [m.anchorId[u], m.anchorId[v]] }; continue; } const g = Math.floor(o / 3), oc = o - 3 * g, uv = (x, y) => [m.cornerUV[6 * x + 2 * y], m.cornerUV[6 * x + 2 * y + 1]], p = uv(f, c), w = uv(g, (oc + 1) % 3); const du = Math.abs(p[0] - w[0]), dv = Math.abs(p[1] - w[1]); if (du > 0.5) jump++; if (dv > 1e-9) uvBad++; }
      C(op, n('seam closed: both sides share vertices'), edges > 0 && open === 0, { requested: '0 open', achieved: `${open} open of ${edges}`, witness: wit }); C(op, n('UV jump kept on every seam edge'), jump === edges && uvBad === 0, { requested: edges, achieved: jump, unit: 'half edges' });
      if (r.request.strokes.some(q => q.id.startsWith('seam')) && !(op === 'coarsest display' && k === 'B')) C(op, n('stamp crosses the seam'), displaced > 0, { requested: '> 0 displaced seam half edges', achieved: displaced });
      // Height continuity: no edge may climb faster than the steepest profile allows, seam included.
      let worst = 0, we = null; for (let f = 0; f < F; f++) for (let c = 0; c < 3; c++) { const u = I[3 * f + c], v = I[3 * f + (c + 1) % 3], q = Math.abs(h[u] - h[v]) / len(sub(at(m.rest, u), at(m.rest, v))); if (q > worst) { worst = q; we = [m.anchorId[u], m.anchorId[v]]; } } C(op, n('height continuity, steepest edge'), worst <= slope * 1.1, { requested: `<= ${(slope * 1.1).toFixed(3)}`, achieved: worst, unit: 'du/du', witness: { anchors: we } });
      const at0 = new Map(); let twins = 0, tw = null; for (let v = 0; v < V; v++) { const q = at(m.rest, v).map(x => Math.round(x * 1e8)).join(); if (at0.has(q)) { twins++; tw ??= [m.anchorId[at0.get(q)], m.anchorId[v]]; } else at0.set(q, v); } C(op, n('no unshared coincident vertices'), twins === 0, { requested: 0, achieved: twins, witness: tw });
      // Persistent identity: an anchor id always means the same rest position, whatever the mesh.
      let drift = 0, dw = null; for (let v = 0; v < V; v++) { const p = at(m.rest, v), o = restAt.get(m.anchorId[v]); if (!o) restAt.set(m.anchorId[v], p); else if (p.some((x, j) => x !== o[j])) { drift++; dw ??= { anchorId: m.anchorId[v], was: o, now: p }; } } C(op, n('anchor ids keep their rest position bit for bit'), drift === 0, { requested: 0, achieved: drift, witness: dw });
      // Protected loop: coarse loop vertices found by anchor, whole refined loop by its flagged edges.
      const flagged = new Set(m.protectedEdges); let movedP = 0, mw = null; for (const v of flagged) if ([0, 1, 2].some(j => m.positions[3 * v + j] !== m.rest[3 * v + j])) { movedP++; mw ??= { anchorId: m.anchorId[v], h: h[v] }; }
      const spots = loopV.map(v => { const c = cornerOf(v), V0 = placeAnchor(m, { face: c.r, bary: [0, 1, 2].map(k => +(k === c.k)) }); return V0?.point; }), here = JSON.stringify(spots); loopPos ??= here; let onLoop = 0; const PL = [...flagged].map(v => at(m.rest, v)); for (const s of spots) if (PL.some(p => len(sub(p, s)) < 1e-12)) onLoop++;
      C(op, n('protected loop did not move'), movedP === 0 && flagged.size > 0, { requested: 0, achieved: movedP, unit: `of ${flagged.size} vertices`, witness: mw }); C(op, n('protected loop still carries its coarse vertices'), onLoop === loopV.length && here === loopPos, { requested: loopV.length, achieved: onLoop, unit: 'vertices' });
    }
    // Reach across the seam, measured on exported triangles with own shortest paths.
    if (op !== 'plain') { const m = r.meshes.work, dab = r.request.strokes.find(s => s.id === 'seam-dimple'); if (dab && r.request.strokes.length === 1) { const q = reach(m, () => true, [placeAnchor(m, dab.points[0]).point], dab.radius); C(op, 'dab reach is geodesic across the seam', q.beyond === 0 && q.missed === 0 && q.changed > 0, { requested: `<= ${dab.radius} (+${REACH_TOL * 100}% for our path length), 0 missed`, achieved: `${q.worst.toFixed(5)}, ${q.missed} missed of ${q.changed} changed`, unit: 'du', witness: q.missedWitness ?? q.beyondWitness }); } }
  };
  const harder = [
    ['dab row over the seam', [{ id: 'seam-dabs', kind: 'stamp', stamp: 'dimple', points: [inside(other[0]), inside(other[1])], radius: 0.08, strength: 0.015, falloff: 0.9, spacing: 0.06 }]],
    ['groove through the protected loop', [{ id: 'loop-cross', kind: 'groove', points: [cornerOf(loopV[0]), cornerOf(loopV[Math.floor(loopV.length / 3)])].map(c => ({ face: c.r, bary: [0, 1, 2].map(k => k === c.k ? 0.9 : 0.05) })), radius: 0.05, strength: 0.012, falloff: 0.9, spacing: 0.04 }]],
    ['coarsest display', strokes.slice(0, 1), { B: { mode: 'uniform', level: 0, policy: 'inspect' } }],
  ];
  for (const [op, st, display] of harder) R.attempt(file, op, () => { params = { strokes: st, display: display ?? base.display, budget: base.budget }; battery(op, core.build({ ...clone(base), strokes: st, display: { ...clone(base.display), ...display } }, fx)); });
  R.attempt(file, 'sequence', () => {
    const key = r => ['eval', 'work', 'A', 'B'].map(k => meshRawHash(r.meshes[k])).join('/'); params = { strokes: [], display: base.display, budget: base.budget };
    const s = core.createSession(fx, { ...clone(base), strokes: [] }); battery('plain', s.result); const k0 = key(s.result);
    const parents = (op, before) => { const m = s.result.binding?.map; if (!m) return C(op, 'commit carries a parent map', false, { requested: 'map', achieved: 'none' }); const e = parentMapErrors(before, s.result.meshes.work, m); C(op, 'parent map holds geometrically', e.bad.length === 0, { requested: '0 wrong', achieved: `${e.bad.length} wrong; same/refined/coarsened/none ${e.count.join('/')}`, witness: e.bad.slice(0, 3) }); };
    const work0 = s.result.meshes.work; params = { ...params, strokes: strokes.slice(0, 1) }; s.commit(strokes.slice(0, 1)); parents('stamp across seam', work0); battery('stamp across seam', s.result); const k1 = key(s.result);
    const work1 = s.result.meshes.work; params = { ...params, strokes }; s.commit(strokes); parents('groove and ring', work1); battery('groove and ring', s.result); const k2 = key(s.result), work2 = s.result.meshes.work;
    params = { ...params, display: { B: { mode: 'uniform', level: 3, policy: 'inspect' } } }; s.setDisplay('B', params.display.B); battery('display level 3', s.result); C('display level 3', 'work mesh untouched by a display change', meshRawHash(s.result.meshes.work) === meshRawHash(work2));
    params = { ...params, display: { B: { mode: 'proxy', triangles: 5000, policy: 'enforce' } } }; s.setDisplay('B', params.display.B); battery('display proxy 5000', s.result); const k4 = key(s.result);
    // Binding map: every new face must lie inside the ancestor it names, and every face must be mapped.
    const map = s.result.binding?.map; R.out.data.bindingMapKeys = map && Object.fromEntries(Object.entries(map).map(([k, v]) => [k, v && typeof v === 'object' ? Object.keys(v).slice(0, 8) : v]));
    s.undo(); s.undo(); C('undo', 'returns the state before both display changes', key(s.result) === k2, { requested: 'equal bytes', achieved: key(s.result) === k2 ? 'equal' : 'differs' }); battery('undo', s.result); s.undo(); C('undo', 'returns the single stamp', key(s.result) === k1); s.undo(); C('undo', 'returns the plain sleeve', key(s.result) === k0);
    for (let i = 0; i < 4; i++) s.redo(); C('redo', 'returns the last state', key(s.result) === k4); battery('redo', s.result);
    const snap = JSON.parse(JSON.stringify(core.exportSnapshot(s.result, fx, { meshes: ['eval', 'work', 'A', 'B'] }))), l = core.loadSnapshot(snap); C('reload', 'snapshot loads', l.status === 'ok', { requested: 'ok', achieved: `${l.status} ${l.message ?? ''}` }); if (l.status !== 'ok') return; C('reload', 'mesh bytes equal', key(l) === k4); battery('reload', { status: 'ok', request: l.request, meshes: l.meshes });
    const again = core.build(l.request, l.fixture); C('rebuild', 'rebuild after reload is bit-identical', key(again) === k4); C('rebuild', 'fixture survives the round trip', rawHash(Float64Array.from(l.fixture.vertices.flat())) === rawHash(Float64Array.from(fx.vertices.flat())));
  });
}
// The original observation is never edited. Where the core named no witness, the coarse faces under the stroke are added beside it.
for (const e of log.entries) if (!e.annotation && !(e.witness && JSON.stringify(e.witness) !== '[]')) { const f = (names.length ? names : ['transfer-sleeve', 'transfer-sleeve-ringloop']).map(fixture).find(x => x.name === e.fixture); if (f) e.annotation = { note: 'the core returned no witness; these are the coarse faces that hold the stroke anchors', coarseFaces: e.parameters.strokes.flatMap(s => s.points.map(p => ({ stroke: s.id, face: p.face, faceId: f.faceId[p.face] }))) }; }
for (const e of log.entries) { if (!seen.has(e.id)) { if (!names.length) e.laterStatus.push({ at: new Date().toISOString(), status: 'not reached (an earlier step stopped the run or the check was renamed)' }); continue; } const st = seen.get(e.id) ? 'passes' : 'fails'; if (e.laterStatus.at(-1)?.status !== st) e.laterStatus.push({ at: new Date().toISOString(), status: st }); }
if (!dry) writeFileSync(LOG, JSON.stringify(log, safe, 1) + '\n'); R.out.data.failureLogEntries = log.entries.length; const failed = R.out.checks.some(c => c.pass === false);
R.note(`Failure log holds ${log.entries.length} entries; they stay in the suite because each names a check that runs every time.`); if (!failed) console.log('all checks pass'); process.exit(R.finish());
