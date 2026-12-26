// Inner leaves, ribbon and hood. For each leaf this module solves two or three rate profiles against the
// moved scene (stored, open, and for R-1 the wrap route), then deployment only blends rates.
import { halfSection, sectionBuffer, SECTION_STEPS } from '../../vendor/src8/leaf/blade.js';
import { bump } from '../../vendor/src8/leaf/spine.js';
import { INNER, LEAF, MAT, PART_OF } from './leafspec.js';
import { chain, ratesOf, pursue, step } from './strip.js';
import { embed, spine, sectionAt, CENTRE } from './body.js';
import { place, turnAt, frameAt } from './pose.js';
import { seamFraction, openAngle, lobeThickness, shelterPositions } from './shelter.js';
import { buildBvh } from './bvh.js';
import { DEG, add, sub, mul, mad, dot, cross, unit, len, dist, mix, smooth, clamp, lerp, matVec, cubic } from './vec.js';

export const SEGMENTS = (id) => (id === 'R-1' ? 270 : 72);
const FLOOR = 141.5;                                        // stored ranks lie parallel to the entrance plane at this height
export const CLEAR = 1.0;                                   // resting gap between stored neighbours, mm
export const COIL = { r0: 4.6, gap: 1.5 };                 // innermost radius and gap between turns, mm
const g3 = (X, v) => [X[3 * v], X[3 * v + 1], X[3 * v + 2]];

/** Authored open form: degrees of lean, belly and tip bend (positive toward the flower centre), twist, cross cup, edge curl. */
const OPEN = {
  'I-1': { lean: -6, belly: -8, tip: 24, twist: 10, cup: 46, curl: 0 },
  'I-2': { lean: -52, belly: -10, tip: -22, twist: 0, cup: 34, curl: 0, pleats: 6, pleat: 1.35 },
  'I-3': { lean: -18, belly: 6, tip: -20, twist: 6, cup: 80, curl: -8, ruffle: 7 },
  'I-4': { lean: -52, belly: 8, tip: 26, twist: 14, cup: 84, curl: 0 },
  'I-5': { lean: -8, belly: 0, tip: 0, twist: 50, cup: 12, curl: 0, scroll: 1 },
  'S-H': { lean: -38, belly: -34, tip: -26, twist: 0, cup: 30, curl: 0 },
  'R-1': { cup: 10, curl: 0 },
};
const WINDOW = { 'I-5': [0.36, 0.7], 'I-4': [0.46, 0.84], 'I-2': [0.48, 0.88], 'I-1': [0.5, 0.9], 'I-3': [0.62, 1] };
export const ARM = [0.27, 0.64], ROLL = [0.6, 1];

export function leafSize(id, r) { const s = LEAF[id], q = r.leaves[id]; const b = q.rest ?? { length: 1, width: 1 }; return { L: s.L * b.length * q.length, W: s.W * b.width * q.width, t: q.thickness || s.t }; }

/** Outline: half width and tip setback at a material station; scallops belong to the outline, not to relief. */
function outline(shape, W, L) {
  const h = W / 2, bell = (u, m, a, b, p = 1.6) => (u < m ? a + (1 - a) * (1 - (1 - u / m) ** 2) : b + (1 - b) * (1 - ((u - m) / (1 - m)) ** p));
  switch (shape) {
    case 'lance': return { half: (u) => h * bell(u, 0.42, 0.5, 0.03, 1.55), back: () => 0 };
    case 'fan': return { half: (u) => h * (0.3 + 0.7 * smooth(-0.18, 0.86, u))  * (1 + 0.02 * Math.cos(26 * u)), back: (v, u) => u * u * (0.27 * Math.abs(v) ** 2.4 - 0.012 * Math.cos(Math.PI * 7 * v) * smooth(0.6, 1, u)) };
    case 'cup': return { half: (u) => h * bell(u, 0.8, 0.42, 0.84, 2) * (1 + 0.025 * Math.cos(30 * u) * smooth(0.3, 0.8, u)), back: (v, u) => u * u * (0.3 * Math.abs(v) ** 2.3 - 0.022 * (1 - smooth(0.6, 0.95, Math.abs(v))) * Math.cos(Math.PI * 9 * v) * smooth(0.6, 1, u)) };
    case 'scoop': return { half: (u) => h * bell(u, 0.62, 0.46, 0.5, 2.4), back: (v, u) => u ** 3 * 0.17 * v * v };
    case 'roll': return { half: (u) => h * bell(u, 0.4, 0.7, 0.5, 2.2), back: (v, u) => u ** 6 * 0.05 * v * v };
    case 'hood': return { half: (u) => h * bell(u, 0.36, 0.72, 0.16, 1.7), back: (v, u) => u ** 4 * 0.04 * v * v };
    default: return { half: (u) => h * bell(u, 0.16, 0.86, 0.22, 2.6), back: (v, u) => u ** 8 * 0.012 * v * v };
  }
}

/** Base frame of a leaf from its moved slit: B along the slit, N toward the flower, T out of the surface. */
function baseFrame(X, slit) {
  const n = slit.front.length - 1, c = n / 2, m = (k) => mix(g3(X, slit.front[k]), g3(X, slit.back[k]), 0.5), B = unit(sub(m(Math.min(n, c + 2)), m(Math.max(0, c - 2))));
  let N = sub(g3(X, slit.front[c]), g3(X, slit.back[c])); N = unit(mad(N, B, -dot(N, B)));
  return { P: m(c), T: cross(B, N), B, N, width: len(sub(g3(X, slit.front[n]), g3(X, slit.front[0]))) };
}

