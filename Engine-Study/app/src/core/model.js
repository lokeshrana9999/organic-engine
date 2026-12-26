// Model: turns a recipe into one solved snapshot. Stages are cached by the inputs they read, so a pose
// drag does not rebuild rest data and a deployment drag does not re-solve the pose. The order is
// carrier -> join -> pose -> contact/route -> detail. Checking lives in src/check and never runs here.
import { topology } from './topology.js';
import { spine, CENTRE, skinPoint, sectionAt, embed } from './body.js';
import { solvePose, place, turnAt, frameAt } from './pose.js';
import { restShelter, solveShelter, shelterPositions } from './shelter.js';
import { solveWell, materialMap, wellPositions, wellRows, matchRim, rimColumn, columnPoint, RIM } from './well.js';
import { padShift, padVolumeRatio } from './pads.js';
import { validateRecipe, recipeHash, hashOf, RecipeError } from './recipe.js';
import { GERM, MAT, INNER } from './leafspec.js';
import { leafStage, leafPositions, leafFinals, flatLeaves } from './leaves.js';
import { detailHeights, applyDetail } from './detail.js';
import { sampleRing } from '../../vendor/src8/duct/section.js';
import { add, sub, mul, mad, dot, cross, unit, len, mix, smooth, clamp, matVec, lerp } from './vec.js';

const memo = new Map();
function cached(stage, key, make) { let m = memo.get(stage); if (!m) memo.set(stage, (m = new Map())); if (m.has(key)) { const v = m.get(key); m.delete(key); m.set(key, v); return v; } const v = make(); m.set(key, v); if (m.size > 6) m.delete(m.keys().next().value); return v; }
export const clearCache = () => memo.clear();

/** Rest addresses of the skin, soles, bed and rim. */
function restCarrier(T, recipe) {
  const { rest, well } = recipe, sh = restShelter(T, rest), { M, nBed, slitRow } = T;
  const skin = T.skin.map(([v, i, j]) => { const [s, th] = T.address(i, j), f = spine.at(s), [on, oy] = sectionAt(f, th); return { v, s, th, on, oy }; });
  { // the hood slit opens along the skin by the leaf's thickness
    const S = T.leaves['S-H'].slit, n = S.front.length - 1, at = new Map(skin.map((q) => [q.v, q]));
    for (let k = 1; k < n; k++) { const q = at.get(S.front[k]), g = (1.4 * Math.sqrt(1 - ((2 * k) / n - 1) ** 2)) / 53, mv = (th) => { const f = spine.at(q.s), [on, oy] = sectionAt(f, th); return { s: q.s, th, on, oy }; }; const th = q.th; skin.push({ v: S.back[k], ...mv(th - g) }); Object.assign(q, mv(th + g)); } }
  // Bed: columns from the inner shelter base to the rim, a shallow bowl. Slit rows open by the leaf thickness.
  const ay = well.entry / 2 + RIM.fillet, ax = 12 + RIM.fillet + 0.6, X = Math.max(...sh.inner.map((p) => p[0])), Y = Math.max(...sh.inner.map((p) => p[1])), bed = [];
  const gap = new Float64Array(M);
  for (const id of INNER) { const sl = T.leaves[id].slit, n = sl.front.length - 1; for (let k = 0; k <= n; k++) gap[(sl.k0 + k + M) % M] = 1.05 * Math.sqrt(Math.max(0, 1 - ((2 * k) / n - 1) ** 2)); }
  const column = (k) => { const a = sh.inner[k], psi = Math.atan2(a[1] / Y, a[0] / X), b = [ax * Math.cos(psi), ay * Math.sin(psi), RIM.z]; return { a, b, L: Math.hypot(a[0] - b[0], a[1] - b[1]) }; };
  const at = (c, q) => { const drop = 1 - (1 - q) ** 2.1, z = lerp(c.a[2], c.b[2], drop) + rest.bankDepth * Math.exp(-(((q - 0.28) / 0.16) ** 2)); return [lerp(c.a[0], c.b[0], q), lerp(c.a[1], c.b[1], q), z]; };
  const q0 = slitRow / nBed, cols = Array.from({ length: M }, (_, k) => column(k));
  const back = new Map();
  for (let r = 1; r <= nBed; r++) for (let k = 0; k < M; k++) {
    const c = cols[k], g = gap[k] / c.L, q = r / nBed, warp = (u, side) => (side < 0 ? u * ((q0 - g) / q0) : 1 - (1 - u) * ((1 - q0 - g) / (1 - q0)));
    const u = r < slitRow ? warp(q, -1) : r > slitRow ? warp(q, 1) : q0 + g;
    bed.push({ v: T.bed[r][k], a: embed(at(c, u)), r, k });
    if (r === slitRow && g > 0) back.set(k, embed(at(c, q0 - g)));
  }
  for (const id of INNER) { const sl = T.leaves[id].slit, n = sl.back.length - 1; for (let k = 1; k < n; k++) bed.push({ v: sl.back[k], a: back.get((sl.k0 + k + M) % M), r: slitRow, k: -1 }); }
  // Bed surface as a function of rest plan position, continued flat across the entrance, for the packing floor.
  const floorAt = (x, y) => { const e = Math.hypot(x / ax, y / ay); if (e <= 1) return RIM.z; const psi = Math.atan2(y / Y, x / X), i = ((psi / (2 * Math.PI)) * M + M) % M, k = Math.floor(i), a = mix(sh.inner[k % M], sh.inner[(k + 1) % M], i - k), b = [ax * Math.cos(psi), ay * Math.sin(psi)], q = clamp(1 - (Math.hypot(x - b[0], y - b[1]) / Math.hypot(a[0] - b[0], a[1] - b[1])), 0, 1); return lerp(a[2], RIM.z, 1 - (1 - q) ** 2.1); };
  return { sh, skin, bed, floorAt, X, Y };
}

