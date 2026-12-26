// Surface detail at material addresses. Every zone evaluates to a height in millimetres at (u, v) on its
// chart; the mesh never enters, so refinement, pose and rolling cannot move a feature. Curves, vein
// networks, junction blending, noise and hashing come from the botanical core. Randomness is keyed by
// seed, zone and feature id.
import { smoothCurve, evaluateCurves, makeGrid, makeScratch } from '../../vendor/src8/bot/curves.js';
import { RestMap } from '../../vendor/src8/bot/restmap.js';
import { generateNetwork, pathCurve } from '../../vendor/src8/bot/veins.js';
import { gradientNoise } from '../../vendor/src8/bot/noise.js';
import { hashString, signedUnit } from '../../vendor/src8/bot/hash.js';
import { spine } from './body.js';
import { INNER, LEAF, MAT } from './leafspec.js';
import { wellRows, stationSpecs, CAP_START } from './well.js';
import { leafSize, rowStationsOf } from './leaves.js';
import { strokeField, protectMask } from './clayfield.js';
import { smooth, clamp, DEG, lerp } from './vec.js';

const TAU = Math.PI * 2;
/** Regions of the passage wall: arc fraction range, centre and half width around the wall (0 crown, .25 rear, .5 floor). */
export const WELL_ZONES = {
  'well-upper-left': { s: [0.06, 0.5], m: 0.12, w: 0.15 }, 'well-upper-right': { s: [0.14, 0.46], m: 0.385, w: 0.105 },
  'well-bend': { s: [0.44, 0.66], m: 0.3, w: 0.2 }, 'well-veins': { s: [0.56, 0.885], m: 0.24, w: 0.21 }, 'well-end': { s: [0.86, 1], m: 0.25, w: 0.5 },
};

/** Height of a set of raised or recessed curves at arbitrary chart points (mm). */
function curveHeights(curves, x, y) {
  const n = x.length, pts = { n, x, y }; if (!curves.length) return new Float64Array(n);
  return evaluateCurves(curves, pts, makeGrid(pts, 2), makeScratch(n), new Uint8Array(n).fill(1), null).h;
}
const curve = (points, width0, width1, h0, h1, fade = [0, 0.25], id = '') => Object.assign(smoothCurve(points), { id, exempt: false, fade, rise: 0, flare: 0, flareLength: 0, width0, width1, height0: h0, height1: h1 });

/** Seeded branching line: heading drifts gently, side shoots alternate and taper. */
function grow(seed, id, at, heading, length, width, height, depth, out, spread = 34, density = 3, along = heading) {
  // A shoot leaves along its parent and turns away over its first half, so forks read as grown, not joined.
  const n = 9, pts = [at.slice()], bend = depth ? along - heading : 0; let w = 0, p = at.slice(); const drift = (depth ? 16 : 11) * signedUnit(seed, id, 'drift');
  for (let i = 1; i <= n; i++) { w += drift / n + (depth ? 2.4 : 4) * signedUnit(seed, id, `w${i}`); const a = heading + w + bend * (1 - smooth(0, 0.55, (i - 0.6) / n)); p = [p[0] + (length / n) * Math.cos(a * DEG), p[1] + (length / n) * Math.sin(a * DEG)]; pts.push(p.slice()); }
  out.push(Object.assign(curve(pts, width, width * 0.42, height, height * 0.6, [depth === 0 ? 0.1 : 0, 0.3], id), { trail: pts }));
  if (depth >= 2) return; const count = depth === 0 ? density : 2;
  for (let b = 0; b < count; b++) { const t = clamp((b + 0.75 + 0.3 * signedUnit(seed, id, `b${b}`)) / (count + 0.45), 0.12, 0.88), k = Math.min(n - 1, Math.floor(t * n)), side = (b + (hashString(id, seed) & 1)) % 2 ? 1 : -1, q = pts[k], d = Math.atan2(pts[k + 1][1] - q[1], pts[k + 1][0] - q[0]) / DEG; grow(seed, `${id}.${b}`, q, d + side * (spread + 9 * signedUnit(seed, id, `a${b}`)), length * (0.62 - 0.22 * t), width * 0.7, height * 0.85, depth + 1, out, spread, density, d); }
}