/** Moved crown: closed beam mid-surface as a function of rest plan position. */
function crownMap(C, sh) {
  const cols = sh.cols, walk = (th, L) => { const n = th.length - 1, x = [0], z = [0]; for (let i = 0; i < n; i++) { const m = (th[i] + th[i + 1]) / 2, d = (th[i + 1] - th[i]) / 2, c = (L / n) * (Math.abs(d) < 1e-6 ? 1 : Math.sin(d) / d); x.push(x[i] + c * Math.cos(m)); z.push(z[i] + c * Math.sin(m)); } return { x, z }; };
  const rows = cols.map((c, i) => { const A = C.sh.mid[c.k], n = c.theta.length - 1; if (!c.len) return { y: A[1], pts: null, p: sh.mid[c.k], n: sh.out[c.k] }; const r = walk(C.sh.pairs[i].theta, c.len), q = walk(c.theta, c.len); return { y: A[1], x0: A[0], r, pts: q.x.map((x, j) => { const w = j / n; return [0, 1, 2].map((d) => c.A[d] + x * c.e1[d] + q.z[j] * c.e2[d] + w * (c.e3 ? c.e3[d] : 0)); }), nrm: c.theta.map ? Array.from(c.theta, (t) => add(mul(c.e1, -Math.sin(t)), mul(c.e2, Math.cos(t)))) : null }; });
  const one = (R, x) => { if (!R.pts) return { p: R.p, n: R.n }; const n = R.pts.length - 1, u = x - R.x0; let i = 0; while (i < n - 1 && R.r.x[i + 1] < u) i++; const w = clamp((u - R.r.x[i]) / (R.r.x[i + 1] - R.r.x[i] || 1), 0, 1); return { p: mix(R.pts[i], R.pts[i + 1], w), n: unit(mix(R.nrm[i], R.nrm[i + 1], w)) }; };
  return (x, y) => { let i = 0; while (i < rows.length - 2 && rows[i + 1].y > y) i++; const a = rows[i], b = rows[i + 1], w = clamp((a.y - y) / (a.y - b.y || 1), 0, 1), p = one(a, x), q = one(b, x); // true surface normal needs the slope along y as well
    const du = sub(q.p, p.p), nn = unit(mix(p.n, q.n, w)), dv = unit(du), n = unit(mad(nn, dv, -dot(nn, dv))); return { p: mix(p.p, q.p, w), n: dot(n, nn) > 0 ? n : nn }; };
}

