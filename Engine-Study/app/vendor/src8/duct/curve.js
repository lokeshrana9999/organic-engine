// Centreline: a C2 cubic spline through inlet, two handles and outlet, clamped to the
// flange tangents, with a tabulated arc length and an optional length solve.
import { add, sub, mul, mad, dot, cross, len, dist, unit, GAUSS5 } from './math.js';
import { DuctIssue, STATUS } from './errors.js';

/**
 * r(t) on three spans. Span widths are the point spacings (chord-length parameter), so |r'| is
 * near 1. A tangent length L is the Bezier control arm at that flange: r'(end) = 3 L T / width.
 */
export function makeSpline(p0, h1, h2, p3, t0, t1, tangentLengths) {
  const p = [p0, h1, h2, p3];
  const h = [dist(p0, h1), dist(h1, h2), dist(h2, p3)];
  const scale = Math.max(dist(p0, p3), h[0] + h[1] + h[2]);
  for (let k = 0; k < 3; k++) {
    if (!(h[k] > 1e-6 * scale)) {
      throw new DuctIssue(STATUS.INFEASIBLE, 'HANDLE_COINCIDENT',
        `Route points ${k} and ${k + 1} coincide, so the spline between them is undefined.`,
        { stage: 'route', locks: ['handles'], requested: h[k], unit: 'du', witness: { points: [k, k + 1], position: p[k] } });
    }
  }
  const m0 = mul(t0, (3 * tangentLengths[0]) / h[0]);
  const m3 = mul(t1, (3 * tangentLengths[1]) / h[2]);
  // C2 continuity at the two handles gives a 2x2 system for the interior slopes.
  const rhs = (k) => {
    const a = sub(p[k], p[k - 1]), b = sub(p[k + 1], p[k]);
    return add(mul(a, (3 * h[k]) / h[k - 1]), mul(b, (3 * h[k - 1]) / h[k]));
  };
  const a11 = 2 * (h[0] + h[1]), a12 = h[0], a21 = h[2], a22 = 2 * (h[1] + h[2]);
  const r1 = sub(rhs(1), mul(m0, h[1])), r2 = sub(rhs(2), mul(m3, h[1]));
  const det = a11 * a22 - a12 * a21;
  const m1 = mul(sub(mul(r1, a22), mul(r2, a12)), 1 / det);
  const m2 = mul(sub(mul(r2, a11), mul(r1, a21)), 1 / det);
  const m = [m0, m1, m2, m3];
  const spans = [];
  for (let k = 0; k < 3; k++) {
    const d = mul(sub(p[k + 1], p[k]), 1 / h[k]);
    const c2 = mul(sub(sub(mul(d, 3), mul(m[k], 2)), m[k + 1]), 1 / h[k]);
    const c3 = mul(sub(add(m[k], m[k + 1]), mul(d, 2)), 1 / (h[k] * h[k]));
    spans.push({ h: h[k], c0: p[k], c1: m[k], c2, c3 });
  }
  return { spans, points: p, slopes: m };
}

export const evalSpan = (c, t) => [
  c.c0[0] + t * (c.c1[0] + t * (c.c2[0] + t * c.c3[0])),
  c.c0[1] + t * (c.c1[1] + t * (c.c2[1] + t * c.c3[1])),
  c.c0[2] + t * (c.c1[2] + t * (c.c2[2] + t * c.c3[2])),
];
export const evalSpanD1 = (c, t) => [
  c.c1[0] + t * (2 * c.c2[0] + t * 3 * c.c3[0]),
  c.c1[1] + t * (2 * c.c2[1] + t * 3 * c.c3[1]),
  c.c1[2] + t * (2 * c.c2[2] + t * 3 * c.c3[2]),
];
export const evalSpanD2 = (c, t) => [
  2 * c.c2[0] + 6 * t * c.c3[0], 2 * c.c2[1] + 6 * t * c.c3[1], 2 * c.c2[2] + 6 * t * c.c3[2],
];
const speed = (c, t) => {
  const x = c.c1[0] + t * (2 * c.c2[0] + t * 3 * c.c3[0]);
  const y = c.c1[1] + t * (2 * c.c2[1] + t * 3 * c.c3[1]);
  const z = c.c1[2] + t * (2 * c.c2[2] + t * 3 * c.c3[2]);
  return Math.sqrt(x * x + y * y + z * z);
};
function speedIntegral(c, a, b) {
  let sum = 0;
  for (let i = 0; i < 5; i++) sum += GAUSS5.w[i] * speed(c, a + (b - a) * GAUSS5.x[i]);
  return sum * (b - a);
}
export function splineLength(spline, cells = 16) {
  let L = 0;
  for (const c of spline.spans) for (let i = 0; i < cells; i++) L += speedIntegral(c, (c.h * i) / cells, (c.h * (i + 1)) / cells);
  return L;
}