// --- skin -------------------------------------------------------------------
const RADIUS = (s) => { const f = spine.at(s); return ((f.a + f.i) / 2 + f.b) / 2; };
function skinCurves(z) {
  const out = [], S = spine.S, H = z.strength, W = z.width, seed = z.seed;
  // Trunks climb from each foot: outer flank, front, and rear, then spread over the shoulders.
  for (const side of ['L', 'R']) { const sg = side === 'L' ? 1 : -1, s0 = side === 'L' ? 14 : S - 14, y = (th, s) => (th * DEG) * RADIUS(s);
    for (const [name, th, len, tilt] of [['front', -78, 134, 7], ['outer', -14, 104, -4], ['inner', -152, 84, -5], ['rear', 78, 128, -7], ['rearin', 146, 84, 5]]) { const list = []; grow(seed, `skin.${side}.${name}`, [0, 0], tilt + 5 * signedUnit(seed, `${side}${name}`, 'tilt'), len, W, H, 0, list, 33, 4);
      // Two or three roots leave each trunk above the ankle and run down over the pad.
      const trunk = list[0].trail, room = len > 90 ? 3 : 2; for (let b = 0; b < room; b++) { const id = `skin.${side}.${name}.r${b}`, at = 24 + 13 * b + 4 * signedUnit(seed, id, 'at'), k = Math.max(1, trunk.findIndex((p) => p[0] >= at)), q = trunk[k], back = 180 + Math.atan2(q[1] - trunk[k - 1][1], q[0] - trunk[k - 1][0]) / DEG, sd = b % 2 ? 1 : -1; grow(seed, id, q, back + sd * (30 + 8 * signedUnit(seed, id, 'a')), (q[0] + 4) * 1.12, W * 0.72, H * 0.9, 1, list, 30, 3, back); }
      for (const c of list) out.push({ c, s0, sg, th, y }); }
  }
  // Shoots that would cross an older one are not grown; neither is anything they would have carried.
  const step = (q) => q.c.id.split('.').length, kept = [], gone = new Set(), world = (q) => q.c.trail.map(([x, y]) => { const s = q.s0 + q.sg * x; return [s, (q.th * DEG + (q.sg * y) / RADIUS(clamp(s, 0, S)))]; }), o = (a, b, c) => (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]);
  for (const q of out.map((q, i) => [q, i]).sort((a, b) => step(a[0]) - step(b[0]) || a[1] - b[1]).map((a) => a[0])) {
    const id = q.c.id, up = id.slice(0, id.lastIndexOf('.')), W = world(q); if (gone.has(up)) { gone.add(id); continue; }
    const hits = kept.some((k) => k.W.some((c, j) => j && W.some((a, i) => { if (!i || (i < 3 && k.id === up)) return false; const t = TAU * Math.round((a[1] - c[1]) / TAU), A = [W[i - 1][0], W[i - 1][1] - t], B = [a[0], a[1] - t], C = k.W[j - 1]; return o(A, B, C) * o(A, B, c) < 0 && o(C, c, A) * o(C, c, B) < 0; })));
    if (hits) gone.add(id); else kept.push({ id, W, q });
  }
  return kept.map((k) => k.q);
}
/** Every pattern other than veins, on an open chart in millimetres. */
function field(z, name, x, y, lx, ly) { const n = x.length; return pattern(z, name, hashString(name, z.seed), x, y, Array.from({ length: n }, (_, i) => i), n, lx, ly); }
function skinHeights(z, s, th) {
  const n = s.length; if (!(z.strength > 0) || z.mode === 'smooth') return new Float64Array(n);
  if (z.mode !== 'veins') { // the chart is cut along the underside, so the pattern dies out before that line
    const x = Float64Array.from(s, (q) => q - spine.S / 2), y = Float64Array.from(th, (a, i) => (a - TAU * Math.round(a / TAU)) * RADIUS(s[i])), h = field(z, 'skin', x, y, spine.S, 260); for (let i = 0; i < n; i++) h[i] *= (1 - smooth(Math.PI - 0.55, Math.PI - 0.08, Math.abs(th[i] - TAU * Math.round(th[i] / TAU)))) * smooth(9, 24, Math.min(s[i], spine.S - s[i])); return h;
  }
  const x = new Float64Array(n), y = new Float64Array(n), h = new Float64Array(n), set = skinCurves(z), groups = new Map();
  for (const q of set) { const k = `${q.s0}|${q.th}|${q.sg}`; if (!groups.has(k)) groups.set(k, { ...q, list: [] }); groups.get(k).list.push(q.c); }
  for (const g of groups.values()) { // each trunk has its own local chart, so the periodic seam never cuts one
    for (let i = 0; i < n; i++) { let d = th[i] - g.th * DEG; d -= TAU * Math.round(d / TAU); x[i] = (s[i] - g.s0) * g.sg; y[i] = d * RADIUS(s[i]) * g.sg; }
    const q = curveHeights(g.list, x, y); for (let i = 0; i < n; i++) if (q[i] > h[i]) h[i] = q[i];
  }
  for (let i = 0; i < n; i++) h[i] *= smooth(9, 20, Math.min(s[i], spine.S - s[i]));
  return h;
}
// --- shelters: chart along the base (mm) and up the lobe (mm)
const LOBE = { width: 250, height: 128 };
function lobeHeights(z, v, u, side) {
  const n = v.length; if (!(z.strength > 0) || z.mode === 'smooth') return new Float64Array(n);
  const x = new Float64Array(n), y = new Float64Array(n), out = [];
  for (let i = 0; i < n; i++) { x[i] = (v[i] - 0.5) * LOBE.width * lerp(1, 0.62, u[i]); y[i] = u[i] * LOBE.height; }
  if (z.mode !== 'veins') { const h = field(z, `lobe.${side}`, x, y, LOBE.width, LOBE.height); for (let i = 0; i < n; i++) h[i] *= smooth(0.02, 0.09, u[i]) * (1 - smooth(0.8, 0.92, u[i])) * smooth(0.05, 0.14, v[i]) * (1 - smooth(0.86, 0.95, v[i])); return h; }
  for (const [k, at] of [-46, 6, 56].entries()) grow(z.seed, `lobe.${side}.${k}`, [at, 5], 90 - at * 0.12 + 7 * signedUnit(z.seed, `${side}${k}`, 'l'), 84 - Math.abs(at) * 0.2, z.width * 0.86, z.strength, 0, out, 32, 4);
  const h = curveHeights(out, x, y); for (let i = 0; i < n; i++) h[i] *= smooth(0.02, 0.09, u[i]) * (1 - smooth(0.82, 0.92, u[i])) * smooth(0.05, 0.14, v[i]) * (1 - smooth(0.86, 0.95, v[i])); return h;
}
// --- passage ----------------------------------------------------------------
/** Height at passage addresses: s in 0..1, m in 0..1 around the wall, perimeter in mm at s. Returns height and zone weight. */
export function wellHeights(surface, s, m, L, perim) {
  const n = s.length, h = new Float64Array(n);
  for (const [name, Z] of Object.entries(WELL_ZONES)) {
    const z = surface.zones[name]; if (!(z.strength > 0) || z.mode === 'smooth' || z.mask === 0) continue;
    const x = new Float64Array(n), y = new Float64Array(n), w = new Float64Array(n), b = z.blend, seed = hashString(name, z.seed), idx = [];
    for (let i = 0; i < n; i++) { let d = m[i] - Z.m; d -= Math.round(d); const a = smooth(Z.s[0], Z.s[0] + b, s[i]) * (1 - smooth(Z.s[1] - b, Z.s[1], s[i])), c = Z.w >= 0.5 ? 1 : 1 - smooth(Z.w - b * 0.6, Z.w, Math.abs(d)); w[i] = a * c * z.mask; x[i] = (s[i] - (Z.s[0] + Z.s[1]) / 2) * L; y[i] = d * perim[i]; if (w[i] > 0) idx.push(i); }
    const q = pattern(z, name, seed, x, y, idx, n, (Z.s[1] - Z.s[0]) * L, 2 * Z.w * 95);
    for (const i of idx) h[i] += w[i] * q[i];
  }
  return h;
}
function pattern(z, name, seed, x, y, idx, n, lx, ly) {
  const h = new Float64Array(n), H = z.strength, t = z.direction * DEG, c = Math.cos(t), s = Math.sin(t), g = [0, 0, 0], sd = z.smoothing;
  if (z.mode === 'veins') { const list = [], k = 1; for (let i = 0; i < k; i++) grow(z.seed, `${name}.${i}`, [lx * 0.44, (i - (k - 1) / 2) * ly * 0.5 + ly * 0.16], 180 + z.direction + 14, Math.min(lx * 0.86, 40), z.width, H, 0, list, 38, 5); const q = curveHeights(list, x, y); for (const i of idx) h[i] = q[i]; }
  else if (z.mode === 'dimples') { const cell = z.wavelength, r = z.width / 2; for (const i of idx) { const cx = Math.round(x[i] / cell); for (let a = cx - 1; a <= cx + 1; a++) { const off = a & 1 ? 0.5 : 0, cy = Math.round(y[i] / cell - off); for (let b = cy - 1; b <= cy + 1; b++) { const id = `${a},${b}`, px = (a + 0.3 * z.variation * signedUnit(seed, id, 'x')) * cell, py = (b + off + 0.3 * z.variation * signedUnit(seed, id, 'y')) * cell, R = r * (1 + 0.22 * z.variation * signedUnit(seed, id, 'r')), q = ((x[i] - px) ** 2 + (y[i] - py) ** 2) / (R * R); if (q < 1) h[i] = Math.min(h[i], -H * (1 - q) ** 2); } } } }
  else if (z.mode === 'undulation') for (const i of idx) { gradientNoise((c * x[i] + s * y[i]) / (z.wavelength * 0.9), (-s * x[i] + c * y[i]) / (z.wavelength * 0.5), seed, g); h[i] = H * g[0]; }
  else if (z.mode === 'flutes' || z.mode === 'grooves') for (const i of idx) { const a = c * x[i] + s * y[i], b = -s * x[i] + c * y[i]; gradientNoise(a / 26, b / 20, seed, g); const ph = b / z.wavelength + z.variation * 0.55 * g[0] + 0.012 * a * z.variation, k = 0.5 + 0.5 * Math.cos(TAU * ph), p = k ** lerp(1.6, 1, sd); h[i] = z.mode === 'flutes' ? H * p : -H * p * p; }
  return h;
}
// --- leaves -----------------------------------------------------------------
/** Vein height on a leaf face from the botanical rest map and network generator. u along, v across (-1..1). */
function leafHeights(id, z, size, u, v) {
  const n = u.length; if (!(z.strength > 0) || z.mode === 'smooth') return new Float64Array(n);
  if (z.mode !== 'veins') { const h = field(z, `leaf.${id}`, Float64Array.from(u, (q) => q * size.L), Float64Array.from(v, (q) => (q * size.W) / 2), size.L, size.W); for (let i = 0; i < n; i++) h[i] *= smooth(0.05, 0.16, u[i]) * (1 - smooth(0.8, 0.96, Math.max(Math.abs(v[i]), u[i]))); return h; }
  const map = new RestMap({ length: size.L, widthLeft: size.W / 2, widthRight: size.W / 2 }, null, null, 'blade'), count = { 'R-1': 26, 'I-2': 7, 'I-3': 6, 'I-4': 6, 'I-5': 9, 'I-1': 8, 'S-H': 5 }[id];
  const layer = { id: `vein.${id}`, type: 'veins', strength: z.strength, direction: 0, lock: 'count', extent: 0.86, seed: hashString(id, z.seed) >>> 1, mask: { sides: ['L', 'R'], uRange: [0, 1], vRange: [0, 1], feather: 0.05, marginFade: 0 }, params: { count, width: z.width, angle: id === 'R-1' ? 24 : 40, curvature: 0.35, taper: 0.6, spacingVariation: z.variation, midrib: true, midribWidth: 1.5, midribHeight: 1, overrides: {} } };
  const net = generateNetwork(layer, { map, warp: null }, map), curves = net.paths.map((p) => pathCurve(p, map)), x = new Float64Array(n), y = new Float64Array(n);
  for (let i = 0; i < n; i++) { x[i] = u[i] * size.L; y[i] = (v[i] * size.W) / 2; }
  const h = curveHeights(curves, x, y); for (let i = 0; i < n; i++) h[i] *= smooth(0.05, 0.16, u[i]) * (1 - smooth(0.86, 0.97, Math.max(Math.abs(v[i]), u[i]))); return h;
}
// --- strokes ----------------------------------------------------------------
/** Chart extents the clay patch needs: millimetres per address unit. */
export const chartSize = (recipe, chart) => { if (chart === 'skin') return [1, 1]; if (chart === 'S-L' || chart === 'S-R') return [LOBE.width, LOBE.height]; if (chart === 'well') { const P = perimeterTable(recipe.well), f = (x) => P(x); f.toString = () => stationSpecs(recipe.well).map((q) => q.perimeter.toFixed(3)).join('/'); return [recipe.well.length, f]; } const z = leafSize(chart, recipe); return [z.L, z.W / 2]; };
/** Adds hand strokes: raising and recessing add their profile, smoothing fades what lies beneath. */
function addStrokes(recipe, chart, u, v, h) {
  const S = recipe.surface, size = chartSize(recipe, chart), n = u.length, guard = protectMask(S.protect ?? [], chart, size, u, v);
  for (const s of S.strokes) { if (s.chart !== chart) continue; const q = strokeField(s.mode === 'smooth' ? { ...s, height: 1 } : s, chart, size, u, v); if (s.mode === 'smooth') for (let i = 0; i < n; i++) h[i] *= 1 - q[i] * guard[i]; else for (let i = 0; i < n; i++) h[i] += q[i] * guard[i]; }
  return h;
}