/** Everything about the leaves that depends on pose and morphology but not on deployment. */
export function leafStage({ T, C, P, sh, base, recipe, oneObstacle = false }) {
  const issues = [], X = base.X, crown = crownMap(C, sh), out = { leaf: {}, issues, relax: { L: 0, R: 0 } }, relief = recipe.surface.zones.leaves.strength * (recipe.surface.zones.leaves.mode === 'smooth' ? 0 : 1);
  // The crown is domed: a flat strip of half width w needs extra room at its edges.
  const under = (x, y, h, w, sg = -1) => { const q = crown(x, y), a = crown(x - h[1] * w, y + h[0] * w), b = crown(x + h[1] * w, y - h[0] * w), e = unit(sub(a.p, b.p)), n = unit(mad(q.n, e, -dot(q.n, e))), sag = Math.max(0, sg * dot(sub(a.p, q.p), n), sg * dot(sub(b.p, q.p), n)); return { p: mad(q.p, n, sg * sag), n }; };
  const up = (x, y, z) => { const a = embed([x, y, z]); return { p: place(P, a), n: matVec(turnAt(P, a[0]), [0, 0, 1]) }; };
  const turnOf = (h) => matVec(turnAt(P, CENTRE), h);
  const flat = {}; for (const id of [...INNER, 'S-H']) { const slit = T.leaves[id].slit, F = baseFrame(X, slit); flat[id] = F; }
  // Rest plan position and inward heading of each slit, for the packing plan.
  const rest = {}; for (const id of INNER) { const s = T.leaves[id].slit, n = s.front.length - 1, k = (s.k0 + n / 2 + T.M) % T.M, a = C.sh.inner[k], q = s.row / T.nBed, at = (j) => { const K = (j + T.M) % T.M, A = C.sh.inner[K], psi = Math.atan2(A[1] / C.Y, A[0] / C.X), b = [16.6 * Math.cos(psi), (recipe.well.entry / 2 + 4.2) * Math.sin(psi)]; return [lerp(A[0], b[0], q), lerp(A[1], b[1], q)]; }; const p = at(k), l = at(k - 3), r = at(k + 3), t = unit([r[0] - l[0], r[1] - l[1], 0]); rest[id] = { p, h: [-t[1], t[0]], a }; }

  // --- stored ranks, solved from the inside out like nested petals: each rank clears the one below by both
  // half thicknesses, the resting gap, and the relief that actually lies between them.
  const order = INNER.filter((id) => id !== 'R-1').map((id) => ({ id, rank: recipe.leaves[id].priority ?? LEAF[id].rank })).sort((a, b) => a.rank - b.rank || LEAF[a.id].rank - LEAF[b.id].rank).map((q) => q.id);
  const sizes = Object.fromEntries([...INNER, 'S-H'].map((id) => [id, leafSize(id, recipe)])), prints = [];
  let level = 13; const heights = {};
  order.forEach((id, i) => {
    const s = sizes[id], below = i ? sizes[order[i - 1]].t : 0; if (i) level += (s.t + below) / 2 + CLEAR + 0.4 + (id === 'I-5' ? 1 : 0) + 2 * relief + recipe.rest.packExtra;
    heights[id] = level; prints.push(id);
    const n = SEGMENTS(id), R = rest[id], hd = heading(R.h, YAW[id]), path = [], nrm = [], reach = s.L + 20;
    for (let j = 0; j <= 60; j++) { const d = (reach * j) / 60, x = R.p[0] + hd[0] * d, y = R.p[1] + hd[1] * d, xx = clamp(x, -C.X * 0.86, C.X * 0.86), yy = clamp(y, -C.Y * 0.8, C.Y * 0.8), q = up(xx, yy, lerp(C.floorAt(xx, yy) + 1, FLOOR + level, smooth(-5, 17, d))); path.push(j ? q.p : flat[id].P); nrm.push(unit(mix(turnOf(hd), mul(q.n, -1), smooth(3, 17, d)))); }
    let stored = pursue(flat[id], path, (j) => nrm[j], s.L, n, { kMax: 0.2, look: 9 }).rates;
    if (OPEN[id].scroll) { const from = 0.52 * s.L; stored = scrollRates(stored, s.L, from, s.t + 1.7, 4.4, -1); }
    out.leaf[id] = { ...s, n, stored, open: openRates(id, s, n, recipe.leaves[id]), base: flat[id], outline: outline(LEAF[id].shape, s.W, s.L), look: OPEN[id] };
  });
  out.heights = heights; out.order = order; out.stackTop = level + sizes[order.at(-1)].t / 2;

  // --- hood: rests outside the closed crown over the front of the seam
  { const id = 'S-H', s = sizes[id], n = SEGMENTS(id), y0 = -C.Y * 1.04, stops = Array.from({ length: 41 }, (_, j) => under(0, Math.max(y0 + (j / 40) * 46, -Math.abs(C.sh.mid[T.front][1]) + 0.3), [0, 1, 0], 6 * smooth(0, 14, j), 1)), gap = 1.3 + s.t / 2 + relief, line = outline('hood', s.W, s.L);
    const Y = Float64Array.from(X); shelterPositions(T, C.sh, sh, () => 0, () => 0, Y); const nearL = shelterTree(T, Y), lift = stops.map((q) => ({ p: [mad(q.p, q.n, 3.2 + gap)].concat()[0], n: mul(q.n, -1), up: q.n }));
    let rates = null; const run = () => { rates = pursue(flat[id], [flat[id].P, ...lift.map((q) => q.p)], (j) => (j ? lift[j - 1].n : flat[id].N), s.L, n, { kMax: 0.22, look: 6, sideMax: 0.012, twistMax: 0.007 }).rates; return chain(rates, flat[id], s.L / n); };
    let F = run(); for (let pass = 0; pass < 8; pass++) { const add2 = new Float64Array(lift.length), tilt = new Float64Array(lift.length); let worst = 0; for (let i = 8; i <= n; i += 2) { const u = i / n, half = line.half(u), f = F[i]; let a = 0, b = 0; for (const v of [-1, -0.5, 0, 0.5, 1]) { const p = mad(f.P, f.B, v * half), h = nearL.nearest(p, 26), d = h ? gap - 0.25 - h.side * h.d : 0; if (d > 0) { if (v <= 0) a = Math.max(a, d); if (v >= 0) b = Math.max(b, d); } } const m = Math.max(a, b); if (m <= 0) continue; worst = Math.max(worst, m); let j = 0, e = 1e9; lift.forEach((q, k) => { const d = dist(q.p, f.P); if (d < e) { e = d; j = k; } }); for (let k = 0; k < lift.length; k++) { const w = Math.exp(-(((k - j) / 5) ** 2)); add2[k] = Math.max(add2[k], 0.8 * m * w); if (Math.abs(b - a) * w > Math.abs(tilt[k])) tilt[k] = ((b - a) * w) / (2 * half); } } if (worst < 0.05) break; // the hood turns as one leaf: spread the tilt along it instead of creasing it where it touched
      for (let q = 0; q < 3; q++) for (const a of [tilt, add2]) { const c = a.slice(); for (let k = 0; k < a.length; k++) { let s = 0, w = 0; for (let j = Math.max(0, k - 9); j <= Math.min(a.length - 1, k + 9); j++) { const g = Math.exp(-(((j - k) / 5) ** 2)); s += g * c[j]; w += g; } a[k] = a === add2 ? Math.max(c[k] * 0.6, s / w) : s / w; } }
      lift.forEach((q, k) => { q.p = mad(q.p, q.up, add2[k]); q.n = unit(mad(q.n, f_B(F, n, k, lift.length), tilt[k] * 0.8)); }); F = run(); }
    out.leaf[id] = { ...s, n, stored: rates, open: openRates(id, s, n, recipe.leaves[id]), base: flat[id], outline: line, look: OPEN[id] }; }

  // --- ribbon: arm under the crown, then a coil that hangs above the protected entrance
  { const id = 'R-1', s = sizes[id], n = SEGMENTS(id), ds = s.L / n, R = rest[id], pitch = s.t + COIL.gap + 2 * relief, hd = heading(R.h, YAW[id]), full = COIL_AT, aim = [R.p[0] + hd[0] * full, R.p[1] + hd[1] * full];
    const path = [flat[id].P], nrm = [flat[id].N], off = 5.4 / 2 + CLEAR + 2.8 + s.t / 2 + relief;
    for (let j = 1; j <= 60; j++) { const d = (full * 1.25 * j) / 60, x = R.p[0] + hd[0] * d, y = R.p[1] + hd[1] * d, q = under(x, y, hd, s.W / 2), k = smooth(0, 16, d), f = up(x, y, C.floorAt(x, y) + 4 + d); path.push(mix(f.p, mad(q.p, q.n, -off), k)); nrm.push(unit(mix(turnOf(hd), mul(q.n, -1), smooth(8, 34, d)))); }
    const arm = pursue(flat[id], path, (j) => nrm[j], s.L, n, { kMax: 0.16, look: 10, sideMax: 0.004 });
    const F = chain(arm.rates, flat[id], ds); let j = 0; const planTarget = up(aim[0], aim[1], 200).p; let bestD = Infinity; F.forEach((f, i) => { if (i * ds < 1.6 * full + 20) { const d = Math.hypot(f.P[0] - planTarget[0], f.P[1] - planTarget[1]); if (d < bestD) { bestD = d; j = i; } } });
    const sArm = j * ds, coil = scrollRates(arm.rates, s.L, sArm, pitch, COIL.r0, 1);
    out.leaf[id] = { ...s, n, sArm, pitch, arm: arm.rates, stored: coil, base: flat[id], outline: outline('ribbon', s.W, s.L), look: OPEN[id], coilRadius: coilRadius(s.L - sArm, pitch, COIL.r0) };
    // Space test: the stack and the coil must fit between the floor and the crown at the coil's own place.
    const c = crown(aim[0], aim[1]), fl = up(aim[0], aim[1], C.floorAt(aim[0], aim[1])), room = dot(sub(c.p, fl.p), fl.n) - 2.7, need = out.stackTop + CLEAR + 2 * out.leaf[id].coilRadius + off - 2.7 + s.t / 2;
    out.room = room; out.need = need;
    if (need > room) issues.push({ status: 'infeasible', code: 'pack-volume', message: `The stored ranks and coil need ${need.toFixed(1)} mm between floor and crown at the coil; this stance and fullness leave ${room.toFixed(1)} mm. Reduce leaf length, thickness or relief, or raise shoulder fullness.`, locks: ['leaves', 'rest.fullness', 'rest.packExtra', 'surface.leaves'], requested: need, achieved: room, unit: 'mm' });
    Object.assign(out.leaf[id], solveRoute({ T, C, P, sh, recipe, s, n, ds, base: flat[id], relief, X, oneObstacle }));
    if (out.leaf[id].issue) issues.push(out.leaf[id].issue);
  }
  return out;
}
const f_B = (F, n, k, m) => F[Math.round((k / m) * n)].B;
const shelterTris = new WeakMap();
/** Nearest-point tree over the outer faces of both shelters at the given positions. */
function shelterTree(T, Y) { let t = shelterTris.get(T); if (!t) { t = []; T.materials.forEach((m, i) => { if (m === MAT['S-L'] || m === MAT['S-R'] || m === MAT.slLipOut || m === MAT.srLipOut) t.push(i); }); shelterTris.set(T, t); } return buildBvh(Y, T.triangles, t); }
/** Heading of each stored leaf away from square to its own slit, degrees, and the plan distance of R-1's coil. */
const YAW = { 'I-1': 14, 'I-2': 38, 'I-3': 0, 'I-4': 14.5, 'I-5': 12, 'R-1': -18 }, COIL_AT = 56;
const heading = (h, a) => { const c = Math.cos(a * DEG), s = Math.sin(a * DEG); return [h[0] * c - h[1] * s, h[0] * s + h[1] * c, 0]; };