function moveSkin(T, C, P, X) {
  const S = spine.S, f = {}, ends = { L: frameAt(P, 0), R: frameAt(P, S) };
  for (const q of C.skin) {
    let { s, on, oy } = q, up = 0;
    const left = s < S / 2, z = left ? s : S - s, depth = left ? P.squash.L : P.squash.R;
    if (z < 58 && depth > 0) { const d = padShift(z, q.th, depth); on += d[0]; oy += d[1]; up = d[2] + depth; }
    frameAt(P, s, f); const v = 3 * q.v, flat = (left ? P.planted.L : P.planted.R) * (1 - smooth(0, 14, z)), e = left ? ends.L : ends.R, su = up - flat * (e.n[2] * on + e.y[2] * oy); // a planted sole lies in the ground plane; the arch leaves it a fraction of a degree off square
    for (let d = 0; d < 3; d++) X[v + d] = f.C[d] + f.n[d] * on + f.y[d] * oy + (d === 2 ? su : 0);
  }
  T.soles.forEach(({ rings, centre }, i) => {
    const n = rings.length, c = [0, 0, 0]; for (const v of rings[0]) for (let d = 0; d < 3; d++) c[d] += X[3 * v + d] / rings[0].length;
    for (let r = 1; r < n; r++) rings[r].forEach((v, j) => { const w = 1 - r / n, a = 3 * rings[0][j]; for (let d = 0; d < 3; d++) X[3 * v + d] = lerp(c[d], X[a + d], w); });
    for (let d = 0; d < 3; d++) X[3 * centre + d] = c[d];
  });
  for (const q of C.bed) { const p = place(P, q.a, f), v = 3 * q.v; X[v] = p[0]; X[v + 1] = p[1]; X[v + 2] = p[2]; }
}

function movePassage(T, W, mat, X, issues, lid) {
  const { M, rim, wall, nBed, bed, m } = T, g = (v) => [X[3 * v], X[3 * v + 1], X[3 * v + 2]], put = (v, p) => { X[3 * v] = p[0]; X[3 * v + 1] = p[1]; X[3 * v + 2] = p[2]; };
  const rows = wellRows(T.nW); wellPositions(W, rows, mat, m, (r, k, p) => put(wall[r][k], p), (a, b, p) => put(T.patch[a][b], p));
  const near = Array.from({ length: M }), down = W.frameAt(0).T; wellPositions(W, [0.0015], mat, 2, (r, k, p) => { near[k] = p; }, () => {}); // the wall's own direction at the shared ring
  const nR = rim.length - 1; let least = Infinity, bad = 0;
  for (let k = 0; k < M; k++) {
    const p = g(rim[0][k]), q = g(wall[0][k]), prev = g(bed[nBed - 1][k]), a = g(rim[0][(k + M - 1) % M]), b = g(rim[0][(k + 1) % M]), t = unit(sub(b, a));
    let into = sub(p, prev); into = unit(mad(into, t, -dot(into, t)));
    const n = cross(t, into), back = dot(n, down) > 0 ? n : mul(n, -1), c = rimColumn(p, into, q, unit(sub(near[k], q)), back, RIM.fillet);
    least = Math.min(least, c.radius); if (!c.col) bad++;
    // Rows split the fillet and the cubic by their lengths.
    const nz = Math.round(nR * 0.34); for (let r = 1; r < nR; r++) put(rim[r][k], c.col ? (r <= nz ? columnPoint(c.col, 0, r / nz) : columnPoint(c.col, 1, 1 - (1 - (r - nz) / (nR - nz)) ** 1.3)) : mix(p, q, r / nR));
  }
  if (bad) issues.push({ status: 'infeasible', code: 'rim-does-not-fit', message: `${bad} of ${M} rim columns cannot hold any fillet at this entrance.`, locks: ['well.entry', 'well.length'], requested: RIM.fillet, achieved: 0, unit: 'mm' });
  return { rows, fillet: least };
}

