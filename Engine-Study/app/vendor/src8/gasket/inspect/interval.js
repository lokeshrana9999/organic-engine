// Interval inspection: is a motion between two snapshots free of crossings for
// every instant, not only at the frames? See docs/CONTRACT.md, "Interval inspection".
//
//   inspectInterval(snapshot0, snapshot1, policy, motion)   times 0..1
//   inspectTrajectory([{ t, snapshot }, ...], policy, motion)
//
// Pure functions of positions, triangles, materials, policy and the declared motion.
// The exact pair logic and its certificates live in ccd-pair.js.

import { validateSnapshot } from '../core/snapshot.js';
import { resolvePolicy, pairRules } from './policy.js';
import { buildMesh } from './topology.js';
import { findEnclosed } from './interior.js';
import { MotionKernel } from './ccd-kernel.js';
import { MovingBvh, commonDirections } from './ccd-bvh.js';
import { PairSolver } from './ccd-pair.js';

export const INTERVAL_SCHEMA = 'gasket-closure-interval';
export const INTERVAL_VERSION = '1.0.0';

const PRIORITY = ['crossing', 'invalid-coincidence', 'unresolved', 'allowed-contact']; // worst first; else clear
const FLOOR_FACTOR = 64 * 2 ** -52;
const MAX_WITNESSES = 8;
const MAX_EVENTS = 2000;
const MAX_ENCLOSURE_CHECKS = 64; // instants per interval, what is left over stays unresolved
const now = () => (globalThis.performance ? performance.now() : Date.now());

export function inspectInterval(snapshot0, snapshot1, policy, motion) {
  return inspectTrajectory([{ t: 0, snapshot: snapshot0 }, { t: 1, snapshot: snapshot1 }], policy, motion);
}

export function inspectTrajectory(frames, policy, motion) {
  const started = now();
  const problem = checkFrames(frames);
  const t0 = Number.isFinite(frames?.[0]?.t) ? frames[0].t : 0;
  const end = frames?.[frames.length - 1]?.t;
  const t1 = Number.isFinite(end) && end > t0 ? end : t0 + 1;
  if (problem) return whole(t0, t1, motion, problem.code, problem.message, started, true);
  let p;
  try { p = resolvePolicy(frames[0].snapshot, policy ?? undefined); } catch (error) { return whole(t0, t1, motion, error.code ?? 'bad-policy', error.message, started, true); }
  const declared = readMotion(motion);
  if (declared === null) {
    return whole(t0, t1, motion, 'motion-not-declared', 'The path between the frames is not declared as linear or bounded, so nothing is known between them.', started, false);
  }
  const measured = p.mode === 'measured';
  // Two vertices that each stray by d change their difference by at most 2d.
  const band = 2 * (declared + (measured ? p.tolerance : 0));
  const bandCode = declared > 0 ? 'deviation-band' : 'sub-tolerance';

  const first = frames[0].snapshot;
  const indices = first.arrays.indices.data, materials = first.arrays.materialIds.data;
  const { component, components: parts } = buildMesh(first);
  const shared = { component, parts, indices, materials, rule: pairRule(pairRules(first, p), materials), edgeTriangles: edgeLookup(indices, first.arrays.positions.data.length / 3), band, bandCode };
  const segments = [], events = [];
  const stats = { intervals: frames.length - 1, vertices: first.arrays.positions.data.length / 3, triangles: indices.length / 3, broadPairs: 0, narrowPairs: 0, eventfulPairs: 0, pieces: 0, exactFallbacks: 0, eventsOmitted: 0, floor: 0, band };
  for (let k = 0; k + 1 < frames.length; k++) {
    const part = inspectOne(frames[k].snapshot, frames[k + 1].snapshot, shared, stats);
    const at = (u) => (u === 0 ? frames[k].t : u === 1 ? frames[k + 1].t : frames[k].t + u * (frames[k + 1].t - frames[k].t));
    for (const s of part.segments) appendSegment(segments, { ...s, t0: at(s.a), t1: at(s.b), witnesses: s.witnesses.map((w) => ({ ...w, t: at(w.u) })) });
    for (const e of part.events) events.push({ type: e.type, bracket: [at(e.lo), at(e.hi)], kind: e.kind, triangles: e.triangles, vertices: e.vertices, state: e.state, code: e.code });
  }
  const out = segments.map((s) => ({ t0: s.t0, t1: s.t1, state: s.state, code: topCode(s.codes), codes: Object.fromEntries([...s.codes].sort((x, y) => y[1] - x[1])), pairs: s.pairs.size, witnesses: s.witnesses.slice(0, MAX_WITNESSES).map(({ u, ...w }) => w) }));
  const states = new Set(out.map((s) => s.state));
  const verdict = states.has('crossing') || states.has('invalid-coincidence') ? 'fault' : states.has('unresolved') ? 'unresolved' : states.has('allowed-contact') ? 'allowed-contact' : 'clear';
  const max = p.maxIntervalEvents ?? MAX_EVENTS;
  const kept = limitEvents(events, max);
  stats.eventsOmitted = events.length - kept.length;
  stats.totalMs = now() - started;
  return { schema: INTERVAL_SCHEMA, version: INTERVAL_VERSION, motion: motion ?? null, mode: p.mode, verdict, segments: out, events: kept, stats, reasons: reasonsOf(segments) };
}

