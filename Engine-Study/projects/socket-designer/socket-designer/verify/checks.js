// Turns an exported snapshot (plain JSON) plus the two fixture files into measurements and failures.
// Uses only measure.js and the files: the core's own diagnostics are compared at the end, never trusted.
import { readFileSync } from 'node:fs';
import { fileURLToPath, pathToFileURL } from 'node:url';
import path from 'node:path';
import * as M from './measure.js';

export const ROOT = fileURLToPath(new URL('../', import.meta.url));

/** Software test targets used by this verifier. */
export const TARGETS = {
  dimensionDriftPct: 1, joinAngleRefinedDeg: 5, pinnedDrift: 0, heldDrift: 1e-9, pathRepeat: 1e-9,
  minQuality: 0.05, maxTurnDeg: 60, weldTol: 1e-6, dimpleDepthTol: 1e-9, responseError: 0.02,
  samplingAreaPct: 2, samplingCentroid: 0.25,
};

const isPanelMat = (m) => m === 1 || m === 2, isAdapter = (m) => m >= 10 && m < 20, isTube = (m) => m === 20;

const partCache = new Map();
export function readPart(p) {
  const f = path.resolve(ROOT, p); if (!partCache.has(f)) partCache.set(f, JSON.parse(readFileSync(f, 'utf8'))); return partCache.get(f);
}
export const fileUrl = (p) => pathToFileURL(path.resolve(ROOT, p));

/** Facts read straight from the fixture JSON. */
export function facts(panel, tube) {
  const px = new Map(panel.vertexIds.map((id, i) => [id, i])), tx = new Map(tube.vertexIds.map((id, i) => [id, i]));
  const pp = (id) => panel.positions.slice(3 * px.get(id), 3 * px.get(id) + 3), tp = (id) => tube.positions.slice(3 * tx.get(id), 3 * tx.get(id) + 3);
  const pm = M.asMesh(panel), topo = M.topology(pm), d = M.dimpleState(pm, topo, panel.regions.dimple.materialId, 1);
  const lidMat = panel.regions.lid?.materialId ?? -1, keep = new Set(); panel.triangleMaterialIds.forEach((m, t) => { if (m !== lidMat) for (let k = 0; k < 3; k++) keep.add(panel.vertexIds[panel.triangles[3 * t + k]]); });
  const frame = panel.frame, rest = M.ringInFrame(tube.loops.mount.vertexIds.map(tp), frame);
  return { panel, tube, px, tx, pp, tp, frame, rest, dimpleRest: d, keptPanelIds: keep, aperture: panel.loops.aperture.vertexIds, mount: tube.loops.mount.vertexIds, perimeter: panel.loops.perimeter.vertexIds, outlet: tube.loops.outlet.vertexIds, lidMat };
}

const LENGTH_KEYS = new Set(['width', 'length', 'sideBias', 'adapterRadius', 'flex.amplitude', 'blendLength', 'heldStation']);
/** Percent difference; near zero the denominator is floored at 1 mm / 1 deg so that 0 stays testable. */
export const driftPct = (got, want) => (100 * Math.abs(got - want)) / Math.max(1, Math.abs(want));
export const weight = (s, B, p) => { if (s >= B) return 0; const x = Math.pow(s / B, p); return 1 - x * x * x * (10 - 15 * x + 6 * x * x); };

/**
 * Measure one snapshot. level "light" is used on every sweep step; "full" adds hanging nodes, self-intersection,
 * wall connectivity between sections, and the response profile.
 */