function moveGerm(T, P, X) {
  T.germs.forEach((G, i) => {
    const s = GERM[i], L = G.rows[0].map((v) => [X[3 * v], X[3 * v + 1], X[3 * v + 2]]), n = L.length, c = mul(L.reduce(add), 1 / n);
    let N = [0, 0, 0]; for (let k = 0; k < n; k++) N = add(N, cross(sub(L[k], c), sub(L[(k + 1) % n], c))); N = unit(N);
    const u = unit(mad(sub(L[0], c), N, -dot(sub(L[0], c), N))), w = cross(N, u), lean = unit(add(N, mul(unit([c[0], 0.2 * c[1], 0]), 0.05)));
    const rows = G.rows.length; for (let r = 1; r < rows; r++) {
      const t = r / rows, h = s.h * t, club = s.r * (1 + 1.15 * Math.exp(-(((t - 0.8) / 0.13) ** 2))), end = Math.sqrt(Math.max(0.02, 1 - smooth(0.78, 1, t) ** 2 * 0.98)), b = smooth(0, 0.3, t);
      G.rows[r].forEach((v, k) => { const a = (2 * Math.PI * k) / n, q = add(add(c, mul(lean, h)), add(mul(u, club * end * Math.cos(a)), mul(w, club * end * Math.sin(a)))), p = mix(add(L[k], mul(lean, h)), q, b); X[3 * v] = p[0]; X[3 * v + 1] = p[1]; X[3 * v + 2] = p[2]; });
    }
    const p = add(c, mul(lean, s.h)); X.set(p, 3 * G.tip);
  });
}

/** Area-weighted vertex normals of the whole surface. */
export function normalsOf(X, I, out = new Float64Array(X.length)) {
  out.fill(0);
  for (let t = 0; t < I.length; t += 3) { const a = 3 * I[t], b = 3 * I[t + 1], c = 3 * I[t + 2], ux = X[b] - X[a], uy = X[b + 1] - X[a + 1], uz = X[b + 2] - X[a + 2], vx = X[c] - X[a], vy = X[c + 1] - X[a + 1], vz = X[c + 2] - X[a + 2], x = uy * vz - uz * vy, y = uz * vx - ux * vz, z = ux * vy - uy * vx; out[a] += x; out[a + 1] += y; out[a + 2] += z; out[b] += x; out[b + 1] += y; out[b + 2] += z; out[c] += x; out[c + 1] += y; out[c + 2] += z; }
  for (let i = 0; i < out.length; i += 3) { const l = Math.hypot(out[i], out[i + 1], out[i + 2]) || 1; out[i] /= l; out[i + 1] /= l; out[i + 2] /= l; }
  return out;
}

/** Deployment schedule. The seam frees at its middle first; the hood leads. Zero stays exactly zero. */
export function schedule(recipe) {
  const a = recipe.active.opening, b = recipe.active.bias, ov = (id) => recipe.leaves[id].override;
  const own = (id, k) => clamp(a * (1 + k) + ov(id), 0, 1);
  const L = own('S-L', -0.35 * b), R = own('S-R', 0.35 * b), wave = (x) => (v) => { const a0 = 0.045 + 0.05 * Math.abs(2 * v - 1), t = clamp((x - a0) / (0.44 - a0), 0, 1); return 1 - (1 - t) ** 1.7; };
  return { a, L: wave(L), R: wave(R), hood: smooth(Math.min(0.02 + recipe.active.hoodDelay, 0.4), 0.24 + recipe.active.hoodDelay, clamp(a + ov('S-H'), 0, 1)), at: (id) => own(id, id === 'I-1' || id === 'I-2' || id === 'R-1' ? -0.35 * b : 0.35 * b) };
}

