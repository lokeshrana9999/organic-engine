import { ease, easeSlope } from './curve.js';
import { baseProtection, makeMask, marginDistance } from './mask.js';
import { evaluateCurves, makeGrid, makeScratch, smoothCurve } from './curves.js';
import { generateNetwork, pathCurve } from './veins.js';
import { gradientNoise } from './noise.js';
import { hashString } from './hash.js';

// Every layer evaluates to a weight m (mask) and a height h, both with slopes in the current rest
// plane. Layers then combine in stack order. Nothing here knows about the mesh: the same code
// serves mesh vertices, landmarks and the shading bake.

const RAD = Math.PI / 180;

/** Layers that take part: a muted layer never does; when any layer is soloed, only soloed ones do. */
export function activeLayers(layers) {
  const solo = layers.some((l) => l.solo);
  return layers.filter((l) => l.visible && (l.solo || !solo));
}

/** Evaluation points plus lazily built helpers shared by the layers. */
export function makePoints(rest, map, knownReference = null) {
  let grid, scratch, base, margin, ref = knownReference;
  return Object.assign(rest, {
    grid: () => (grid ??= makeGrid(rest)),
    scratch: () => (scratch ??= makeScratch(rest.n)),
    margin: () => (margin ??= marginDistance(rest, map)),
    reference: (r) => (ref ??= evaluateReference(r, rest.addresses)),
    base: () => (base ??= baseProtection(rest, map.stemHalf)),
  });
}

/** Curves (with paths) that a vein or stroke layer draws in the current form. */
export function layerCurves(layer, reference, map) {
  if (layer.type === 'veins') {
    const network = generateNetwork(layer, reference, map);
    return { network, curves: network.paths.map((p) => pathCurve(p, map)) };
  }
  if (layer.type !== 'strokes') return { curves: [] };
  const turn = layer.direction * RAD, c = Math.cos(turn), s = Math.sin(turn);
  const curves = layer.params.strokes.map((stroke) => {
    let pts = stroke.points.map(([u, v]) => { map.eval(u, v); return [map.x, map.y]; });
    if (turn !== 0) { // direction turns each stroke about its own centre
      const cx = pts.reduce((q, p) => q + p[0], 0) / pts.length, cy = pts.reduce((q, p) => q + p[1], 0) / pts.length;
      pts = pts.map(([x, y]) => [cx + c * (x - cx) - s * (y - cy), cy + s * (x - cx) + c * (y - cy)]);
    }
    const height = stroke.height * layer.strength;
    return Object.assign(smoothCurve(pts), {
      id: `${layer.id}:${stroke.id}`, exempt: false, fade: [0, 0],
      width0: 2 * stroke.radius, width1: 2 * stroke.radius, height0: height, height1: height,
    });
  });
  return { curves };
}

/**
 * Reference rest coordinates (X, Y) of every address, with their address slopes. They do not depend on
 * the current form, so a form edit on frozen connectivity can reuse them.
 */
export function evaluateReference({ map, warp }, addresses) {
  const n = addresses.length / 2, a = () => new Float64Array(n), X = a(), Y = a(), Xu = a(), Xv = a(), Yu = a(), Yv = a();
  for (let i = 0; i < n; i++) {
    let u = addresses[2 * i], v = addresses[2 * i + 1], uu = 1, uv = 0, vv = 1;
    if (warp) { warp.eval(u, v); u = warp.u; v = warp.v; uu = warp.uu; uv = warp.uv; vv = warp.vv; }
    map.eval(u, v);
    X[i] = map.x; Y[i] = map.y;
    Xu[i] = map.xu * uu; Xv[i] = map.xu * uv + map.xv * vv; Yu[i] = map.yu * uu; Yv[i] = map.yu * uv + map.yv * vv;
  }
  return { X, Y, Xu, Xv, Yu, Yv };
}

/** Pattern wavelength in mm for noise layers, 0 for the others. */
export const layerWavelength = (layer) => (layer.type === 'undulation' || layer.type === 'grain' ? layer.params.wavelength : 0);

/** Weight of a layer: mask, margin fade and stem protection, with slopes. Exactly 0 where protected. */
export function layerWeight(layer, map, points) {
  const { n, addresses, ux, uy, vx, vy } = points, { b, bx, by } = points.base();
  const m = new Float64Array(n), mx = new Float64Array(n), my = new Float64Array(n);
  const mask = makeMask(layer);
  // `marginFade` is a distance from the margin, as a fraction of the widest half width.
  const band = layer.mask.marginFade, edge = band > 0 ? points.margin() : null;
  const perCurveFade = layer.type === 'veins'; // paths that reach the margin are exempt from its fade
  for (let i = 0; i < n; i++) {
    if (b[i] === 0) continue;
    const u = addresses[2 * i], v = addresses[2 * i + 1];
    let w = 1, wx = 0, wy = 0;
    if (!mask.trivial) {
      w = mask(u, v);
      if (w === 0) continue;
      wx = mask.du * ux[i] + mask.dv * vx[i]; wy = mask.du * uy[i] + mask.dv * vy[i];
    }
    if (edge && !perCurveFade) {
      const t = edge.r[i] / band;
      if (t < 1) {
        const f = ease(t), k = (w * easeSlope(t)) / band;
        wx = wx * f + k * edge.rx[i]; wy = wy * f + k * edge.ry[i]; w *= f;
        if (w === 0) continue;
      }
    }
    m[i] = w * b[i];
    mx[i] = wx * b[i] + w * bx[i];
    my[i] = wy * b[i] + w * by[i];
  }
  return { m, mx, my, edge, band };
}