const coilRadius = (u, pitch, r0) => Math.sqrt(r0 * r0 + (pitch * u) / Math.PI);
/** Curvature of the scroll; the first turn starts a little wide so it stays clear of the strip it leaves. */
const coilBend = (rest, since, pitch, r0) => (1 - 0.03 * Math.exp(-((since / 60) ** 2))) / coilRadius(rest, pitch, r0);
/** Replaces the rates beyond `from` by an Archimedean-like scroll whose turns keep a fixed pitch. */
function scrollRates(rates, L, from, pitch, r0, sign) { const n = rates.length / 3, ds = L / n, o = rates.slice(); for (let i = 0; i < n; i++) { const s = (i + 0.5) * ds, c = smooth(from - 7, from + 7, s); if (c <= 0) continue; o[3 * i] = lerp(o[3 * i], sign * coilBend(L - s, s - from, pitch, r0), c); o[3 * i + 1] *= 1 - c; o[3 * i + 2] *= 1 - c; } return o; }

function openRates(id, s, n, q) {
  const o = OPEN[id], r = new Float64Array(3 * n), ds = s.L / n, L = s.L;
  for (let i = 0; i < n; i++) { const x = (i + 0.5) * ds; r[3 * i] = DEG * (o.lean * bump(x, 0, 0.42 * L) + o.belly * bump(x, 0.2 * L, 0.8 * L) + (o.tip + q.tipCurl) * bump(x, 0.62 * L, L)); r[3 * i + 1] = DEG * (o.twist + q.roll) * bump(x, 0.04 * L, 0.5 * L); }
  return o.scroll ? scrollRates(r, L, 0.52 * L, s.t + 2.6, 4.4, -1) : r;
}

/**
 * Route of R-1 on the moved scene: up from its slit, over the open left shelter, out into a free bend, back
 * behind the left root, through under the bridge and forward to a free tip. Each guide point is a rest
 * position carried by one station of the moved root, then pushed clear of the moved skin and shelter.
 * The strip is flat, so its face is turned to where the path bends; what is left over is reported as strain.
 * Winding is measured around the left root's own axis from the crest crossing to the end of the laid part;
 * leaf beyond the requested wrap stays in the tip scroll, so no request changes the leaf's length.
 */
