// Positions for one request on a frozen binding. Pure function of (binding, request): no history, no clamping.
import { reason } from './errors.js';
import { add, len, mad, put, rotate, sub } from './math.js';
import { applyPose, columnPoint, flexMotion, mountPose, responseWeight, solveColumn, turnByPose, wallCurvature } from './shape.js';
import { columnEnds } from './bind.js';

/** Smallest adapter length at which every column fits, all other values unchanged (bisection; null if none was found). */
function shortestLength(B, req) {
  const fits = (length) => { const s = solveAll(B, { ...req, length }); return s.cols.every((c) => c.ok); }; let hi = null; for (let l = Math.max(req.length, 1); l < 6 * B.defaults.length; l *= 1.15) if (fits(l)) { hi = l; break; } if (hi === null) return null;
  let lo = hi / 1.15; for (let i = 0; i < 24; i++) { const mid = (lo + hi) / 2; if (fits(mid)) hi = mid; else lo = mid; } return hi;
}
function solveAll(B, req) {
  const motion = flexMotion(B.frame, req.flex), pose = mountPose(B.ring, B.frame, motion, req), { L } = B, moveA = (p) => add(add(B.frame.origin, rotate(sub(p, B.frame.origin), B.frame.v, motion.angle)), motion.shift);
  const live = { aP: motion.angle === 0 && len(motion.shift) === 0 ? L.aP : L.aP.map(moveA), aT: L.aT.map(motion.turn), aB: L.aB.map(motion.turn), bP: pose.identity ? L.bP : L.bP.map((p) => applyPose(pose, p, 1)), bT: L.bT.map((t) => turnByPose(pose, t)) };
  return { motion, pose, live, cols: B.columns.map((c) => solveColumn(...columnEnds(c, live), req.adapterRadius)) };
}
const nearest = (list, f) => { let k = 0, best = Infinity; list.forEach((x, i) => { const d = Math.min(Math.abs(x - f), 1 - Math.abs(x - f)); if (d < best) { best = d; k = i; } }); return k; };

export function generate(B, req) {
  const S = solveAll(B, req), { motion, pose, live, cols } = S, P = new Float64Array(3 * B.count), bad = cols.findIndex((c) => !c.ok);
  if (bad >= 0) {
    const fails = cols.map((c, i) => [c, i]).filter(([c]) => !c.ok), radiusFirst = fails.find(([c]) => c.code === 'RADIUS_DOES_NOT_FIT') ?? fails[0], [c, i] = radiusFirst, col = B.columns[i];
    const witness = [B.vertexIds[B.rest.ap[nearest(B.L.fa, col.t)]], B.vertexIds[B.np + B.rest.mo[nearest(B.L.fb, col.b)]]], shortest = shortestLength(B, req);
    const hint = c.code === 'ADAPTER_TOO_SHORT' ? (shortest ? `The adapter needs a length of at least ${shortest.toFixed(2)} mm with the other values as they are.` : 'No longer adapter fixes this with the other values as they are.') : `A radius of ${req.adapterRadius} mm does not fit between the aperture and the tube.`;
    return { ok: false, reasons: [reason(c.code, `${hint} Limiting check: ${c.what}, in ${fails.length} of ${cols.length} columns.`, { parameter: c.code === 'ADAPTER_TOO_SHORT' ? 'length' : 'adapterRadius', expected: c.code === 'ADAPTER_TOO_SHORT' && shortest ? shortest : c.expected, observed: c.code === 'ADAPTER_TOO_SHORT' && shortest ? req.length : c.observed, unit: 'mm', witnessIds: witness })] };
  }
  // panel: the aperture moves rigidly, the perimeter not at all, the dimple as one piece
  { const { rest, w, out } = B.panelV, still = motion.angle === 0 && len(motion.shift) === 0, o = B.frame.origin;
    for (let i = 0; i < w.length; i++) { const p = [rest[3 * i], rest[3 * i + 1], rest[3 * i + 2]], k = w[i]; put(P, out[i], still || k === 0 ? p : k === 1 ? add(add(o, rotate(sub(p, o), B.frame.v, motion.angle)), motion.shift) : mad(add(o, rotate(sub(p, o), B.frame.v, k * motion.angle)), motion.shift, k)); } }
  // tube: the pose fades out along the blend; at and beyond it the source coordinates are copied
  { const { rest, s, out } = B.tubeV; for (let i = 0; i < s.length; i++) { const p = [rest[3 * i], rest[3 * i + 1], rest[3 * i + 2]], w = pose.identity ? 0 : responseWeight(s[i], req.blendLength, req.response); put(P, out[i], w === 0 ? p : applyPose(pose, p, w)); } }
  // joint loops come from the same numbers the columns use
  B.rest.ap.forEach((v, i) => put(P, v, live.aP[i])); B.rest.mo.forEach((v, i) => put(P, B.np + v, live.bP[i]));
  for (const v of B.V) put(P, v.out, columnPoint(cols[v.col], v.zone, v.x));
  return { ok: true, positions: P, motion, pose, cols, live };
}
/** Meridional curvature and tangent of the analytic surface at an adapter vertex. */
export const curvatureAt = (col, zone, x) => (zone === 0 ? 1 / col.r : wallCurvature(col, x));
