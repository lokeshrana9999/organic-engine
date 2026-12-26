// Shelters S-L and S-R. Each pair of opposing columns is one clamped, length-exact beam from the left
// bank over the crown to the right bank. A stance moves the two clamps; the beam finds the least change
// of curvature that still reaches. The seam cuts that shared beam, so both margins meet by construction,
// and the exported faces are then judged by code that knows nothing about this file.
import { spine, CENTRE, LOOP, skinPoint, gridAddress, embed } from './body.js';
import { place, turnAt } from './pose.js';
import { DEG, add, sub, mul, mad, dot, cross, unit, len, dist, mix, smooth, clamp, lerp, matVec, solve3, rotate } from './vec.js';

const SEG = 40;               // constant-curvature pieces per beam
export const CROWN = 233.5;     // height of the crown mid-surface at rest, mm

/** Rest data per column of the shelter base. Depends on rest morphology and density, never on pose. */
export function restShelter(T, rest) {
  const { M, G } = T, outer = [], inner = [], mid = [], out = [], th = [];
  const LO = loopAddress(T).map(([s, t]) => skinPoint(s, t));
  const X = Math.max(...LO.map((p) => Math.abs(p[0])));
  for (let k = 0; k < M; k++) {
    const a = LO[(k + M - 1) % M], b = LO[(k + 1) % M], t = [b[0] - a[0], b[1] - a[1], 0], n = unit([t[1], -t[0], 0]), w = 5 + 2.2 * Math.abs(LO[k][0]) / X;
    outer.push(LO[k]); inner.push(add(LO[k], [-n[0] * w, -n[1] * w, 0.6])); out.push(n); th.push(w);
    mid.push(mix(LO[k], inner[k], 0.5));
  }
  const rear = T.rear, front = T.front, yMax = Math.abs(mid[front][1]), zp = (mid[front][2] + mid[rear][2]) / 2;
  const pairs = [];
  for (let k = rear; k <= front; k++) { // left columns, rear to front
    const kr = (M / 2 - k + M) % M, A = mid[k], B = mid[kr], v = (front - k) / (front - rear), c = Math.sqrt(Math.max(0, 1 - (A[1] / yMax) ** 2)), hx = (B[0] - A[0]) / 2;
    const top = zp + (CROWN - zp) * rest.fullness ** 1.0 * c, rise = Math.max(0, top - A[2]);
    const L = arch(hx, rise);
    pairs.push({ k, kr, v, c, L: L.length, theta: L.theta, pole: k === rear || k === front });
  }
  return { outer, inner, mid, out, th, pairs, outerA: outer.map(embed), innerA: inner.map(embed), X };
}
export const loopAddress = (T) => T.loopIJ ?? (T.loopIJ = (() => { const { G } = T, jm = G.nTheta / 2, o = []; for (let j = jm; j < G.jHi; j++) o.push([G.iB, j]); for (let i = G.iB; i > G.iA; i--) o.push([i, G.jHi]); for (let j = G.jHi; j > G.jLo; j--) o.push([G.iA, j]); for (let i = G.iA; i < G.iB; i++) o.push([i, G.jLo]); for (let j = G.jLo; j < jm; j++) o.push([G.iB, j]); return o.map(([i, j]) => gridAddress(G, i, j)); })());