// --- input ---------------------------------------------------------------------

function readMotion(motion) {
  if (motion?.type === 'linear') return 0;
  if (motion?.type === 'bounded' && Number.isFinite(motion.deviation) && motion.deviation >= 0) return motion.deviation;
  return null;
}

function checkFrames(frames) {
  if (!Array.isArray(frames) || frames.length < 2) return { code: 'bad-frames', message: 'At least two frames are needed.' };
  for (let k = 0; k < frames.length; k++) {
    if (!Number.isFinite(frames[k]?.t) || (k > 0 && !(frames[k].t > frames[k - 1].t))) return { code: 'bad-frames', message: `Frame ${k} needs a finite time later than the previous frame.` };
    const a = frames[k].snapshot?.arrays;
    if (!a?.positions?.data || !a.indices?.data || !a.materialIds?.data) return { code: 'bad-frames', message: `Frame ${k} has no snapshot arrays.` };
    try { validateSnapshot(frames[k].snapshot); } catch (error) { return { code: error.code ?? 'bad-frames', message: `Frame ${k}: ${error.message}` }; }
    if (k === 0) continue;
    const b = frames[0].snapshot.arrays;
    if (a.positions.data.length !== b.positions.data.length) return { code: 'connectivity-mismatch', message: `Frame ${k} has ${a.positions.data.length / 3} vertices, frame 0 has ${b.positions.data.length / 3}.` };
    for (const name of ['indices', 'materialIds']) {
      const x = a[name].data, y = b[name].data;
      let same = x.length === y.length;
      for (let i = 0; same && i < x.length; i++) same = x[i] === y[i];
      if (!same) return { code: 'connectivity-mismatch', message: `Frame ${k} differs from frame 0 in ${name}. Interval inspection needs identical connectivity.` };
    }
  }
  return null;
}

function whole(t0, t1, motion, code, message, started, isError) {
  const out = {
    schema: INTERVAL_SCHEMA, version: INTERVAL_VERSION, motion: motion ?? null, verdict: 'unresolved',
    segments: [{ t0, t1, state: 'unresolved', code, codes: { [code]: 0 }, pairs: 0, witnesses: [] }],
    events: [], stats: { intervals: 0, totalMs: now() - started }, reasons: [{ code, message, count: 1 }],
  };
  if (isError) out.error = { code, message };
  return out;
}

function pairRule(rules, materials) {
  const kinds = [{ allowed: false, hinge: false }, { allowed: true, hinge: false }, { allowed: true, hinge: true }];
  return (i, j) => kinds[rules(materials[i], materials[j])];
}

function edgeLookup(indices, vertexCount) {
  let map = null;
  const key = (v, w) => Math.min(v, w) * vertexCount + Math.max(v, w);
  return (v, w) => {
    if (!map) {
      map = new Map();
      for (let t = 0; t < indices.length / 3; t++) for (let c = 0; c < 3; c++) {
        const k = key(indices[3 * t + c], indices[3 * t + (c + 1) % 3]);
        const list = map.get(k);
        if (list) list.push(t); else map.set(k, [t]);
      }
    }
    return map.get(key(v, w)) ?? [];
  };
}

// --- one linear interval -----------------------------------------------------------

/**
 * Parts lying wholly inside other material. Their surfaces meet nothing, so no
 * triangle pair can tell. While a part's surface provably passes through no
 * other, it cannot get in or out, so one instant decides for each such stretch.
 */
