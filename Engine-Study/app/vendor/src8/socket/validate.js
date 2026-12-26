// Re-measures the generated triangles and decides the status. Nothing here changes the mesh.
import { reason } from './errors.js';
import { DEG, add, angleDeg, at, cross, dist, dot, len, loopMetrics, loopPoints, mad, mul, sub, unit } from './math.js';
import { segmentTriangle, selfIntersections } from './intersect.js';
import { areaCentroid, circleRadius, planeBasis, polylineDistance, sectionMesh, windingNumber } from './section.js';
import { conormals, vertexNormals } from './bind.js';
import { curvatureAt } from './generate.js';
import { measureRing } from './shape.js';

export const THRESHOLDS = { minQuality: 0.08, joinAngleDeg: { 1: 10, 2: 5 }, dimensionDriftPct: 1, sectionStations: 40, maxTubeTurnDeg: 40 };

function triangles(B, P) {
  const T = B.triangles, nT = T.length / 3, N = new Float64Array(3 * nT); let minQ = Infinity, minAt = -1, finite = true;
  for (let t = 0; t < nT; t++) {
    const a = 3 * T[3 * t], b = 3 * T[3 * t + 1], c = 3 * T[3 * t + 2], ux = P[b] - P[a], uy = P[b + 1] - P[a + 1], uz = P[b + 2] - P[a + 2], vx = P[c] - P[a], vy = P[c + 1] - P[a + 1], vz = P[c + 2] - P[a + 2], x = uy * vz - uz * vy, y = uz * vx - ux * vz, z = ux * vy - uy * vx, l = Math.sqrt(x * x + y * y + z * z), wx = vx - ux, wy = vy - uy, wz = vz - uz;
    const q = (2 * Math.sqrt(3) * l) / (ux * ux + uy * uy + uz * uz + vx * vx + vy * vy + vz * vz + wx * wx + wy * wy + wz * wz); if (!(q >= 0)) finite = false; if (q < minQ) { minQ = q; minAt = t; }
    if (l > 0) { N[3 * t] = x / l; N[3 * t + 1] = y / l; N[3 * t + 2] = z / l; }
  }
  return { N, minQ, minAt, finite };
}
const turnOver = (B, N, edges) => { const F = B.topology.topo.faces; let c = 2, k = -1; for (const e of edges) { const s = 3 * F[e][0], t = 3 * F[e][1], d = N[s] * N[t] + N[s + 1] * N[t + 1] + N[s + 2] * N[t + 2]; if (d < c) { c = d; k = e; } } if (k < 0) return { deg: 0, edge: -1 }; const [s, t] = F[k]; return { deg: angleDeg([N[3 * s], N[3 * s + 1], N[3 * s + 2]], [N[3 * t], N[3 * t + 1], N[3 * t + 2]]), edge: k }; };