/** Evaluates one layer. Pure function of the layer, the forms and the points. */
export function evaluateLayer(layer, reference, map, points, drawn = layerCurves(layer, reference, map)) {
  const { n } = points, { m, mx, my, edge, band } = layerWeight(layer, map, points);
  const out = { m, mx, my, network: drawn.network, curves: drawn.curves, wavelength: layerWavelength(layer) };
  if (drawn.curves.length) {
    const weight = edge && layer.type === 'veins' ? (p, curve) => {
      const t = edge.r[p] / band;
      if (curve.exempt || t >= 1) return 1;
      const k = easeSlope(t) / band;
      weight.dx = k * edge.rx[p]; weight.dy = k * edge.ry[p];
      return ease(t);
    } : null;
    return Object.assign(out, evaluateCurves(drawn.curves, points, points.grid(), points.scratch(), m, weight));
  }
  const h = new Float64Array(n), hx = new Float64Array(n), hy = new Float64Array(n);
  if (out.wavelength > 0) evaluateNoise(layer, reference, points, m, h, hx, hy);
  return Object.assign(out, { h, hx, hy });
}

/**
 * Undulation and grain. lock "count": the pattern lives in the reference rest plane and rides with
 * the addresses. lock "spacing": it lives in the current rest plane, in current mm.
 * One noise wave is two lattice cells; `anisotropy` stretches it along `direction`.
 */
function evaluateNoise(layer, reference, points, m, h, hx, hy) {
  const { n, x, y, ux, uy, vx, vy } = points;
  const own = layer.lock === 'spacing', cell = layer.params.wavelength / 2, stretch = layer.params.anisotropy ?? 1;
  const c = Math.cos(layer.direction * RAD), s = Math.sin(layer.direction * RAD), seed = hashString(layer.type, layer.seed);
  const ax = c / (cell * stretch), ay = s / (cell * stretch), bx = -s / cell, by = c / cell, out = [0, 0, 0];
  const ref = own ? null : points.reference(reference);
  for (let i = 0; i < n; i++) {
    if (m[i] === 0) continue;
    let X = x[i], Y = y[i], xx = 1, xy = 0, yx = 0, yy = 1;
    if (ref) { // chain rule: current mm -> address -> reference mm
      X = ref.X[i]; Y = ref.Y[i];
      xx = ref.Xu[i] * ux[i] + ref.Xv[i] * vx[i]; xy = ref.Xu[i] * uy[i] + ref.Xv[i] * vy[i];
      yx = ref.Yu[i] * ux[i] + ref.Yv[i] * vx[i]; yy = ref.Yu[i] * uy[i] + ref.Yv[i] * vy[i];
    }
    gradientNoise(ax * X + ay * Y, bx * X + by * Y, seed, out);
    const gX = (out[1] * ax + out[2] * bx) * layer.strength, gY = (out[1] * ay + out[2] * by) * layer.strength;
    h[i] = out[0] * layer.strength;
    hx[i] = gX * xx + gY * yx; hy[i] = gX * xy + gY * yy;
  }
}

/**
 * Combines evaluated layers in stack order: t <- t + m (B(t, h) - t) with
 * B = t + h (add), max(t, h) (max) or h (replace). Where m = 0 the running total is untouched, so
 * masks are exact, and the per-layer contributions always sum to the total.
 */
export function stackLayers(n, layers, evaluated) {
  const height = new Float64Array(n), gx = new Float64Array(n), gy = new Float64Array(n), contributions = {};
  layers.forEach((layer, k) => {
    const e = evaluated[k], { m, mx, my, h, hx, hy } = e, c = new Float64Array(n);
    contributions[layer.id] = c;
    for (let i = 0; i < n; i++) {
      if (m[i] === 0) continue;
      let d, dx, dy; // B - t and its slope
      if (layer.blend === 'add') { d = h[i]; dx = hx[i]; dy = hy[i]; if (d === 0) continue; }
      else if (layer.blend === 'max') {
        if (h[i] <= height[i]) continue;
        d = h[i] - height[i]; dx = hx[i] - gx[i]; dy = hy[i] - gy[i];
      } else { d = h[i] - height[i]; dx = hx[i] - gx[i]; dy = hy[i] - gy[i]; }
      c[i] = m[i] * d;
      gx[i] += mx[i] * d + m[i] * dx; gy[i] += my[i] * d + m[i] * dy;
      height[i] += c[i];
    }
  });
  return { height, gx, gy, contributions };
}