function enclosedSegments(s0, s1, component, parts, results, reach) {
  const out = [], checks = new Map();
  const { indices, positions: { data: x0 }, materialIds } = s0.arrays, x1 = s1.arrays.positions.data;
  const enclosedAt = (u) => {
    if (checks.has(u)) return checks.get(u);
    if (checks.size >= MAX_ENCLOSURE_CHECKS) return null;
    const data = u === 0 ? x0 : u === 1 ? x1 : Float64Array.from(x0, (x, i) => (1 - u) * x + u * x1[i]);
    const found = findEnclosed(buildMesh({ arrays: { positions: { data }, indices, materialIds } }), reach);
    checks.set(u, found);
    return found;
  };
  const busy = Array.from({ length: parts }, () => []);
  for (const r of results) {
    const c = component[r.i], d = component[r.j];
    if (c !== d) for (const s of r.segments) if (s.state !== 'allowed-contact') { busy[c].push([s.a, s.b]); busy[d].push([s.a, s.b]); }
  }
  const T = indices.data, corners = (t) => [T[3 * t], T[3 * t + 1], T[3 * t + 2]];
  const add = (t, host, a, b, u, state, code) => out.push({ i: t, j: host, vertices: [...corners(t), ...corners(host)], events: [], segments: [{ a, b, state, code, first: u, last: u, feature: null }] });
  for (let c = 0; c < parts; c++) {
    let from = 0;
    for (const [lo, hi] of [...busy[c].sort((p, q) => p[0] - q[0]), [1, 1]]) {
      if (lo > from) {
        const u = from === 0 ? 0 : lo === 1 ? 1 : (from + lo) / 2, found = enclosedAt(u), own = component.indexOf(c);
        const hit = found?.enclosed.find(({ t }) => component[t] === c);
        if (hit) add(hit.t, hit.host, from, lo, u, 'crossing', 'enclosed');
        else if (!found || found.uncheckedParts.includes(own)) add(own, own, from, lo, u, 'unresolved', 'enclosure-not-checked');
      }
      from = Math.max(from, hi);
    }
  }
  return out;
}

function inspectOne(s0, s1, shared, stats) {
  const positions0 = s0.arrays.positions.data, positions1 = s1.arrays.positions.data;
  const { indices, band } = shared;
  let extent = 0, tiny = Infinity;
  for (const pos of [positions0, positions1]) for (let i = 0; i < pos.length; i++) {
    const x = Math.abs(pos[i]);
    if (x > extent) extent = x;
    if (x !== 0 && x < tiny) tiny = x;
  }
  const floor = FLOOR_FACTOR * extent; // representational floor of the contract
  const kernel = new MotionKernel();
  kernel.filterSafe = tiny > 1e-60 && extent < 1e60;
  const directions = commonDirections(positions0, positions1, indices);
  const bvh = new MovingBvh(positions0, positions1, indices, directions);
  const solver = new PairSolver({ ...shared, kernel, positions0, positions1, directions, floor });
  const results = [];
  let narrow = 0;
  // The BVH compares rounded projections; their error is far below a quarter of the floor.
  stats.broadPairs += bvh.forEachPair(band + 1.25 * floor, (i, j) => {
    narrow++;
    const r = solver.solve(i, j);
    if (r) results.push({ i, j, ...r });
  });
  if (shared.parts > 1) results.push(...enclosedSegments(s0, s1, shared.component, shared.parts, results, Math.max(band, floor)));
  results.sort((p, q) => p.i - q.i || p.j - q.j);
  stats.narrowPairs += narrow;
  stats.eventfulPairs += results.length;
  stats.pieces += solver.stats.pieces;
  stats.exactFallbacks += kernel.exactFallbacks;
  stats.floor = Math.max(stats.floor, floor);
  const segments = timeline(results, indices.length / 3);
  for (const s of segments) {
    s.witnesses = s.sources.map(({ r, seg }) => { solver.i = r.i; solver.j = r.j; return { ...solver.witness(seg, r.vertices), materials: [shared.materials[r.i], shared.materials[r.j]] }; });
    delete s.sources;
  }
  return { segments, events: results.flatMap((r) => r.events) };
}

