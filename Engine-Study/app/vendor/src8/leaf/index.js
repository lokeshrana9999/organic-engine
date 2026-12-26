// Leaf Curling Studio core. No DOM, no renderer, no dependencies.
//
//   import { build } from 'leaf-curling-studio';
//   const result = build(request, fixture);
//
// Everything is a pure function of (request, fixture): no hidden warm starts,
// so the same input always gives the same bits, whatever was built before.
import { createBranch } from './branch.js';
import { normalize, validate } from './schema.js';
import { solveRoute, followChain, freeChain, integrateStations, basePoseOf, controlRegions, achievedControls, carryPose, advance } from './spine.js';
import { topology, restCoordinates, buildSurface, widthAt, REGIONS } from './blade.js';
import { solveLifts, measureStretch, measureClearance, contactIntervals, findClips, findSelfCrossings } from './measure.js';
import { DEG, dot, sub, lerp } from './vec.js';

export { createBranch } from './branch.js';
export { DEFAULT_REQUEST, DEFAULT_FIXTURE, RANGES, UNITS, VERSION, normalize, merge, validate } from './schema.js';
export { widthAt, rebind, topology, REGIONS } from './blade.js';
export { sectionMesh, triTri } from './measure.js';
export { controlRegions, bump } from './spine.js';
export { saveSnapshot, loadSnapshot, exportSequence, loadSequence, replaySequence, exportOBJ, digest, SNAPSHOT_FORMAT, SEQUENCE_FORMAT } from './snapshot.js';
export { createSession } from './session.js';

const now = () => (globalThis.performance ? performance.now() : Date.now());
export const STATUS = { ok: 'ok', infeasible: 'infeasible', numerical: 'numerical-failure', unverified: 'unverified' };

/**
 * build(request, fixture) -> result
 *
 * status 'ok'                every check ran and passed
 *        'infeasible'        the request is understood but cannot be met; `issues` says why
 *        'numerical-failure' a solver did not converge; nothing is claimed about feasibility
 *        'unverified'        a shape exists but a check was skipped or unresolved
 *
 * `mesh` is present whenever a shape could be constructed, including rejected
 * shapes, so a caller can draw the conflict. Only status 'ok' is a valid pose.
 */