const CELLS = 64;
/** Arc-length table with Newton inversion. at(s) takes the normalized station 0..1. */
export function makeArc(spline) {
  const cum = new Float64Array(3 * CELLS + 1);
  let minSpeed = Infinity, minAt = null;
  spline.spans.forEach((c, k) => {
    for (let i = 0; i < CELLS; i++) {
      const a = (c.h * i) / CELLS, b = (c.h * (i + 1)) / CELLS;
      cum[k * CELLS + i + 1] = cum[k * CELLS + i] + speedIntegral(c, a, b);
      const v = speed(c, a);
      if (v < minSpeed) { minSpeed = v; minAt = { span: k, t: a, position: evalSpan(c, a) }; }
    }
  });
  const length = cum[3 * CELLS];
  if (!(minSpeed > 1e-3)) {
    throw new DuctIssue(STATUS.NUMERICAL, 'CENTRELINE_CUSP',
      'The centreline almost stops and reverses, so its tangent and arc-length parameter are not reliable there.',
      { stage: 'route', locks: ['handles', 'tangent lengths'], achieved: minSpeed, witness: minAt });
  }
  function locate(s) {
    const target = Math.min(Math.max(s, 0), 1) * length;
    let lo = 0, hi = 3 * CELLS;
    while (hi - lo > 1) {
      const mid = (lo + hi) >> 1;
      if (cum[mid] <= target) lo = mid; else hi = mid;
    }
    const k = Math.floor(lo / CELLS), c = spline.spans[k], a = (c.h * (lo % CELLS)) / CELLS, w = c.h / CELLS;
    const want = target - cum[lo], cell = cum[lo + 1] - cum[lo];
    let t = a + (w * want) / cell;
    for (let it = 0; it < 6; it++) {
      const err = speedIntegral(c, a, t) - want;
      const step = err / speed(c, t);
      t -= step;
      if (Math.abs(step) < 1e-14 * c.h) break;
    }
    return { c, t: Math.min(Math.max(t, a), a + w) };
  }
  function at(s) {
    const { c, t } = locate(s);
    const d1 = evalSpanD1(c, t), d2 = evalSpanD2(c, t), v = len(d1), T = mul(d1, 1 / v);
    // Curvature vector dT/d(arc) in design units.
    const curvature = mul(mad(d2, T, -dot(d2, T)), 1 / (v * v));
    return { position: evalSpan(c, t), tangent: T, curvature, speed: v };
  }
  return { length, at, minSpeed, minAt };
}

/**
 * Length lock. Flanges, flange tangents and tangent lengths stay fixed; both handles move by one
 * common amount along `direction`. Uses the branch that contains the requested handles, so the
 * smallest edit on the user's side of the minimum is returned.
 */
export function solveLength(ends, handles, tangentLengths, target, direction) {
  const dir = unit(direction);
  const curve = (x) => makeSpline(ends.p0, mad(handles[0], dir, x), mad(handles[1], dir, x), ends.p1, ends.t0, ends.t1, tangentLengths);
  const L = (x) => splineLength(curve(x));
  const chord = dist(ends.p0, ends.p1), tol = 1e-10 * target;
  const L0 = L(0);
  const done = (x, iterations, minimum) => ({ shift: x, spline: curve(x), iterations, minimum });
  if (Math.abs(L0 - target) <= tol) return done(0, 0, null);

  // Bracket and locate the shortest member of this one-parameter family near the request.
  const step = 0.05 * chord;
  const downhill = L(1e-4 * chord) < L(-1e-4 * chord) ? 1 : -1;
  let a = 0, b = downhill * step, fb = L(b), fa = L0, prev = 0, n = 3;
  while (fb < fa && n < 80) { prev = a; a = b; fa = fb; b += downhill * step; fb = L(b); n++; }
  let lo = Math.min(prev, b), hi = Math.max(prev, b);
  if (prev === a) { lo = Math.min(-downhill * step, b); hi = Math.max(-downhill * step, b); }
  const G = (Math.sqrt(5) - 1) / 2;
  let c = hi - G * (hi - lo), d = lo + G * (hi - lo), fc = L(c), fd = L(d);
  while (hi - lo > 1e-9 * chord && n < 200) {
    if (fc < fd) { hi = d; d = c; fd = fc; c = hi - G * (hi - lo); fc = L(c); }
    else { lo = c; c = d; fc = fd; d = lo + G * (hi - lo); fd = L(d); }
    n++;
  }
  const xmin = (lo + hi) / 2, Lmin = L(xmin);
  if (target < Lmin - 1e-9 * chord) {
    throw new DuctIssue(STATUS.INFEASIBLE, 'LENGTH_BELOW_FAMILY_MINIMUM',
      `Length ${target.toFixed(4)} du is longer than the chord, but these handles and tangent lengths cannot produce a route shorter than ${Lmin.toFixed(4)} du by sliding along the slack direction.`,
      { stage: 'route', locks: ['length', 'handles', 'tangent lengths'], requested: target, achieved: Lmin, unit: 'du',
        witness: { shift: xmin, chord }, suggest: 'Move the handles toward the chord, shorten the tangent lengths, or release the length lock.' });
  }
  if (target <= Lmin + tol) return done(xmin, n, Lmin);
  // Outward side of the minimum that holds the request. A tie goes along +direction.
  const side = Math.abs(xmin) < 1e-6 * chord ? 1 : -Math.sign(xmin);
  let near = xmin, far = L0 > target ? 0 : xmin + side * Math.max(step, 2 * Math.abs(xmin));
  while (L(far) < target) {
    near = far; far = xmin + 2 * (far - xmin); n++;
    if (Math.abs(far) > 1e3 * chord) {
      throw new DuctIssue(STATUS.NUMERICAL, 'LENGTH_BRACKET_FAILED', 'No bracket was found for the requested length.',
        { stage: 'route', locks: ['length'], requested: target, unit: 'du' });
    }
  }
  let x = 0, f = Infinity;
  for (let it = 0; it < 200; it++) {
    x = (near + far) / 2; f = L(x) - target; n++;
    if (Math.abs(f) <= tol || Math.abs(far - near) < 1e-15 * chord) break;
    if (f < 0) near = x; else far = x;
  }
  if (Math.abs(f) > 1e-8 * target) {
    throw new DuctIssue(STATUS.NUMERICAL, 'LENGTH_NOT_CONVERGED', 'The length solve stopped before reaching its tolerance.',
      { stage: 'route', locks: ['length'], requested: target, achieved: target + f, unit: 'du' });
  }
  return done(x, n, Lmin);
}

