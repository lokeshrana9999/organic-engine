/** Opening and closing as a sampled sweep. Every sample is solved from the authored pose, never from the last one. */
import { solve } from './solve.js';

/**
 * Sample the motion from `from` to `to`, bisect the first failure and report where the motion stops.
 * `maxStep` (mm) inserts samples until no vertex moves further than that between two neighbours.
 * This is a sampled observation; it does not prove what happens between samples.
 */
export function scanMotion(prepared, options = {}) {
  const from = options.from ?? 1; const to = options.to ?? 0;
  const count = Math.max(2, options.samples ?? 21);
  const gaps = options.gaps ?? false;
  const change = options.change ?? {};
  const samples = [];
  const cache = new Map();
  const at = (o) => {
    if (cache.has(o)) return cache.get(o);
    const r = solve(prepared, { ...change, opening: o }, { gaps });
    const s = { opening: o, status: r.status, minGap: r.minGap ? r.minGap.distance : null, minGapPair: r.minGap ? [r.minGap.a, r.minGap.b] : null, maxNeighbourPush: r.achieved ? r.achieved.maxNeighbourPush : null, message: r.messages.find((m) => m.level === 'error') || null };
    const e = { s, positions: r.mesh ? r.mesh.positions : null };
    cache.set(o, e);
    return e;
  };
  const travel = (a, b) => {
    if (!a.positions || !b.positions) return 0;
    let m = 0;
    for (let i = 0; i < a.positions.length; i += 3) { const d = (a.positions[i] - b.positions[i]) ** 2 + (a.positions[i + 1] - b.positions[i + 1]) ** 2 + (a.positions[i + 2] - b.positions[i + 2]) ** 2; if (d > m) m = d; }
    return Math.sqrt(m);
  };
  let largestStep = 0; let prev = null; let evaluations = 0; let unresolved = 0;
  const push = (e) => { samples.push(e.s); evaluations++; };
  const between = (a, b, depth) => {
    const d = travel(a, b);
    if (options.maxStep && d > options.maxStep) {
      if (depth < 6) { const m = at(0.5 * (a.s.opening + b.s.opening)); between(a, m, depth + 1); push(m); between(m, b, depth + 1); return; }
      unresolved++;
    }
    if (d > largestStep) largestStep = d;
  };
  for (let i = 0; i < count; i++) {
    const o = i === count - 1 ? to : from + ((to - from) * i) / (count - 1);
    const e = at(o);
    if (prev) between(prev, e, 0);
    push(e);
    if (prev) prev.positions = null;
    prev = e;
    if (options.onProgress) options.onProgress((i + 1) / count, e.s);
  }
  const bad = samples.findIndex((s) => s.status !== 'ok');
  let firstFailure = null; let achieved = to;
  if (bad >= 0) {
    let hi = samples[bad];
    if (bad === 0) achieved = null;
    else {
      let lo = samples[bad - 1].opening;
      for (let k = 0; k < (options.bisections ?? 12) && Math.abs(hi.opening - lo) > 1e-4; k++) {
        const m = at(0.5 * (lo + hi.opening)).s;
        if (m.status === 'ok') lo = m.opening; else hi = m;
      }
      achieved = lo;
    }
    firstFailure = { opening: hi.opening, status: hi.status, message: hi.message, blockers: hi.message ? hi.message.ids : [] };
  }
  const endpointClear = samples[0].status === 'ok' && samples[samples.length - 1].status === 'ok';
  return { from, to, kind: 'sampled observation', samples, evaluations, firstFailure, achieved, reached: bad < 0, endpointClear, pathBlocked: bad >= 0,
    blockedBetweenClearEndpoints: bad >= 0 && endpointClear, largestStepMm: largestStep, unresolvedSteps: unresolved };
}