export function build(requestIn, fixtureIn, options = {}) {
  const t0 = now(), { request, fixture } = normalize(requestIn, fixtureIn), issues = [];
  const result = { status: STATUS.ok, issues, request, fixture, mesh: null, spine: null, route: null, budget: null, contact: null, clearance: null, stretch: null, selfCross: null, table: [], timings: {} };
  const invalid = validate(request, fixture);
  if (invalid.length) { issues.push(...invalid); result.status = STATUS.infeasible; result.timings = { generation: now() - t0, validation: 0, total: now() - t0 }; return result; }

  const branch = createBranch(fixture.branch), blade = fixture.blade, L = blade.length, loose = request.controls.looseTip;
  const follow = request.mode === 'follow';
  let route = null, segments, adjust = null, failed = false;
  if (follow) {
    route = solveRoute(request, fixture, branch);
    if (route.status !== 'ok') {
      issues.push({ ...route.issue }); result.status = route.status; result.timings = { generation: now() - t0, validation: 0, total: now() - t0 }; return result;
    }
    if (!route.locked) adjust = { pitch: route.beta, roll: route.psi };
    const { contactStart: cs, contactEnd: ce } = route, needExit = request.route.minExit + loose, required = ce + needExit;
    const fits = route.trace.filter((q) => q.s <= L - needExit).pop();
    result.budget = {
      available: L, pinned: blade.pinned, approach: cs - blade.pinned, contact: ce - cs, exit: Math.max(0, L - ce - loose), minExit: request.route.minExit, looseTip: loose,
      required, requiredIsLowerBound: !route.complete, shortage: Math.max(0, required - L), spare: Math.max(0, L - required), largestWrapThatFits: fits ? Math.min(fits.swept / DEG, request.route.wrap) : null,
    };
    if (route.unsupported) issues.push({ code: 'unsupported-bend', message: `The branch stops curving away from the leaf at ${route.unsupported.s.toFixed(1)} mm, so the leaf cannot stay in contact.`, witness: { s: route.unsupported.s, curvature: route.unsupported.curvature } });
    else if (!route.complete) issues.push({ code: 'length-shortage', message: `This heading runs almost along the branch and does not reach ${request.route.wrap}° within ${(6 * L).toFixed(0)} mm.`, witness: { requiredAtLeast: required, available: L } });
    else if (required > L + 1e-9) issues.push({ code: 'length-shortage', message: `The route needs ${(required - L).toFixed(1)} mm more blade: ${required.toFixed(1)} mm requested, ${L.toFixed(1)} mm available.`, witness: { required, available: L, shortage: required - L } });
    if (route.leftEnd && route.leftEnd.s <= L) issues.push({ code: 'route-leaves-branch', message: `The route runs off the end of the branch at ${route.leftEnd.s.toFixed(1)} mm.`, witness: route.leftEnd });
    segments = followChain(route, request, fixture);
  } else {
    adjust = request.basePose?.adjust ?? null;
    segments = freeChain(request, fixture);
  }

  // Shape.
  const topo = topology(request.sampling), base = basePoseOf(request.base, adjust), frames = integrateStations(segments, base, L, topo.S);
  const lifts = solveLifts(blade, request, frames, segments, branch, topo, follow ? route.sign : 0, follow ? null : request.basePose);
  const rest = restCoordinates(blade, topo), surf = buildSurface(blade, request, frames, topo, lifts);
  const contactSpan = follow ? { start: route.contactStart, end: route.contactEnd } : null;
  const zones = frames.map((_, i) => { const s = L * i / topo.S; if (s < blade.pinned) return 'pinned'; if (!follow) return s > L - loose ? 'loose' : 'free'; if (s < contactSpan.start) return 'approach'; if (s <= contactSpan.end) return 'contact'; return s > L - loose ? 'loose' : 'exit'; });
  result.mesh = { positions: surf.positions, midSurface: surf.mid, indices: topo.indices, rest, materialIds: topo.materialIds, triangleRegions: topo.triangleRegions, regionNames: REGIONS, boundaryLoops: topo.boundaryLoops, anchors: topo.anchors, parents: topo.parents, topology: topo.key, stations: topo.S, across: topo.A, row: topo.row, sheet: topo.sheet };
  result.spine = { segments, frames, zones, adjust, base, regions: controlRegions(request, fixture) };
  result.margins = { liftLeft: lifts.left, liftRight: lifts.right, openLeft: lifts.openLeft, openRight: lifts.openRight };
  const tip = frames[topo.S];
  result.tip = { position: [...tip.P], direction: [...tip.T] };
  if (follow) {
    // The intended route continues past the end of the blade when it is too short.
    const pts = []; for (let i = 0; i <= topo.S; i++) if (L * i / topo.S < route.contactStart) pts.push({ s: L * i / topo.S, p: frames[i].P });
    route.trace.forEach((q, i) => { if (i % 4 === 0 || i === route.trace.length - 1) pts.push({ s: q.s, p: q.P }); });
    const run = Math.max(request.route.minExit + loose, L - route.contactEnd);
    for (let k = 1; k <= 12; k++) pts.push({ s: route.contactEnd + run * k / 12, p: advance(route.exitPose, 0, 0, run * k / 12).P });
    const end = route.trace.filter((q) => q.s <= L).pop();
    result.route = { contactStart: route.contactStart, contactEnd: route.contactEnd, startPoint: route.trace[0].P, endPoint: route.exitPose.P, exitDirection: route.exitPose.T, requestedWrap: request.route.wrap, achievedWrap: end ? end.swept / DEG : 0, face: request.route.face, solver: route.solver, surfaceDrift: route.maxDrift, intended: pts };
  }
  const t1 = now();

  // Checks.
  result.stretch = measureStretch(blade, request, segments, topo, lifts);
  let tight = null;
  for (const [a, b, k] of segments) if (Math.abs(k) > 1 / request.limits.minBendRadius && (!tight || Math.abs(k) > Math.abs(tight.k))) tight = { s: (a + b) / 2, k };
  if (tight) issues.push({ code: 'bend-too-tight', message: `The blade would bend to a ${(1 / Math.abs(tight.k)).toFixed(1)} mm radius at ${tight.s.toFixed(1)} mm; the limit is ${request.limits.minBendRadius} mm.`, witness: { s: tight.s, radius: 1 / Math.abs(tight.k), limit: request.limits.minBendRadius } });
  const worst = Math.max(result.stretch.max, -result.stretch.min);
  if (worst > request.limits.maxStretch) {
    const w = result.stretch.max >= -result.stretch.min ? result.stretch.atMax : result.stretch.atMin;
    issues.push({ code: 'unsupported-bend', message: `The mid-surface would have to ${result.stretch.max >= -result.stretch.min ? 'stretch' : 'compress'} ${(100 * worst).toFixed(1)}% at ${w.s.toFixed(1)} mm; the limit is ${(100 * request.limits.maxStretch).toFixed(1)}%.`, witness: { ...w, stretch: worst, limit: request.limits.maxStretch } });
  }
  const clear = measureClearance(surf.positions, frames, blade, branch, topo), tol = request.limits.penetration;
  const clips = findClips(clear, rest, topo, blade, tol, surf.positions);
  const cell = Math.max(L / topo.S, blade.maxWidth / topo.A), rho = Math.hypot(L / topo.S, blade.maxWidth / topo.A) / Math.sqrt(3) * (1 + worst);
  result.clearance = { minSampled: Math.min(clear.min, clear.faceMin), minAtVertices: clear.min, facetWitness: clear.faceAt, atMaterialId: clear.minVertex >= 0 ? topo.materialIds[clear.minVertex] : null, method: 'sampled at vertices, and at edge midpoints and centroids where the faces touch', guaranteedLowerBound: Math.min(clear.min, clear.faceMin) - Math.max(rho, cell), evaluated: clear.evaluated, unconverged: clear.unconverged, perVertex: clear.perVertex, clips, tolerance: tol };
  for (const c of clips) issues.push({ code: c.part === 'spine' ? 'branch-clip' : 'margin-clip', message: `The ${c.part} cuts ${c.depth.toFixed(2)} mm into the branch near ${c.s.toFixed(1)} mm.`, witness: c });
  for (const b of lifts.blocked.slice(0, 1)) issues.push({ code: 'margin-blocked', message: `The ${b.side} margin cannot lift clear at ${b.s.toFixed(1)} mm within ${request.response.maxLift}°.`, witness: b });
  const mesh = contactIntervals(clear, blade, topo, request.limits.contactGap);
  result.contact = { route: contactSpan ? { ...contactSpan, length: contactSpan.end - contactSpan.start } : null, withinGap: mesh, gap: request.limits.contactGap };
  const checkSelf = options.selfCross !== false;
  if (checkSelf) {
    result.selfCross = findSelfCrossings(surf.positions, blade, topo);
    if (result.selfCross.hits.length) { const h = result.selfCross.hits[0]; issues.push({ code: 'self-crossing', message: `The leaf crosses itself where ${h.s1.toFixed(1)} mm meets ${h.s2.toFixed(1)} mm.`, witness: h }); }
  }
  result.table = compare(result, route);
  if (issues.length) result.status = STATUS.infeasible;
  else if (clear.faceMin < -tol) { result.status = STATUS.unverified; issues.push({ code: 'mesh-too-coarse', message: `Flat facets sag ${(-clear.faceMin).toFixed(3)} mm into the branch between stations. Use more stations to verify this pose.`, witness: { depth: -clear.faceMin, ...clear.faceAt } }); }
  else if (!checkSelf || clear.unconverged) { result.status = STATUS.unverified; issues.push({ code: 'check-incomplete', message: !checkSelf ? 'The self-crossing check was skipped.' : `${clear.unconverged} clearance samples did not converge.` }); }
  const t2 = now(); result.timings = { generation: t1 - t0, validation: t2 - t1, total: t2 - t0 };
  return result;
}