/** Overlay the pair segments: at every instant the worst state counts. */
function timeline(results, triangleCount) {
  const steps = [];
  for (const r of results) for (const s of r.segments) {
    const c = PRIORITY.indexOf(s.state);
    steps.push([s.a, c, 1], [s.b, c, -1]);
  }
  steps.sort((p, q) => p[0] - q[0]);
  const active = [0, 0, 0, 0];
  const out = [];
  const add = (a, b) => {
    if (!(b > a)) return;
    const c = active.findIndex((n) => n > 0), state = c < 0 ? 'clear' : PRIORITY[c];
    const last = out[out.length - 1];
    if (last && last.state === state) last.b = b;
    else out.push({ a, b, state, codes: new Map(), pairs: new Set(), sources: [] });
  };
  let u = 0;
  for (let k = 0; k < steps.length;) {
    const t = steps[k][0];
    add(u, t);
    for (; k < steps.length && steps[k][0] === t; k++) active[steps[k][1]] += steps[k][2];
    u = Math.max(u, t);
  }
  add(u, 1);
  const rank = (s) => (s.code === 'contact' ? 0 : 1);
  for (const r of results) for (const s of r.segments) {
    let lo = 0, hi = out.length;
    while (lo < hi) { const m = (lo + hi) >> 1; if (out[m].b <= s.a) lo = m + 1; else hi = m; }
    for (let k = lo; k < out.length && out[k].a < s.b; k++) {
      const g = out[k];
      if (g.state !== s.state) continue;
      const id = r.i * triangleCount + r.j;
      if (!g.pairs.has(id)) { g.pairs.add(id); g.codes.set(s.code, (g.codes.get(s.code) ?? 0) + 1); }
      // Keep the most telling witnesses: real area first, then the earliest.
      const w = { r, seg: s };
      const before = (x, y) => rank(x.seg) - rank(y.seg) || (x.seg.first ?? 2) - (y.seg.first ?? 2) || x.r.i - y.r.i || x.r.j - y.r.j;
      if (g.sources.length < MAX_WITNESSES || before(w, g.sources[g.sources.length - 1]) < 0) {
        g.sources.push(w);
        g.sources.sort(before);
        if (g.sources.length > MAX_WITNESSES) g.sources.pop();
      }
    }
  }
  return out;
}

// --- output ----------------------------------------------------------------------

function appendSegment(segments, s) {
  const last = segments[segments.length - 1];
  if (!last || last.state !== s.state) { segments.push(s); return; }
  last.t1 = s.t1;
  for (const [code, n] of s.codes) last.codes.set(code, Math.max(last.codes.get(code) ?? 0, n));
  for (const id of s.pairs) last.pairs.add(id);
  if (last.witnesses.length < MAX_WITNESSES) last.witnesses.push(...s.witnesses);
}

// Real area contact is the telling code even when most pairs only share an edge or point.
const topCode = (codes) => (codes.has('contact') ? 'contact' : null) ?? [...codes].sort((p, q) => q[1] - p[1] || (p[0] < q[0] ? -1 : 1))[0]?.[0] ?? null;

function limitEvents(events, max) {
  const byTime = (p, q) => p.bracket[0] - q.bracket[0] || p.bracket[1] - q.bracket[1] || p.triangles[0] - q.triangles[0] || p.triangles[1] - q.triangles[1];
  if (events.length > max) {
    // Faults first. Within one state take turns between distinct moments, so that
    // a large simultaneous onset cannot push every later release off the list.
    const groups = new Map();
    for (const e of events.sort(byTime)) {
      const key = `${e.state}|${e.type}|${e.bracket[0]}|${e.bracket[1]}`;
      let g = groups.get(key);
      if (!g) groups.set(key, (g = { rank: PRIORITY.indexOf(e.state), list: [] }));
      g.list.push({ e, turn: g.list.length, rank: g.rank });
    }
    events = [...groups.values()].flatMap((g) => g.list).sort((p, q) => p.rank - q.rank || p.turn - q.turn).slice(0, max).map((x) => x.e);
  }
  return events.sort(byTime);
}

const MESSAGES = {
  crossing: 'Certified crossing within the motion.',
  'invalid-coincidence': 'Certified coincidence that the policy does not allow.',
  unresolved: 'Could not be certified either way.',
  'allowed-contact': 'Contact between allowed regions, certified free of crossing for the whole segment.',
  clear: 'Certified separation for the whole segment.',
};

function reasonsOf(segments) {
  const out = [];
  for (const state of [...PRIORITY, 'clear']) {
    const totals = new Map();
    let pairs = 0;
    for (const s of segments) if (s.state === state) { for (const [code, n] of s.codes) totals.set(code, (totals.get(code) ?? 0) + n); if (state === 'clear') pairs++; }
    if (state === 'clear' && pairs) out.push({ code: 'clear', message: MESSAGES.clear, count: pairs });
    for (const [code, count] of [...totals].sort((p, q) => q[1] - p[1])) out.push({ code, message: MESSAGES[state], count });
  }
  return out;
}
