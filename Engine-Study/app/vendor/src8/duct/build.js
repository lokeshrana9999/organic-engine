// build(request, fixture): the single public entry point of the core.
import { sub, mad, dot, cross, len, dist, smoother, pchipSlopes, hermiteWeights, DEG } from './math.js';
import { DuctIssue, STATUS } from './errors.js';
import { makeSpline, makeArc, solveLength, splineLength, transportFrames } from './curve.js';
import { K, stationControls, scaleTo, perimeterOf, integrate, sampleRing, boundsOf, selfCrossing, opposingClearance, lateralTurns, curvePoint, curveDerivatives, interpolatingControls } from './section.js';
import { readFlange, sectionDeviation, rotateControls, relabelControls } from './flange.js';
import { topology, rebindMap, parentage } from './topology.js';
import { writeCover } from './cover.js';
import { wallCrossing, coverCrossing, boxCrossesSection, checkInversion, checkSectionCollisions, checkFrames, meshBoxClearance, boxDistance, boxCorners, pointInDuct } from './checks.js';
import { normalizeRequest, normalizeObstacle, checkFixture, STATIONS } from './request.js';

export const RESULT_SCHEMA = 'duct-result/1';
export const TOLERANCE = Object.freeze({
  perimeter: 0.01,        // acceptance limit on every specified perimeter (relative)
  flangePerimeter: 1e-3,  // how closely a station lock must agree with its flange loop (relative)
  flangeShape: 0.01,      // same, wall deviation over equivalent diameter
  phaseDeg: 0.5,          // outlet mark mismatch absorbed without an adapter
});
const now = () => performance.now();
const EMPTY = Object.freeze({ resample: null, order: null, station: null });

/** Reconcile one end station with the flange loop. Returns the station actually used and the loop controls. */
function reconcile(flange, controls, station, mode) {
  const name = flange.name, locks = (k) => [`${name} loop`, `station ${station.s} ${k}`];
  if (mode === 'recut-loop') {
    const made = stationControls(station);
    return { station, loop: made.controls, cornerSpans: made.cornerSpans, note: { flange: name, adapter: 'station', value: mode } };
  }
  if (mode === 'from-loop') {
    const aspect = flange.aspect;
    if (!(aspect >= 0.2 && aspect <= 12)) throw new DuctIssue(STATUS.UNSUPPORTED, 'LOOP_ASPECT_OUT_OF_DOMAIN', `The ${name} loop aspect ${aspect.toFixed(3)} is outside the section family.`, { stage: 'flange', locks: [`${name} loop`], achieved: aspect });
    const used = { s: station.s, perimeter: flange.perimeter, aspect, roundness: 1, offsets: [0, 0, 0, 0] }, made = stationControls(used);
    return { station: used, loop: controls, cornerSpans: made.cornerSpans, note: { flange: name, adapter: 'station', value: mode } };
  }
  const suggest = `Match the station to the loop, or set adapters.${name}.station to "from-loop" or "recut-loop".`;
  if (Math.abs(station.perimeter / flange.perimeter - 1) > TOLERANCE.flangePerimeter) {
    throw new DuctIssue(STATUS.INFEASIBLE, 'FLANGE_PERIMETER_CONFLICT', `The ${name} loop measures ${flange.perimeter.toFixed(4)} du around, but station ${station.s} asks for ${station.perimeter.toFixed(4)} du.`,
      { stage: 'flange', locks: locks('perimeter'), requested: station.perimeter, achieved: flange.perimeter, unit: 'du', suggest });
  }
  const made = stationControls(station), dev = sectionDeviation(made.controls, controls), rel = dev.value / (station.perimeter / Math.PI);
  if (rel > TOLERANCE.flangeShape) {
    const which = Math.abs(station.aspect / flange.aspect - 1) > 0.01 ? 'aspect' : station.offsets.some((o) => o !== 0) ? 'offsets' : 'roundness';
    throw new DuctIssue(STATUS.INFEASIBLE, 'FLANGE_SHAPE_CONFLICT', `The ${name} loop is fixed and differs from the station ${station.s} section by ${dev.value.toFixed(4)} du.`,
      { stage: 'flange', locks: locks(which), requested: which === 'aspect' ? station.aspect : station[which], achieved: which === 'aspect' ? flange.aspect : null, unit: which === 'offsets' ? 'du' : 'ratio', witness: { m: dev.m, deviation: dev.value }, suggest });
  }
  return { station, loop: controls, cornerSpans: made.cornerSpans, note: null };
}

