// Reading and checking the two supplied parts, with explicit opt-in repairs.
import { CoreError, reason } from './errors.js';
import { add, at, cross, dot, len, loopMetrics, mul, sub } from './math.js';
import { analyse, buildTopology, patches } from './topology.js';
import { segmentTriangle } from './intersect.js';

export const PART_SCHEMA = 'socket-designer/part@1';
const UNITS = { mm: 1, cm: 10, m: 1000, in: 25.4 };
const isNumbers = (a, n) => Array.isArray(a) && a.every(Number.isFinite) && (n === undefined || a.length === n);
const isIndex = (a) => Array.isArray(a) && a.every((x) => Number.isInteger(x) && x >= 0 && x <= 0xffffffff);

/** Parse and shape-check one part. Geometry and topology are judged later, by build(). */
export function importPart(input) {
  let j = input; if (typeof input === 'string') { try { j = JSON.parse(input); } catch (e) { throw new CoreError('SCHEMA', `Part is not valid JSON: ${e.message}`); } }
  const need = (ok, what) => { if (!ok) throw new CoreError('SCHEMA', `Part${j?.name ? ` "${j.name}"` : ''}: ${what}`); };
  need(j && typeof j === 'object', 'expected an object'); need(j.schema === PART_SCHEMA, `schema must be "${PART_SCHEMA}", got ${JSON.stringify(j.schema)}`);
  need(j.kind === 'panel' || j.kind === 'tube', 'kind must be "panel" or "tube"'); need(j.handedness === 'right', 'handedness must be "right"'); need(j.units in UNITS, `unknown units ${JSON.stringify(j.units)}`);
  need(isNumbers(j.positions) && j.positions.length % 3 === 0 && j.positions.length > 0, 'positions must be finite xyz triples'); const n = j.positions.length / 3;
  need(isIndex(j.triangles) && j.triangles.length % 3 === 0 && j.triangles.length > 0 && j.triangles.every((i) => i < n), 'triangles must index into positions');
  need(isIndex(j.vertexIds) && j.vertexIds.length === n, 'vertexIds must list one ID per vertex'); need(isIndex(j.triangleMaterialIds) && j.triangleMaterialIds.length === j.triangles.length / 3, 'triangleMaterialIds must list one ID per triangle');
  const names = j.kind === 'panel' ? ['aperture', 'perimeter'] : ['mount', 'outlet'];
  for (const l of names) need(isIndex(j.loops?.[l]?.vertexIds) && j.loops[l].vertexIds.length >= 3, `loops.${l}.vertexIds is missing`);
  need(Number.isInteger(j.loops[names[0]].seamId), `loops.${names[0]}.seamId is missing`);
  if (j.kind === 'panel') {
    const f = j.frame; need(f && ['origin', 'u', 'v', 'n'].every((k) => isNumbers(f[k], 3)), 'frame needs origin, u, v, n');
    need(len(sub(cross(f.u, f.v), f.n)) < 1e-9 && Math.abs(len(f.u) - 1) < 1e-9 && Math.abs(len(f.v) - 1) < 1e-9 && Math.abs(dot(f.u, f.v)) < 1e-9, 'frame must be orthonormal with u × v = n');
    need(j.installation?.type === 'box' && ['halfU', 'halfV', 'depth'].every((k) => j.installation[k] > 0), 'installation box is missing'); need(j.regions?.dimple === undefined || Number.isInteger(j.regions.dimple.materialId), 'regions.dimple needs a materialId');
  } else {
    need(isNumbers(j.stations, n), 'stations must list one number per vertex'); need(j.envelope?.clearRadius >= 0, 'envelope.clearRadius is missing');
    need(isNumbers(j.incomingTangent?.axis, 3) && len(j.incomingTangent.axis) > 0 && j.incomingTangent.maxAngleDeg >= 0, 'incomingTangent is missing');
  }
  return JSON.parse(JSON.stringify(j));
}