/** Rounded arch of half width a and rise h as tangent angles at equal arc length. */
function arch(a, h) {
  if (a < 1e-6 || h < 1e-6) return { length: 0, theta: Float64Array.from({ length: SEG + 1 }, (_, i) => (Math.PI / 2) * (1 - (2 * i) / SEG)) };
  // The ellipse starts part-way up, so the crown leaves the bank along the slope of the shoulder below it.
  const N = 720, b0 = 17 * DEG, e = 2 / 2.12, k0 = Math.cos(b0) ** e, z0 = Math.sin(b0) ** e, X = [], Z = [], S = [0];
  for (let i = 0; i <= N; i++) { const b = b0 + ((Math.PI - 2 * b0) * i) / N, c = Math.cos(b), s = Math.sin(b); X.push((-Math.sign(c) * a * Math.abs(c) ** e) / k0); Z.push((h * (Math.abs(s) ** e - z0)) / (1 - z0)); if (i) S.push(S[i - 1] + Math.hypot(X[i] - X[i - 1], Z[i] - Z[i - 1])); }
  const L = S[N], theta = new Float64Array(SEG + 1); let q = 0;
  const at = (s) => { while (q + 2 < N && S[q + 1] < s) q++; while (q > 0 && S[q] > s) q--; const w = (s - S[q]) / (S[q + 1] - S[q] || 1); return [lerp(X[q], X[q + 1], w), lerp(Z[q], Z[q + 1], w)]; };
  for (let i = 0; i <= SEG; i++) { const s = (L * i) / SEG, d = L / SEG / 3, p = at(Math.max(0, s - d)), r = at(Math.min(L, s + d)); theta[i] = Math.atan2(r[1] - p[1], r[0] - p[0]); }
  return { length: L, theta };
}
const sinc = (x) => (Math.abs(x) < 1e-5 ? 1 - (x * x) / 6 : Math.sin(x) / x);
/** Positions along a chain of arcs given tangent angles at its nodes. */
function walk(theta, ds, n = theta.length - 1) { const x = new Float64Array(n + 1), z = new Float64Array(n + 1); for (let i = 0; i < n; i++) { const m = (theta[i] + theta[i + 1]) / 2, c = ds * sinc((theta[i + 1] - theta[i]) / 2); x[i + 1] = x[i] + c * Math.cos(m); z[i + 1] = z[i] + c * Math.sin(m); } return { x, z }; }

/** Clamped beam: least-squares change of curvature that puts the far end at (w, d) with the given end turns. */
function solveBeam(theta0, L, w, d, turnA, turnB) {
  const n = theta0.length - 1, ds = L / n, base = walk(theta0, ds), scale = Math.max(L, 1), l = [0, 0, 0], th = new Float64Array(n + 1);
  const cur = (q) => { let a = turnA; th[0] = theta0[0] + a; for (let i = 0; i < n; i++) { const mx = (base.x[i] + base.x[i + 1]) / 2 / scale, mz = (base.z[i] + base.z[i + 1]) / 2 / scale; a += ((q[0] + q[1] * mx + q[2] * mz) * ds) / scale; th[i + 1] = theta0[i + 1] + a; } const p = walk(th, ds); return [(p.x[n] - w) / scale, (p.z[n] - d) / scale, th[n] - theta0[n] - turnB]; };
  let e = cur(l), it = 0;
  for (; it < 24 && Math.hypot(...e) > 1e-12; it++) {
    const J = new Array(9); for (let k = 0; k < 3; k++) { const q = l.slice(); q[k] += 1e-6; const g = cur(q); for (let i = 0; i < 3; i++) J[3 * i + k] = (g[i] - e[i]) / 1e-6; }
    const s = solve3(J, e.map((v) => -v)); if (!s) break; let t = Math.min(1, 1.5 / Math.max(...s.map(Math.abs)) * 3), f = null; const E = Math.hypot(...e);
    for (let b = 0; b < 10; b++, t /= 2) { const q = l.map((v, i) => v + t * s[i]), g = cur(q); if (Math.hypot(...g) < E) { l[0] = q[0]; l[1] = q[1]; l[2] = q[2]; f = g; break; } } if (!f) break; e = f;
  }
  cur(l); return { theta: th.slice(), residual: Math.hypot(e[0], e[1]) * scale, iterations: it };
}

export const seamFraction = (v) => 0.5 + 0.105 * Math.sin(2 * Math.PI * v) * Math.sqrt(Math.max(0, Math.sin(Math.PI * v)));