function compare(res, route) {
  const { request, fixture } = res, c = request.controls, t = [], got = achievedControls(request, fixture, res.contact.route);
  const row = (key, label, unit, requested, achieved, note = '') => t.push({ key, label, unit, requested, achieved, note });
  const held = (k) => (Math.abs(got[k] - c[k]) > 0.05 ? 'Part of this bend falls on the branch, where the branch sets the shape.' : '');
  row('rootBend', 'Root bend', 'deg', c.rootBend, got.rootBend, held('rootBend'));
  row('middleBend', 'Middle bend', 'deg', c.middleBend, got.middleBend, held('middleBend'));
  row('tipBend', 'Tip bend', 'deg', c.tipBend, got.tipBend, held('tipBend'));
  row('roll', 'Roll', 'deg', c.roll, got.roll, Math.abs(got.roll - c.roll) > 0.05 ? 'Roll acts only after the leaf leaves the branch.' : '');
  if (route) {
    const b = res.budget;
    row('wrap', 'Wrap angle', 'deg', request.route.wrap, res.route.achievedWrap, b.shortage > 0 ? 'The blade runs out of length.' : '');
    row('looseTip', 'Loose tip', 'mm', c.looseTip, Math.max(0, Math.min(c.looseTip, b.available - route.contactEnd)), '');
    row('length', 'Blade length', 'mm', b.required, b.available, b.shortage > 0 ? `${b.shortage.toFixed(1)} mm short` : `${b.spare.toFixed(1)} mm spare`);
    if (request.base.lockDirection === false) row('basePitch', 'Base turned to meet the branch', 'deg', 0, route.beta / DEG, 'The base direction is unlocked.');
  } else row('looseTip', 'Loose tip', 'mm', c.looseTip, c.looseTip, '');
  const kept = (a) => { let k = 1, at = 0; a.forEach((v, i) => { if (v < k) { k = v; at = i; } }); return { k, s: fixture.blade.length * at / (a.length - 1) }; };
  const oL = kept(res.margins.openLeft), oR = kept(res.margins.openRight), oC = oL.k < oR.k ? oL : oR;
  for (const [key, label, o] of [['cup', 'Cupping', oC], ['curlLeft', 'Left edge curl', oL], ['curlRight', 'Right edge curl', oR]]) row(key, label, 'deg', c[key], c[key] * o.k, c[key] !== 0 && o.k < 0.999 ? `Opens to this at ${o.s.toFixed(0)} mm to stay inside the stretch limit.` : '');
  const lift = (a) => { let m = 0; for (let i = 0; i < a.length; i++) { const half = widthAt(fixture.blade, fixture.blade.length * i / (a.length - 1)) / 2; if (Math.abs(a[i]) * half > Math.abs(m)) m = a[i] * half; } return m / DEG; };
  row('liftLeft', 'Left margin moved by branch', 'deg', 0, lift(res.margins.liftLeft)); row('liftRight', 'Right margin moved by branch', 'deg', 0, lift(res.margins.liftRight));
  return t;
}

