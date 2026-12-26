// inspect(snapshot, policy): decides from exported triangles alone whether a
// declared seal is closed. The generator's records are never consulted.
import { validateSnapshot } from '../core/snapshot.js';
import { InputError, pairRules, resolvePolicy } from './policy.js';
import { stats } from './predicates.js';
import { buildMesh } from './topology.js';
import { buildBvh, forEachNear, selfPairs } from './bvh.js';
import { createFrame } from './frame.js';
import { classifyPairs, SIDE, MESSAGES } from './pairs.js';
import { findEnclosed, gapAt, measureGaps } from './interior.js';
import { measureCoverage } from './coverage.js';
import { testPath } from './path.js';
import { assignSides, classifyBorders, coverSurfaces, doubtfulRanges } from './surface.js';
import { buildMap } from './map.js';

export const REPORT_SCHEMA = 'gasket-closure-report';
export const REPORT_VERSION = '1.0.0';
const FLOOR_FACTOR = 64 * 2 ** -52;

const now = () => (typeof performance === 'undefined' ? Date.now() : performance.now());

function emptyReport(policy) {
  return {
    schema: REPORT_SCHEMA, version: REPORT_VERSION, mode: policy?.mode ?? null, D: policy?.D ?? null, tolerance: policy?.tolerance ?? null, floor: null,
    verdict: 'unresolved', reasons: [],
    counts: { broadPairs: 0, narrowPairs: 0, separated: 0, allowedContact: 0, crossing: 0, invalidCoincidence: 0, unresolved: 0, neighbourPairs: 0, impliedTouches: 0, subToleranceGaps: 0 },
    events: [],
    topology: { vertices: 0, triangles: 0, components: 0, boundaryEdges: 0, nonManifoldEdges: 0, inconsistentEdges: 0, degenerateTriangles: 0, duplicateTriangles: 0 },
    coverage: { length: 0, coveredLength: 0, fraction: 0, intervals: [], interruptions: [], largestInterruption: 0, firstFailingStation: null, endpoints: { start: false, end: false }, middleHalf: { covered: false, area: 0, minWidth: 0 }, totalArea: 0, worstNormalDot: null, joinedRoundingGaps: 0 },
    path: { status: 'not-run', depth: 0, route: [], s: null, bandS: null, minClearance: null, unresolvedCells: 0, history: [], sides: { A: null, B: null } },
    map: { length: 0, tRange: [0, 0], contacts: [], cells: [] },
    numerical: { failures: [], exactFallbacks: 0 },
    timing: { totalMs: 0 },
  };
}

export function inspect(snapshot, givenPolicy) {
  const start = now();
  let policy = null, frame = null;
  try {
    if (!snapshot || typeof snapshot !== 'object') throw new InputError('bad-snapshot', 'snapshot must be an object');
    validateSnapshot(snapshot);
    policy = resolvePolicy(snapshot, givenPolicy);
    if (policy.seal) frame = createFrame(policy.seal.stations);
  } catch (error) {
    const report = emptyReport(policy ?? givenPolicy);
    report.verdict = 'invalid-input';
    report.reasons.push({ code: error.code ?? 'bad-snapshot', message: error.message, count: 1 });
    report.timing.totalMs = now() - start;
    return report;
  }
  const report = emptyReport(policy);
  try {
    run(snapshot, policy, frame, report, start);
  } catch (error) {
    // A defect or an exhausted resource must never look like a result.
    const failed = emptyReport(policy);
    failed.numerical.failures.push({ code: 'internal-error', message: error.message, triangles: [] });
    failed.reasons.push({ code: 'numerical-failure', message: `inspection stopped: ${error.message}`, count: 1 });
    failed.timing.totalMs = now() - start;
    return failed;
  }
  return report;
}

