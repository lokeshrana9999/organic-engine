import { ease, easeSlope } from './curve.js';

// Layer masks in address space. Feathering goes inwards, so the weight is exactly 0 on and
// outside the mask edge. Edges that coincide with the blade edge (0 or 1) are not feathered.

/** Fast weight function `f(u, v)` returning the weight and leaving gradients in f.du, f.dv. */
export function makeMask(layer) {
  const { sides, uRange, vRange, feather } = layer.mask;
  const left = sides.includes('L'), right = sides.includes('R');
  // Veins use `extent` as branch reach; every other layer uses it as a mask edge.
  const vMax = layer.type === 'veins' ? vRange[1] : Math.min(vRange[1], layer.extent);
  const [u0, u1] = uRange, v0 = vRange[0], edges = [];
  if (left !== right) edges.push({ axis: 'v', sign: left ? 1 : -1, at: 0 });
  if (u0 > 0) edges.push({ axis: 'u', sign: 1, at: u0 });
  if (u1 < 1) edges.push({ axis: 'u', sign: -1, at: -u1 });
  if (v0 > 0) edges.push({ axis: 'a', sign: 1, at: v0 });
  if (vMax < 1) edges.push({ axis: 'a', sign: -1, at: -vMax });
  const none = !left && !right;
  const mask = (u, v) => {
    mask.du = 0; mask.dv = 0;
    if (none || u < 0) return 0;
    let m = 1;
    for (let i = 0; i < edges.length; i++) {
      const e = edges[i], q = e.axis === 'u' ? u : e.axis === 'v' ? v : Math.abs(v);
      const d = e.sign * q - e.at;
      if (d <= 0) { mask.du = 0; mask.dv = 0; return 0; }
      if (d >= feather) continue;
      const w = ease(d / feather), slope = (e.sign * easeSlope(d / feather)) / feather;
      mask.du *= w; mask.dv *= w;
      if (e.axis === 'u') mask.du += m * slope;
      else mask.dv += m * slope * (e.axis === 'a' && v < 0 ? -1 : 1);
      m *= w;
    }
    return m;
  };
  mask.du = 0; mask.dv = 0;
  mask.trivial = !none && edges.length === 0;
  return mask;
}

/**
 * Distance to the margin, as a fraction r of the widest half width, with its slope in 1/mm:
 *   r = (1 - v^2) / 2 * (c + (own - c) v^2),   own = w_s(u) / W_s,   c = 4 u (1 - u).
 * Near the margin this is (1 - |v|) own, the distance along the row. On the midrib it depends on u
 * alone, so it is smooth there however different the halves are, and editing one half never touches the
 * fade of the other. It is 0 at the pointed tip, which belongs to the margin.
 */
export function marginDistance(points, map) {
  const { n, addresses, ux, uy, vx, vy, w, wu } = points;
  const r = new Float64Array(n), rx = new Float64Array(n), ry = new Float64Array(n);
  for (let i = 0; i < n; i++) {
    const u = addresses[2 * i], v = addresses[2 * i + 1];
    if (u < 0) continue;
    const W = map.half(v).halfWidth, own = w[i] / W, ownU = wu[i] / W;
    const c = map.pointedTip ? 4 * u * (1 - u) : 1, cu = map.pointedTip ? 4 - 8 * u : 0;
    const q = v * v, k = (1 - q) / 2, s = c + (own - c) * q;
    const ru = k * (cu + (ownU - cu) * q), rv = 2 * v * (k * (own - c) - s / 2);
    r[i] = k * s;
    rx[i] = ru * ux[i] + rv * vx[i]; ry[i] = ru * uy[i] + rv * vy[i];
  }
  return { r, rx, ry };
}

/**
 * Stem protection: exactly 0 on the stem and its joint, rising smoothly to 1 over BASE_FADE mm of
 * blade around the joint. Measured by distance, so heart lobes beside the stem are unaffected.
 */
export const BASE_FADE = 5;
export function baseProtection(points, stemHalf) {
  const { n, addresses, x, y } = points;
  const b = new Float64Array(n), bx = new Float64Array(n), by = new Float64Array(n), r0 = 1.2 * stemHalf;
  for (let i = 0; i < n; i++) {
    if (stemHalf === 0) { b[i] = 1; continue; }
    if (addresses[2 * i] <= 0) continue;
    const r = Math.sqrt(x[i] * x[i] + y[i] * y[i]), t = (r - r0) / BASE_FADE;
    if (t >= 1) { b[i] = 1; continue; }
    if (t <= 0) continue;
    const s = easeSlope(t) / (BASE_FADE * r);
    b[i] = ease(t); bx[i] = s * x[i]; by[i] = s * y[i];
  }
  return { b, bx, by };
}