/** Request for free posing that keeps the achieved shape exactly. */
export function toFree(result) {
  return { ...structuredClone(result.request), mode: 'free', basePose: carryPose(result) };
}

/** Free-mode request between two results; the spine length stays exact at every t. */
export function blendPose(a, b, t) {
  const pa = rawPose(a), pb = rawPose(b), s = [...new Set([...pa.s, ...pb.s].map((v) => +v.toFixed(9)))].sort((x, y) => x - y), bend = [], twist = [];
  let i = 0, j = 0;
  for (let k = 0; k + 1 < s.length; k++) {
    const m = (s[k] + s[k + 1]) / 2; while (pa.s[i + 1] <= m && i + 2 < pa.s.length) i++; while (pb.s[j + 1] <= m && j + 2 < pb.s.length) j++;
    bend.push(lerp(pa.bend[i], pb.bend[j], t)); twist.push(lerp(pa.twist[i], pb.twist[j], t));
  }
  const mix = (x, y) => { const n = Math.min(x.length, y.length), o = []; for (let k = 0; k < n; k++) o.push(lerp(x[Math.round(k * (x.length - 1) / (n - 1))], y[Math.round(k * (y.length - 1) / (n - 1))], t)); return o; };
  const adj = (q) => q.adjust || { pitch: 0, roll: 0 }, A = adj(pa), B = adj(pb), ca = a.request.controls, cb = b.request.controls, controls = {};
  for (const k of Object.keys(ca)) controls[k] = lerp(ca[k], cb[k], t);
  for (const k of ['rootBend', 'middleBend', 'tipBend', 'roll']) controls[k] = 0; // already inside the carried pose
  const base = { ...a.request.base, position: a.request.base.position.map((v, k) => lerp(v, b.request.base.position[k], t)) };
  for (const k of ['yaw', 'pitch', 'roll']) base[k] = lerp(a.request.base[k], b.request.base[k], t);
  return { ...structuredClone(b.request), base, controls, mode: 'free', basePose: { s, bend, twist, adjust: { pitch: lerp(A.pitch, B.pitch, t), roll: lerp(A.roll, B.roll, t) }, liftLeft: mix(pa.liftLeft, pb.liftLeft), liftRight: mix(pa.liftRight, pb.liftRight), openLeft: mix(pa.openLeft, pb.openLeft), openRight: mix(pa.openRight, pb.openRight) } };
}
function rawPose(r) {
  const g = r.spine.segments;
  return { s: [0, ...g.map((q) => q[1])], bend: g.map((q) => q[2]), twist: g.map((q) => q[3]), adjust: r.spine.adjust, liftLeft: Array.from(r.margins.liftLeft), liftRight: Array.from(r.margins.liftRight), openLeft: Array.from(r.margins.openLeft), openRight: Array.from(r.margins.openRight) };
}