/**
 * One double-reflection step (Wang et al. 2008) carrying unit normal n from frame (x0, t0) to (x1, t1).
 * Straight steps skip the vanishing second reflection. A reversed tangent has no unique minimal
 * rotation, so it is reported instead of guessed.
 */
export function transportStep(x0, t0, n, x1, t1) {
  const v1 = sub(x1, x0), c1 = dot(v1, v1);
  if (dot(t0, t1) < -1 + 1e-6) {
    return { normal: null, kind: 'reversed' };
  }
  if (c1 === 0) return { normal: n.slice(), kind: 'stationary' };
  const nL = mad(n, v1, (-2 / c1) * dot(v1, n)), tL = mad(t0, v1, (-2 / c1) * dot(v1, t0));
  const v2 = sub(t1, tL), c2 = dot(v2, v2);
  const raw = c2 < 1e-24 ? nL : mad(nL, v2, (-2 / c2) * dot(v2, nL));
  // Remove roundoff so the frame stays orthonormal over long routes.
  return { normal: unit(mad(raw, t1, -dot(raw, t1))), kind: len(cross(t0, t1)) < 1e-12 ? 'straight' : 'bend' };
}

export const FRAME_NODES = 320;
/** Rotation-minimizing frames on a fixed grid, independent of the display mesh. */
export function transportFrames(arc, n0) {
  const nodes = [];
  const counts = { straight: 0, bend: 0, stationary: 0 };
  let maxTurn = 0;
  for (let i = 0; i <= FRAME_NODES; i++) {
    const p = arc.at(i / FRAME_NODES);
    if (i === 0) {
      p.normal = unit(mad(n0, p.tangent, -dot(n0, p.tangent)));
    } else {
      const q = nodes[i - 1], r = transportStep(q.position, q.tangent, q.normal, p.position, p.tangent);
      const turn = Math.acos(Math.min(1, Math.max(-1, dot(q.tangent, p.tangent))));
      if (r.kind === 'reversed' || turn > Math.PI / 3) {
        throw new DuctIssue(STATUS.NUMERICAL, 'FRAME_TURN_UNRESOLVED',
          `The route turns ${(turn * 180 / Math.PI).toFixed(1)} degrees within 1/${FRAME_NODES} of its length, so the frame transport is not resolved.`,
          { stage: 'frame', locks: ['handles', 'tangent lengths'], achieved: turn * 180 / Math.PI, unit: 'deg', witness: { station: i / FRAME_NODES, position: p.position } });
      }
      maxTurn = Math.max(maxTurn, turn);
      counts[r.kind]++;
      p.normal = r.normal;
    }
    p.binormal = cross(p.tangent, p.normal);
    nodes.push(p);
  }
  // Inflections: curvature direction reverses. Reported for display; the transport never uses it.
  const inflections = [];
  let last = null;
  nodes.forEach((p, i) => {
    if (len(p.curvature) < 1e-7) return;
    if (last && dot(last.k, p.curvature) < 0) inflections.push((last.i + i) / 2 / FRAME_NODES);
    last = { k: p.curvature, i };
  });
  function at(s) {
    const i = Math.min(FRAME_NODES, Math.floor(s * FRAME_NODES + 1e-9)), node = nodes[i];
    if (Math.abs(s * FRAME_NODES - i) < 1e-9) return node;
    const p = arc.at(s);
    p.normal = transportStep(node.position, node.tangent, node.normal, p.position, p.tangent).normal;
    p.binormal = cross(p.tangent, p.normal);
    return p;
  }
  return { nodes, at, counts, maxTurn, inflections };
}
