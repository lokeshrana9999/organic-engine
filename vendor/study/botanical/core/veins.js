import { ease } from './curve.js';
import { signedUnit } from './hash.js';
import { ROOT, smoothCurve } from './curves.js';

const RAD = Math.PI / 180;
const FIRST_U = 0.015, LAST_U = 0.81; // stretch of midrib that carries side veins
const STAGGER = 0.13;                 // left/right offset, as a fraction of the spacing
const STEP = 1.5;                     // marching step, mm
const FREE_END_FADE = 0.3;            // fraction of the path over which a free end fades out
/**
 * Branch joints, in parent widths. A branch starts on the crest of its parent slightly low and wide,
 * so that it leaves no bump on the crest, no dip on the flank and a small fillet at the sides.
 */
const RISE = 1, FLARE = 0.6, FLARE_LENGTH = 1.6;
const joint = (parentWidth) => (parentWidth > 0 ? { rise: RISE * parentWidth, flare: FLARE, flareLength: FLARE_LENGTH * parentWidth } : { rise: 0, flare: 0, flareLength: 0 });

/** Shared path fields, so that generated and explicit paths look the same. */
const finishPath = (p) => ({ parent: null, reachesMargin: false, rise: 0, flare: 0, flareLength: 0, fade: [0, p.reachesMargin ? 0 : FREE_END_FADE], ...p });

/**
 * Marches one side vein through the rest plane of `map`, starting on the midrib at `u0`.
 * The heading starts at `angle` from the midrib and relaxes towards the tip as |v| grows, so veins
 * curve gracefully forwards. Returns addresses in `map`.
 */
function march(map, side, u0, angle, curvature, extent) {
  const s = side === 'L' ? 1 : -1, points = [[u0, 0]];
  const slope = (u, v) => {
    const q = Math.min(1, Math.abs(v) / extent), a = angle * RAD * (1 - curvature * q * q);
    map.eval(u, v, s);
    const J = map.xu * map.yv - map.xv * map.yu, dx = Math.cos(a), dy = s * Math.sin(a);
    return [(map.yv * dx - map.xv * dy) / J, (map.xu * dy - map.yu * dx) / J];
  };
  let u = u0, v = 0;
  for (let i = 0; i < 2000; i++) {
    const [u1, v1] = slope(u, v);
    const mu = Math.min(u + 0.5 * STEP * u1, 0.9999), [u2, v2] = slope(mu, v + 0.5 * STEP * v1); // midpoint rule
    const nu = u + STEP * u2, nv = v + STEP * v2;
    if (Math.abs(nv) >= extent || nu >= 0.995) {
      const f = Math.max(0, Math.min(Math.abs(nv) >= extent ? (extent - Math.abs(v)) / (Math.abs(nv) - Math.abs(v)) : 1, (0.995 - u) / (nu - u)));
      const end = [u + f * (nu - u), v + f * (nv - v)];
      if (f < 0.35 && points.length > 2) points.pop(); // avoid a stub segment
      points.push(end);
      break;
    }
    points.push([nu, nv]);
    u = nu; v = nv;
  }
  return points;
}

/**
 * Branch network of a vein layer as address paths with stable IDs.
 * lock "count": marched in the reference form, then carried as addresses.
 * lock "spacing": marched in the current form at the reference spacing in mm; more or fewer
 * branches fit when the leaf is resized, and each index keeps its ID. After a transfer the landmarks
 * place the stretch of midrib that carries branches and their reach. Branches without room are listed
 * in `clipped`.
 */