/** Holding area needs a section that still encloses some. */
function positiveArea(area, s) {
  if (area > 0) return area;
  throw new DuctIssue(STATUS.INFEASIBLE, 'SECTION_AREA_LOST', `The sector offsets turn the section at s = ${s.toFixed(3)} inside out, so no scale can hold its area.`,
    { stage: 'section', locks: ['sector offsets', 'hold'], achieved: area, unit: 'du^2', witness: { station: s } });
}

/** Everything smooth: route, frames, twist and section family. Throws DuctIssue on a design problem. */
function solve(request, fixture) {
  const applied = [], adapters = request.adapters, notes = [];
  const inlet = readFlange(fixture?.flanges?.inlet, 'inlet', adapters.inlet ?? EMPTY);
  const outlet = readFlange(fixture?.flanges?.outlet, 'outlet', adapters.outlet ?? EMPTY);
  applied.push(...inlet.applied, ...outlet.applied);
  const chord = dist(inlet.origin, outlet.origin), lock = request.route.lengthLock;
  if (!(chord > 1e-6)) throw new DuctIssue(STATUS.UNSUPPORTED, 'FLANGES_COINCIDE', 'The flange origins coincide.', { stage: 'route', locks: ['inlet flange', 'outlet flange'], achieved: chord, unit: 'du' });

  // Conflicts that need no solver come first.
  if (lock.enabled && lock.target < chord * (1 - 1e-12)) {
    throw new DuctIssue(STATUS.INFEASIBLE, 'LENGTH_BELOW_CHORD', `Requested length ${lock.target.toFixed(4)} du is shorter than the ${chord.toFixed(4)} du straight line between the flanges.`,
      { stage: 'pre-solve', locks: ['length', 'inlet flange', 'outlet flange'], requested: lock.target, achieved: chord, unit: 'du', suggest: `Request at least ${chord.toFixed(4)} du or release the length lock.` });
  }
  const minArea = request.requirements.minArea;
  if (minArea !== null && request.hold === 'perimeter') {
    const tight = request.stations.reduce((a, b) => (b.perimeter < a.perimeter ? b : a)), limit = tight.perimeter ** 2 / (4 * Math.PI);
    if (minArea > limit) throw new DuctIssue(STATUS.INFEASIBLE, 'AREA_ABOVE_PERIMETER_LIMIT', `No section with perimeter ${tight.perimeter} du can enclose ${minArea} du². A circle holds ${limit.toFixed(4)} du².`,
      { stage: 'pre-solve', locks: [`station ${tight.s} perimeter`, 'minimum area'], requested: minArea, achieved: limit, unit: 'du^2' });
  }

  const first = reconcile(inlet, inlet.controls, request.stations[0], adapters.inlet.station);
  if (first.note) applied.push(first.note);

  const ends = { p0: inlet.origin, p1: outlet.origin, t0: inlet.tangent, t1: outlet.tangent };
  const { handles, tangentLengths } = request.route;
  const asked = makeSpline(ends.p0, handles[0], handles[1], ends.p1, ends.t0, ends.t1, tangentLengths);
  const route = lock.enabled ? solveLength(ends, handles, tangentLengths, lock.target, lock.direction)
    : { shift: 0, spline: asked, iterations: 0, minimum: null };
  const arc = makeArc(route.spline), rmf = transportFrames(arc, inlet.normal);

  // Twist: the user's distribution, plus whatever the outlet mark still needs.
  const tw = request.twist.stationsDeg.map((d) => d * DEG), twSlopes = pchipSlopes(STATIONS, tw), last = rmf.nodes[rmf.nodes.length - 1];
  const turned = (f, a) => [mad([f.normal[0] * Math.cos(a), f.normal[1] * Math.cos(a), f.normal[2] * Math.cos(a)], f.binormal, Math.sin(a)),
    mad([f.binormal[0] * Math.cos(a), f.binormal[1] * Math.cos(a), f.binormal[2] * Math.cos(a)], f.normal, -Math.sin(a))];
  const [Ne, Be] = turned(last, tw[4]);
  const mismatch = Math.atan2(dot(outlet.normal, Be), dot(outlet.normal, Ne)), phase = adapters.outlet.phase;
  let correction = 0, outletControls = outlet.controls, relabel = null;
  if (phase === 'relabel') {
    // Keep the frame; find which wall point of the fixed loop should carry material coordinate 0.
    const placed = rotateControls(outlet.controls, mismatch);
    const guide = stationControls(adapters.outlet.station === 'from-loop' ? { ...request.stations[4], perimeter: outlet.perimeter, aspect: 1, roundness: 1, offsets: [0, 0, 0, 0] } : request.stations[4]).controls;
    const r = relabelControls(placed, guide);
    outletControls = r.controls;
    relabel = { kind: 'relabel', flange: 'outlet', materialShift: r.shift, markOffsetDeg: mismatch / DEG };
    applied.push({ flange: 'outlet', adapter: 'phase', value: 'relabel', materialShift: r.shift });
  } else {
    if (phase === null && Math.abs(mismatch) > TOLERANCE.phaseDeg * DEG) {
      throw new DuctIssue(STATUS.UNSUPPORTED, 'OUTLET_PHASE_MISMATCH', `The transported seam reaches the outlet ${(mismatch / DEG).toFixed(2)} degrees away from the outlet mark.`,
        { stage: 'frame', locks: ['outlet loop', 'twist'], requested: 0, achieved: mismatch / DEG, unit: 'deg', witness: { station: 1, position: outlet.origin },
          suggest: 'Set adapters.outlet.phase to "twist" to rotate the duct into the mark, or "relabel" to move the material start.' });
    }
    correction = mismatch;
    if (phase) applied.push({ flange: 'outlet', adapter: 'phase', value: 'twist', correctionDeg: correction / DEG });
  }
  const end = reconcile({ ...outlet, controls: outletControls, aspect: relabel ? (() => { const b = boundsOf(sampleRing(outletControls, 1536)); return b.width / b.height; })() : outlet.aspect }, outletControls, request.stations[4], adapters.outlet.station);
  if (end.note) applied.push(end.note);

  const twistAt = (s) => { const w = hermiteWeights(STATIONS, s); return w.a * tw[w.k] + w.b * tw[w.k + 1] + w.c * twSlopes[w.k] + w.d * twSlopes[w.k + 1] + correction * smoother(s); };
  const frameAt = (s) => {
    const f = rmf.at(s), a = twistAt(s), [N, B] = turned(f, a);
    return { s, position: f.position, tangent: f.tangent, curvature: f.curvature, normal: N, binormal: B, twist: a, transported: f.normal };
  };

  // Section family: station controls interpolated at equal material coordinate, plus the difference
  // between each real flange loop and its station, faded out before the neighbouring station.
  const used = [first.station, ...request.stations.slice(1, 4), end.station];
  const made = used.map((st) => stationControls(st)), keys = made.map((m) => m.controls);
  const slopes = new Float64Array(5 * 2 * K), values = new Float64Array(5 * 2 * K);
  for (let j = 0; j < 2 * K; j++) {
    const y = keys.map((c) => c[j]), m = pchipSlopes(STATIONS, y);
    for (let k = 0; k < 5; k++) { values[k * 2 * K + j] = y[k]; slopes[k * 2 * K + j] = m[k]; }
  }
  const dIn = first.loop.map((v, j) => v - keys[0][j]), dOut = end.loop.map((v, j) => v - keys[4][j]);
  const loopP = [perimeterOf(first.loop), perimeterOf(end.loop)], loopA = [integrate(first.loop).area, integrate(end.loop).area];
  const P = [loopP[0], ...request.stations.slice(1, 4).map((s) => s.perimeter), loopP[1]];
  const target = request.hold === 'perimeter' ? P : [loopA[0], ...P.slice(1, 4).map((p) => (p * p) / (4 * Math.PI)), loopA[1]];
  const tSlopes = pchipSlopes(STATIONS, target);
  const mix = (w, y, m) => w.a * y[w.k] + w.b * y[w.k + 1] + w.c * m[w.k] + w.d * m[w.k + 1];
  const specified = (s) => mix(hermiteWeights(STATIONS, s), P, pchipSlopes(STATIONS, P));
  const controlsAt = (s, out = new Float64Array(2 * K)) => {
    const w = hermiteWeights(STATIONS, s), a = w.k * 2 * K, b = a + 2 * K;
    const fi = 1 - smoother(s / STATIONS[1]), fo = smoother((s - STATIONS[3]) / (1 - STATIONS[3]));
    for (let j = 0; j < 2 * K; j++) out[j] = w.a * values[a + j] + w.b * values[b + j] + w.c * slopes[a + j] + w.d * slopes[b + j] + fi * dIn[j] + fo * dOut[j];
    const goal = mix(w, target, tSlopes);
    if (request.hold === 'perimeter') scaleTo(out, goal);
    else { const I = integrate(out), k = Math.sqrt(goal / positiveArea(I.area, s)); for (let j = 0; j < 2 * K; j++) out[j] *= k; }
    return out;
  };
  return { request, inlet, outlet, applied, notes, chord, route, asked, arc, rmf, frameAt, controlsAt, twistAt, correction, relabel, used,
    cornerSpans: made.map((m, k) => (used[k].roundness < 1 || used[k].aspect !== 1 ? m.cornerSpans : K / 4)), specified, target };
}