/** Closed shelters for one stance: moved clamps, beam angles, and the shared frame of every section. */
export function solveShelter(R, P) {
  let worst = 0, iterations = 0;
  const lo = R.outerA.map((a) => place(P, a)), li = R.innerA.map((a) => place(P, a)), turn = R.outerA.map((a) => turnAt(P, a[0]));
  const mid = lo.map((p, k) => mix(p, li[k], 0.5)), out = R.out.map((n, k) => unit(matVec(turn[k], n)));
  const cx = matVec(turnAt(P, CENTRE), [1, 0, 0]);
  const cols = R.pairs.map((q) => {
    const A = mid[q.k], B = mid[q.kr], d = sub(B, A), w = len(d), up = unit(add(matVec(turn[q.k], [0, 0, 1]), matVec(turn[q.kr], [0, 0, 1])));
    const e1 = w > 1 ? unit(mix(cx, mul(d, 1 / w), smooth(1, 14, w))) : cx, u = unit(mad(up, e1, -dot(up, e1)));
    if (q.pole || q.L < 1e-6) return { ...q, e1, e2: u, theta: q.theta, A, B, len: 0 };
    const zA = matVec(turn[q.k], [0, 0, 1]), zB = matVec(turn[q.kr], [0, 0, 1]);
    const tA = Math.atan2(-dot(zA, e1), dot(zA, u)), tB = Math.atan2(-dot(zB, e1), dot(zB, u));
    const s = solveBeam(q.theta, q.L, dot(d, e1), dot(d, u), tA, tB); worst = Math.max(worst, s.residual); iterations = Math.max(iterations, s.iterations);
    return { ...q, e1, e2: u, e3: sub(d, add(mul(e1, dot(d, e1)), mul(u, dot(d, u)))), theta: s.theta, A, B, len: q.L };
  });
  return { lo, li, mid, out, cols, turn, residual: worst, iterations };
}

/** The base swings first and the margin curls last, so opening margins part before their lips turn. */
const LAG = 0.6;
const angleAt = (th, x) => { const n = th.length - 1, t = clamp(x, 0, 1) * n, i = Math.min(n - 1, Math.floor(t)); return th[i] + (t - i) * (th[i + 1] - th[i]); };

/** Fully open profile: rises a little, then rolls outward into a crescent whose turns keep clear of each other. */
const ROLL = { r0: 13, pitch: 10 };
export function openAngle(s, L, relax = 0) {
  const up = Math.min(19, 0.2 * L), free = Math.max(L - up, 1e-6), k = smooth(8, 100, L) * (1 - relax), lean = 6 * DEG;
  const R = (u) => Math.sqrt(ROLL.r0 ** 2 + (ROLL.pitch * u) / Math.PI), turn = (q) => ((2 * Math.PI) / ROLL.pitch) * (R(free) - R(free - q)); // integral of 1/R
  const q = Math.max(0, s - up), soft = q < 8 ? turn(q) * smooth(-4, 8, q) : turn(q);
  return Math.PI / 2 + lean * smooth(0, up, s) + k * soft;
}

/**
 * Mid-surface sample of one lobe column: positions at the listed arc lengths.
 * e = 0 is the solved closed beam; e = 1 the open profile. Arc length never changes.
 */