export const GUIDE = [[-154, -20, 183, 114], [-171, -4, 154, 109], [-164, 18, 124, 102], [-142, 43, 101, 92], [-116, 50, 86, 80], [-90, 45, 75, 69], [-69, 30, 66, 60], [-58, 8, 60, 58], [-60, -16, 55, 56], [-76, -36, 51, 54]];
export const LAID = { clear: 2.4, minScroll: 24 };
function solveRoute({ T, C, P, sh, recipe, s, n, ds, base, relief, X, oneObstacle }) {
  const wrap = recipe.leaves['R-1'].wrap, half = s.t / 2, gap = LAID.clear + half + relief + recipe.surface.zones.skin.strength, w = s.W / 2;
  const lobe = openLobe(T, C, sh, X), knots = [base.P, mad(base.P, base.T, 9)], { P: mid, L: Lm } = lobe.grid, sgn = dot(lobe.N[1], base.N) > 0 ? 1 : -1, rowsM = mid.length - 2; let crestKnot = 2; const face = [{ p: base.P, v: base.N }];
  // First stretch: parallel to the flower-side face of the open shelter, until that face turns downward.
  // The leaf does not follow one shelter column: it drifts across them toward the first guide point.
  const yAt = (p) => dot(p, frameAt(P, 118).y), y0 = yAt(base.P), y1 = GUIDE[0][1] + yAt(frameAt(P, 118).C);
  const row = (S) => { const goal = lerp(y0, y1, smooth(-20, 90, S)); let best = null, prev = null; for (const g of lobe.lobes.L.grid) { if (g.L < 40) { prev = null; continue; } const o = columnAt(g, lobe.lobes.L.N, S, lobe.lobes.L.grid.indexOf(g)), y = yAt(o.p); if (prev && (prev.y - goal) * (y - goal) <= 0) { const t = (goal - prev.y) / (y - prev.y || 1); best = { p: mix(prev.o.p, o.p, t), n: mul(unit(mix(prev.o.n, o.n, t)), sgn), t: unit(mix(prev.o.t, o.t, t)) }; break; } prev = { o, y }; } return best; };
  for (let S = 27; S < Lm; S += 11) { const q = row(S); if (!q || dot(q.t, lobe.up) < -0.4) break; face.push({ p: q.p, v: q.n }); knots.push(mad(q.p, q.n, 3.4 + gap + 1.6)); if (dot(knots.at(-1), lobe.up) > dot(knots[crestKnot], lobe.up)) crestKnot = knots.length - 1; }
  for (const [x, y, z, st] of GUIDE) { const f = spine.at(st), F = frameAt(P, st), d = [x - f.C[0], y, z - f.C[2]], on = d[0] * f.n[0] + d[2] * f.n[2], al = d[0] * f.T[0] + d[2] * f.T[2]; knots.push([0, 1, 2].map((k) => F.C[k] + F.n[k] * on + F.T[k] * al + F.y[k] * d[1])); }
  const near = oneObstacle ? shelterTree(T, lobe.Y) : sceneTree(T, lobe.Y);
  const u = [0]; for (let i = 1; i < knots.length; i++) u.push(u[i - 1] + dist(knots[i], knots[i - 1]) ** 0.75);
  const f = [0, 1, 2].map((d) => cubic(u, knots.map((k) => k[d]))), U = u.at(-1), N = 900; let dense = Array.from({ length: N + 1 }, (_, i) => { const q = (U * i) / N; return [f[0](q), f[1](q), f[2](q)]; });
  const even = (pts, step) => { const S = [0]; for (let i = 1; i < pts.length; i++) S.push(S[i - 1] + dist(pts[i], pts[i - 1])); const o = []; let k = 0; for (let q = 0; q <= S.at(-1); q += step) { while (k < S.length - 2 && S[k + 1] < q) k++; o.push(mix(pts[k], pts[k + 1], (q - S[k]) / (S[k + 1] - S[k] || 1))); } return { pts: o, S: S.at(-1) }; };
  let path = even(dense, ds).pts, frames = null, worst = 0, pushes = 0;
  const relax = (pts, times) => { for (let q = 0; q < times; q++) { const o = pts.slice(); for (let i = 5; i + 2 < pts.length; i++) o[i] = [0, 1, 2].map((d) => pts[i][d] - 0.06 * (pts[i - 2][d] - 4 * pts[i - 1][d] + 6 * pts[i][d] - 4 * pts[i + 1][d] + pts[i + 2][d])); pts = o; } return pts; };
  path = relax(path, 60);
  for (let round = 0; round < 7; round++) {
    path = even(path, ds).pts.map((p, i) => (i * ds < 16 ? mix(mad(base.P, base.T, i * ds), p, smooth(3, 16, i * ds)) : p)); frames = stripFrames(path, base, ds, (p) => { let a = 0, b = 1, e = 1e9, g = 1e9; face.forEach((q, k) => { const d = dist(q.p, p); if (d < e) { g = e; b = a; e = d; a = k; } else if (d < g) { g = d; b = k; } }); return { v: unit(mix(face[a].v, face[b].v, e / (e + g || 1))), w: smooth(40, 14, e) }; }); worst = 0;
    const push = path.map(() => [0, 0, 0]);
    for (let i = 10; i < path.length; i += 2) { const F = frames[i]; let m = 0, dir = null; for (const v of [-1, 0, 1]) { const p = mad(F.P, F.B, v * w), q = near.nearest(p, 26); if (!q) continue; const d = gap + 0.4 - q.side * q.d; if (d > m) { m = d; dir = unit(mul(sub(p, q.q), q.side)); } } if (m > 0) { worst = Math.max(worst, m); for (let k = Math.max(4, i - 24); k < Math.min(path.length, i + 25); k++) { const z = m * Math.exp(-(((k - i) / 9) ** 2)); if (z > len(push[k])) push[k] = mul(dir, z); } } }
    if (worst < 0.3) break; pushes++; path = relax(path.map((p, i) => add(p, push[i])), 14);
  }
  // Winding about the root axis, from the crest to each station.
  const wind = new Float64Array(path.length), crestAt = path.reduce((m, p, i) => (p[2] > path[m][2] ? i : m), 0); let prev = null;
  const azimuth = (p) => { const F = frameAt(P, 78), d = sub(p, F.C); return Math.atan2(dot(d, F.y), dot(d, F.n)); };
  for (let i = crestAt; i < path.length; i++) { const z = azimuth(path[i]); if (prev !== null) { let d = z - prev; d -= 2 * Math.PI * Math.round(d / (2 * Math.PI)); wind[i] = wind[i - 1] + d / DEG; } prev = z; }
  const total = wind[path.length - 1], goal = wrap; let end = path.length - 1; for (let i = crestAt; i < path.length; i++) if (wind[i] >= goal) { end = i; break; }
  // Past the last guide point the leaf would keep circling the root at the rate of its last 40 mm.
  const beyond = Math.max(0, goal - total) / Math.max(0.2, (wind[path.length - 1] - wind[Math.max(0, path.length - 1 - Math.round(40 / ds))]) / 40), reach = end * ds + beyond, spare = s.L - reach, rates = new Float64Array(3 * n), laid = ratesOf(frames, ds);
  for (let i = 0; i < n; i++) for (let d = 0; d < 3; d++) rates[3 * i + d] = i < laid.length / 3 ? laid[3 * i + d] : 0;
  let issue = null; const needed = reach + LAID.minScroll;
  if (needed > s.L) issue = { status: 'infeasible', code: 'ribbon-too-short', message: `A ${wrap}° wrap with its free exit needs ${needed.toFixed(0)} mm of leaf; R-1 has ${s.L.toFixed(0)} mm, ${(needed - s.L).toFixed(0)} mm short. Lower the wrap angle or lengthen the leaf.`, locks: ['leaves.R-1.wrap', 'leaves.R-1.length'], requested: needed, achieved: s.L, unit: 'mm' };
  let side = 0, sideAt = 0; for (let i = 0; i < Math.min(n, end); i++) if (Math.abs(rates[3 * i + 2]) > side) { side = Math.abs(rates[3 * i + 2]); sideAt = i * ds; }
  return { final: rates, reach: Math.min(reach, s.L - 8), spare, windAt: (q) => wind[clamp(Math.round(q / ds), 0, wind.length - 1)], fullWinding: total, routeLength: needed, sideRate: side, sideAt, inPlaneStrain: side * w, issue, knots, clearanceLeft: worst, rounds: pushes };
}
/** Frames of a flat strip along a path: its normal follows the bend of the path wherever the path bends. */
function stripFrames(path, base, ds, hint) {
  const n = path.length - 1, tan = path.map((_, i) => unit(sub(path[Math.min(n, i + 1)], path[Math.max(0, i - 1)]))), K = path.map((_, i) => mul(sub(tan[Math.min(n, i + 2)], tan[Math.max(0, i - 2)]), -1 / (4 * ds))); tan[0] = base.T;
  const flat = (v, i) => { const q = mad(v, tan[i], -dot(v, tan[i])); return q; }; let nr = new Array(n + 1); nr[0] = base.N; const ease = (i) => smooth(0, 36, i * ds), H = path.map((p, i) => { if (i * ds >= 130) return { v: [0, 0, 0], w: 0 }; const q = hint(p); return { v: q.v, w: q.w * ease(i) }; }); // the leaf leaves its slit at the slit's own angle and turns gradually
  for (let i = 1; i <= n; i++) { const c = H[i].w > 0.5 ? H[i].v : mad(flat(nr[i - 1], i), flat(K[i], i), 14 * ease(i)); nr[i] = unit(flat(c, i)); }
  for (let p = 0; p < 160; p++) for (let i = p % 2 ? n : 1; p % 2 ? i >= 1 : i <= n; i += p % 2 ? -1 : 1) { const a = nr[i - 1], b = nr[Math.min(n, i + 1)], k = flat(K[i], i), sg = dot(k, nr[i]) < 0 ? -1 : 1, z = 600 * len(k) * ds * ds * sg * (1 - 0.9 * H[i].w) * ease(i), y = 0.35 * H[i].w; const v = H[i].v; nr[i] = unit(flat([a[0] + b[0] + k[0] * z + v[0] * y, a[1] + b[1] + k[1] * z + v[1] * y, a[2] + b[2] + k[2] * z + v[2] * y], i)); }
  return path.map((p, i) => { const Tt = tan[i], Nn = i ? unit(flat(nr[i], i)) : base.N; return { P: i ? p : base.P, T: Tt, B: i ? cross(Nn, Tt) : base.B, N: Nn }; });
}
const sceneTris = new WeakMap();
/** Nearest-point tree over everything the laid ribbon must clear: skin of the left half and the open left shelter. */
function sceneTree(T, Y) { let t = sceneTris.get(T); if (!t) { t = []; const L = T.G.rows / 2, left = new Set(T.skin.filter((q) => q[1] <= L + 2).map((q) => q[0])); T.materials.forEach((m, i) => { if (PART_OF[m] === 'S-L' || (m === MAT.skin && left.has(T.triangles[3 * i]))) t.push(i); }); sceneTris.set(T, t); } return buildBvh(Y, T.triangles, t); }