/** Callable smooth model returned with every constructed result. */
function makeEvaluator(model) {
  const at = (s) => { if (!(s >= 0 && s <= 1)) throw new RangeError(`Station ${s} is outside 0..1.`); return s; };
  const section = (s) => {
    at(s);
    const c = model.controlsAt(s), I = integrate(c), dense = sampleRing(c, 384), b = boundsOf(dense);
    return {
      s, controls: c, perimeter: I.perimeter, area: I.area, centroid: I.centroid, height: b.height, width: b.width, aspect: b.width / b.height,
      opposing: opposingClearance(sampleRing(c, 192)), turns: lateralTurns(c), at: (m) => curvePoint(c, m), derivatives: (m) => curveDerivatives(c, m),
    };
  };
  const place = (f, [p, q]) => mad(mad(f.position, f.normal, p), f.binormal, q);
  return {
    length: model.arc.length,
    path: (s) => model.frameAt(at(s)),
    section,
    point: (s, m) => place(model.frameAt(at(s)), curvePoint(model.controlsAt(s), m)),
    /** Closed marked loop at the inlet, starting at the mark. */
    entrance: (n = 64) => { const f = model.frameAt(0), c = model.controlsAt(0); return Array.from({ length: n }, (_, j) => place(f, curvePoint(c, j / n))); },
    seam: (n = 160) => Array.from({ length: n + 1 }, (_, i) => place(model.frameAt(i / n), curvePoint(model.controlsAt(i / n), 0))),
  };
}