/** Sections along the route plus a ray through their centres: does one connected, unobstructed lumen run from aperture to outlet? */
function probe(B, P, frame) {
  const mesh = { positions: P, triangles: B.triangles }, T = B.triangles, route = [mad(frame.origin, frame.n, -10), frame.origin], mean = (list) => mul(list.reduce((s, v) => add(s, at(P, v)), [0, 0, 0]), 1 / list.length);
  // cutting directions: adapter rings give their own loop normal, so a tilted cut never climbs out over the aperture; the tube uses its centreline
  const facing = [frame.n, frame.n], ringNormal = (r) => { const m = loopMetrics(loopPoints(P, r.indices)).normal; return dot(m, frame.n) < 0 ? mul(m, -1) : m; };
  for (const r of B.rings.slice(2, -1)) if (!(r.zone === 0 && r.x < 0.6)) { route.push(mean(r.indices)); facing.push(ringNormal(r)); }
  const tc = B.tubeRings.map((r) => mean(r.vertices)); tc.forEach((p, i) => { route.push(p); facing.push(unit(sub(tc[Math.min(tc.length - 1, i + 1)], tc[Math.max(0, i - 1)]))); }); route.push(add(route[route.length - 1], mul(unit(sub(route[route.length - 1], route[route.length - 2])), 2)));
  const hits = [], nT = T.length / 3, box = (a, b, k) => [Math.min(a[k], b[k]) - 1e-6, Math.max(a[k], b[k]) + 1e-6], segs = []; for (let i = 1; i < route.length; i++) segs.push([route[i - 1], route[i], box(route[i - 1], route[i], 0), box(route[i - 1], route[i], 1), box(route[i - 1], route[i], 2)]);
  const lo = [0, 1, 2].map((k) => Math.min(...segs.map((s) => s[2 + k][0]))), hi = [0, 1, 2].map((k) => Math.max(...segs.map((s) => s[2 + k][1])));
  for (let t = 0; t < nT; t++) { const a = 3 * T[3 * t], b = 3 * T[3 * t + 1], c = 3 * T[3 * t + 2]; let out = false; for (let k = 0; k < 3 && !out; k++) { const x = P[a + k], y = P[b + k], z = P[c + k]; out = (x < lo[k] && y < lo[k] && z < lo[k]) || (x > hi[k] && y > hi[k] && z > hi[k]); } if (out) continue; const A = [P[a], P[a + 1], P[a + 2]], Q = [P[b], P[b + 1], P[b + 2]], C = [P[c], P[c + 1], P[c + 2]]; for (const s of segs) if (segmentTriangle(s[0], s[1], A, Q, C, 1e-9)) { hits.push(t); break; } }
  // stations: along the wall and the tube, square to the route
  const inner = route.slice(2, -1), faces = facing.slice(2), acc = [0]; for (let i = 1; i < inner.length; i++) acc.push(acc[i - 1] + dist(inner[i], inner[i - 1])); const stations = [], K = THRESHOLDS.sectionStations, end = acc[acc.length - 1]; let minClearance = Infinity, broken = 0;
  for (let k = 0; k < K; k++) {
    const s = end * (0.02 + (0.975 * k) / (K - 1)); let i = 1; while (i < acc.length - 1 && acc[i] < s) i++; const w = (s - acc[i - 1]) / (acc[i] - acc[i - 1]), p = add(mul(inner[i - 1], 1 - w), mul(inner[i], w)), n = unit(add(mul(faces[i - 1], 1 - w), mul(faces[i], w)));
    const cut = sectionMesh(mesh, { point: p, normal: n }, B.triZone.lining), round = cut.filter((l) => l.closed && l.points.length > 2 && windingNumber(l.points, p, n) !== 0), wall = round.sort((x, y) => y.points.length - x.points.length)[0];
    if (!wall) { broken++; stations.push({ point: p, normal: n, area: 0, closedLoops: cut.filter((l) => l.closed).length, encloses: false, clearance: 0 }); continue; }
    const { area, centroid } = areaCentroid(wall.points, n); if (round.length !== 1) broken++;
    stations.push({ point: centroid, normal: n, area, closedLoops: cut.filter((l) => l.closed).length, encloses: round.length === 1, clearance: 0 });
  }
  // Clearance: at each station the point is moved within the plane square to the route until its distance to the wall stops
  // growing, i.e. to the centre of the largest ball that fits there. The distance itself is then read from a square cut.
  const centre = stations.map((s) => s.point), W = B.liningVerts, near = new Float64Array(3 * W.length);
  stations.forEach((s, i) => {
    if (!(s.area > 0)) return; const n = unit(sub(centre[Math.min(K - 1, i + 1)], centre[Math.max(0, i - 1)])), reach = 1.6 * Math.sqrt(s.area / Math.PI), o = s.point; let m = 0;
    for (const v of W) { const x = P[3 * v], y = P[3 * v + 1], z = P[3 * v + 2]; if ((x - o[0]) ** 2 + (y - o[1]) ** 2 + (z - o[2]) ** 2 < reach * reach) { near[m++] = x; near[m++] = y; near[m++] = z; } }
    const wall = (c) => { let d = Infinity, k = 0; for (let q = 0; q < m; q += 3) { const e = (near[q] - c[0]) ** 2 + (near[q + 1] - c[1]) ** 2 + (near[q + 2] - c[2]) ** 2; if (e < d) { d = e; k = q; } } return { d: Math.sqrt(d), p: [near[k], near[k + 1], near[k + 2]] }; };
    let c = o, best = wall(c); for (let step = 0.12 * reach, it = 0; it < 24 && step > 0.01; it++) { const away = sub(c, best.p), flat = unit(mad(away, n, -dot(away, n))), t = mad(c, flat, step), w = wall(t); if (w.d > best.d) { c = t; best = w; } else step /= 2; }
    s.clearance = Math.min(best.d, ...sectionMesh(mesh, { point: c, normal: n }, B.triZone.lining).map((l) => polylineDistance(c, l.points, l.closed))); minClearance = Math.min(minClearance, s.clearance);
  });
  return { open: !hits.length && !broken, hits, minClearance: Number.isFinite(minClearance) ? minClearance : 0, requiredClearance: B.parts.tube.clearRadius, stations, route };
}