/** options.plain leaves relief off; unbudgeted and oneObstacle weaken the solver on purpose, for the controls in verify/. */
export function solve(recipe, options = {}) {
  const t0 = now(), issues = [], timing = {};
  const mark = (k, t) => { timing[k] = (timing[k] ?? 0) + now() - t; };
  try { validateRecipe(recipe); } catch (e) { if (!(e instanceof RecipeError)) throw e; return { status: 'invalid-input', issues: [{ status: 'invalid-input', code: 'invalid-input', message: e.message, locks: [e.path] }], recipe }; }
  const r = recipe.mirror ? mirrored(recipe) : recipe, T = topology(r.fidelity);
  try {
    let t = now();
    const kRest = hashOf([r.rest, r.well.entry, r.fidelity]), C = cached('carrier', kRest, () => restCarrier(T, r)); mark('rest', t); t = now();
    const kPose = hashOf([r.pose, r.fixtures.rigidFlower]), P = cached('pose', kPose, () => solvePose(r.pose, r.fixtures)); issues.push(...P.issues); mark('pose', t); t = now();
    const kWell = hashOf(r.well), kBase = [kRest, kPose, kWell].join();
    const base = cached('base', kBase, () => {
      const X = new Float64Array(3 * T.nV), notes = []; moveSkin(T, C, P, X);
      const W = solveWell(r.well, P), order = Array.from({ length: T.M }, (_, j) => (T.M / 2 - j + T.M) % T.M);
      const mat = cached('match', kRest + kWell, () => { const P0 = solvePose({ ...r.pose, spreadL: 15, spreadR: 15, swingL: 0, swingR: 0, flexL: 0, flexR: 0, liftL: 0, liftR: 0, load: 0.5 }), X0 = new Float64Array(3 * T.nV); moveSkin(T, C, P0, X0); const W0 = solveWell(r.well, P0), f = W0.frameAt(0), ring = sampleRing(W0.controlsAt(0), 144), pts = Array.from({ length: 144 }, (_, j) => mad(mad(f.C, f.N, ring[2 * j]), f.B, ring[2 * j + 1])), rim = order.map((k) => { const v = 3 * T.bed[T.nBed][k]; return [X0[v], X0[v + 1], X0[v + 2]]; }); const R = matchRim(rim, pts, f); let s = 0; const cum = rim.map((p, i) => { const q = s; s += len(sub(rim[(i + 1) % rim.length], p)); return q; }), out = new Float64Array(T.M); order.forEach((k, j) => { out[k] = R.at(cum[j] / s); }); return { out, R }; });
      const join = movePassage(T, W, mat.out, X, notes); moveGerm(T, P, X);
      return { X, W, join, notes, match: mat.R, materialAt: materialMap(mat.out) };
    });
    issues.push(...base.notes); mark('base', t); t = now();
    const sh = cached('shelter', kRest + kPose, () => solveShelter(C.sh, P)); mark('shelter', t); t = now();
    const kLeaf = hashOf([!!options.unbudgeted, !!options.oneObstacle, r.leaves, r.rest.packExtra, r.surface.zones.leaves.strength, r.surface.zones.skin.strength]), stage = cached('leaves', [kBase, kLeaf].join(), () => leafStage({ T, C, P, sh, base, recipe: options.unbudgeted ? { ...r, surface: { ...r.surface, zones: { ...r.surface.zones, leaves: { ...r.surface.zones.leaves, strength: 0 }, skin: { ...r.surface.zones.skin, strength: 0 } } } } : r, oneObstacle: options.oneObstacle })); issues.push(...stage.issues); mark('route', t); t = now();
    const X = options.into ?? new Float64Array(3 * T.nV); X.set(base.X);
    const plan = schedule(r), lobes = shelterPositions(T, C.sh, sh, plan.L, plan.R, X, { relax: stage.relax }); mark('open', t); t = now();
    const leaves = leafPositions({ T, C, P, sh, base, stage, recipe: r, plan, X }); issues.push(...leaves.issues); mark('leaves', t); t = now();
    let N = null, detail = null, items = null;
    if (!options.plain) { const D = cached('detail', hashOf([r.surface, r.fidelity, r.leaves, r.well.length]), () => detailHeights(T, C, r, base)); N = normalsOf(X, T.triangles); detail = applyDetail(T, D, X, N); items = D; }
    applyFixtures(T, r, X, base, sh); mark('detail', t);
    const out = { status: issues.length ? issues[0].status : 'valid', issues, recipe, hash: recipeHash(recipe), T, X, P, W: base.W, C, sh, stage, leaves, lobes, plan, base, detail, relief: items, N, timing, mirrored: !!recipe.mirror };
    if (recipe.mirror) reflect(out);
    timing.total = now() - t0; return out;
  } catch (e) {
    const known = e.status || e.code; if (!known) throw e;
    issues.push({ status: e.status === 'infeasible' ? 'infeasible' : 'numerical-failure', code: e.code ?? 'numerical-failure', message: e.message, locks: e.locks ?? [], requested: e.requested, achieved: e.achieved, unit: e.unit });
    return { status: issues.at(-1).status, issues, recipe, hash: recipeHash(recipe) };
  }
}
const now = () => performance.now();

