/**
 * The five review cases of the brief, through the public API only.
 * Writes results/review-cases.json and the snapshots it refers to under examples/.
 *   node scripts/review-cases.mjs [1 2 3 4 5]
 */
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import * as core from '../src/core/index.js';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
mkdirSync(path.join(root, 'results'), { recursive: true });
const only = process.argv.slice(2).map(Number);
const file = path.join(root, 'results', 'review-cases.json');
let out = { generatedBy: 'node scripts/review-cases.mjs', units: 'mm, deg' };
if (only.length) try { out = JSON.parse(readFileSync(file, 'utf8')); } catch { /* start fresh */ }
const run = (n, f) => { if (only.length && !only.includes(n)) return; const t = performance.now(); out[`case${n}`] = f(); console.log(`case ${n}: ${((performance.now() - t) / 1000).toFixed(1)} s`); };
const save = (name, result) => { writeFileSync(path.join(root, 'examples', name), JSON.stringify(core.toSnapshot(result)) + '\n'); return `examples/${name}`; };
const hash = (a) => createHash('sha256').update(Buffer.from(a.buffer, a.byteOffset, a.byteLength)).digest('hex').slice(0, 16);
const r6 = (v) => (typeof v === 'number' ? Math.round(v * 1e6) / 1e6 : v);

function base() { const q = core.twoPetalRequest(); q.opening = 1; return q; }
const shifted = (gap) => ({ R0P0: { azimuthShift: 60 - (gap - 60) / 2 }, R0P1: { azimuthShift: -60 + (gap - 60) / 2 } });

run(1, () => {
  // Petals sit 180 deg apart; opposite azimuth shifts bring them to `gap` degrees. With no overlap order the margins meet edge to edge.
  const flat = { rings: [{ ...base().rings[0], overlapDirection: 0 }] };
  const solveGap = (gap) => core.build(base(), { ...flat, petals: shifted(gap) });
  let lo = 62; let hi = 110;                       // lo: overlapping, hi: apart
  for (let i = 0; i < 34; i++) {
    const m = 0.5 * (lo + hi);
    const p = core.pairReport(solveGap(m), 'R0P0', 'R0P1');
    if (p.verdict === 'separate') hi = m; else if (p.verdict === 'edge-touching') { hi = lo = m; break; } else lo = m;
  }
  const cases = [
    ['separate', { ...flat, petals: shifted(110) }],
    ['edge-touching', { ...flat, petals: shifted(hi) }],
    ['overlapping-in-projection', { petals: shifted(62) }],
    ['crossing', { ...flat, petals: shifted(62), fit: { enabled: false } }],
  ];
  return cases.map(([expected, fx]) => {
    const r = core.build(base(), fx);
    const p = core.pairReport(r, 'R0P0', 'R0P1');
    return { expected, verdict: p.verdict, agrees: p.verdict === expected, status: r.status, minDistance: r6(p.minDistance), projectedOverlapArea: p.projectedOverlapArea, projectionAxis: p.projectionAxis.map(r6), crossingTriangles: p.crossingTriangles, touchTolerance: p.touchTolerance, fixture: fx.petals, snapshot: save(`pair-${expected}.snapshot.json`, r) };
  });
});

run(2, () => {
  const prepared = core.prepare(core.defaultRequest());
  const r = core.solve(prepared, { opening: 0 }, { gaps: true });
  const cover = core.coverage(r, { targetRadius: 1.5, samples: 400 });
  const cross = core.checkCrossings(r);
  const m = core.measure(r, { gaps: false });
  const ids = new Set(r.petals.map((p) => p.id));
  const expected = r.request.rings.flatMap((g) => Array.from({ length: g.count }, (_, i) => `${g.id}P${i}`));
  // a tip escapes when it lies farther from the axis than the widest part of the outer ring, or above the outer apex
  const P = r.mesh.positions;
  let belly = 0; let top = -Infinity;
  for (const p of r.petals) if (p.ring === 'R0') for (let v = p.vertexStart; v < p.vertexStart + p.vertexCount; v++) { belly = Math.max(belly, Math.hypot(P[v * 3], P[v * 3 + 1])); top = Math.max(top, P[v * 3 + 2]); }
  const escapes = m.petals.filter((p) => p.ring !== 'R0' && (Math.hypot(p.tip[0], p.tip[1]) > belly || p.tip[2] > top)).map((p) => p.id);
  const sweep = [0, 0.01, 0.02, 0.05, 0.1].map((o) => { const s = core.solve(prepared, { opening: o }); const c = core.coverage(s, { targetRadius: 1.5, samples: 200 }); return { opening: o, status: s.status, visibleFromAbove: c.views[0].visibleFraction, worstOblique: Math.max(...c.views.slice(1).map((v) => v.visibleFraction)) }; });
  return {
    snapshot: save('default-closed.snapshot.json', r), status: r.status,
    coverage: cover,
    contact: { note: 'reported separately from coverage', crossingTriangles: cross.count, pairsTested: cross.pairsTested, minGap: r6(r.minGap.distance), minGapPair: [r.minGap.a, r.minGap.b], requestedClearance: r.request.clearance },
    completeness: { expectedPetals: expected.length, present: r.petals.length, missing: expected.filter((id) => !ids.has(id)), trianglesPerPetal: r.petals[0].indexCount / 3 },
    tipEscapes: escapes, coverageWhileOpening: sweep,
  };
});