/** Private working copy with typed arrays. The caller's fixture is never written to. */
function open(part) {
  return { kind: part.kind, name: part.name, units: part.units, src: part, P: Float64Array.from(part.positions), T: Uint32Array.from(part.triangles), ids: Uint32Array.from(part.vertexIds), mats: Uint32Array.from(part.triangleMaterialIds), materials: { ...part.materials }, loops: Object.fromEntries(Object.entries(part.loops).map(([k, l]) => [k, { vertexIds: [...l.vertexIds], seamId: l.seamId }])), stations: part.stations ? Float64Array.from(part.stations) : null, scale: 1 };
}
/** Drop triangles, then vertices that only they used. Returns the dropped vertex IDs. */
function dropTriangles(w, dead) {
  const keep = []; for (let t = 0; t < w.mats.length; t++) if (!dead.has(t)) keep.push(t);
  const before = new Set(w.T), T = Uint32Array.from(keep.flatMap((t) => [w.T[3 * t], w.T[3 * t + 1], w.T[3 * t + 2]])), used = new Set(T), map = new Int32Array(w.ids.length).fill(-1), old = [], gone = [];
  for (let v = 0; v < w.ids.length; v++) if (used.has(v) || !before.has(v)) { map[v] = old.length; old.push(v); } else gone.push(w.ids[v]);
  w.P = Float64Array.from(old.flatMap((v) => at(w.P, v))); w.ids = Uint32Array.from(old, (v) => w.ids[v]); if (w.stations) w.stations = Float64Array.from(old, (v) => w.stations[v]);
  w.T = T.map((v) => map[v]); w.mats = Uint32Array.from(keep, (t) => w.mats[t]); return gone;
}
/** Centroids of the tube rings, in station order. */
export function ringCentroids(w) {
  const by = new Map(); w.stations.forEach((s, i) => { const k = Math.round(s * 1e6), r = by.get(k) ?? { s, list: [] }; r.list.push(i); by.set(k, r); });
  return [...by.values()].sort((a, b) => a.s - b.s).map((r) => ({ station: r.s, vertices: r.list, point: mul(r.list.reduce((c, i) => add(c, at(w.P, i)), [0, 0, 0]), 1 / r.list.length) }));
}

/**
 * Check both parts and apply the repairs the request opted into.
 * Returns { panel, tube, reasons, repairs }; reasons are non-empty when the fixture must be refused.
 */