function lobeColumn(col, side, e, S, stations, sh, relax) {
  const Lw = col.len, f = seamFraction(col.v), L = side === 'L' ? Lw * f : Lw * (1 - f), sg = side === 'L' ? 1 : -1, th = col.theta;
  const base = side === 'L' ? col.A : col.B, k = side === 'L' ? col.k : col.kr;
  if (L < 1e-6) return { P: stations(0).map(() => base.slice()), L: 0, k };
  const closedAt = (s) => (side === 'L' ? angleAt(th, s / Lw) : -angleAt(th, 1 - s / Lw));
  const theta = (s) => { const c = closedAt(s); if (e === 0) return c; const w = e ** (1 + (LAG * Math.min(s, L)) / L); return c + w * (openAngle(Math.min(s, L), L, relax) - c); };
  // In-plane outward axis turns from the closing plane toward the radial direction as the lobe opens.
  let ex = mul(col.e1, sg); const ez = col.e2;
  if (e > 0) { const r = mul(sh.out[k], -1), g = unit(mad(r, ez, -dot(r, ez))); let a = Math.atan2(dot(cross(ex, g), ez), dot(ex, g)); ex = rotate(ex, ez, a * smooth(0.12, 1, e)); }
  const e3 = side === 'L' ? col.e3 : mul(col.e3 ?? [0, 0, 0], -1), out = []; let x = 0, z = 0, s = 0, t0 = theta(0); const dmax = Math.max(0.4, Lw / SEG / 2);
  for (const q of stations(L)) {
    while (s < q - 1e-12) { const d = Math.min(q - s, dmax), t1 = theta(s + d), m = (t0 + t1) / 2, c = d * sinc((t1 - t0) / 2); x += c * Math.cos(m); z += c * Math.sin(m); s += d; t0 = t1; }
    const w = e3 ? (1 - e) * (s / Lw) : 0;
    out.push([base[0] + x * ex[0] + z * ez[0] + (w ? w * e3[0] : 0), base[1] + x * ex[1] + z * ez[1] + (w ? w * e3[1] : 0), base[2] + x * ex[2] + z * ez[2] + (w ? w * e3[2] : 0)]);
  }
  return { P: out, L, k };
}

export const lobeThickness = (R, k, u, L) => { const pole = 1 - smooth(4, 46, L); return lerp(lerp(R.th[k], 5.4, smooth(0, 0.3, u)) + 1.0 * smooth(0.72, 1, u), R.th[k] * 0.92, pole); };

/**
 * Writes shelter vertices. eL(v), eR(v) give the opening of each lobe at seam coordinate v.
 * Returns per-lobe mid-surfaces for the route, pack and measurements.
 */