/** Right-hand version of the whole plant: solve the mirrored request, then reflect x. */
function mirrored(r) { const p = r.pose; return { ...r, pose: { ...p, spreadL: p.spreadR, spreadR: p.spreadL, swingL: p.swingR, swingR: p.swingL, flexL: p.flexR, flexR: p.flexL, liftL: p.liftR, liftR: p.liftL, load: 1 - p.load, pinL: p.pinR, pinR: p.pinL }, active: { ...r.active, bias: -r.active.bias } }; }
const flipped = new WeakMap();
function reflect(m) {
  for (let i = 0; i < m.X.length; i += 3) { m.X[i] = -m.X[i]; if (m.N) m.N[i] = -m.N[i]; }
  if (!flipped.has(m.T)) { const I = m.T.triangles.slice(); for (let t = 0; t < I.length; t += 3) { const x = I[t + 1]; I[t + 1] = I[t + 2]; I[t + 2] = x; } flipped.set(m.T, { ...m.T, triangles: I }); }
  m.T = flipped.get(m.T);
}

/** Deliberate faults used by the negative tests. They alter only exported positions. */
function applyFixtures(T, r, X, base, sh) {
  const F = r.fixtures, { nf, nl, nb } = T.rowsOf;
  if (F.hairline || F.penetration) for (let r2 = nf; r2 <= nf + 2 * nl + nb; r2++) sh.cols.forEach((c) => { if (c.pole) return; const near = F.hairline ? 1 - smooth(0.04, 0.1, 1 - c.v) : 1 - smooth(0.03, 0.09, Math.abs(c.v - 0.5)), d = (F.hairline || -F.penetration) * near, v = 3 * T.shelter[r2][c.kr]; if (d) for (let k = 0; k < 3; k++) X[v + k] += d * c.e1[k]; });
  if (F.hiddenLid) { const W = base.W, row = Math.round(T.nW * 0.4); for (let q = -2; q <= 2; q++) T.wall[row + q].forEach((v, k) => { const s = 0.93 - 0.02 * Math.abs(q) ** 2, c = W.frameAt(wellRows(T.nW)[row + q]).C; for (let d = 0; d < 3; d++) X[3 * v + d] = lerp(X[3 * v + d], c[d], s); }); }
  if (F.wallIntrusion) { const rows = T.nW, mid = Math.round(rows * 0.52); T.wall.forEach((R, row) => { const w = Math.exp(-(((row - mid) / (rows * 0.05)) ** 2)); if (w < 0.01) return; R.forEach((v, k) => { const g = Math.cos(((k - T.M / 2) / T.M) * 2 * Math.PI), a = 3 * v, b = 3 * R[(k + T.M / 2) % T.M]; if (g > 0) { const d = unit([X[b] - X[a], X[b + 1] - X[a + 1], X[b + 2] - X[a + 2]]); for (let q = 0; q < 3; q++) X[a + q] += d[q] * F.wallIntrusion * w * g * g; } }); }); }
}
/** Authored flat leaves with their own relief: what each leaf measures before any pose or deployment. */
export function restLeaves(m) { const X = flatLeaves({ T: m.T, stage: m.stage, recipe: m.recipe, X: Float64Array.from(m.X) }); if (m.relief) applyDetail(m.T, m.relief.filter((q) => m.T.leaves[q.chart]), X, normalsOf(X, m.T.triangles)); return X; }
export { MAT, turnAt, skinPoint, CENTRE, padVolumeRatio, leafFinals };