export function check(snap, F, { level = 'full', cache = {}, targets = TARGETS } = {}) {
  const fails = [], fail = (name, expected, observed, witnessIds = [], extra = {}) => fails.push({ check: name, expected, observed, witnessIds: [...new Set(witnessIds)].slice(0, 12), ...extra });
  const mesh = M.asMesh(snap), req = snap.request, full = level === 'full', obs = { vertices: mesh.nV, triangles: mesh.nT };
  const { ids, mats } = mesh, idsOf = (list) => [...list].map((i) => ids[i]), triIds = (t) => [0, 1, 2].map((k) => ids[mesh.T[3 * t + k]]);

  // ---- index topology: exact, and re-used while the connectivity is unchanged
  let topo = cache.topo;
  if (!topo || cache.T.length !== mesh.T.length || !mesh.T.every((x, i) => x === cache.T[i]) || !mats.every((x, i) => x === cache.mats[i])) {
    topo = M.topology(mesh); Object.assign(cache, { topo, T: mesh.T, mats: Array.from(mats), index: null });
    const all = [...topo.eA.keys()]; cache.classes = { all, inner: all.filter((e) => topo.eTris[e].length === 2) };
    cache.aperture = M.materialJoint(mesh, topo, isPanelMat, isAdapter); cache.mount = M.materialJoint(mesh, topo, isAdapter, isTube);
    const J = new Set([...cache.aperture.edges, ...cache.mount.edges]), of = (fn) => cache.classes.inner.filter((e) => !J.has(e) && topo.eTris[e].every((t) => fn(mats[t])));
    Object.assign(cache.classes, { adapter: of(isAdapter), tube: of(isTube), panel: of((m) => m === 1), fillet: of((m) => m === 10) });
  }
  obs.topology = { edges: topo.nE, euler: topo.euler, components: topo.components.length, boundaryLoops: topo.boundaryLoops.length, maxFacesPerEdge: topo.maxFacesPerEdge };
  if (new Set(ids).size !== ids.length) fail('unique ids', 'no repeated vertex ID', `${ids.length - new Set(ids).size} repeats`);
  if (topo.nonManifoldEdges.length) fail('two faces per interior edge', '<= 2 faces on every edge', `${topo.nonManifoldEdges.length} edges, up to ${topo.maxFacesPerEdge} faces`, idsOf(topo.nonManifoldEdges.flatMap((e) => [topo.eA[e], topo.eB[e]])));
  if (topo.inconsistentEdges.length) fail('consistent orientation', '0 clashing edges', topo.inconsistentEdges.length, idsOf(topo.inconsistentEdges.flatMap((e) => [topo.eA[e], topo.eB[e]])));
  if (topo.multiFan.length || topo.unused.length) fail('one fan per vertex', '1 fan everywhere', `${topo.multiFan.length} multi-fan, ${topo.unused.length} unused`, idsOf([...topo.multiFan, ...topo.unused]));
  if (topo.duplicateFaces.length || topo.degenerate.length) fail('no duplicate faces', '0', `${topo.duplicateFaces.length} duplicate, ${topo.degenerate.length} index-degenerate`, topo.duplicateFaces.flat().concat(topo.degenerate).flatMap(triIds));
  if (topo.components.length !== 1) fail('one component', 1, topo.components.length, triIds(topo.components[1]?.firstTriangle ?? 0));
  if (topo.euler !== 0) fail('Euler characteristic', '0 (a sheet with two openings)', topo.euler);
  if (mats.includes(3)) fail('no lid in output', 'no material 3', 'material 3 present');

  const map = snap.parentage?.idMap ? new Map(snap.parentage.idMap.filter((r) => r[0] === 'tube').map((r) => [r[1], r[2]])) : null, tid = (id) => (map ? map.get(id) : id);
  const ix = (cache.index ??= new Map([...ids].map((id, i) => [id, i]))), idx = (list) => list.map((id) => ix.get(id));
  const sameSet = (loop, want) => { const have = new Set(idsOf(loop)); return want.every((id) => have.has(id)); };
  const names = topo.boundaryLoops.map((l) => (sameSet(l, F.perimeter) ? 'perimeter' : sameSet(l, F.outlet.map(tid)) ? 'outlet' : 'unexpected'));
  obs.topology.boundaryNames = names;
  if (names.slice().sort().join() !== 'outlet,perimeter' || topo.brokenBoundary.length) fail('exactly the expected boundaries', 'perimeter + outlet', names.join(' + ') || 'none', idsOf(topo.boundaryLoops.filter((_, i) => names[i] === 'unexpected').flat()));

  const need = [...F.keptPanelIds, ...F.tube.vertexIds.map(tid)], lost = need.filter((id) => !ix.has(id));
  if (lost.length) { fail('source IDs preserved', 'every panel and tube ID present', `${lost.length} missing`, lost); return { obs, fails, mesh, topo }; }
  if (cache.aperture.loops.length !== 1 || cache.mount.loops.length !== 1 || cache.aperture.broken.length || cache.mount.broken.length) { fail('one shared loop per joint', '1 aperture + 1 mount', `${cache.aperture.loops.length} + ${cache.mount.loops.length}`); return { obs, fails, mesh, topo }; }
  const apLoop = cache.aperture.loops[0], moLoop = cache.mount.loops[0];
  for (const [n, loop, want] of [['aperture', apLoop, F.aperture], ['mount', moLoop, F.mount.map(tid)]]) if (!sameSet(loop, want)) fail(`${n} joint uses the source loop`, 'all loop IDs on the joint', 'some absent', want.filter((id) => !idsOf(loop).includes(id)));

  // ---- triangles
  const stats = M.triangleStats(mesh); if (!stats.finite) { fail('finite coordinates', 'all finite', 'NaN or Infinity'); return { obs, fails, mesh, topo }; }
  obs.minQuality = stats.minQuality; obs.minQualityIds = triIds(stats.minQualityTriangle); obs.minArea = stats.minArea;
  if (stats.minQuality < targets.minQuality) fail('triangle quality', `>= ${targets.minQuality}`, stats.minQuality, obs.minQualityIds);
  const turn = M.dihedrals(mesh, topo, stats), worst = (list) => { const m = M.maxOver(turn, list); return { deg: m.max, ids: m.index < 0 ? [] : idsOf([topo.eA[m.index], topo.eB[m.index]]) }; };
  obs.turn = { aperture: worst(cache.aperture.edges), mount: worst(cache.mount.edges), adapter: worst(cache.classes.adapter), fillet: worst(cache.classes.fillet), tube: worst(cache.classes.tube), panel: worst(cache.classes.panel) };
  if (req.sampling === 2) for (const j of ['aperture', 'mount']) if (obs.turn[j].deg > targets.joinAngleRefinedDeg) fail(`refined ${j} join angle`, `<= ${targets.joinAngleRefinedDeg} deg`, obs.turn[j].deg, obs.turn[j].ids);
  const sharp = [obs.turn.adapter, obs.turn.tube, obs.turn.mount, obs.turn.aperture].sort((a, b) => b.deg - a.deg)[0]; obs.sharpestTurn = sharp;
  if (sharp.deg > targets.maxTurnDeg) fail('no crease in the lining', `<= ${targets.maxTurnDeg} deg between neighbours`, sharp.deg, sharp.ids);

  // ---- anchors, against the fixture files themselves
  const against = (list, get, name, tol) => { let max = 0, id = null; for (const s of list) { const i = ix.get(name === 'pinned' ? s : tid(s)), d = M.dist(M.at(mesh, i), get(s)); if (d > max) { max = d; id = s; } } obs[`${name}Drift`] = max; if (max > tol) fail(`${name} vertices at rest`, `<= ${tol} mm`, max, [id]); };
  against(F.perimeter, F.pp, 'pinned', targets.pinnedDrift);
  const heldIds = F.tube.vertexIds.filter((_, i) => F.tube.stations[i] >= req.heldStation); obs.heldCount = heldIds.length;
  against(heldIds, F.tp, 'held', targets.heldDrift); against(F.outlet, F.tp, 'outlet', targets.heldDrift);

  // ---- dimensions, in an aperture frame recovered from the moved aperture vertices
  const rigid = M.fitRigid(F.aperture.map(F.pp), idx(F.aperture).map((i) => M.at(mesh, i))), fr = { origin: rigid.apply(F.frame.origin), u: rigid.rotate(F.frame.u), v: rigid.rotate(F.frame.v), n: rigid.rotate(F.frame.n) };
  const moPts = moLoop.map((i) => M.at(mesh, i)), apPts = apLoop.map((i) => M.at(mesh, i)), ring = M.ringInFrame(moPts, fr), apM = M.loopMetrics(apPts);
  obs.apertureRigidResidual = rigid.residual; if (rigid.residual > 1e-6) fail('aperture keeps its shape', 'rigid motion, <= 1e-6 mm', rigid.residual);
  const signed = { aperture: M.signedArea(idx(F.aperture).map((i) => M.at(mesh, i)), fr.n), mount: M.signedArea(idx(F.mount.map(tid)).map((i) => M.at(mesh, i)), fr.n) }; obs.signedArea = signed;
  const flips = snap.repairs?.length || req.repair?.winding; if (!(signed.aperture > 0) || (!(signed.mount > 0) && !flips)) fail('loops counter-clockwise about n', '> 0', signed);
  const vals = { width: ring.width, length: ring.length, sideBias: ring.sideBias, tiltDeg: ring.tiltDeg, 'flex.amplitude': -M.dot(M.sub(fr.origin, F.frame.origin), F.frame.n), 'flex.rockDeg': M.rotationAbout(rigid.rotate, F.frame.v, F.frame.u) };
  const c = apM.arcCentroid, down = M.dot(apM.normal, fr.n) > 0 ? apM.normal : M.mul(apM.normal, -1);
  const radii = M.filletRadii(mesh, { origin: fr.origin, axis: fr.n, through: (full ? apPts : apPts.filter((_, i) => i % Math.max(1, Math.round(apPts.length / 8)) === 0)), materials: [10] });
  if (radii.length) { const r = radii.map((x) => x.r).sort((a, b) => a - b); vals.adapterRadius = r[r.length >> 1]; obs.fillet = { median: vals.adapterRadius, min: r[0], max: r[r.length - 1], cuts: r.length, worstRms: Math.max(...radii.map((x) => x.rms)), minArcDeg: Math.min(...radii.map((x) => x.arcDeg)) }; } else fail('fillet present', 'arcs in the meridional cuts', 'none');
  const want = (k) => k.split('.').reduce((o, p) => o[p], req); obs.values = {};
  for (const [k, got] of Object.entries(vals)) { const w = want(k), d = driftPct(got, w); obs.values[k] = { requested: w, measured: got, driftPct: d, unit: LENGTH_KEYS.has(k) ? 'mm' : 'deg' }; if (!(d <= targets.dimensionDriftPct)) fail(`measured ${k}`, `${w} within ${targets.dimensionDriftPct}%`, got); }

  // ---- tube decay: nothing at or past the blend length moves
  { let far = -1, id = null; F.tube.vertexIds.forEach((v, i) => { const s = F.tube.stations[i]; if (s >= req.blendLength && M.dist(M.at(mesh, ix.get(tid(v))), F.tp(v)) > targets.heldDrift && s > far) { far = s; id = v; } }); if (far >= 0) fail('edits decay by the blend length', `rest beyond ${req.blendLength} mm`, `station ${far} moved`, [id]); }
  if (full) obs.response = responseProfile(mesh, F, ix, tid, req);

  // ---- constraints owned by the parts
  const cone = M.angleDeg(ring.normal, F.tube.incomingTangent.axis); obs.incomingTangentDeg = cone;
  if (cone > F.tube.incomingTangent.maxAngleDeg + 1e-6) fail('incoming tangent inside the tube\'s cone', `<= ${F.tube.incomingTangent.maxAngleDeg} deg`, cone);
  { const box = F.panel.installation, f0 = F.frame; let m = Infinity, id = null; for (let i = 0; i < mesh.nV; i++) if (cacheSide(cache, mesh)[i]) { const r = M.sub(M.at(mesh, i), f0.origin), g = Math.min(box.halfU - Math.abs(M.dot(r, f0.u)), box.halfV - Math.abs(M.dot(r, f0.v)), box.depth - M.dot(r, f0.n)); if (g < m) { m = g; id = ids[i]; } } obs.envelopeMargin = m; if (m < -1e-9) fail('inside the installation envelope', 'margin >= 0 mm', m, [id]); }
  const dm = M.dimpleState(mesh, topo, F.panel.regions.dimple.materialId, 1); obs.dimple = { depth: dm.depth, restDepth: F.dimpleRest.depth, blind: dm.blind };
  if (!dm.blind) fail('dimple stays blind', 'one sewn disc', dm); 
  // the dimple may ride on the flexing panel, so its depth is compared as a relative change
  const dd = driftPct(dm.depth, F.dimpleRest.depth), flexing = req.flex.amplitude !== 0 || req.flex.rockDeg !== 0; if (flexing ? dd > 1 : Math.abs(dm.depth - F.dimpleRest.depth) > targets.dimpleDepthTol) fail('dimple keeps its depth', F.dimpleRest.depth, dm.depth, [ids[dm.deepest]]);

  // ---- hidden cracks and contact
  const co = M.coincident(mesh, topo, targets.weldTol); obs.coincidentVertices = co.pairs.length; obs.coincidentRings = co.rings;
  if (co.pairs.length) fail('no coincident vertices or rings', 0, `${co.pairs.length} pairs, ${co.rings} rings`, idsOf(co.pairs.flat()));
  const grid = new M.TriGrid(mesh);
  if (full) {
    const tj = M.tJunctions(mesh, topo, { grid, tol: targets.weldTol }); obs.tJunctions = tj.length; if (tj.length) fail('no T-junctions', 0, tj.length, idsOf(tj.flatMap((x) => [x.vertex, ...x.edge])));
    const si = M.selfIntersections(mesh, { grid }); obs.selfIntersections = si.pairs.length; obs.selfIntersectionPairsTested = si.tested; if (si.pairs.length) fail('no self-intersection', 0, `${si.pairs.length}${si.truncated ? '+' : ''} pairs`, si.pairs.flat().flatMap(triIds));
  } else obs.selfIntersections = null;

  // ---- open passage, along a route derived from the sections
  const out = topo.boundaryLoops[names.indexOf('outlet')];
  if (out) {
    const oM = M.loopMetrics(out.map((i) => M.at(mesh, i))), oD = M.dot(oM.normal, fr.n) > 0 ? oM.normal : M.mul(oM.normal, -1);
    const w = M.lumenWalk(mesh, topo, { start: c, startDir: down, end: oM.arcCentroid, endDir: oD, grid, step: full ? 2 : 4, strips: full, wallMaterial: (x) => isAdapter(x) || isTube(x) });
    obs.lumen = { open: w.open, stations: w.stations.length, minClearance: w.minClearance, required: F.tube.envelope.clearRadius, casts: w.casts, onPlaneVertices: w.stations.reduce((s, x) => s + x.onPlaneVertices, 0), planeOffsetUsed: 0, minArea: Math.min(...w.stations.map((s) => s.area)) };
    if (!w.open) fail('route through the socket is open', 'connected closed sections, nothing across them', w.problems.length ? w.problems.map((p) => `${p.code}@${p.station}`).join(', ') : `${w.obstructing.length} triangles in the way`, w.obstructing.flatMap(triIds));
    if (w.minClearance < F.tube.envelope.clearRadius) fail('clear radius along the route', `>= ${F.tube.envelope.clearRadius} mm`, w.minClearance);
    if (full) obs.route = w.stations;
  }
  return { obs, fails, mesh, topo, frame: fr, joints: { aperture: apLoop, mount: moLoop } };
}
function cacheSide(cache, mesh) { // vertices of the adapter and tube
  if (cache.sideOf !== cache.topo) { const s = new Uint8Array(mesh.nV); for (let t = 0; t < mesh.nT; t++) if (mesh.mats[t] >= 10) for (let k = 0; k < 3; k++) s[mesh.T[3 * t + k]] = 1; cache.side = s; cache.sideOf = cache.topo; } return cache.side;
}
/**
 * Mean ring displacement by station relative to the mount ring, compared with the documented profile.
 * Only for edits that translate the mount: a rotation also carries far rings sideways by their lever arm,
 * so their mean displacement is not the weight itself.
 */