const ringMeasure = (X, o, n) => {
  let P = 0, ax = 0, ay = 0, az = 0;
  for (let j = 0; j < n; j++) {
    const a = 3 * (o + j), b = 3 * (o + ((j + 1) % n));
    P += Math.hypot(X[b] - X[a], X[b + 1] - X[a + 1], X[b + 2] - X[a + 2]);
    ax += X[a + 1] * X[b + 2] - X[a + 2] * X[b + 1]; ay += X[a + 2] * X[b] - X[a] * X[b + 2]; az += X[a] * X[b + 1] - X[a + 1] * X[b];
  }
  return { perimeter: P, area: Math.hypot(ax, ay, az) / 2 };
};

function validate(model, mesh, obstacle, smooth) {
  const { frames, rings, radii, positions, topology: top } = mesh, { nM } = top, n = frames.length, checks = {}, length = model.arc.length;
  checks.frames = checkFrames(frames);
  checks.inversion = checkInversion(frames, rings, nM);
  // Opposing clearance and simple sections, station by station.
  let low = Infinity, lowAt = null, cross2 = null;
  const opposing = new Float64Array(n);
  for (let i = 0; i < n; i++) {
    const ring = rings.subarray(2 * nM * i, 2 * nM * (i + 1)), o = opposingClearance(ring);
    opposing[i] = o.value;
    if (o.value < low) { low = o.value; lowAt = { station: i / (n - 1), ...o.at }; }
    cross2 ??= (() => { const c = selfCrossing(ring); return c && { station: i / (n - 1), ...c }; })();
  }
  mesh.opposing = opposing;
  const flipped = smooth.findIndex((v) => !(v.area > 0));
  if (flipped >= 0) cross2 ??= { station: flipped / (n - 1), area: smooth[flipped].area };
  checks.sections = { verdict: cross2 ? 'fail' : 'pass', value: low, unit: 'du', witness: cross2 ?? lowAt, method: `polygon test and inward rays at ${n} stations x ${nM} wall points` };
  const thin = model.cornerSpans.map((v, k) => ({ station: STATIONS[k], spans: v })).filter((v) => v.spans < 2);
  checks.fit = { verdict: thin.length ? 'unverified' : 'pass', value: Math.min(...model.cornerSpans), unit: 'spline spans per corner', witness: thin[0] ?? null, method: 'at least 2 spline spans must describe every corner arc' };
  checks.remote = checkSectionCollisions(frames, rings, nM, radii, length);
  if (checks.remote.verdict !== 'fail') {
    const hit = wallCrossing(mesh, length);
    if (hit) Object.assign(checks.remote, { verdict: 'fail', value: null, witness: hit });
  }
  checks.remote.method = `${n} planar sections tested pairwise, then the wall triangles of every remote band pair within reach. Exact for this mesh, sampled for the smooth wall`;
  if (top.covered) {
    let hit = null;
    for (let i = top.coverBase + nM; i < top.vertexCount && !hit; i++) {
      const x = [positions[3 * i], positions[3 * i + 1], positions[3 * i + 2]], at = pointInDuct(x, frames, rings, nM, radii);
      if (at >= 0) hit = { vertexId: top.materialIds[i], station: at / (n - 1), position: x };
    }
    const crossed = hit ?? coverCrossing(mesh);
    checks.cover = { verdict: crossed ? 'fail' : 'pass', value: mesh.cover.lowestRise, unit: 'du of collar rise', witness: crossed, method: 'cover vertices against the duct sections, then cover triangles against themselves and the nearby wall' };
  } else checks.cover = { verdict: 'not-applicable', value: null, unit: null, witness: null, method: 'outlet is open' };
  checks.obstacle = obstacle ? checkObstacle(model, mesh, obstacle, model.request.requirements.clearance) : { verdict: 'not-applicable', value: null, unit: 'du', witness: null, method: 'no obstacle in the fixture' };
  return checks;
}