function run(snapshot, policy, frame, report, start) {
  const fallbacksBefore = stats.exactFallbacks;
  const failures = report.numerical.failures;
  const { seal } = policy;

  const mesh = buildMesh(snapshot);
  const floor = FLOOR_FACTOR * mesh.extent;
  report.floor = floor;
  report.topology = {
    vertices: mesh.nv, triangles: mesh.nt, components: mesh.components, componentOfTriangle: Array.from(mesh.component),
    boundaryEdges: mesh.boundaryEdges, nonManifoldEdges: mesh.nonManifoldEdges, inconsistentEdges: mesh.inconsistentEdges,
    degenerateTriangles: mesh.degenerate.length, duplicateTriangles: mesh.duplicateTriangles,
  };
  if (mesh.degenerate.length) failures.push({ code: 'degenerate-triangle', message: `${mesh.degenerate.length} triangles have no area and cannot be classified`, triangles: mesh.degenerate.slice(0, 50) });
  const tTopology = now();

  const side = assignSides(mesh, seal, frame);
  const bvh = buildBvh(mesh.boxes);
  const { pairs, count } = selfPairs(bvh, Math.max(policy.tolerance, floor));
  const tBroad = now();

  const timing = { mark: tBroad };
  const narrow = classifyPairs({ mesh, pairs, pairCount: count, policy, floor, side, frame, allowed: pairRules(snapshot, policy), timing, now });
  const { events, counts, contacts, addEvent, near } = narrow;
  report.events = events;
  report.counts = counts;
  let mark = now();

  const { enclosed, unchecked } = findEnclosed(mesh, Math.max(policy.tolerance, floor));
  for (const { t, host, point } of enclosed) addEvent('crossing', 'enclosed', t, host, [point], null);
  if (unchecked) failures.push({ code: 'enclosure-not-checked', message: `${unchecked} components could not be tested for lying inside other material`, triangles: [] });
  const enclosureMs = now() - mark;
  mark = now();

  if (seal) {
    const borders = classifyBorders({ snapshot, mesh, side, frame, policy });
    const surface = coverSurfaces({ mesh, side, narrow, sealedEnd: borders.sealedEnd, atEnd: borders.atEnd, floor });
    const { gap, passed } = measureGaps({ mesh, bvh, side, frame, covered: surface.covered, D: policy.D });
    // Below the certainty limit the pair test has already spoken; a ray that
    // starts on a contact point also lands here.
    for (const p of passed) if (p.distance > near) addEvent('crossing', 'passed-through', p.t, p.u, [p.from, p.to], { gap: -p.distance });
    const tGap = now();

    const patches = [];
    for (const c of contacts) {
      const a = side[c.i], b = side[c.j];
      if (!((a & SIDE.CONTACT_A && b & SIDE.CONTACT_B) || (a & SIDE.CONTACT_B && b & SIDE.CONTACT_A)) || !c.across) continue;
      patches.push({ st: c.event.st ?? [], area: c.area, normalDot: c.event.normalDot });
    }
    report.coverage = measureCoverage({ length: frame.length, patches, doubtful: doubtfulRanges(mesh, side, frame, events), tolerance: policy.tolerance, floor });
    const tCoverage = now();

    report.path = runPath({ mesh, bvh, side, frame, policy, floor, narrow, surface, borders, failures, interruptions: report.coverage.interruptions });
    report.path.endRoundingRims = surface.endRoundingRims;
    const tPath = now();
    report.map = buildMap({ mesh, side, frame, events, contacts, covered: surface.covered, coveredArea: surface.coveredArea, gap });
    timing.gapMs = tGap - mark; timing.coverageMs = tCoverage - tGap; timing.pathMs = tPath - tCoverage; timing.mapMs = now() - tPath;
  }
  for (const e of events) delete e.st;
  report.numerical.exactFallbacks = stats.exactFallbacks - fallbacksBefore;

  decide(report, mesh, policy);
  delete timing.mark;
  report.timing = { totalMs: now() - start, topologyMs: tTopology - start, broadMs: tBroad - tTopology, enclosureMs, ...timing };
}

/**
 * s-range where a leak route crosses the band. The route may run on along the free
 * outer strip of the band after it has passed, so when it passes through an interruption
 * of the coverage only the stretch within that interruption counts.
 */
function crossingRange(points, interruptions) {
  if (!points.length) return null;
  const range = (list) => [Math.min(...list.map((p) => p[0])), Math.max(...list.map((p) => p[0]))];
  const t = points.map((p) => p[1]), middle = (Math.min(...t) + Math.max(...t)) / 2;
  let centre = 0;
  for (let k = 1; k < points.length; k++) if (Math.abs(t[k] - middle) < Math.abs(t[centre] - middle)) centre = k;
  // Open and unresolved parts of one interruption follow each other without a break.
  let lo = null, hi = null;
  for (const { s0, s1 } of interruptions) {
    if (hi === null || s0 > hi) { if (hi !== null && points[centre][0] <= hi) break; lo = s0; }
    hi = s1;
  }
  const inside = (p) => lo !== null && p[0] >= lo && p[0] <= hi;
  if (!inside(points[centre])) return range(points);
  let from = centre, to = centre;
  while (from > 0 && inside(points[from - 1])) from--;
  while (to + 1 < points.length && inside(points[to + 1])) to++;
  return range(points.slice(from, to + 1));
}