export function prepareParts(fixture, repair) {
  const reasons = [], repairs = [], panel = open(fixture.panel), tube = open(fixture.tube), parts = [panel, tube], stop = (...r) => { reasons.push(...r); return { panel, tube, reasons, repairs }; };
  for (const w of parts) { const seen = new Set(), dup = new Set(); for (const id of w.ids) (seen.has(id) ? dup : seen).add(id); if (dup.size) return stop(reason('DUPLICATE_ID', `The ${w.kind} uses ${dup.size} vertex ID(s) more than once.`, { witnessIds: [...dup] })); }

  // units
  if (tube.units !== panel.units) {
    if (!repair.units) return stop(reason('UNITS_MISMATCH', `The tube is in ${tube.units} and the panel is in ${panel.units}. Nothing is converted unless repair.units is set.`, { expected: panel.units, observed: tube.units }));
    const k = UNITS[tube.units] / UNITS[panel.units]; tube.P = tube.P.map((x) => x * k); tube.stations = tube.stations.map((x) => x * k); tube.scale = k;
    repairs.push({ code: 'REPAIR_UNITS', message: `Tube converted from ${tube.units} to ${panel.units} (× ${k}).`, ids: [] }); tube.units = panel.units;
  }
  for (const w of parts) { w.ix = new Map(Array.from(w.ids, (id, i) => [id, i])); for (const [name, l] of Object.entries(w.loops)) { const missing = l.vertexIds.filter((id) => !w.ix.has(id)); if (missing.length || new Set(l.vertexIds).size !== l.vertexIds.length) return stop(reason('LOOP_INVALID', `Loop "${name}" of the ${w.kind} lists unknown or repeated vertices.`, { witnessIds: missing })); } }
  const size = (w, name) => loopMetrics(w.loops[name].vertexIds.map((id) => at(w.P, w.ix.get(id)))).perimeter, ratio = size(tube, 'mount') / size(panel, 'aperture');
  if (ratio < 0.1 || ratio > 10) return stop(reason('UNITS_MISMATCH', 'Both parts claim the same unit, but their joint loops differ in size by more than ten times. One of the declared units is probably wrong.', { parameter: 'units', expected: 'mount/aperture perimeter ratio between 0.1 and 10', observed: ratio }));

  // removable lid: taken out exactly once
  const lidMat = fixture.panel.regions?.lid?.materialId;
  if (lidMat !== undefined) {
    const lid = []; panel.mats.forEach((m, t) => { if (m === lidMat) lid.push(t); });
    if (lid.length) {
      const sub3 = Uint32Array.from(lid.flatMap((t) => [panel.T[3 * t], panel.T[3 * t + 1], panel.T[3 * t + 2]])), E = buildTopology(sub3, panel.ids.length), discs = new Set(sub3).size - E.nE + lid.length; // Euler number: one per disc, also when two discs share the aperture rim
      if (discs !== 1) return stop(reason('MULTIPLE_LIDS', `The faces tagged as the removable lid form ${discs} discs, not one; exactly one lid may be removed.`, { expected: 1, observed: discs, witnessIds: [...new Set(sub3)].map((v) => panel.ids[v]) }));
      if (!fixture.panel.regions.lid.removable) return stop(reason('HIDDEN_LID', 'The aperture is closed by a lid that is not marked removable.', { witnessIds: [panel.ids[sub3[0]]] }));
      const gone = dropTriangles(panel, new Set(lid)); repairs.push({ code: 'LID_REMOVED', message: `Removable panel lid taken out once (${lid.length} triangles).`, ids: gone }); panel.ix = new Map(Array.from(panel.ids, (id, i) => [id, i]));
    }
  }

  for (const w of parts) {
    let A = analyse(w.T, w.ids.length);
    // a sheet across the passage: either sewn on (three-sheet edges) or floating free as its own component
    if (A.nonManifold.length || A.components > 1) {
      const joint = w.kind === 'panel' ? ['aperture', 'perimeter'] : ['mount', 'outlet'], G = patches(A.topo), anchored = new Set(); // patches that touch a declared boundary
      const edgeKeys = new Set(joint.flatMap((n) => w.loops[n].vertexIds.map((id) => w.ix.get(id))));
      A.boundary.forEach(([p, q]) => { if (edgeKeys.has(p) && edgeKeys.has(q)) anchored.add(G.label[A.topo.faces[A.topo.edgeOf(p, q)][0]]); });
      const route = w.kind === 'tube' ? ringCentroids(w).map((r) => r.point) : [mul(fixture.panel.frame.n, -20), [0, 0, 0], mul(fixture.panel.frame.n, 20)].map((d) => add(d, fixture.panel.frame.origin));
      const blocks = (list) => list.some((t) => { const p = at(w.P, w.T[3 * t]), q = at(w.P, w.T[3 * t + 1]), r = at(w.P, w.T[3 * t + 2]); for (let i = 1; i < route.length; i++) if (segmentTriangle(route[i - 1], route[i], p, q, r, 1e-7)) return true; return false; });
      const lids = G.list.map((l, i) => [l, i]).filter(([l, i]) => !anchored.has(i) && blocks(l));
      if (lids.length) {
        const dead = new Set(lids.flatMap(([l]) => l)), rim = A.nonManifold.length ? 'sewn to the wall, so its rim edges carry three sheets' : 'not attached to anything, so every edge test passes', verts = [...new Set([...dead].flatMap((t) => [w.T[3 * t], w.T[3 * t + 1], w.T[3 * t + 2]]))];
        if (!repair.lid) return stop(reason('HIDDEN_LID', `A hidden sheet of ${dead.size} triangles closes the ${w.kind} passage. It is ${rim}. The open ends look correct from outside.`, { expected: 'nothing across the route', observed: `${dead.size} triangles`, witnessIds: verts.map((v) => w.ids[v]) }));
        const gone = dropTriangles(w, dead); w.ix = new Map(Array.from(w.ids, (id, i) => [id, i])); repairs.push({ code: 'REPAIR_LID', message: `Hidden sheet of ${dead.size} triangles removed from the ${w.kind}.`, ids: gone }); A = analyse(w.T, w.ids.length);
      }
    }
    const idsOf = (edges) => [...new Set(edges.flatMap((e) => [w.ids[A.topo.a[e]], w.ids[A.topo.b[e]]]))];
    if (A.nonManifold.length) return stop(reason('NONMANIFOLD_EDGE', `${A.nonManifold.length} edge(s) of the ${w.kind} carry more than two faces.`, { expected: 2, observed: A.maxFaces, witnessIds: idsOf(A.nonManifold) }));
    if (A.duplicate.length) return stop(reason('NONMANIFOLD_EDGE', `The ${w.kind} repeats ${A.duplicate.length} triangle(s).`, { witnessIds: [...w.T.slice(3 * A.duplicate[0][0], 3 * A.duplicate[0][0] + 3)].map((v) => w.ids[v]) }));
    if (A.clash.length) return stop(reason('INCONSISTENT_ORIENTATION', `${A.clash.length} edge(s) of the ${w.kind} join triangles that face opposite ways.`, { expected: 0, observed: A.clash.length, witnessIds: idsOf(A.clash) }));
    if (A.components > 1) return stop(reason('UNEXPECTED_BOUNDARY', `The ${w.kind} is in ${A.components} separate pieces.`, { expected: 1, observed: A.components, witnessIds: [w.ids[w.T[3 * A.component.findIndex((c) => c !== A.component[0])]]] }));
    if (A.multiFan.length || A.unused.length) return stop(reason('NONMANIFOLD_EDGE', `The ${w.kind} has ${A.multiFan.length} vertices shared by separate fans and ${A.unused.length} loose vertices.`, { witnessIds: [...A.multiFan, ...A.unused].map((v) => w.ids[v]) }));
    // the boundary must be exactly the declared loops
    const want = Object.entries(w.loops).map(([name, l]) => ({ name, set: new Set(l.vertexIds.map((id) => w.ix.get(id))) })), stray = A.loops.filter((l) => !want.some((x) => x.set.size === l.length && l.every((v) => x.set.has(v))));
    if (stray.length || A.brokenBoundary || A.loops.length !== want.length) return stop(reason('UNEXPECTED_BOUNDARY', `The ${w.kind} has ${A.loops.length} open boundary loop(s); ${want.map((x) => x.name).join(' and ')} are declared.`, { expected: want.length, observed: A.loops.length, witnessIds: stray.flat().map((v) => w.ids[v]) }));
    const [jointName] = Object.keys(w.loops).filter((n) => n === 'aperture' || n === 'mount'), L = w.loops[jointName], list = L.vertexIds.map((id) => w.ix.get(id));
    if (!L.vertexIds.includes(L.seamId)) return stop(reason('LOOP_INVALID', `The seam marker of "${jointName}" is not on the loop.`, { witnessIds: [L.seamId] }));
    if (list.some((v, i) => A.topo.edgeOf(v, list[(i + 1) % list.length]) === undefined)) return stop(reason('LOOP_INVALID', `Loop "${jointName}" is not listed in edge order.`, { witnessIds: L.vertexIds }));
    // winding in the aperture plane
    const area = loopMetrics(list.map((v) => at(w.P, v)), fixture.panel.frame.n).signedArea;
    if (!(area > 0)) {
      if (!repair.winding) return stop(reason('WINDING_FLIPPED', `Loop "${jointName}" runs clockwise about the downstream axis.`, { parameter: 'signed area', expected: '> 0', observed: area, unit: `${w.units}²`, witnessIds: [L.seamId] }));
      L.vertexIds.reverse(); list.reverse(); repairs.push({ code: 'REPAIR_WINDING', message: `Loop "${jointName}" reversed.`, ids: [...L.vertexIds] });
    }
    // facing: on the joint loop the panel runs with the loop and the tube against it
    const e = A.topo.edgeOf(list[0], list[1]), along = (A.topo.dirs[e][0] === 1) === (list[0] < list[1]);
    if (along !== (w.kind === 'panel')) {
      if (!repair.winding) return stop(reason('WINDING_FLIPPED', `All triangles of the ${w.kind} face the wrong side: ${w.kind === 'panel' ? 'the panel front must look upstream' : 'tube normals must point into the lumen'}.`, { parameter: 'orientation', expected: 'front/lumen side', observed: 'reversed', witnessIds: [w.ids[list[0]], w.ids[list[1]]] }));
      for (let t = 0; t < w.T.length; t += 3) { const x = w.T[t + 1]; w.T[t + 1] = w.T[t + 2]; w.T[t + 2] = x; } repairs.push({ code: 'REPAIR_WINDING', message: `All ${w.mats.length} ${w.kind} triangles turned over.`, ids: [] });
    }
    w.topology = analyse(w.T, w.ids.length);
    // coincident but unconnected vertices are hidden cracks
    const cell = new Map(); for (let v = 0; v < w.ids.length; v++) { const k = at(w.P, v).map((x) => Math.round(x * 1e6)).join(); if (cell.has(k)) return stop(reason('NONMANIFOLD_EDGE', `Two vertices of the ${w.kind} sit on the same point without being joined. Contact surfaces are never welded.`, { witnessIds: [w.ids[cell.get(k)], w.ids[v]] })); cell.set(k, v); }
  }
  // ring stations
  const mount = tube.loops.mount.vertexIds.map((id) => tube.ix.get(id)); if (mount.some((v) => tube.stations[v] !== 0) || tube.stations.some((s) => s < 0)) return stop(reason('LOOP_INVALID', 'Tube stations must start at 0 on the mount ring and grow downstream.', { witnessIds: mount.filter((v) => tube.stations[v] !== 0).map((v) => tube.ids[v]) }));
  tube.clearRadius = fixture.tube.envelope.clearRadius * tube.scale; tube.incoming = { axis: mul(fixture.tube.incomingTangent.axis, 1 / len(fixture.tube.incomingTangent.axis)), maxAngleDeg: fixture.tube.incomingTangent.maxAngleDeg };
  panel.frame = fixture.panel.frame; panel.installation = fixture.panel.installation; panel.dimple = fixture.panel.regions?.dimple ?? null;
  return { panel, tube, reasons, repairs };
}