function checkObstacle(model, mesh, box, required) {
  const { frames, rings, radii, positions, topology: top } = mesh, f = boxDistance(box);
  const mesh0 = meshBoxClearance(positions, top.indices, box), vertex = top.indices[3 * mesh0.triangle], onWall = vertex < top.coverBase;
  let smooth = null, s = null, m = null;
  if (onWall) {
    // Walk the smooth wall from the closest mesh point.
    const ev = (a, b) => { const fr = model.frameAt(a), [p, q] = curvePoint(model.controlsAt(a), b), x = mad(mad(fr.position, fr.normal, p), fr.binormal, q); return f(x[0], x[1], x[2]); };
    s = top.rest[2 * vertex]; m = top.rest[2 * vertex + 1]; smooth = ev(s, m);
    let hs = 1 / top.nS, hm = 1 / top.nM;
    while (hs > 1e-7) {
      let moved = false;
      for (const [ds, dm] of [[hs, 0], [-hs, 0], [0, hm], [0, -hm]]) {
        const a = s + ds; if (a < 0 || a > 1) continue;
        const v = ev(a, m + dm); if (v < smooth - 1e-13) { smooth = v; s = a; m += dm; moved = true; break; }
      }
      if (!moved) { hs /= 2; hm /= 2; }
    }
    m -= Math.floor(m);
  }
  const contained = mesh0.value > 0 && (boxCorners(box).concat([box.center]).some((x) => pointInDuct(x, frames, rings, top.nM, radii) >= 0) || boxCrossesSection(box, frames, rings, top.nM) >= 0);
  let value = Math.min(mesh0.value, smooth ?? Infinity);
  if (contained) value = -Math.abs(value);
  const facet = smooth === null ? 1e-3 : Math.abs(mesh0.value - smooth) + 1e-6;
  const verdict = contained ? 'fail' : !mesh0.converged ? 'unverified' : value < required - facet ? 'fail' : value < required ? (value >= required - 1e-6 ? 'pass' : 'unverified') : 'pass';
  return { verdict, value, required, unit: 'du', smooth, tessellated: mesh0.value, contained, witness: { station: s, m, materialId: top.materialIds[vertex], position: mesh0.point },
    method: 'triangle branch and bound to 1e-7 du, then a local search on the smooth wall; penetration depth to 1e-3 du' };
}