/** Wrap angle whose straight exit passes through `point` (seen in the leaf's bend plane). */
export function wrapFromGuide(requestIn, fixtureIn, point) {
  const { request, fixture } = normalize(requestIn, fixtureIn);
  const invalid = validate(request, fixture); if (invalid.length) return { status: STATUS.infeasible, issues: invalid, wrap: null };
  const route = solveRoute(request, fixture, createBranch(fixture.branch), { wrap: 270 });
  if (route.status !== 'ok') return { status: route.status, issues: [route.issue], wrap: null };
  const g = (q) => dot(sub(point, q.P), q.N), ahead = (q) => dot(sub(point, q.P), q.T), hits = [];
  for (let i = 0; i + 1 < route.trace.length; i++) {
    const a = route.trace[i], b = route.trace[i + 1], x = g(a), y = g(b);
    if ((x > 0) !== (y > 0)) { const t = x / (x - y); if (lerp(ahead(a), ahead(b), t) > 0) hits.push({ wrap: lerp(a.swept, b.swept, t) / DEG, distance: lerp(ahead(a), ahead(b), t) }); }
  }
  if (!hits.length) return { status: STATUS.infeasible, issues: [{ code: 'guide-out-of-reach', message: 'No exit on this side of the branch points at the guide.' }], wrap: null };
  hits.sort((a, b) => Math.abs(a.wrap - request.route.wrap) - Math.abs(b.wrap - request.route.wrap));
  return { status: STATUS.ok, issues: [], ...hits[0], alternatives: hits.slice(1) };
}

/** Mirror a whole setup across the world plane z = 0. Left and right swap; root-to-tip ids do not. */
export function mirrorSetup(requestIn, fixtureIn) {
  const { request, fixture } = normalize(requestIn, fixtureIn), c = request.controls, b = request.base, f = fixture.branch, neg = (v) => (v === 0 ? 0 : -v);
  [c.curlLeft, c.curlRight] = [c.curlRight, c.curlLeft]; c.roll = neg(c.roll);
  b.position[2] = neg(b.position[2]); b.yaw = neg(b.yaw); b.roll = neg(b.roll);
  f.center[2] = neg(f.center[2]); f.yaw = neg(f.yaw); f.tilt = neg(f.tilt); f.taper = neg(f.taper);
  const p = request.basePose;
  if (p) { p.twist = p.twist.map(neg); [p.liftLeft, p.liftRight] = [p.liftRight, p.liftLeft]; [p.openLeft, p.openRight] = [p.openRight, p.openLeft]; if (p.adjust) p.adjust.roll = neg(p.adjust.roll); }
  return { request, fixture };
}
/** Same setup, wrapped the other way round the branch. */
export const reverseRoute = (request) => { const r = structuredClone(request); r.route.face = r.route.face === 'back' ? 'front' : 'back'; return r; };

/**
 * Checks the motion between two poses for a pass through the branch.
 * Each side is { request, fixture }. Numeric parameters move linearly.
 * Intervals end as 'clear' (motion bound smaller than clearance), 'conflict'
 * (a sampled pose cuts the branch) or 'unresolved'. If the leaf itself does not
 * move, the bound on branch motion is a guarantee; otherwise it is estimated
 * from sampled vertex motion and `guaranteed` is false.
 */