export function responseProfile(mesh, F, ix, tid, req) {
  if (req.flex.rockDeg !== 0 || Math.abs(req.tiltDeg - F.rest.tiltDeg) > 1e-6) return { measurable: false };
  const by = new Map(); F.tube.vertexIds.forEach((id, i) => { const s = F.tube.stations[i], d = M.sub(M.at(mesh, ix.get(tid(id))), F.tp(id)), r = by.get(s) ?? { d: [0, 0, 0], n: 0 }; r.d = M.add(r.d, d); r.n++; by.set(s, r); });
  const rows = [...by].sort((a, b) => a[0] - b[0]).map(([s, r]) => [s, M.mul(r.d, 1 / r.n)]), d0 = rows[0][1], m0 = M.len(d0); if (m0 < 0.05) return { measurable: false };
  let maxError = 0, atStation = 0; const profile = rows.map(([s, d]) => { const w = M.dot(d, d0) / (m0 * m0), e = Math.abs(w - weight(s, req.blendLength, req.response)); if (e > maxError) { maxError = e; atStation = s; } return [s, w]; });
  return { measurable: true, maxError, atStation, profile };
}

/** Compare the published diagnostics with what was measured here. Disagreement is itself a defect. */
export function crossCheck(snap, m) {
  const out = [], d = snap.diagnostics, o = m.obs; if (!d) return [{ check: 'diagnostics published', expected: 'present', observed: null, witnessIds: [] }];
  const cmp = (name, got, want, tol) => { if (!(Math.abs(got - want) <= tol)) out.push({ check: `reported ${name} agrees with the triangles`, expected: want, observed: got, witnessIds: [] }); };
  for (const v of d.values ?? []) { const mine = o.values?.[v.key]; if (mine) cmp(v.key, v.achieved, mine.measured, 0.01 * Math.max(1, Math.abs(mine.measured))); }
  const t = d.topology, g = d.geometry;
  cmp('triangle count', t.triangles, o.triangles, 0); cmp('vertex count', t.vertices, o.vertices, 0); cmp('Euler number', t.euler, o.topology.euler, 0); cmp('boundary loop count', t.boundaryLoops, o.topology.boundaryLoops, 0); cmp('component count', t.components, o.topology.components, 0);
  cmp('smallest quality', g.minQuality, o.minQuality, 1e-6); cmp('aperture area', g.signedArea.aperture, o.signedArea.aperture, 1e-3 * Math.abs(o.signedArea.aperture)); cmp('mount area', g.signedArea.mount, o.signedArea.mount, 1e-3 * Math.abs(o.signedArea.mount));
  cmp('aperture join angle', g.joinAngleApertureDeg, o.turn.aperture.deg, 0.01); cmp('mount join angle', g.joinAngleMountDeg, o.turn.mount.deg, 0.01);
  cmp('pinned drift', g.pinnedDrift, o.pinnedDrift, 1e-9); cmp('held drift', g.heldDrift, o.heldDrift, 1e-9); cmp('dimple depth', g.dimple.depth, o.dimple.depth, 0.02 * o.dimple.depth);
  if (g.selfIntersections !== null && o.selfIntersections !== null) cmp('self-intersections', g.selfIntersections, o.selfIntersections, 0);
  if (o.lumen) { if (d.probe.open !== o.lumen.open) out.push({ check: 'reported probe agrees with the triangles', expected: o.lumen.open, observed: d.probe.open, witnessIds: [] }); cmp('minimum clearance', d.probe.minClearance, o.lumen.minClearance, 0.05 * o.lumen.minClearance); }
  return out;
}