/** Point, face normal and direction of one shelter column at arc length S. */
function columnAt(g, N, S, c) { const m = g.P.length - 2; let a = 0, i = 1, d = 0; for (; i <= m; i++) { d = dist(g.P[i], g.P[i - 1]); if (a + d >= S || i === m) break; a += d; } const t = clamp((S - a) / (d || 1), 0, 1); return { p: mix(g.P[i - 1], g.P[i], t), n: unit(mix(N[c][i - 1], N[c][i], t)), t: unit(sub(g.P[i], g.P[i - 1])) }; }
/** Middle column of the fully open left shelter, with the scene that contains it. */
function openLobe(T, C, sh, X) {
  const Y = Float64Array.from(X), lobes = shelterPositions(T, C.sh, sh, () => 1, () => 1, Y), up = matVec(sh.turn[T.M / 2], [0, 0, 1]), sl = T.leaves['R-1'].slit, c = lobes.L.grid.findIndex((g) => g.k === sl.k0 + (sl.front.length - 1) / 2);
  return { grid: lobes.L.grid[c], N: lobes.L.N[c], up, Y, lobes };
}

/** Rates of leaf id at deployment a. */
export function ratesAt(id, L, a, plan) {
  const n = L.n, r = new Float64Array(3 * n), ds = L.L / n;
  if (id === 'R-1') {
    const x = plan.at('R-1'), e = smooth(ARM[0], ARM[1], x), front = lerp(L.sArm, L.reach, smoothRoll((x - ROLL[0]) / (ROLL[1] - ROLL[0])));
    for (let i = 0; i < n; i++) { const s = (i + 0.5) * ds, c = smooth(front - 8, front + 10, s), k = coilBend(L.L - s, s - front, L.pitch, COIL.r0); for (let d = 0; d < 3; d++) { const laid = L.arm[3 * i + d] * (1 - e) + L.final[3 * i + d] * e; r[3 * i + d] = laid * (1 - c) + (d === 0 ? k : 0) * c; } }
    return x === 0 ? L.stored : r;
  }
  const x = id === 'S-H' ? null : plan.at(id), [a0, a1] = WINDOW[id] ?? [0, 1];
  if (id === 'S-H' ? plan.hood === 0 : x <= a0) return L.stored;
  for (let i = 0; i < n; i++) { const u = (i + 0.5) / n, e = id === 'S-H' ? plan.hood : smooth(a0 + 0.07 * u, a1 - 0.05 + 0.05 * u, x); for (let d = 0; d < 3; d++) r[3 * i + d] = L.stored[3 * i + d] * (1 - e) + L.open[3 * i + d] * e; }
  return r;
}
const smoothRoll = (t) => { const x = clamp(t, 0, 1); return x * x * (3 - 2 * x); };
/** How far a leaf has opened its cross-section, 0 stored to 1 open. */
const sectionOpen = (id, plan) => (id === 'S-H' ? plan.hood : id === 'R-1' ? 1 : smooth(WINDOW[id][0] + 0.05, WINDOW[id][1], plan.at(id)));