function runPath({ mesh, bvh, side, frame, policy, floor, narrow, surface, borders, failures, interruptions }) {
  const sides = { A: null, B: null };
  const near = narrow.near + 4 * floor;
  // Everything that could touch t. Its own neighbours only count when they belong to the opposing side.
  const neighbours = (t) => {
    const { idx, boxes } = mesh, out = [], own = [idx[3 * t], idx[3 * t + 1], idx[3 * t + 2]];
    const opposing = side[t] & SIDE.A ? SIDE.B : SIDE.A;
    forEachNear(bvh, boxes.subarray(6 * t, 6 * t + 3), boxes.subarray(6 * t + 3, 6 * t + 6), 2 * near, (u) => {
      if (u !== t && (side[u] & opposing || !(own.includes(idx[3 * u]) || own.includes(idx[3 * u + 1]) || own.includes(idx[3 * u + 2])))) out.push(u);
    });
    return out;
  };
  for (const [name, bit] of [['A', SIDE.A], ['B', SIDE.B]]) {
    const tris = [];
    for (let t = 0; t < mesh.nt; t++) if (side[t] & bit) tris.push(t);
    const { inlets, outlets, undeclared } = borders[name];
    const r = testPath({ mesh, tris, rims: surface.rims, covers: surface.covers, uncertain: narrow.uncertain, terminals: borders.marks[name], edgeTouched: narrow.edgeTouched, clearance: { near, neighbours }, maxDepth: policy.path.maxDepth, margin: floor });
    if (!inlets || !outlets) {
      // Without both ends there is nothing to connect, which is not the same as sealed.
      r.status = 'unresolved';
      for (const h of r.history) h.status = 'unresolved';
      failures.push({ code: 'boundary-not-found', message: `side ${name}: no ${!inlets ? 'inside' : 'outside'} edge found on the sealing surface`, triangles: [] });
    }
    r.undeclaredEdges = undeclared;
    sides[name] = r;
  }

  const both = [sides.A, sides.B];
  const status = both.some((r) => r.status === 'leak') ? 'leak' : both.every((r) => r.status === 'sealed') ? 'sealed' : 'unresolved';
  const worst = (a, b) => (a === 'leak' || b === 'leak' ? 'leak' : a === 'sealed' && b === 'sealed' ? 'sealed' : 'unresolved');
  const history = [];
  for (let d = 0; d < Math.max(sides.A.history.length, sides.B.history.length); d++) {
    const [a, b] = both.map((r) => r.history[Math.min(d, r.history.length - 1)]);
    history.push({ depth: d, open: a.open + b.open, blocked: a.blocked + b.blocked, mixed: a.mixed + b.mixed, status: worst(a.status, b.status) });
  }
  // `s` spans the whole route, `bandS` only the stretch across the contact band, which locates the leak.
  let route = [], s = null, bandS = null, minClearance = null;
  const leaking = sides.A.status === 'leak' ? 'A' : sides.B.status === 'leak' ? 'B' : null;
  if (leaking) {
    route = sides[leaking].route;
    s = [Infinity, -Infinity];
    for (const x of route) {
      const at = frame.locate(x).s;
      s = [Math.min(s[0], at), Math.max(s[1], at)];
      const g = gapAt({ mesh, bvh, side, frame }, leaking === 'A' ? SIDE.A : SIDE.B, x);
      if (g !== null && (minClearance === null || g < minClearance)) minClearance = g;
    }
    if (!route.length) s = null;
    const onBand = [];
    route.forEach((x, k) => {
      if (!(side[sides[leaking].routeTriangles[k]] & (SIDE.CONTACT_A | SIDE.CONTACT_B))) return;
      const at = frame.locate(x);
      onBand.push([at.s, at.t]);
    });
    bandS = crossingRange(onBand, interruptions);
  }
  return { status, depth: Math.max(sides.A.depth, sides.B.depth), route, s, bandS, minClearance, unresolvedCells: sides.A.unresolvedCells + sides.B.unresolvedCells, history, sides, routeSide: leaking };
}