/** Closed solid: measured from its own triangles. */
export function checkSolid(solid, liningArea, thickness) {
  const fails = [], fail = (check, expected, observed, witnessIds = []) => fails.push({ check, expected, observed, witnessIds });
  if (!solid) return { obs: null, fails: [{ check: 'solid delivered', expected: 'a closed shell', observed: null, witnessIds: [] }] };
  const m = M.asMesh(solid), t = M.topology(m), v = M.signedVolume(m), s = M.triangleStats(m), grid = new M.TriGrid(m), si = M.selfIntersections(m, { grid });
  // wall thickness: inward ray from the centroid of each triangle, first other sheet met
  const th = []; for (let i = 0; i < m.nT; i += 3) { const [a, b, c] = M.tri(m, i), g = M.mul(M.add(M.add(a, b), c), 1 / 3), n = [s.normals[3 * i], s.normals[3 * i + 1], s.normals[3 * i + 2]], q = M.sub(g, M.mul(n, 4 * thickness)); let best = Infinity; for (const x of M.castSegment(m, grid, M.sub(g, M.mul(n, 1e-6)), q)) if (x !== i) { const p = M.tri(m, x), nn = [s.normals[3 * x], s.normals[3 * x + 1], s.normals[3 * x + 2]], den = M.dot(nn, n); if (Math.abs(den) > 1e-9) best = Math.min(best, M.dot(M.sub(g, p[0]), nn) / den); } if (best < Infinity) th.push(best); }
  th.sort((a, b) => a - b);
  const obs = { vertices: m.nV, triangles: m.nT, volume: v, areaTimesThickness: liningArea * thickness, boundaryEdges: t.boundaryEdges.length, euler: t.euler, components: t.components.length, selfIntersections: si.pairs.length, thickness: { min: th[0], median: th[th.length >> 1], max: th[th.length - 1], samples: th.length } };
  if (t.boundaryEdges.length || t.nonManifoldEdges.length || t.inconsistentEdges.length || t.multiFan.length) fail('solid is closed and consistent', 'no open, three-sheet or clashing edges', { open: t.boundaryEdges.length, threeSheet: t.nonManifoldEdges.length, clashing: t.inconsistentEdges.length, multiFan: t.multiFan.length });
  if (t.components.length !== 1 || t.euler !== 0) fail('solid is one ring-shaped shell', '1 component, Euler 0', `${t.components.length}, ${t.euler}`);
  if (!(v > 0)) fail('solid volume is positive', '> 0', v); else if (Math.abs(v / obs.areaTimesThickness - 1) > 0.1) fail('solid volume is about area x thickness', obs.areaTimesThickness, v);
  if (si.pairs.length) fail('solid does not cross itself', 0, si.pairs.length, si.pairs[0].flatMap((x) => [0, 1, 2].map((k) => m.ids[m.T[3 * x + k]])));
  if (solid.report && Math.abs(solid.report.volume - v) > 1e-6 * Math.abs(v)) fail('reported solid volume agrees', v, solid.report.volume);
  return { obs, fails };
}