export function checkTransition(from, to, { maxDepth = 7, maxPoses = 160 } = {}) {
  const A = normalize(from.request, from.fixture), B = normalize(to.request, to.fixture);
  const mix = (x, y, t) => {
    if (typeof x === 'number' && typeof y === 'number') return x === y ? x : lerp(x, y, t);
    if (Array.isArray(x) && Array.isArray(y) && x.length === y.length) return x.map((v, i) => mix(v, y[i], t));
    if (x && y && typeof x === 'object' && typeof y === 'object' && !Array.isArray(x) && !Array.isArray(y)) { const o = {}; for (const k of Object.keys(y)) o[k] = k in x ? mix(x[k], y[k], t) : y[k]; return o; }
    return y;
  };
  const same = (p, q) => JSON.stringify(p) === JSON.stringify(q);
  const still = A.request.mode === 'free' && same(A.request, B.request) && same(A.fixture.blade, B.fixture.blade);
  const f0 = A.fixture.branch, f1 = B.fixture.branch, rigid = ['radius', 'oval', 'ovalAngle', 'taper', 'bend', 'length'].every((k) => f0[k] === f1[k]);
  const spin = (Math.abs(f1.yaw - f0.yaw) + Math.abs(f1.tilt - f0.tilt) + Math.abs(f1.roll - f0.roll)) * DEG, shift = Math.hypot(...f0.center.map((v, i) => f1.center[i] - v));
  const memo = new Map(), tol = B.request.limits.penetration;
  const pose = (t) => {
    if (memo.has(t)) return memo.get(t);
    const r = build(t === 0 ? A.request : t === 1 ? B.request : mix(A.request, B.request, t), t === 0 ? A.fixture : t === 1 ? B.fixture : mix(A.fixture, B.fixture, t), { selfCross: false });
    let far = 0; if (r.mesh) for (let i = 0; i < r.mesh.positions.length; i += 3) far = Math.max(far, Math.hypot(r.mesh.positions[i] - r.fixture.branch.center[0], r.mesh.positions[i + 1] - r.fixture.branch.center[1], r.mesh.positions[i + 2] - r.fixture.branch.center[2]));
    const q = r.mesh ? { t, x: r.mesh.positions, d: r.clearance.minSampled, cell: r.clearance.minSampled - r.clearance.guaranteedLowerBound, far, clip: r.clearance.clips[0] || null, code: r.issues[0]?.code } : { t, x: null, code: r.issues[0]?.code };
    memo.set(t, q); return q;
  };
  const intervals = [];
  const visit = (a, b, depth) => {
    const p = pose(a), q = pose(b);
    if (!p.x || !q.x) { intervals.push({ from: a, to: b, state: 'unresolved', reason: 'no shape could be built' }); return; }
    if (p.d < -tol || q.d < -tol) { const w = p.d < -tol ? p : q; intervals.push({ from: a, to: b, state: 'conflict', at: w.t, depth: -w.d, witness: w.clip }); return; }
    let move = 0; if (!still) for (let i = 0; i < p.x.length; i += 3) move = Math.max(move, Math.hypot(p.x[i] - q.x[i], p.x[i + 1] - q.x[i + 1], p.x[i + 2] - q.x[i + 2]));
    const travel = move + (b - a) * (shift + spin * Math.max(p.far, q.far) + (rigid ? 0 : Infinity));
    const bound = rigid ? (p.d + q.d - travel) / 2 - Math.max(p.cell, q.cell) : NaN;
    if (bound > 0) { intervals.push({ from: a, to: b, state: 'clear', bound }); return; }
    if (depth >= maxDepth || memo.size >= maxPoses) { intervals.push({ from: a, to: b, state: 'unresolved', reason: 'closer than the sampling can prove', nearest: Math.min(p.d, q.d) }); return; }
    const m = (a + b) / 2; visit(a, m, depth + 1); visit(m, b, depth + 1);
  };
  visit(0, 0.5, 1); visit(0.5, 1, 1);
  const states = new Set(intervals.map((i) => i.state)), first = intervals.find((i) => i.state === 'conflict');
  return { state: first ? 'conflict' : states.has('unresolved') ? 'unresolved' : 'clear', guaranteed: still && rigid, intervals, firstConflict: first || null, posesBuilt: memo.size };
}