run(3, () => {
  const id = 'R2P3';
  const prepared = core.prepare(core.mergeRequest(core.defaultRequest(), { petals: { [id]: { lengthScale: 1.2, tipCurl: 40 } } }));
  const N = 51;
  const openings = [...Array.from({ length: N }, (_, i) => (N - 1 - i) / (N - 1)), ...Array.from({ length: N - 1 }, (_, i) => (i + 1) / (N - 1))];
  const seen = new Map(); const track = [];
  let anchor = null; const idLists = new Set(); let anchorsMoved = 0; let hashes = new Set(); let returnMismatch = 0;
  let maxDrift = 0; let maxDriftAny = 0; let area = [Infinity, -Infinity]; let areaAny = [Infinity, -Infinity]; let thin = Infinity; const bad = [];
  openings.forEach((o, k) => {
    const r = core.solve(prepared, { opening: o });
    if (r.status !== 'ok') bad.push({ opening: o, status: r.status, message: r.messages[0] });
    hashes.add(r.mesh.connectivityHash); idLists.add(r.petals.map((p) => `${p.id}:${p.vertexStart}`).join());
    const P = r.mesh.positions;
    const a = r.petals.flatMap((p) => p.anchorVertices.flatMap((v) => [P[v * 3], P[v * 3 + 1], P[v * 3 + 2]]));
    if (!anchor) anchor = a; else for (let i = 0; i < a.length; i++) if (!Object.is(a[i], anchor[i])) anchorsMoved++;
    const key = o; const h = hash(P);
    if (seen.has(key)) { if (seen.get(key) !== h) returnMismatch++; } else seen.set(key, h);
    const m = core.measure(r, { gaps: false });
    for (const p of m.petals) { maxDriftAny = Math.max(maxDriftAny, Math.abs(p.spineDriftPercent)); areaAny = [Math.min(areaAny[0], p.areaChangePercent), Math.max(areaAny[1], p.areaChangePercent)]; thin = Math.min(thin, p.achieved.thicknessMin); }
    const p = m.petals.find((q) => q.id === id);
    maxDrift = Math.max(maxDrift, Math.abs(p.spineDriftPercent)); area = [Math.min(area[0], p.areaChangePercent), Math.max(area[1], p.areaChangePercent)];
    if (k % 5 === 0) track.push({ step: k, phase: k < N ? 'closing' : 'reopening', opening: r6(o), status: r.status, tip: p.tip, spineLength: p.achieved.spineLength, driftPercent: p.spineDriftPercent, areaChangePercent: p.areaChangePercent, tipCurlDeg: r.achieved.petals[id].tipCurl, neighbourPush: r.achieved.maxNeighbourPush });
  });
  const plain = core.solve(core.prepare(core.defaultRequest()), { opening: 0 });
  const closed = core.solve(prepared, { opening: 0 });
  const moved = closed.petals.map((p) => { let d = 0; for (let v = p.vertexStart; v < p.vertexStart + p.vertexCount; v++) d = Math.max(d, Math.hypot(...[0, 1, 2].map((k) => closed.mesh.positions[v * 3 + k] - plain.mesh.positions[v * 3 + k]))); return { id: p.id, maxDisplacement: r6(d) }; });
  return {
    petal: id, edit: { lengthScale: 1.2, tipCurl: 40 }, samples: openings.length, kind: 'sampled observation', statusOk: bad.length === 0, failures: bad,
    basesFixedBitForBit: anchorsMoved === 0, connectivityHashes: [...hashes], petalIdsUnchanged: idLists.size === 1, returnMismatches: returnMismatch,
    spineDriftPercentMax: maxDrift, spineDriftPercentMaxAllPetals: maxDriftAny, driftTargetPercent: 3,
    areaChangePercentRange: area, areaChangePercentRangeAllPetals: areaAny, minimumThickness: r6(thin),
    neighboursMadeRoom: moved.filter((x) => x.id !== id && x.maxDisplacement > 0.05), track,
    snapshot: save('case3-closed.snapshot.json', closed),
  };
});