/** Fillet radius from cuts through the triangles, square to the aperture loop at eight places. */
function filletRadius(B, P) {
  const loop = B.rest.ap, n = loop.length, r = []; for (let k = 0; k < 8; k++) { const i = Math.round((k * n) / 8) % n, p = at(P, loop[i]), along = unit(sub(at(P, loop[(i + 1) % n]), at(P, loop[(i + n - 1) % n]))), [e, f] = planeBasis(along), reach = 0.35 * dist(at(P, loop[0]), at(P, loop[Math.floor(n / 2)])), pts = sectionMesh({ positions: P, triangles: B.triangles }, { point: p, normal: along }, B.triZone.fillet).flatMap((l) => l.points).filter((q) => dist(q, p) < reach).map((q) => { const d = sub(q, p); return [dot(d, e), dot(d, f)]; }); if (pts.length >= 5) r.push(circleRadius(pts)); }
  r.sort((a, b) => a - b); return { median: r.length ? (r[(r.length - 1) >> 1] + r[r.length >> 1]) / 2 : NaN, min: r[0], max: r[r.length - 1], cuts: r.length };
}
/** Largest angle between the tangent the adapter uses and the one re-measured on the neighbouring sheet. */
function tangentError(P, loop, sheetT, used) { const N = vertexNormals(P, sheetT, loop), T = conormals(P, loop, N, 1); return Math.max(...T.map((t, i) => { const a = angleDeg(t, used[i]); return Math.min(a, 180 - a); })); }