const VALIDITY = ['frames', 'inversion', 'sections', 'remote', 'cover', 'fit'];
const FAIL_TEXT = {
  frames: ['FRAME_FLIP', 'Neighbouring section frames flip.', ['twist', 'handles']],
  inversion: ['LOCAL_INVERSION', 'The bend is tighter than the section is deep, so neighbouring sections fold through each other.', ['handles', 'station perimeter']],
  sections: ['SECTION_SELF_CROSSING', 'A section wall crosses itself.', ['sector offsets', 'aspect']],
  remote: ['REMOTE_SECTION_COLLISION', 'Two distant parts of the duct pass through each other.', ['handles', 'length']],
  cover: ['COVER_COLLISION', 'The end cover passes into the duct.', ['cover offset', 'handles']],
  fit: ['SECTION_UNDERRESOLVED', 'A corner is too tight for the section spline to describe.', ['roundness', 'aspect']],
};

/**
 * @param {object} request design parameters (schema duct-request/1; omitted fields take documented defaults)
 * @param {object} fixture { flanges: { inlet, outlet }, obstacle }
 * @param {object} [options] { previous, rebind } - with `previous`, a connectivity change needs rebind: true
 */
export function build(request, fixture, options = {}) {
  const t0 = now(), timing = { solve: 0, mesh: 0, validate: 0, measure: 0, total: 0 };
  const base = { schema: RESULT_SCHEMA, units: 'du', handedness: 'right', status: STATUS.OK, issues: [], requested: null, achieved: null, checks: null, mesh: null, evaluator: null, goals: [], anchors: [], relabel: null, refinement: null, rebind: null, adaptersApplied: [], timing };
  let req = null, model = null;
  try {
    req = normalizeRequest(request);
    base.requested = req;
    checkFixture(fixture);
    const obstacle = normalizeObstacle(fixture.obstacle);
    const { stations: nS, around: nM } = req.sampling, top = topology(nS, nM, req.outlet.mode === 'cover'), prev = options.previous?.mesh?.topology ?? options.previous?.topology;
    if (prev && prev.key !== top.key) {
      if (!options.rebind) throw new DuctIssue(STATUS.UNSUPPORTED, 'REBIND_REQUIRED', `This edit replaces connectivity ${prev.key} with ${top.key}. Vertex indices would change under the caller.`,
        { stage: 'request', locks: ['connectivity'], requested: top.key, achieved: prev.key, suggest: 'Pass { rebind: true } and use result.rebind to carry selections over.' });
      base.rebind = rebindMap(prev, top);
    }
    model = solve(req, fixture);
    base.adaptersApplied = model.applied;
    timing.solve = now() - t0;

    const t1 = now(), positions = new Float64Array(3 * top.vertexCount), rings = new Float64Array(2 * nM * (nS + 1)), frames = [], radii = new Float64Array(nS + 1), smooth = [];
    const buf = new Float64Array(2 * K), ring = new Float64Array(2 * nM);
    for (let i = 0; i <= nS; i++) {
      const s = i / nS, f = model.frameAt(s), c = model.controlsAt(s, buf);
      frames.push(f); smooth.push(integrate(c)); sampleRing(c, nM, ring); rings.set(ring, 2 * nM * i);
      let R = 0;
      for (let j = 0; j < nM; j++) {
        const p = ring[2 * j], q = ring[2 * j + 1], o = 3 * (i * nM + j);
        R = Math.max(R, p * p + q * q);
        positions[o] = f.position[0] + p * f.normal[0] + q * f.binormal[0];
        positions[o + 1] = f.position[1] + p * f.normal[1] + q * f.binormal[1];
        positions[o + 2] = f.position[2] + p * f.normal[2] + q * f.binormal[2];
      }
      radii[i] = Math.sqrt(R);
    }
    const mesh = { positions, indices: top.indices, rest: top.rest, materialIds: top.materialIds, triangleRegions: top.triangleRegions, topology: top, frames, rings, radii, cover: null };
    if (top.covered) mesh.cover = writeCover(positions, top, frames[nS], model.controlsAt(1), req.outlet.cover);
    timing.mesh = now() - t1;

    const t2 = now();
    const checks = validate(model, mesh, obstacle, smooth);
    timing.validate = now() - t2;

    const t3 = now();
    base.mesh = mesh; base.checks = checks; base.evaluator = makeEvaluator(model);
    base.achieved = measure(model, mesh, smooth, req);
    base.anchors = [
      { name: 'inlet-mark', vertex: 0, materialId: top.materialIds[0] },
      { name: 'outlet-mark', vertex: nS * nM, materialId: top.materialIds[nS * nM] },
      ...STATIONS.slice(1, 4).map((s) => { const v = Math.round(s * nS) * nM; return { name: `station-${s}-seam`, vertex: v, materialId: top.materialIds[v] }; }),
    ];
    base.relabel = model.relabel;
    for (const name of VALIDITY) {
      const c = checks[name];
      if (c.verdict !== 'fail' && c.verdict !== 'unverified') continue;
      let [code, message, locks] = FAIL_TEXT[name];
      if (name === 'remote' && c.witness?.kind === 'local') { code = 'LOCAL_SECTION_COLLISION'; message = 'Neighbouring sections intersect in a bend.'; }
      if (name === 'cover' && c.witness?.kind === 'self') { code = 'COVER_SELF_CROSSING'; message = 'The cover collar or closure crosses itself.'; locks = ['cover lateral', 'cover tilt', 'cover offset']; }
      const failed = c.verdict === 'fail', status = failed ? STATUS.INFEASIBLE : STATUS.UNVERIFIED;
      if (!failed) code += '_UNVERIFIED';
      base.issues.push(new DuctIssue(status, code, failed ? message : `${message.replace(/\.$/, '')} could not be ruled out at this sampling.`, { stage: 'validate', locks: locks.filter((l) => l !== 'length' || req.route.lengthLock.enabled), achieved: c.value, unit: c.unit, witness: c.witness }).toJSON());
    }
    base.goals = goalReport(req, checks, base.achieved);
    if (base.issues.length) base.status = base.issues.some((i) => i.status === STATUS.INFEASIBLE) ? STATUS.INFEASIBLE : STATUS.UNVERIFIED;
    timing.measure = now() - t3;
  } catch (e) {
    if (!(e instanceof DuctIssue)) throw e;
    base.status = e.status; base.issues.push(e.toJSON());
    base.mesh = null; base.evaluator = null;
  }
  timing.total = now() - t0;
  return base;
}