export function generateNetwork(layer, reference, currentMap) {
  const p = layer.params;
  if (p.network) return explicitNetwork(layer);
  const inCurrent = layer.lock === 'spacing', map = inCurrent ? currentMap : reference.map;
  const toLeaf = (points, side) => (inCurrent || !reference.warp ? points : points.map(([u, v]) => reference.warp.inverse(u, v, side === 'R' ? -1 : 1)));
  const spacing = ((LAST_U - FIRST_U) * reference.map.length) / Math.max(1, p.count);
  const moved = inCurrent && reference.warp, [first, last] = moved ? [FIRST_U, LAST_U].map((u) => reference.warp.inverse(u, 0, 1)[0]) : [FIRST_U, LAST_U];
  const room = moved ? ((last - first) * map.length) / spacing : (p.count * map.length) / reference.map.length;
  const count = inCurrent ? Math.max(p.count > 0 ? 1 : 0, Math.round(room)) : p.count;
  const H = layer.strength, W = p.width, paths = [], clipped = [], midribId = `${layer.id}:midrib`;
  let midrib = null;
  if (p.midrib) {
    const o = p.overrides[midribId] ?? {}, points = [], end = o.extent ?? 0.985;
    if (!o.hidden) {
      for (let i = 0; i <= 48; i++) points.push([(end * i) / 48, 0]);
      const w = (o.width ?? W * p.midribWidth), h = (o.height ?? H * p.midribHeight);
      midrib = finishPath({ id: midribId, side: 'M', points: toLeaf(points, 'M'), width0: w, width1: w * 0.35, height0: h, height1: h * 0.35 });
      paths.push(midrib);
    }
  }
  for (const side of ['L', 'R']) for (let i = 0; i < count; i++) {
    const id = `${layer.id}:${side}${String(i + 1).padStart(2, '0')}`, o = p.overrides[id] ?? {};
    if (o.hidden) continue;
    const jitter = 0.42 * p.spacingVariation * signedUnit(layer.seed, id, 'spacing');
    const at = first * map.length + (i + 0.5 + (side === 'L' ? -STAGGER : STAGGER) + jitter + (o.offset ?? 0)) * spacing;
    const u0 = at / map.length;
    if (!(u0 > 0.002 && u0 < 0.97)) { clipped.push({ motifId: id, reason: 'branch starts outside the midrib', amount: at, units: 'mm from the base' }); continue; }
    const angle = (o.angle ?? p.angle) + layer.direction + 7 * p.spacingVariation * signedUnit(layer.seed, id, 'angle');
    const curvature = o.curvature ?? p.curvature * (1 + 0.6 * p.spacingVariation * signedUnit(layer.seed, id, 'curvature'));
    const reachesMargin = o.reachesMargin ?? false, reach = o.extent ?? layer.extent, extent = reachesMargin ? 1 : moved ? Math.abs(reference.warp.inverse(u0, side === 'L' ? reach : -reach)[1]) : reach;
    const w = o.width ?? W, h = o.height ?? H;
    const points = march(map, side, u0, angle, curvature, extent);
    paths.push(finishPath({
      id, parent: midrib ? midribId : null, side, points: toLeaf(points, side), reachesMargin,
      ...joint(midrib ? midrib.width0 + (midrib.width1 - midrib.width0) * u0 : 0),
      width0: w, width1: w * (1 - p.taper), height0: h, height1: h * (1 - 0.8 * p.taper), requestedAngle: angle,
    }));
  }
  for (const side of ['L', 'R']) for (let i = count; i < p.count; i++) {
    const id = `${layer.id}:${side}${String(i + 1).padStart(2, '0')}`;
    if (!p.overrides[id]?.hidden) clipped.push({ motifId: id, reason: `has no room: with the spacing locked at ${spacing.toFixed(1)} mm only ${count} side veins fit on each half`, amount: (i + 1 - room) * spacing, units: 'mm' });
  }
  return { paths, clipped, spacing: p.count > 0 ? (inCurrent ? spacing : (spacing * currentMap.length) / reference.map.length) : null };
}

/** Explicit paths. Heights and widths follow the layer sliders relative to the recorded values. */
function explicitNetwork(layer) {
  const { network } = layer.params;
  const kh = network.strength ? layer.strength / network.strength : 1, kw = network.width ? layer.params.width / network.width : 1;
  const byId = new Map(network.paths.map((q) => [q.id, q]));
  return {
    clipped: [],
    paths: network.paths.filter((q) => !layer.params.overrides[q.id]?.hidden).map((q) => {
      const o = layer.params.overrides[q.id] ?? {}, a = q.points[0], b = q.points[q.points.length - 1];
      const inside = ([u, v]) => u > 0.001 && u < 0.999 && Math.abs(v) < 0.999;
      // A height override sets the start of the path and scales the rest with it. A path that starts at 0 is
      // scaled by its end instead, and one without any height gets the new height throughout.
      const from = q.height0 || q.height1, flat = o.height !== undefined && !from;
      const h = o.height !== undefined ? o.height / from : kh, w = o.width !== undefined ? o.width / q.width0 : kw;
      return {
        side: 'M', ...q, parent: q.parent ?? null, reachesMargin: q.reachesMargin ?? false,
        points: q.points.map((r) => [...r]),
        ...joint(byId.has(q.parent) ? 0.5 * (byId.get(q.parent).width0 + byId.get(q.parent).width1) : 0),
        ...(q.rise !== undefined ? { rise: q.rise } : {}), ...(q.flare !== undefined ? { flare: q.flare, flareLength: q.flareLength ?? 0 } : {}),
        // Ends lying inside the blade fade out; ends on the blade edge or on a parent do not.
        fade: q.fade ?? [inside(a) && !q.parent ? 0.12 : 0, inside(b) && !q.reachesMargin ? 0.12 : 0],
        width0: q.width0 * w, width1: q.width1 * w, height0: flat ? o.height : q.height0 * h, height1: flat ? o.height : q.height1 * h,
      };
    }),
  };
}

/** Places a path in the current rest plane and prepares its smooth curve. */
export function pathCurve(path, map) {
  const s = path.side === 'R' ? -1 : 1;
  const curve = smoothCurve(path.points.map(([u, v]) => { map.eval(u, v, v === 0 ? s : v); return [map.x, map.y]; }));
  return Object.assign(curve, {
    id: path.id, exempt: path.reachesMargin, fade: path.fade, rise: path.rise, flare: path.flare, flareLength: path.flareLength,
    width0: path.width0, width1: path.width1, height0: path.height0, height1: path.height1,
  });
}

/** Declared height of a path at arc length s, before masks and junctions. */
export function pathHeight(curve, s) {
  const L = curve.length || 1, f0 = curve.fade[0] * L, f1 = curve.fade[1] * L;
  let h = curve.height0 + (curve.height1 - curve.height0) * (s / L);
  if (s < curve.rise) h *= ROOT + (1 - ROOT) * ease(s / curve.rise);
  if (s < f0) h *= ease(s / f0);
  if (L - s < f1) h *= ease((L - s) / f1);
  return h;
}

/** Angle in degrees between a side vein and the midrib where it leaves it, in the current form. */
export function achievedAngle(curve) {
  // Mean heading over the first 2 mm (or the first segment).
  let j = 1;
  while (j < curve.n - 1 && curve.s[j] < 2) j++;
  return Math.atan2(Math.abs(curve.y[j] - curve.y[0]), curve.x[j] - curve.x[0]) / RAD;
}