/** Verdict precedence: fault > open > unresolved > closed. Closed has to earn every single condition. */
function decide(report, mesh, policy) {
  const { events, coverage, path, counts, numerical } = report;
  const tally = (cls) => {
    const m = new Map();
    for (const e of events) if (e.class === cls) m.set(e.code, (m.get(e.code) ?? 0) + 1);
    return [...m].sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1)).map(([code, count]) => ({ code, message: MESSAGES[code] ?? code, count }));
  };
  const faults = [...tally('crossing'), ...tally('invalid-coincidence')];
  const open = [], unresolved = [], notes = [];
  const say = (list, code, message, count = 1) => list.push({ code, message, count });

  if (policy.seal) {
    if (path.status === 'leak') say(open, 'leak-route', 'a contact-free route connects inside and outside');
    const gaps = coverage.interruptions.filter((x) => x.class === 'open'), doubts = coverage.interruptions.length - gaps.length;
    if (gaps.length) {
      if (coverage.totalArea === 0) say(open, 'no-contact', 'no certified contact area between the declared contact bands', gaps.length);
      else say(open, 'coverage-interruption', `contact is interrupted along the seam, longest stretch ${coverage.largestInterruption.toPrecision(3)} du`, gaps.length);
      if (coverage.totalArea > 0 && gaps.some((x) => x.s0 <= policy.tolerance)) say(open, 'start-not-covered', 'contact does not reach the start of the span');
      if (coverage.totalArea > 0 && gaps.some((x) => x.s1 >= coverage.length - policy.tolerance)) say(open, 'end-not-covered', 'contact does not reach the end of the span');
    }
    if (doubts) say(unresolved, 'coverage-uncertain', 'contact along part of the seam could not be certified', doubts);
    if (path.status === 'unresolved') say(unresolved, 'thin-channel', `sealing cells stay undecided after ${path.depth} refinements`, Math.max(1, path.unresolvedCells));
    const torn = path.sides.A ? path.sides.A.undeclaredEdges + path.sides.B.undeclaredEdges : 0;
    if (torn) say(unresolved, 'undeclared-boundary', 'a sealing surface has open rims that are neither inside, outside nor a span end', torn);
    if (path.status === 'not-run') say(unresolved, 'path-not-run', 'the leak-route test did not run');
  } else say(unresolved, 'no-seal', 'no seal is declared, so closure cannot be judged');
  unresolved.push(...tally('unresolved'));
  if (mesh.boundaryEdges) say(notes, 'open-mesh', 'the mesh has open rims. Only the sealing surfaces are searched for a leak, not a route through such a hole in a body', mesh.boundaryEdges);
  if (counts.subToleranceGaps) say(notes, 'sub-tolerance-gap', MESSAGES['sub-tolerance-gap'], counts.subToleranceGaps);
  for (const f of numerical.failures) say(unresolved, f.code, f.message, Math.max(1, f.triangles.length));
  if (mesh.inconsistentEdges) say(unresolved, 'inconsistent-winding', 'neighbouring triangles disagree about which side is material', mesh.inconsistentEdges);

  if (faults.length) report.verdict = 'fault';
  else if (open.length) report.verdict = 'open';
  else if (unresolved.length) report.verdict = 'unresolved';
  else {
    const proven = path.status === 'sealed' && path.sides.A.status === 'sealed' && path.sides.B.status === 'sealed'
      && coverage.interruptions.length === 0 && coverage.totalArea > 0 && coverage.endpoints.start && coverage.endpoints.end
      && coverage.middleHalf.covered && coverage.middleHalf.area > 0 && coverage.middleHalf.minWidth > 0
      && coverage.worstNormalDot !== null && coverage.worstNormalDot <= policy.normalDotMax
      && counts.crossing === 0 && counts.invalidCoincidence === 0 && counts.unresolved === 0;
    if (proven) {
      report.verdict = 'closed';
      notes.unshift({ code: 'closed', message: 'certified contact covers the span and separates inside from outside', count: counts.allowedContact });
    } else {
      report.verdict = 'unresolved';
      say(unresolved, 'closure-not-proven', 'not every condition for closure is certified');
    }
  }
  report.reasons = [...faults, ...open, ...unresolved, ...notes];
}