export function shelterPositions(T, R, sh, eL, eR, X, { relax = { L: 0, R: 0 }, relief = null } = {}) {
  const { nf, nl, nb, SR } = T.rowsOf, cols = sh.cols, nC = cols.length, W = (v, p) => { X[3 * v] = p[0]; X[3 * v + 1] = p[1]; X[3 * v + 2] = p[2]; };
  const lip = (L) => Math.min(2.6, 0.22 * L), lobes = {}, closed = cols.map((c) => eL(c.v) === 0 && eR(c.v) === 0);
  // While the seam is letting go, both margins keep the lip direction of the closed seam, so parting them is
  // a pure separation: neither lip can swing through the other.
  const nR0 = nf + nl, still = cols.map((c) => Math.min(eL(c.v), eR(c.v)) < 0.3), seamN = still.some(Boolean) ? (() => {
    const g = (side) => cols.map((c) => lobeColumn(c, side, 0, null, (L) => [Math.max(0, L - lip(L)), L, L + Math.max(0.02 * L, 1e-6)], sh, 0)), A = g('L'), B = g('R');
    const nor = (G, side, c) => { const a = Math.max(0, c - 1), b = Math.min(nC - 1, c + 1), du = sub(G[c].P[2], G[c].P[0]), dv = sub(G[b].P[1], G[a].P[1]); return unit(mul(cross(dv, du), side === 'R' ? -1 : 1)); };
    return cols.map((c, i) => (c.pole ? null : unit(add(nor(A, 'L', i), nor(B, 'R', i)))));
  })() : null;
  for (const side of ['L', 'R']) {
    const eF = side === 'L' ? eL : eR, st = (L) => { const r = lip(L), o = []; for (let i = 0; i <= nf; i++) o.push(((L - r) * i) / nf); for (let i = 1; i <= nl; i++) o.push(L - r + r * Math.sin((i / nl) * (Math.PI / 2))); o.push(L + Math.max(0.02 * L, 1e-6)); return o; };
    const grid = cols.map((c) => lobeColumn(c, side, eF(c.v), null, st, sh, relax[side])), nR = nf + nl + 1;
    // Normals from the mid-surface grid; the ghost row past the margin keeps them continuous with the partner lobe.
    const N = grid.map(() => new Array(nR));
    const at = (c, r) => grid[c].P[r];
    for (let c = 0; c < nC; c++) for (let r = 0; r < nR; r++) {
      if (cols[c].pole) { N[c][r] = sh.out[grid[c].k]; continue; }
      const du = sub(at(c, r + 1), at(c, Math.max(0, r - 1))), dv = sub(at(Math.min(nC - 1, c + 1), Math.min(r, nR)), at(Math.max(0, c - 1), Math.min(r, nR)));
      let n = cross(dv, du); if (side === 'R') n = mul(n, -1); n = unit(n); if (cols[c].len < 30) { const w = smooth(0, 30, cols[c].len); n = unit(add(mul(n, w), mul(sh.out[grid[c].k], (1 - w) * 1.0))); } if (seamN && still[c]) { const w = smooth(0.55, 1, (r <= nf ? ((1 - 0.02) * r) / nf : 1)) * (1 - smooth(0.04, 0.3, eF(cols[c].v))); if (w) n = unit(mix(n, seamN[c], w)); } N[c][r] = n;
    }
    lobes[side] = { grid, N };
    for (let c = 0; c < nC; c++) {
      const { P, L, k } = grid[c], pole = cols[c].pole, bd = mul(sub(sh.lo[k], sh.li[k]), 0.5), hb = 0.62;
      const dir = (s, r) => { const b = pole ? 0 : smooth(0, 13, s); return b >= 1 ? null : b; };
      if (pole && side === 'R') continue; // hinge columns are written once
      const A = sh.mid[k];
      for (let r = 0; r <= nf + nl; r++) {
        const s = r <= nf ? ((L - lip(L)) * r) / nf : L, u = L > 0 ? s / L : r / nf, h = lobeThickness(R, k, L > 0 ? u : 0, L) / 2, n = N[c][r];
        const edge = r <= nf ? 1 : hb + (1 - hb) * Math.cos(((r - nf) / nl) * (Math.PI / 2));
        const b = dir(L > 0 ? (r <= nf ? s : L) : 0), g = relief ? relief(side, c, r) : 0;
        let o, q; // offsets to the outer and inner face
        if (pole) { const f = 1 - (1 - hb) * (r <= nf ? 0.7 * (r / nf) : 0.7 + 0.3 * ((r - nf) / nl)); o = mul(bd, f); q = o; W(T.shelter[r][k], add(add(A, o), mul(cols[c].e2, 0.25 * Math.min(1, r / nf)))); W(T.shelter[SR - r][k], add(sub(A, o), mul(cols[c].e2, 0.25 * Math.min(1, r / nf)))); if (r === nf + nl) for (let j = 1; j < nb; j++) W(T.shelter[nf + nl + j][k], add(add(A, mul(bd, hb * (1 - (2 * j) / nb))), mul(cols[c].e2, 0.25))); continue; }
        const off = b === null ? mul(n, h * edge) : add(mul(bd, (1 - b) * edge), mul(n, b * h * edge));
        if (r > 0) W(T.shelter[r][k], add(mad(P[r], n, g), off)); else W(T.shelter[0][k], sh.lo[k]);
        if (r > 0) W(T.shelter[SR - r][k], sub(P[r], off)); else W(T.shelter[SR][k], sh.li[k]);
        if (r === nf + nl) for (let j = 1; j < nb; j++) W(T.shelter[nf + nl + j][k], add(P[r], mul(off, 1 - (2 * j) / nb)));
      }
    }
  }
  // Closed columns: the two margins are one evaluated contact surface, copied so the faces coincide exactly.
  for (let c = 0; c < nC; c++) if (closed[c] && !cols[c].pole) for (let r = nf + nl; r <= nf + nl + nb; r++) { const a = 3 * T.shelter[r][cols[c].k], b = 3 * T.shelter[r][cols[c].kr]; for (let d = 0; d < 3; d++) X[b + d] = X[a + d]; }
  return lobes;
}
export { spine, LOOP, dist };
