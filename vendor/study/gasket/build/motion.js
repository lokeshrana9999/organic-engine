// Keyframes between two requests, with a motion statement the interval inspector can rely on.
//
// Parameters are interpolated linearly in t. For a front vertex y = blend * max(0, h(t)) with h
// affine in approach, taper, crown; the lateral shift is affine in offset and only z' carries it.
// The bend maps (s, z') to a point affine in z' for fixed s. So between the instants where some
// h(t) crosses zero every vertex moves on a straight line at constant rate, flat or curved.
// Skew enters through tan(), the only curved term; it is bounded instead.
import { D } from './profile.js';
import { CONNECTIVITY_KEYS, resolveRequest } from './limits.js';
import { getTopology } from './topology.js';
import { nominalGap } from './pose.js';
import { buildPose } from './index.js';

const MERGE = 1e-12;   // breakpoints closer than this in t share one keyframe
const SNAP = 1e-13;    // front heights below this (du at scale 1) are zero at a breakpoint keyframe
const ROUNDOFF = 1e-12; // stated departure from exact piecewise linearity, du at scale 1; covers SNAP, MERGE and rounding

/**
 * Returns { ok, status, code, message, motion, keyframes: [{ t, request, snapshot, achieved }], roundoff, intervals, breakpoints }.
 * `keyframes` can be passed to inspectTrajectory. `intervals[i].deviation` bounds interval i alone.
 * Options: maxBreakpoints (96), frames (16 uniform intervals when bounded).
 */
export function motionKeyframes(request0, request1, fixture = {}, { maxBreakpoints = 96, frames = 16 } = {}) {
  const a = resolveRequest(request0, fixture), b = resolveRequest(request1, fixture);
  const refuse = (status, code, message, t = null) => ({ ok: false, status, code, message, t, motion: null, keyframes: [], intervals: [], breakpoints: 0, roundoff: null });
  const problem = a.problems[0] ?? b.problems[0];
  if (problem) return refuse(problem.status, problem.code, problem.message);
  if (!Number.isInteger(frames) || frames < 1) return refuse('infeasible', 'bad-option', 'frames must be a positive integer');
  const changed = CONNECTIVITY_KEYS.find((k) => a.request[k] !== b.request[k]);
  if (changed) return refuse('infeasible', 'connectivity-change', `${changed} differs: a motion needs identical connectivity`);

  const r0 = a.request, r1 = b.request, scale = a.fixture.scale;
  const at = (t) => {
    if (t === 0) return r0;
    if (t === 1) return r1;
    const r = { ...r0 };
    for (const k of ['approach', 'taper', 'crown', 'offset', 'skewDeg']) if (r0[k] !== r1[k]) r[k] = r0[k] + (r1[k] - r0[k]) * t;
    return r;
  };

  // Every distinct front height as a line h0 -> h1 over t in [0, 1].
  const topo = getTopology(r0), lines = [], crossings = [], seen = new Set();
  const depths = [...new Set(topo.columns.slice(0, topo.F + 1).map((c) => c.depth))];
  for (const st of topo.ring) {
    if (st.crease || seen.has(st.clamped)) continue;
    seen.add(st.clamped);
    const g0 = nominalGap(r0, st.clamped) / 2, g1 = nominalGap(r1, st.clamped) / 2;
    if (g0 === g1) continue;
    for (const depth of depths) {
      const h0 = g0 + depth, h1 = g1 + depth;
      if ((h0 > 0) === (h1 > 0) || h0 === 0 || h1 === 0) continue;
      lines.push([h0, h1]);
      crossings.push(h0 / (h0 - h1));
    }
  }
  const breakpoints = crossings.sort((x, y) => x - y).filter((t, i, all) => t > MERGE && t < 1 - MERGE && (i === 0 || t - all[i - 1] > MERGE));
  const exactTruncation = breakpoints.length <= maxBreakpoints;
  const skewed = r0.skewDeg !== r1.skewDeg;

  const isBreak = new Set(exactTruncation ? breakpoints : []);
  const times = new Set([0, 1, ...isBreak]);
  if (skewed || !exactTruncation) for (let i = 1; i < frames; i++) times.add(i / frames);
  // Drop uniform frames that fall next to a breakpoint.
  const ordered = [...times].sort((x, y) => x - y).filter((t, i, all) => isBreak.has(t) || t === 0 || t === 1
    || (t - (all[i - 1] ?? -1) > MERGE && (all[i + 1] ?? 2) - t > MERGE));

  const keyframes = [];
  for (const t of ordered) {
    const request = at(t), result = buildPose(request, a.fixture, { snap: isBreak.has(t) ? SNAP : 0 });
    if (!result.ok) return refuse(result.status, result.code, `at t = ${t}: ${result.message}`, t);
    keyframes.push({ t, request: { ...request }, snapshot: result.snapshot, achieved: result.achieved });
  }

  const rad = Math.PI / 180;
  const intervals = [];
  for (let i = 1; i < ordered.length; i++) {
    const t0 = ordered[i - 1], t1 = ordered[i];
    let dy = 0, dz = 0;
    if (!exactTruncation) {
      // max(0, h) against its chord: the largest difference is at the crossing, p*q/(p+q) for end heights p and -q.
      for (const [h0, h1] of lines) {
        const p = h0 + (h1 - h0) * t0, q = h0 + (h1 - h0) * t1;
        if (p * q < 0) dy = Math.max(dy, (Math.abs(p) * Math.abs(q)) / (Math.abs(p) + Math.abs(q)));
      }
    }
    if (skewed) {
      // Chord error <= dt^2/8 * max|f''| for f = (D/2) tan(theta), f'' = D tan sec^2 * theta'^2, largest at the steeper end.
      const e0 = (r0.skewDeg + (r1.skewDeg - r0.skewDeg) * t0) * rad, e1 = (r0.skewDeg + (r1.skewDeg - r0.skewDeg) * t1) * rad;
      const top = Math.max(Math.abs(e0), Math.abs(e1));
      dz = ((e1 - e0) ** 2 / 8) * D * Math.tan(top) / Math.cos(top) ** 2;
    }
    const bounded = !exactTruncation || skewed;
    intervals.push({ t0, t1, deviation: bounded ? (Math.hypot(dy, dz) * (1 + 1e-9) + ROUNDOFF) * scale : 0 });
  }
  const bounded = skewed || !exactTruncation;
  const motion = bounded ? { type: 'bounded', deviation: Math.max(...intervals.map((x) => x.deviation)) } : { type: 'linear' };
  return { ok: true, status: 'ok', code: 'ok', message: bounded ? 'bounded deviation per interval' : 'piecewise linear between breakpoints',
    motion, keyframes, intervals, breakpoints: breakpoints.length, roundoff: ROUNDOFF * scale };
}