/** Heights for one chart at given addresses. The same function serves mesh vertices, textures and tests. */
/** Mask scales a zone; smoothing lowers and widens what it draws. The well applies its own mask with its blend band. */
const soften = (z, own = true) => { const k = z.smoothing ?? 0, m = own ? z.mask ?? 1 : 1; return k || m !== 1 ? { ...z, strength: z.strength * (1 - 0.4 * k) * m, width: z.width * (1 + 0.6 * k) } : z; };
export function heightAt(recipe, chart, u, v) {
  const S = { ...recipe.surface, zones: Object.fromEntries(Object.entries(recipe.surface.zones).map(([k, z]) => [k, soften(z, !k.startsWith('well'))])) }; let h;
  if (chart === 'skin') h = skinHeights(S.zones.skin, u, v);
  else if (chart === 'S-L' || chart === 'S-R') h = lobeHeights(S.zones.skin, u, v, chart);
  else if (chart === 'well') { const P = perimeterTable(recipe.well); h = wellHeights(S, u, v, recipe.well.length, u.map((s) => P(s))); }
  else h = leafHeights(chart, S.zones.leaves, leafSize(chart, recipe), u, v);
  if (S.strokes.some((s) => s.chart === chart)) addStrokes(recipe, chart, u, v, h);
  return h;
}
export const chartScale = (recipe, chart, u) => (chart === 'skin' ? [1, RADIUS(u)] : chart === 'S-L' || chart === 'S-R' ? [LOBE.width, LOBE.height] : chart === 'well' ? [recipe.well.length, perimeterTable(recipe.well)(u)] : (() => { const z = leafSize(chart, recipe); return [z.L, z.W / 2]; })());
const perimeterTable = (well) => { const P = stationSpecs(well).map((q) => q.perimeter), K = [0, 0.2, 0.45, 0.7, 0.9]; return (s) => { let i = 0; while (i < 3 && s > K[i + 1]) i++; const w = smooth(0, 1, (Math.min(s, 0.9) - K[i]) / (K[i + 1] - K[i])); return lerp(P[i], P[i + 1], w); }; };
/** Largest |height| a zone can reach, read before contact is solved. */
export const reliefBound = (z) => (z.mode === 'smooth' ? 0 : z.strength * 1.12);