run(4, () => {
  const enlarge = (f) => { const q = core.defaultRequest(); const g = q.rings[1].petal; g.length = Math.round(g.length * f * 1e4) / 1e4; g.width = Math.round(g.width * f * 1e4) / 1e4; q.opening = 0; return q; };
  let lo = 1; let hi = 1.6; const tried = [];
  for (let i = 0; i < 12; i++) { const m = 0.5 * (lo + hi); const r = core.build(enlarge(m)); tried.push({ scale: r6(m), status: r.status, neededMm: r.achieved ? r.achieved.maxNeighbourPush : null }); if (r.status === 'ok') lo = m; else hi = m; }
  const over = core.build(enlarge(hi));
  const big = core.prepare(enlarge(1.45));
  const motion = core.scanMotion(big, { from: 1, to: 0, samples: 41 });
  const blocked = core.solve(big, { opening: 0 });
  const brief = (s) => ({ from: s.from, to: s.to, closesTo: s.achieved, reached: s.reached, endpointClear: s.endpointClear, blockedBetweenClearEndpoints: s.blockedBetweenClearEndpoints, firstFailure: s.firstFailure, samples: s.samples.map((x) => ({ opening: r6(x.opening), status: x.status, neighbourPush: x.maxNeighbourPush })) });

  const trapped = core.mergeRequest(core.defaultRequest(), { petals: { R1P2: { lengthScale: 1.25, tipCurl: -45, hold: 1 } } });
  const trap = core.scanMotion(core.prepare(trapped), { from: 1, to: 0, samples: 41 });
  const yielding = core.scanMotion(core.prepare(core.mergeRequest(trapped, { petals: { R1P2: { hold: 0 } } })), { from: 1, to: 0, samples: 21 });

  const early = core.defaultRequest();
  early.rings[0].schedule = { start: 0.5, duration: 0.5, easing: 'smooth' };
  early.rings[1].schedule = { start: 0, duration: 0.5, easing: 'smooth' };
  early.rings[2].schedule = { start: 0, duration: 0.5, easing: 'smooth' };
  const prep = core.prepare(early);
  const mid = core.scanMotion(prep, { from: 1, to: 0, samples: 41 });
  const free = core.solve(prep, { opening: 0.5, fit: { enabled: false } });
  return {
    enlargedRing: { ring: 'R1', largestScaleThatFits: r6(lo), smallestScaleThatFails: r6(hi), earliestConflict: over.messages.find((m) => m.level === 'error'), bisection: tried, closingAtScale1p45: brief(motion), snapshot: save('infeasible-enlarged-ring.snapshot.json', blocked) },
    trappedTip: { petal: 'R1P2', edit: { lengthScale: 1.25, tipCurl: -45, hold: 1 }, closing: brief(trap), sameCurlWithoutHold: { reached: yielding.reached, firstFailure: yielding.firstFailure } },
    intermediateMotion: { schedule: 'inner rings open first, outer ring only after 50%', opening: brief(mid), endpointsLookClear: mid.endpointClear, midPoseWithoutFit: { opening: 0.5, status: free.status, crossingTriangles: core.checkCrossings(free, { limit: 1e6 }).count } },
  };
});

run(5, () => {
  const request = JSON.parse(readFileSync(path.join(root, 'examples', 'transfer-oval.request.json'), 'utf8'));
  const flower = core.defaultRequest();
  request.rings.forEach((g, i) => { g.schedule = { ...flower.rings[i].schedule }; });
  const prepared = core.prepare(request);
  const N = 41; const forward = new Map(); let mismatched = 0; let maxDiff = 0; const failures = [];
  for (let i = 0; i < N; i++) { const o = i / (N - 1); const r = core.solve(prepared, { opening: o }); forward.set(i, r.mesh.positions); if (r.status !== 'ok') failures.push({ opening: o, message: r.messages[0] }); }
  for (let i = N - 1; i >= 0; i--) { const r = core.solve(prepared, { opening: i / (N - 1) }); const f = forward.get(i); let d = 0; for (let k = 0; k < f.length; k++) d = Math.max(d, Math.abs(f[k] - r.mesh.positions[k])); if (d !== 0) mismatched++; maxDiff = Math.max(maxDiff, d); }
  const start = core.solve(prepared, { opening: 0 });
  const saved = JSON.parse(JSON.stringify(core.toSnapshot(start)));
  core.solve(prepared, { opening: 0.63, petals: { AP1: { widthScale: 1.2, tipCurl: 30 } } });
  const back = core.solve(prepared, { opening: 0 });
  const loaded = core.loadSnapshot(saved);
  const fresh = core.build(request, { opening: 0 });
  const open = core.scanMotion(prepared, { from: 0, to: 1, samples: 21 }); const close = core.scanMotion(prepared, { from: 1, to: 0, samples: 21 });
  const m = core.measure(start, { gaps: false });
  return {
    fixture: 'examples/transfer-oval.request.json', schedule: 'copied from the first two rings of the default flower', samples: N, kind: 'sampled observation', failures,
    forwardVersusReverse: { mismatchedPoses: mismatched, maxCoordinateDifference: maxDiff },
    pathDependence: 'none in the pose: every pose is solved from the authored state, so it depends on (request, opening) only. Reachability can still depend on the direction when a stop lies in between.',
    reachable: { opening: open.reached, closing: close.reached },
    returnToSavedPose: { hashSaved: hash(loaded.mesh.positions), hashAfterEditAndReturn: hash(back.mesh.positions), hashFreshBuild: hash(fresh.mesh.positions), identical: hash(loaded.mesh.positions) === hash(back.mesh.positions) && hash(back.mesh.positions) === hash(fresh.mesh.positions) },
    spineDriftPercentMax: Math.max(...m.petals.map((p) => Math.abs(p.spineDriftPercent))),
    snapshot: save('transfer-oval-closed.snapshot.json', start),
  };
});

writeFileSync(file, JSON.stringify(out, null, 2) + '\n');