export function validate(B, req, G) {
  const P = G.positions, reasons = [], skipped = [], A = B.topology, topo = A.topo, ids = B.vertexIds, no = (code, message, extra) => reasons.push(reason(code, message, extra)), edgeIds = (e) => (e < 0 ? [] : [ids[topo.a[e]], ids[topo.b[e]]]), triIds = (t) => [0, 1, 2].map((k) => ids[B.triangles[3 * t + k]]);
  const tri = triangles(B, P); if (!tri.finite) return { status: 'numerical_failure', reasons: [reason('NONFINITE', 'The result contains a coordinate that is not a finite number.', {})], diagnostics: null };

  // connectivity: decided at bind, unchanged by edits, so the bind-time analysis is quoted
  const topology = { vertices: B.count, triangles: topo.nT, edges: topo.nE, euler: A.euler, components: A.components, boundaryLoops: A.loops.length, boundaryLoopNames: B.boundaryNames, interiorEdgesOk: !A.nonManifold.length, maxFacesPerEdge: A.maxFaces, oneFanPerVertex: !A.multiFan.length && !A.unused.length, orientationConsistent: !A.clash.length, duplicateFaces: A.duplicate.length, coincidentVertices: 0 };
  if (A.nonManifold.length || A.duplicate.length || A.multiFan.length) no('NONMANIFOLD_EDGE', 'The joined surface is not a clean sheet.', { observed: A.maxFaces, expected: 2, witnessIds: A.nonManifold.flatMap(edgeIds) }); if (A.clash.length) no('INCONSISTENT_ORIENTATION', 'Neighbouring triangles face opposite ways.', { witnessIds: A.clash.flatMap(edgeIds) });
  if (A.loops.length !== 2 || B.boundaryNames.includes('unexpected') || A.brokenBoundary) no('UNEXPECTED_BOUNDARY', 'Only the panel perimeter and the tube outlet may stay open.', { expected: 2, observed: A.loops.length });
  { const grid = new Map(); for (let v = 0; v < B.count; v++) { const k = `${Math.round(P[3 * v] * 1e6)},${Math.round(P[3 * v + 1] * 1e6)},${Math.round(P[3 * v + 2] * 1e6)}`; if (grid.has(k)) { topology.coincidentVertices++; if (topology.coincidentVertices === 1) no('NONMANIFOLD_EDGE', 'Two unjoined vertices share one position.', { witnessIds: [ids[grid.get(k)], ids[v]] }); } else grid.set(k, v); } }

  // triangles
  const joinA = turnOver(B, tri.N, B.edges.aperture), joinM = turnOver(B, tri.N, B.edges.mount), plain = turnOver(B, tri.N, B.edges.plain), sharp = [plain, joinA, joinM].sort((a, b) => b.deg - a.deg)[0], limit = THRESHOLDS.joinAngleDeg[B.sampling];
  if (tri.minQ < THRESHOLDS.minQuality) no('BAD_TRIANGLE', 'A triangle is stretched too thin.', { expected: `>= ${THRESHOLDS.minQuality}`, observed: tri.minQ, witnessIds: triIds(tri.minAt) });
  for (const [name, j] of [['aperture', joinA], ['mount', joinM]]) if (j.deg > limit) no('JOIN_ANGLE', `The ${name} joint turns more than the target for this sampling.`, { expected: limit, observed: j.deg, unit: 'deg', witnessIds: edgeIds(j.edge) });
  // kinked or folded tube: a wall triangle turned too far from its rest direction
  { let c = Math.cos(THRESHOLDS.maxTubeTurnDeg / DEG), k = -1; const N0 = (B.restNormals ??= triangles(B, B.restPositions).N); for (let t = 0; t < topo.nT; t++) if (B.materialIds[t] === 20) { const i = 3 * t, d = tri.N[i] * N0[i] + tri.N[i + 1] * N0[i + 1] + tri.N[i + 2] * N0[i + 2]; if (d < c) { c = d; k = t; } } if (k >= 0) no('TUBE_FOLDS', 'The blend zone is too short for this move: the tube wall kinks. Lengthen the blend, lower the response exponent or move the mount less.', { parameter: 'blendLength', observed: Math.acos(Math.max(-1, c)) * DEG, expected: THRESHOLDS.maxTubeTurnDeg, unit: 'deg', witnessIds: triIds(k) }); }

  // anchors
  const R = B.restPositions, drift = (list) => { let m = 0; for (const v of list) m = Math.max(m, Math.hypot(P[3 * v] - R[3 * v], P[3 * v + 1] - R[3 * v + 1], P[3 * v + 2] - R[3 * v + 2])); return m; }, { s, out } = B.tubeV; let far = 0, declared = Infinity; const held = []; for (let i = 0; i < s.length; i++) { if (s[i] >= req.heldStation) { held.push(out[i]); declared = Math.min(declared, s[i]); } else if (s[i] > far && drift([out[i]]) > 1e-12) far = s[i]; }
  const heldDrift = drift(held), pinnedDrift = drift(B.loops.perimeter);

  // dimensions, all from output positions
  const frame = G.motion.frame, apPts = loopPoints(P, B.rest.ap), moPts = loopPoints(P, B.rest.mo.map((v) => v + B.np)), ring = measureRing(moPts, frame), apNow = loopMetrics(apPts, frame.n), apRest = B.apertureRest, fillet = filletRadius(B, P);
  const n0 = apRest.normal, n1 = apNow.normal, rock = Math.atan2(dot(cross(n0, n1), B.frame.v), dot(n0, n1)) * DEG;
  // the frame origin can sit off the loop centroid; carry it with the measured rotation before reading the travel
  const off = sub(B.frame.origin, apRest.centroid), turn = (d) => { const a = rock / DEG, c = Math.cos(a), q = Math.sin(a), k = B.frame.v, x = cross(k, d), kd = dot(k, d) * (1 - c); return [0, 1, 2].map((i) => d[i] * c + x[i] * q + k[i] * kd); }, amp = -dot(sub(add(apNow.centroid, turn(off)), B.frame.origin), B.frame.n);
  const value = (key, label, unit, requested, achieved, tol = null) => { const d = unit === 'mm' || unit === 'deg' ? (100 * Math.abs(achieved - requested)) / Math.max(1, Math.abs(requested)) : null, ok = tol === null ? d <= THRESHOLDS.dimensionDriftPct : tol; return { key, label, unit, requested, achieved, drift: tol === null ? d : null, ok }; };
  const values = [value('width', 'Width at the tube mount', 'mm', req.width, ring.width), value('length', 'Adapter length', 'mm', req.length, ring.length), value('sideBias', 'Side bias', 'mm', req.sideBias, ring.sideBias), value('tiltDeg', 'Tilt', 'deg', req.tiltDeg, ring.tiltDeg), value('adapterRadius', 'Adapter radius', 'mm', req.adapterRadius, fillet.median),
    value('blendLength', 'Last station that moved', 'mm', req.blendLength, far, far < req.blendLength || far === 0), value('heldStation', 'First held ring', 'mm', req.heldStation, declared, heldDrift === 0), value('flex.amplitude', 'Panel displacement', 'mm', req.flex.amplitude, amp), value('flex.rockDeg', 'Panel rock', 'deg', req.flex.rockDeg, rock)];
  for (const v of values) if (!v.ok) no('VALUE_RANGE', `${v.label}: the finished triangles do not reach the requested value.`, { parameter: v.key, expected: v.requested, observed: v.achieved, unit: v.unit });

  // constraints owned by the parts
  const cone = angleDeg(ring.normal, B.parts.tube.incoming.axis); if (cone > B.parts.tube.incoming.maxAngleDeg + 1e-9) no('TANGENT_CONE', 'The adapter arrives outside the direction range the tube accepts.', { parameter: 'tiltDeg', expected: B.parts.tube.incoming.maxAngleDeg, observed: cone, unit: 'deg', witnessIds: [ids[B.np + B.rest.mo[0]]] });
  const box = B.parts.panel.installation, F = B.frame, envelope = { ok: true, margin: Infinity, worstId: null }; for (const v of B.liningVerts) { const r = sub(at(P, v), F.origin), g = Math.min(box.halfU - Math.abs(dot(r, F.u)), box.halfV - Math.abs(dot(r, F.v)), box.depth - dot(r, F.n)); if (g < envelope.margin) { envelope.margin = g; envelope.worstId = ids[v]; } } envelope.ok = envelope.margin >= 0;
  if (!envelope.ok) no('ENVELOPE_EXCEEDED', 'The adapter or tube leaves the installation envelope.', { expected: '>= 0', observed: envelope.margin, unit: 'mm', witnessIds: [envelope.worstId] });
  const pr = probe(B, P, frame); if (!pr.open) no('PASSAGE_BLOCKED', 'No single open passage runs from the aperture to the outlet.', { expected: 'open', observed: `${pr.hits.length} triangles across the route`, witnessIds: pr.hits.slice(0, 4).flatMap(triIds) }); else if (pr.minClearance < pr.requiredClearance) no('CLEARANCE', 'The passage is narrower than the tube requires.', { expected: pr.requiredClearance, observed: pr.minClearance, unit: 'mm' });

  // dimple
  let dimple = null; if (B.dimple) { const depthOf = (Q) => { const L = loopMetrics(loopPoints(Q, B.dimple.rim[0])); let m = 0; for (const v of B.dimple.vertices) m = Math.max(m, Math.abs(dot(sub(at(Q, v), L.centroid), L.normal))); return m; }; dimple = { depth: depthOf(P), restDepth: (B.dimpleRest ??= depthOf(R)), blind: B.dimple.blind }; }
  let crossing = null; if (req.validation === 'full') { const pairs = selfIntersections(P, B.triangles); crossing = pairs.length; if (crossing) no('SELF_INTERSECTION', 'Triangles pass through each other.', { expected: 0, observed: pairs.length, witnessIds: pairs.slice(0, 3).flat().flatMap(triIds) }); } else { skipped.push('self-intersection'); if (req.wall.mode === 'solid') skipped.push('solid wall'); }

  const geometry = { minQuality: tri.minQ, minQualityTriangle: tri.minAt, sharpestUnintendedTurnDeg: sharp.deg, sharpestEdgeIds: edgeIds(sharp.edge), joinAngleApertureDeg: joinA.deg, joinAngleMountDeg: joinM.deg, joinAngleTargetDeg: limit, tangentErrorApertureDeg: tangentError(P, B.rest.ap, B.panelTris, G.live.aT), tangentErrorMountDeg: tangentError(P, B.rest.mo.map((v) => v + B.np), B.tubeTris, G.live.bT), signedArea: { aperture: loopMetrics(loopPoints(P, B.rest.ap), frame.n).signedArea, mount: ring.signedArea }, heldDrift, pinnedDrift, dimple, fillet, incomingAngleDeg: cone, selfIntersections: crossing };
  // tightest bend against the bend at the redirected vertices
  const odd = B.extraordinary.map((x) => ({ ...x, curvature: curvatureAt(G.cols[x.col], x.zone, x.x) })), tightest = Math.max(1 / req.adapterRadius, ...G.cols.map((c) => c.wallCurvature));
  const { route, ...probeOut } = pr; const status = reasons.length ? 'infeasible' : skipped.length ? 'unverified' : 'ok'; if (status === 'unverified') no('CHECKS_SKIPPED', `Quick check only. Not run: ${skipped.join(', ')}.`, {});
  return { status, reasons, diagnostics: { values, topology, geometry, probe: probeOut, envelope }, extraordinary: odd, transition: { counts: B.counts, maxCurvatureAt: Math.max(0, ...odd.map((x) => x.curvature)), tightestCurvature: tightest }, centerline: route, held };
}
