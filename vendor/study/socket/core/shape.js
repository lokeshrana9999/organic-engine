// The shape functions: rigid panel motion, mount-ring pose, and the profile of one adapter column.
import { DEG, add, cross, dot, len, loopMetrics, mad, mul, rotate, smooth, sub, unit } from './math.js';

export const LIMITS = { maxFilletTurnDeg: 125, minTangentLength: 0.15 };

/** Width, length, bias and tilt of a mount ring in an aperture frame. */
export function measureRing(points, frame) {
  const L = loopMetrics(points, frame.n), m = dot(L.normal, frame.n) >= 0 ? L.normal : mul(L.normal, -1), tilt = Math.atan2(dot(m, frame.u), dot(m, frame.n));
  const lateral = sub(mul(frame.u, Math.cos(tilt)), mul(frame.n, Math.sin(tilt))), r = sub(L.centroid, frame.origin); let lo = Infinity, hi = -Infinity;
  for (const p of points) { const d = dot(p, lateral); if (d < lo) lo = d; if (d > hi) hi = d; }
  return { width: hi - lo, length: dot(r, frame.n), sideBias: dot(r, frame.u), offsetV: dot(r, frame.v), tilt, tiltDeg: tilt * DEG, lateral, centroid: L.centroid, normal: m, signedArea: L.signedArea };
}
/** Weight of an edit at tube station s. */
export const responseWeight = (s, blendLength, p) => (s <= 0 ? 1 : s >= blendLength ? 0 : 1 - smooth((s / blendLength) ** p));

/** Rigid motion of the aperture: translation along -n, rotation about v through the frame origin. */
export function flexMotion(frame, flex) {
  const angle = flex.rockDeg / DEG, shift = mul(frame.n, -flex.amplitude), turn = (d) => rotate(d, frame.v, angle);
  return { angle, shift, turn, frame: { origin: add(frame.origin, shift), u: turn(frame.u), v: [...frame.v], n: turn(frame.n) } };
}
/** Pose that carries the rest mount ring to the requested one. Applied with weight w it becomes the tube deformation. */
export function mountPose(rest, frame, motion, req) {
  const f = motion.frame, scale = req.width / rest.width, angle = motion.angle + (req.tiltDeg - rest.tiltDeg) / DEG, e = rest.lateral;
  // widening an uneven ring shifts its arc-length centroid a little; take that out so length and bias stay exact
  const drift = scale === 1 ? [0, 0, 0] : loopMetrics(rest.points.map((p) => { const r = sub(p, rest.centroid); return mad(r, e, (scale - 1) * dot(r, e)); })).centroid;
  const target = add(add(add(f.origin, mul(f.u, req.sideBias)), mul(f.v, rest.offsetV)), mul(f.n, req.length)), move = sub(target, rest.centroid);
  return { scale, angle, move, drift, axis: frame.v, e, pivot: rest.centroid, identity: scale === 1 && angle === 0 && len(move) < 1e-12 };
}
export function applyPose(pose, x, w) {
  const r = sub(x, pose.pivot), s = mad(r, pose.e, w * (pose.scale - 1) * dot(r, pose.e)), q = rotate(mad(s, pose.drift, -w), pose.axis, w * pose.angle);
  return add(add(pose.pivot, mul(pose.move, w)), q);
}
/** Linear part only, for tangent directions. */
export const turnByPose = (pose, d) => rotate(mad(d, pose.e, (pose.scale - 1) * dot(d, pose.e)), pose.axis, pose.angle);

/**
 * One column: a circular fillet of radius r that leaves the panel along T0 and bends towards e, then a cubic that
 * arrives at Q along T1. T0 and e span the plane square to the aperture loop, so r is the radius seen in a square cut;
 * any sideways shift between P and Q is taken up by the wall, not by the fillet.
 * Returns { ok } or { ok:false, code, observed... }. No value is adjusted to make a column fit.
 */
export function solveColumn(P, T0, Q, T1, back, r) {
  const d = sub(Q, P), a = dot(d, T0), e = unit(mad(back, T0, -dot(back, T0))), b = dot(d, e), D2 = a * a + (b - r) * (b - r), l2 = D2 - r * r;
  if (!(b > 0)) return { ok: false, code: 'ADAPTER_TOO_SHORT', what: 'depth below the panel', observed: b, expected: '> 0' };
  if (!(l2 > (LIMITS.minTangentLength * r) ** 2)) return { ok: false, code: 'RADIUS_DOES_NOT_FIT', what: 'largest radius this column can hold', observed: r, expected: (a * a + b * b) / (2 * b) };
  const l = Math.sqrt(l2), theta = Math.atan2(b - r, a) + Math.atan2(r, l);
  if (theta <= 0) return { ok: false, code: 'ADAPTER_TOO_SHORT', what: 'fillet turn', observed: theta * DEG, expected: '> 0' };
  if (theta * DEG > LIMITS.maxFilletTurnDeg) return { ok: false, code: 'RADIUS_DOES_NOT_FIT', what: 'fillet turn (deg)', observed: theta * DEG, expected: LIMITS.maxFilletTurnDeg };
  const c = Math.cos(theta), s = Math.sin(theta), E = mad(mad(P, T0, r * s), e, r * (1 - c)), D = add(mul(T0, c), mul(e, s));
  const col = { ok: true, P, T0, e, side: cross(T0, e), r, theta, E, D, Q, T1, l, wallCurvature: 0 };
  for (let i = 0; i <= 8; i++) col.wallCurvature = Math.max(col.wallCurvature, wallCurvature(col, i / 8));
  // the declared fillet must stay the tightest bend, otherwise the requested radius is not the radius of the part
  if (col.wallCurvature > 1 / r) return { ok: false, code: 'ADAPTER_TOO_SHORT', what: 'bend radius next to the tube (mm)', observed: 1 / col.wallCurvature, expected: r };
  return col;
}
const wallDerivatives = (c, x) => { const h = [6 * x * x - 6 * x, 3 * x * x - 4 * x + 1, 3 * x * x - 2 * x], g = [12 * x - 6, 6 * x - 4, 6 * x - 2], v = sub(c.E, c.Q); return [add(add(mul(v, h[0]), mul(c.D, c.l * h[1])), mul(c.T1, c.l * h[2])), add(add(mul(v, g[0]), mul(c.D, c.l * g[1])), mul(c.T1, c.l * g[2]))]; };
/** Curvature seen square to the aperture loop. */
export const wallCurvature = (c, x) => { const [d1, d2] = wallDerivatives(c, x).map((d) => mad(d, c.side, -dot(d, c.side))), s = len(d1); return s > 0 ? len(cross(d1, d2)) / (s * s * s) : Infinity; };
/** zone 0: fillet, x = fraction of the turn. zone 1: wall, x = curve parameter. */
export function columnPoint(c, zone, x) {
  if (zone === 0) { const t = c.theta * x; return mad(mad(c.P, c.T0, c.r * Math.sin(t)), c.e, c.r * (1 - Math.cos(t))); }
  const x2 = x * x, x3 = x2 * x, h00 = 2 * x3 - 3 * x2 + 1, h01 = 1 - h00, h10 = x3 - 2 * x2 + x, h11 = x3 - x2;
  return [0, 1, 2].map((k) => c.E[k] * h00 + c.Q[k] * h01 + c.l * (c.D[k] * h10 + c.T1[k] * h11));
}
export const columnTangent = (c, zone, x) => (zone === 0 ? unit(add(mul(c.T0, Math.cos(c.theta * x)), mul(c.e, Math.sin(c.theta * x)))) : unit(wallDerivatives(c, x)[0]));