/** Design goals are judged apart from validity: a valid duct can still hit the beam. */
function goalReport(req, checks, achieved) {
  const goals = [];
  if (checks.obstacle.verdict !== 'not-applicable') {
    goals.push({ name: 'clearance', verdict: checks.obstacle.verdict, requested: checks.obstacle.required, achieved: checks.obstacle.value, unit: 'du', witness: checks.obstacle.witness });
  }
  const held = achieved.stations.reduce((a, b) => (Math.abs(b.perimeterError) > Math.abs(a.perimeterError) ? b : a));
  goals.push({ name: 'perimeter', verdict: held.perimeterHeld ? 'pass' : 'fail', requested: held.specifiedPerimeter, achieved: held.smooth.perimeter, unit: 'du', witness: { station: held.s } });
  if (req.requirements.minArea !== null) {
    const area = Math.min(...achieved.series.area), i = achieved.series.area.indexOf(area);
    goals.push({ name: 'minimum area', verdict: area >= req.requirements.minArea ? 'pass' : 'fail', requested: req.requirements.minArea, achieved: area, unit: 'du^2', witness: { station: achieved.series.s[i] } });
  }
  return goals;
}

function measure(model, mesh, smooth, req) {
  const top = mesh.topology, { nS, nM } = top, L = model.arc.length;
  const series = { s: [], area: [], perimeter: [], opposing: Array.from(mesh.opposing), specifiedPerimeter: [] };
  for (let i = 0; i <= nS; i++) { series.s.push(i / nS); series.area.push(smooth[i].area); series.perimeter.push(smooth[i].perimeter); series.specifiedPerimeter.push(model.specified(i / nS)); }
  const stations = STATIONS.map((s, k) => {
    const i = Math.round(s * nS), c = model.controlsAt(s), b = boundsOf(sampleRing(c, 384)), t = ringMeasure(mesh.positions, i * nM, nM), asked = req.stations[k];
    // With the "from-loop" adapter the loop supplies the end station, so that is the value to hold.
    const specified = model.used[k].perimeter, error = smooth[i].perimeter / specified - 1;
    return {
      s, requested: { perimeter: asked.perimeter, aspect: asked.aspect, roundness: asked.roundness, offsets: asked.offsets.slice() },
      smooth: { perimeter: smooth[i].perimeter, area: smooth[i].area, aspect: b.width / b.height, height: b.height, width: b.width, opposing: mesh.opposing[i], tightestTurn: Math.min(...lateralTurns(c).map((x) => x.radius)) },
      tessellated: t, specifiedPerimeter: specified, perimeterError: error, perimeterHeld: Math.abs(error) <= TOLERANCE.perimeter,
    };
  });
  let polyline = 0, maxK = 0, kAt = 0;
  for (let i = 1; i <= nS; i++) polyline += dist(mesh.frames[i - 1].position, mesh.frames[i].position);
  model.rmf.nodes.forEach((f, i) => { const k = len(f.curvature); if (k > maxK) { maxK = k; kAt = i / (model.rmf.nodes.length - 1); } });
  const { route } = model, lock = req.route.lengthLock, d = lock.direction, dl = Math.hypot(...d);
  return {
    units: { length: 'du', area: 'du^2', angle: 'deg', curvature: '1/du' },
    chord: model.chord, length: { requested: lock.enabled ? lock.target : null, unlocked: splineLength(model.asked), smooth: L, tessellated: polyline, familyMinimum: route.minimum },
    handles: { requested: req.route.handles, achieved: req.route.handles.map((h) => (route.shift === 0 ? h.slice() : h.map((v, a) => v + (d[a] / dl) * route.shift))), shift: route.shift },
    stations, series,
    minimumBendRadius: { value: maxK > 0 ? 1 / maxK : null, s: kAt },
    twist: { requestedDeg: req.twist.stationsDeg, outletCorrectionDeg: model.correction / DEG, achievedDeg: STATIONS.map((s) => model.twistAt(s) / DEG) },
    transport: { ...model.rmf.counts, inflections: model.rmf.inflections, maxTurnDeg: model.rmf.maxTurn / DEG },
    flangeFit: { inlet: model.inlet.fitError, outlet: model.outlet.fitError },
    declaredTopology: top.declared,
  };
}

/** Same design at doubled linear sampling, with vertex and triangle parentage to the first mesh. */
export function refine(result, fixture) {
  const { stations, around } = result.requested.sampling;
  const next = build({ ...result.requested, sampling: { stations: 2 * stations, around: 2 * around } }, fixture, { previous: result, rebind: true });
  if (next.mesh) next.refinement = parentage(result.mesh.topology, next.mesh.topology);
  return next;
}