/** Heights at every displaced vertex of a topology. */
export function detailHeights(T, C, recipe, base) {
  const items = [], add = (chart, verts, u, v, sign, fade = null) => { if (!verts.length) return; const h = heightAt(recipe, chart, Float64Array.from(u), Float64Array.from(v)); items.push({ chart, verts: Uint32Array.from(verts), h: Float32Array.from(h, (q, i) => sign * q * (fade ? fade[i] : 1)) }); };
  const near = new Set(T.loop); { const V = [], s = [], t = [], hood = new Set([...T.leaves['S-H'].slit.front, ...T.leaves['S-H'].slit.back]); for (const q of C.skin) if (!near.has(q.v) && !hood.has(q.v)) { V.push(q.v); s.push(q.s); t.push(q.th); } add('skin', V, s, t, 1); }
  const { nf } = T.rowsOf; for (const side of ['L', 'R']) { const V = [], u = [], w = []; for (let k = T.rear + 1; k < T.front; k++) for (let r = 1; r < nf; r++) { const col = side === 'L' ? k : (T.M / 2 - k + T.M) % T.M; V.push(T.shelter[r][col]); u.push((T.front - k) / (T.front - T.rear)); w.push(r / nf); } add(`S-${side}`, V, u, w, 1); }
  { const rows = wellRows(T.nW), V = [], u = [], w = [], mat = base.materialAt; for (let r = 1; r < rows.length; r++) for (let k = 0; k < T.M; k++) { V.push(T.wall[r][k]); u.push(rows[r]); const m = mat(rows[r], k); w.push(m - Math.floor(m)); } add('well', V, u, w, 1); }
  for (const id of [...INNER, 'S-H']) { const L = T.leaves[id], us = rowStationsOf(L.rows), V = [], u = [], w = []; for (let r = 3; r < L.rows; r++) { const c = L.cols[r]; for (let j = 1; j < c; j++) { const e = (2 * j) / c - 1, m = Math.abs(e); V.push(id === 'S-H' ? L.back[r][j] : L.front[r][j]); u.push(us[r]); w.push(Math.sign(e) * (1 - (1 - m) ** 1.4)); } } add(id, V, u, w, 1); }
  return items;
}
/** Displaces vertices along their own normals. Returns the largest applied height per chart. */
export function applyDetail(T, items, X, N) { const peak = {}; for (const { chart, verts, h } of items) { let m = 0; for (let i = 0; i < verts.length; i++) { const v = 3 * verts[i], q = h[i]; if (q === 0) continue; X[v] += N[v] * q; X[v + 1] += N[v + 1] * q; X[v + 2] += N[v + 2] * q; if (Math.abs(q) > m) m = Math.abs(q); } peak[chart] = m; } return peak; }
export { LEAF, MAT, CAP_START };