export function leafPositions({ T, stage, recipe, plan, X }) {
  const issues = [], out = { frames: {}, issues, mid: {}, size: {} };
  for (const [id, L] of Object.entries(stage.leaf)) {
    const F = chain(ratesAt(id, L, plan.a, plan), L.base, L.L / L.n); out.frames[id] = F; out.size[id] = L;
    if (recipe.fixtures.pinRibbon && id === 'R-1') pinAcrossSeam(F, L, stage, plan);
    blade(T.leaves[id], id, L, F, X, sectionOpen(id, plan), recipe.leaves[id], out);
  }
  return out;
}
/** Negative fixture: the arm is held where it crosses the seam plane, lifted through the closing strip. */
function pinAcrossSeam(F) { const n = F.length; for (let i = 0; i < n; i++) { const w = smooth(0.1, 0.2, i / n) * (1 - smooth(0.24, 0.34, i / n)); if (w) F[i] = { ...F[i], P: add(F[i].P, [0, 0, 9 * w]) }; } }

export const rowStationsOf = (rows) => rowStations(rows);
const rowStations = (rows) => Array.from({ length: rows + 1 }, (_, r) => { const u = r / rows; return u + 0.055 * Math.sin(2 * Math.PI * u) / (2 * Math.PI) * -1; }).map((u, r, a) => (u - a[0]) / (a[rows] - a[0]));
function blade(G, id, L, F, X, open, q0, out) {
  const { rows, cols, front, back, slit } = G, n = F.length - 1, us = rowStations(rows), o = L.outline, look = L.look, h = L.t / 2, w0 = L.base.width / 2, midP = [], sv = [], hv = [];
  const frame = (s) => { const x = clamp((s / L.L) * n, 0, n), i = Math.min(n - 1, Math.floor(x)), w = x - i, a = F[i], b = F[i + 1], ds = L.L / n, w2 = w * w, w3 = w2 * w, h1 = 3 * w2 - 2 * w3, g0 = (w3 - 2 * w2 + w) * ds, g1 = (w3 - w2) * ds; return { P: [0, 1, 2].map((d) => (1 - h1) * a.P[d] + h1 * b.P[d] + g0 * a.T[d] + g1 * b.T[d]), B: mix(a.B, b.B, w), N: mix(a.N, b.N, w) }; };
  const rowHalf = (u) => lerp(w0, o.half(u), smooth(0, 0.24, u));
  const wide = Math.max(...us.map(rowHalf));
  const secs = Array.from({ length: rows + 1 }, (_, q) => { const u = q / rows, half = rowHalf(u), rel = half / wide, cup = (lerp(0.02, 1, open) * look.cup * DEG * smooth(0, 0.3, u)) / wide / 2, curl = ((look.curl ?? 0) * open + q0.edge) * DEG * smooth(0.15, 0.5, u) * rel, b = sectionBuffer(); halfSection(half, cup, curl, 0, b); return { x: Float64Array.from(b.x), z: Float64Array.from(b.z) }; });
  const across = (u, m) => { const y = clamp(u, 0, 1) * rows, a = Math.min(rows - 1, Math.floor(y)), t = y - a, x = m * SECTION_STEPS, i = Math.min(SECTION_STEPS - 1, Math.floor(x)), w = x - i, A = secs[a], B = secs[a + 1]; return [lerp(lerp(A.x[i], A.x[i + 1], w), lerp(B.x[i], B.x[i + 1], w), t), lerp(lerp(A.z[i], A.z[i + 1], w), lerp(B.z[i], B.z[i + 1], w), t)]; };
  // A pleat may not bend tighter than the leaf is thick: amplitude follows the local wavelength.
  const fold = (a, k, u) => Math.min(a, 0.34 / ((Math.PI * k) / rowHalf(clamp(u, 0, 1))) ** 2);
  const hEdge = 1.75 * h;
  const lipT = L.base.T, grid = [];
  for (let r = 0; r <= rows; r++) {
    const c = cols[r], u = us[r], half = rowHalf(u), row = [];
    const b = r === 0 ? 0 : smooth(0, 10, u * L.L);
    for (let j = 0; j <= c; j++) {
      const e = (2 * j) / c - 1, m = Math.abs(e), v = Math.sign(e) * lerp(m, 1 - (1 - m) ** 1.4, smooth(0, 0.3, u)), s = L.L * (u - o.back(v, u)), f = frame(s), us1 = s / L.L;
      const [ax, az] = across(us1, Math.abs(v)), wave = look.pleats ? fold(look.pleat, look.pleats, us1) * lerp(0.25, 1, open) * smooth(0.12, 0.5, u) * look.pleats : look.ruffle ? fold(1.5, look.ruffle, us1) * lerp(0.15, 1, open) * smooth(0.5, 1, u) * look.ruffle : 0, slope = (Math.PI * wave) / rowHalf(clamp(us1, 0, 1)), sx = (Math.sign(v) * ax) / (1 + (slope * slope) / 4); // pleating draws the width in, so the blade keeps its area
      let sz = az;
      if (look.pleats) sz += fold(look.pleat, look.pleats, us1) * lerp(0.25, 1, open) * Math.cos(Math.PI * look.pleats * v) * smooth(0.12, 0.5, u) * (1 - 0.45 * smooth(0.8, 1, u)) * (1 - 0.75 * smooth(0.7, 0.98, Math.abs(v)));
      if (look.ruffle) sz += fold(1.5, look.ruffle, us1) * lerp(0.15, 1, open) * Math.cos(Math.PI * look.ruffle * v) * smooth(0.5, 1, u) * (1 - 0.8 * smooth(0.6, 0.95, Math.abs(v)));
      let p = [0, 1, 2].map((d) => f.P[d] + sx * f.B[d] + sz * f.N[d]);
      if (b < 1) { const k = ((e + 1) / 2) * (slit.front.length - 1), i0 = Math.min(slit.front.length - 2, Math.floor(k)), g = (V) => mix(g3(X, V[i0]), g3(X, V[i0 + 1]), k - i0), a = mix(g(slit.front), g(slit.back), 0.5); p = mix(mad(a, lipT, u * L.L), p, b); }
      row.push(p); const d = Math.min((1 - Math.abs(v)) * half, L.L * (1 - o.back(v, 1)) - s); row.d ??= []; row.d.push(d); row.v ??= []; row.v.push(v);
    }
    grid.push(row); midP.push(row[c / 2]); sv.push(u); hv.push(half);
  }
  for (let r = 1; r <= rows; r++) {
    const c = cols[r], row = grid[r], pr = grid[r - 1], nx = grid[Math.min(rows, r + 1)], b = smooth(0, 7, us[r] * L.L);
    for (let j = 0; j <= c; j++) {
      const p = row[j], A = pr[Math.round((j * (pr.length - 1)) / c)], Bq = nx[Math.round((j * (nx.length - 1)) / c)], l = row[Math.max(0, j - 1)], g = row[Math.min(c, j + 1)];
      const N = unit(cross(sub(Bq, A), sub(g, l))), k = row.d[j] >= hEdge ? 1 : Math.sqrt(Math.max(0, 1 - (1 - row.d[j] / hEdge) ** 2)), t = h * k, vf = 3 * front[r][j], vb = 3 * back[r][j];
      if (vf === vb) { X[vf] = p[0]; X[vf + 1] = p[1]; X[vf + 2] = p[2]; continue; }
      let off = mul(N, t);
      if (b < 1) { const kk = (j / c) * (slit.front.length - 1), i0 = Math.min(slit.front.length - 2, Math.floor(kk)), z = kk - i0, lip = mul(sub(mix(g3(X, slit.front[i0]), g3(X, slit.front[i0 + 1]), z), mix(g3(X, slit.back[i0]), g3(X, slit.back[i0 + 1]), z)), 0.5); off = mix(lip, off, b); }
      for (let d = 0; d < 3; d++) { X[vf + d] = p[d] + off[d]; X[vb + d] = p[d] - off[d]; }
    }
  }
  out.mid[id] = { line: midP, u: sv, half: hv };
}
export const leafFinals = (stage) => stage.leaf;
export { sectionAt, seamFraction, openAngle, lobeThickness, CENTRE, step };
/** Authored flat leaves on the same slits: rest reference for retention tests, never displayed as a pose. */
export function flatLeaves({ T, stage, recipe, X }) {
  const out = { frames: {}, mid: {}, size: {}, issues: [] };
  for (const [id, L] of Object.entries(stage.leaf)) blade(T.leaves[id], id, L, chain(new Float64Array(3 * L.n), L.base, L.L / L.n), X, 0, recipe.leaves[id], out);
  return X;
}
