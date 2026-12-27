// Adapted from vendor/study/bud/core/fit.js. New here: `reliefDemand`, `gapDemand`, and the relief's room in `nestingDemand`.
/**
 * Contact fit. Rings are solved from the innermost outward. For each ring:
 *   1. generate the authored pose from the fixed strips outward (order inside the ring holds by construction),
 *   2. raise E where tilted surfaces need more spacing along the half-plane normal,
 *   3. raise D where the ring core or an already solved inner ring needs room,
 *   4. regenerate, until no node asks for more or the pass limit is reached.
 * D and E only grow during one solve and always start from zero, so a pose depends on (request, opening) alone.
 */
import { MJ, BINS, coreRadius, setupRow, heightAt, generateRing, raise, spread, rhat, setOpening, splineAt } from './field.ts';
import { freedom, sampleRing, tightPlaces } from './clearance.ts';
import { outline } from './outline.ts';
import type { FacePad } from './pads.ts';
import { smooth } from './profile.ts';
import type { PackedRequest, Found, Lean, Ring, Row, Seed } from './types.ts';

const TAU = 2 * Math.PI;
const TOL = 0.004;
const RELIEF_TOL = 0.01;     // mm; the bounds themselves are wider than the relief by far more
const GAP_TOL = 0.01;        // mm; how far a measured gap may stay below the clearance
const GAP_PASSES = 12;       // further passes a ring may take for gaps that only measuring finds
const D_REACH = 11;        // displacement fades over this distance, which bounds the slopes it adds
const E_REACH = 13;
export const ROOT = 0.3;          // below this mobility a node counts as part of the fixed root
const E_MAX = 0.9;         // enough for slopes of 58 degrees; steeper surfaces are left to the exact check
const E_STEP = 0.3;        // spacing grows by at most this share per pass: early slopes near the axis are unreliable
const EDGE = 1.4;          // constraints fade out over this distance beyond a margin, so they vary continuously

/** Uniform outward demand where the wound-up inner margins would not fit around the axis. */
function coreDemand(rg: Ring, row: Row, found: Found): boolean {
  if (rg.dir === 0) return false;
  let any = false;
  rg.D2.fill(0);
  for (let q = 1; q <= 40; q++) {
    const s = rg.a + ((rg.maxL - rg.a) * q) / 40;
    setupRow(rg, s, row);
    if (row.Nr < 0.2 || row.R > 4 * coreRadius(row.k0, 0.6 * rg.maxW)) continue;
    let need = 0; let who = 0;
    for (const p of rg.petals) {
      if (s > p.L) continue;
      const w = 0.5 * p.W * outline(s / p.L, p.baseW / p.W, p.taper, p.widths) * (rg.dir > 0 ? 1 - p.bias : 1 + p.bias);
      const r = coreRadius(row.k0, w);
      if (r > need) { need = r; who = p.i; }
    }
    const def = (need - row.R) / row.Nr;
    if (def > TOL && row.ramp > ROOT) {
      any = true;
      for (let j = 0; j < MJ; j++) raise(rg, rg.D2, s, ((j + 0.5) * TAU) / MJ, def / row.ramp);
      if (def > found.core.amount) Object.assign(found.core, { amount: def, id: rg.petals[who].id, s, need, have: row.R });
    }
  }
  if (any) { spread(rg, rg.D2, rg.D, D_REACH); rg.dOn = true; }
  return any;
}

/** Nodes that ended up closer to the axis than the wound layers allow ask the ring to open up. */
function axisDemand(rg: Ring, found: Found): number {
  const { NR, NC, n } = rg;
  let worst = 0;
  for (let i = 0; i < n; i++) for (let j = rg.strip + 1; j < NR; j++) {
    const Nr = rg.nrRow[i * NR + j];
    if (Nr < 0.2) continue;
    const min = rg.k0Row[i * NR + j] + 0.5 * rg.petals[i].t;
    const s = rg.sig[i * NR + j];
    const ramp = smooth((s - rg.a) / (0.13 * rg.maxL));
    if (ramp < ROOT) continue;
    for (let m = 0; m < NC; m++) {
      const at = (i * NR + j) * NC + m;
      const def = (min - rg.rho[at]) / Nr;
      if (def <= 0.02) continue;
      raise(rg, rg.D2, s, rg.phi[at], (1.15 * def) / ramp);
      if (def > worst) worst = def;
      if (def > found.core.amount) Object.assign(found.core, { amount: def, id: rg.petals[i].id, s, need: min, have: rg.rho[at] });
    }
  }
  return worst;
}

/** Extra spacing for sloped surfaces: distance = spacing * cos(slope). */
function slopeDemand(rg: Ring): number {
  const { NR, NC, n } = rg;
  let worst = 0;
  if (rg.dir === 0) return 0;
  for (let i = 0; i < n; i++) for (let j = rg.strip + 1; j < NR; j++) {
    const o = (i * NR + j) * NC;
    const s = rg.sig[i * NR + j];
    const ramp = smooth((s - rg.a) / (0.13 * rg.maxL));
    if (ramp < 0.5) continue;                        // spacing cannot build up right next to the fixed strip
    const jn = j < NR - 1 ? j + 1 : j; const jp = j - 1;
    const on = (i * NR + jn) * NC; const op = (i * NR + jp) * NC;
    const ds = rg.sig[i * NR + jn] - rg.sig[i * NR + jp];
    for (let m = 0; m < NC; m++) {
      const at = o + m;
      const phi = rg.phi[at];
      let covered = 0;
      for (const k of [i + 1, i + n - 1]) {
        if (k % n === i) continue;
        covers(rg, k % n, s, phi, cov);
        for (let e = 0; e < cov.n; e++) if (cov.w[e] > covered) covered = cov.w[e];
      }
      if (covered <= 0) continue;
      const a = m > 0 ? at - 1 : at; const b = m < NC - 1 ? at + 1 : at;
      const hp = (rg.h[b] - rg.h[a]) / (rg.phi[b] - rg.phi[a]);
      const hs = (rg.h[on + m] - rg.h[op + m] - hp * (rg.phi[on + m] - rg.phi[op + m])) / ds;
      const rho = rg.rho[at];
      if (rho < rg.k0Row[i * NR + j] + 0.6 * rg.petals[i].t) continue;       // too close to the axis for a slope to mean anything; see axisDemand
      let bend = 0;                                    // chord sag added by everything except the shared spacing
      const f0 = rg.h[at] - rg.S[at];
      if (m > 0 && m < NC - 1) {
        const u = (phi - rg.phi[a]) / (rg.phi[b] - rg.phi[a]);
        bend = Math.abs((1 - u) * (rg.h[a] - rg.S[a]) + u * (rg.h[b] - rg.S[b]) - f0) / 4;
      }
      if (j < NR - 1) {
        const fp = (rg.h[b] - rg.S[b] - rg.h[a] + rg.S[a]) / (rg.phi[b] - rg.phi[a]);
        const u = (s - rg.sig[i * NR + jp]) / ds;
        const f1 = rg.h[op + m] - rg.S[op + m] - fp * (rg.phi[op + m] - phi); const f2 = rg.h[on + m] - rg.S[on + m] - fp * (rg.phi[on + m] - phi);
        bend += Math.abs((1 - u) * f1 + u * f2 - f0) / 4;
      }
      const ps = (rg.S[b] - rg.S[a]) / (rg.phi[b] - rg.phi[a]);
      const sec = Math.sqrt((1 + (hp / rho) ** 2 + hs * hs) / (1 + (ps / rho) ** 2));   // the spacing already allows for its own tilt
      const need = sec + (1.5 * bend) / rg.gapRow[i * NR + j] - 1;
      if (need <= 0.004) continue;
      const have = rg.eOn ? ramp * splineAt(rg, rg.E, s, phi) : 0;
      const def = Math.min(E_MAX, need) * covered - have;
      if (rg.pads) {
        // With relief, what lies between the sheets decides whether this much is needed; see reliefDemand.
        rg.pads.sec[at] = sec;
        rg.pads.slope[at] = Math.max(0, def);
        continue;
      }
      if (def > 0.015) { worst = Math.max(worst, def); raise(rg, rg.E2, s, phi, Math.min(E_STEP, def) / ramp); }
    }
  }
  return worst;
}

/** Room asked for on a face of sheet i, at the place `covers` last found (entry e). */
function roomAt(rg: Ring, face: FacePad | null, i: number, e: number): number {
  if (!face) return 0;
  const { NC } = rg, o0 = (i * rg.NR + cov.j) * NC, o1 = o0 + NC, u = cov.u, f = cov.phi[e];
  const phi = (m: number): number => rg.phi[o0 + m] * (1 - u) + rg.phi[o1 + m] * u;
  let lo = 0, hi = NC - 1;
  while (hi - lo > 1) { const m = (lo + hi) >> 1; if (phi(m) <= f) lo = m; else hi = m; }
  const a = phi(lo), t = Math.min(1, Math.max(0, (f - a) / (phi(hi) - a)));
  const p = 2 * (cov.j + u), q = 2 * (lo + t), j = Math.min(2 * rg.NR - 3, Math.floor(p)), m = Math.min(2 * NC - 3, Math.floor(q));
  const y = p - j, x = q - m, c = j * (2 * NC - 1) + m, d = c + 2 * NC - 1, { room } = face;
  return (1 - y) * ((1 - x) * room[c] + x * room[c + 1]) + y * ((1 - x) * room[d] + x * room[d + 1]);
}

/** The same at node (j, m) of the sheet's own grid. */
const roomOf = (rg: Ring, face: FacePad | null | undefined, j: number, m: number): number => (face ? face.room[2 * (j * (2 * rg.NC - 1) + m)] : 0);

/**
 * The lifts of the height field already make room for relief, more than enough beside a ridge. So the
 * plain rule of slopeDemand, which only looks at one sheet's slope, would ask for the same room twice.
 * Here both petals are looked at: what lies between them, against thickness, clearance and the bounds
 * of the two faces at that place. Only a real shortfall makes the spacing grow, and where neither
 * face has relief never by more than the plain rule asks.
 */
function reliefDemand(rg: Ring): number {
  const { NR, NC, n, pads } = rg;
  let worst = 0;
  if (!pads || rg.dir === 0) return 0;
  // The strip cannot move, but relief on it can still be too tall for its neighbours, and that has to be said.
  for (let i = 0; i < n; i++) for (let j = 0; j < NR; j++) {
    const s = rg.sig[i * NR + j];
    const row = setupRow(rg, s, rg.row2);
    for (let m = 0; m < NC; m++) {
      const at = (i * NR + j) * NC + m, phi = rg.phi[at];
      for (let k = 0; k < n; k++) {
        if (k === i || !covers(rg, k, s, phi, cov)) continue;
        for (let e = 0; e < cov.n; e++) {
          const gap = rg.h[at] - heightAt(rg, row, rg.EXT * n + k, cov.phi[e]);
          const mine = pads.petals[i], other = pads.petals[k];
          const room = gap > 0 ? roomOf(rg, mine.inner, j, m) + roomAt(rg, other.outer, k, e) : roomOf(rg, mine.outer, j, m) + roomAt(rg, other.inner, k, e);
          const flat = ((row.gap - row.sag) * (0.5 * (rg.petals[i].t + rg.petals[k].t) + rg.clearance)) / (rg.total / n);
          const expected = (flat + Math.max(row.sag, room)) * pads.sec[at], short = expected - Math.abs(gap);
          if (short <= RELIEF_TOL) continue;
          if (row.ramp < ROOT) {
            if (room > 0 && short > rg.root.amount) Object.assign(rg.root, { amount: short, inner: rg.petals[gap > 0 ? k : i].id, outer: rg.petals[gap > 0 ? i : k].id, ring: rg, at, s: rg.srow[i * NR + j] / rg.petals[i].L, expected, observed: Math.abs(gap) });
            continue;
          }
          const def = Math.min((cov.w[e] * short) / row.gap, room > 0 ? E_MAX : pads.slope[at]);
          if (def <= 0.015) continue;
          worst = Math.max(worst, def);
          raise(rg, rg.E2, s, phi, Math.min(E_STEP, def) / row.ramp);
        }
      }
    }
  }
  return worst;
}

/** Project a half-plane point into the field of a ring. Result: P.s, P.h. */
const P = { s: 0, h: 0 };
function project(rg: Ring, rho: number, z: number, rh: number): void {
  const pr = rg.profile;
  let best = 1e30; let s = 0;
  const n = pr.n;
  for (let i = 0; i <= n; i += 4) {
    const d = (rh * pr.R[i] - rho) ** 2 + (pr.Z[i] - z) ** 2;
    if (d < best) { best = d; s = i <= 4 ? (i / 4) * pr.a : pr.a + (i - 4) * pr.hb; }
  }
  const o = rg.row2.pr; rg.row2.owner = null;
  for (let it = 0; it < 5; it++) {
    pr.at(s, o);
    const dx = rho - rh * o.R; const dz = z - o.Z;
    const e = dx * o.st + dz * o.ct;
    const h = dx * o.ct - dz * o.st;
    P.h = h;
    if (Math.abs(e) < 1e-4) break;
    const g = Math.max(0.3, rh * o.st * o.st + o.ct * o.ct - o.kap * h);
    s += Math.max(-3, Math.min(3, e / g));
    if (s < 0) s = 0; if (s > rg.sMax) s = rg.sMax;
  }
  P.s = s;
}

/** Row index interval and weight for arc length s in petal i of a solved ring. */
function covers(rg: Ring, i: number, s: number, phi: number, out: Cover): number {
  const { NR, NC } = rg;
  const b = i * NR; const sg = rg.sig;
  const last = sg[b + NR - 1];
  if (s > last + EDGE) return 0;
  let j = 0;
  if (s >= last) j = NR - 2;
  else { let lo = 0; let hi = NR - 1; while (hi - lo > 1) { const m = (lo + hi) >> 1; if (sg[b + m] <= s) lo = m; else hi = m; } j = lo; }
  const u = Math.min(1, (s - sg[b + j]) / (sg[b + j + 1] - sg[b + j]));
  const o0 = (b + j) * NC; const o1 = o0 + NC;
  const l = rg.phi[o0] * (1 - u) + rg.phi[o1] * u;
  const r = rg.phi[o0 + NC - 1] * (1 - u) + rg.phi[o1 + NC - 1] * u;
  const rho = rg.rho[o0 + rg.half] * (1 - u) + rg.rho[o1 + rg.half] * u;
  // the azimuth copy whose centre is nearest, plus its neighbours when the sheet wraps
  const c = 0.5 * (l + r);
  let w = 0;
  const m0 = Math.round((phi - c) / TAU);
  const wrap = Math.ceil((r - l) / (2 * TAU));
  out.n = 0; out.j = j; out.u = u;
  for (let m = m0 - wrap; m <= m0 + wrap; m++) {
    const f = phi - TAU * m;
    const depth = Math.min((Math.min(f - l, r - f)) * rho, last - s);
    if (depth <= -EDGE) continue;
    w = depth >= 0 ? 1 : smooth(1 + depth / EDGE);
    out.phi[out.n] = f; out.w[out.n] = w; out.n++;
  }
  return out.n;
}
interface Cover { n: number; j: number; u: number; phi: Float64Array; w: Float64Array }
const cov: Cover = { n: 0, j: 0, u: 0, phi: new Float64Array(16), w: new Float64Array(16) };

/** Range of h per petal and sigma bin, widened by one bin; used to skip nodes that are clearly on the right side. */
function heightRange(rg: Ring): void {
  const { NR, NC, n, lo, hi } = rg;
  lo.fill(1e30); hi.fill(-1e30);
  const f = BINS / rg.sMax;
  for (let i = 0; i < n; i++) for (let j = 0; j < NR; j++) {
    let a = 1e30; let b = -1e30;
    const o = (i * NR + j) * NC;
    for (let m = 0; m < NC; m++) { const v = rg.h[o + m]; if (v < a) a = v; if (v > b) b = v; }
    // a row counts for every bin up to its neighbours, so the ranges have no holes between rows
    const s0 = j > 0 ? rg.sig[i * NR + j - 1] : 0; const s1 = j < NR - 1 ? rg.sig[i * NR + j + 1] : rg.sig[i * NR + j] + 2 * EDGE;
    const q1 = Math.min(BINS - 1, (s1 * f) | 0);
    for (let q = Math.max(0, (s0 * f) | 0); q <= q1; q++) { const c = i * BINS + q; if (a < lo[c]) lo[c] = a; if (b > hi[c]) hi[c] = b; }
  }
}

/**
 * Room that ring `out` has to give to the solved ring `inn`. Both directions are tested: inner nodes against the outer
 * petals and outer nodes against the inner petals.
 */
function nestingDemand(out: Ring, inn: Ring, found: Found, record: boolean): number {
  const c = out.clearance;
  let worst = 0;
  const relief = (out.pads?.most ?? 0) + (inn.pads?.most ?? 0);
  const step = (nodes: Ring, field: Ring, sign: 1 | -1): void => {
    const { NR, NC, n } = nodes;
    const reach = 1.9 * (0.5 * (nodes.tMax + field.tMax) + c + 0.03 + relief);
    for (let i = 0; i < n; i++) {
      const tn = nodes.petals[i].t;
      for (let j = nodes.strip; j < NR; j++) for (let m = 0; m < NC; m++) {
        const at = (i * NR + j) * NC + m;
        const phi = nodes.phi[at];
        const rh = rhat(field.rx, field.ry, phi);
        project(field, nodes.rho[at], nodes.z[at], rh);
        const s = P.s; const h = P.h;
        const bin = Math.min(BINS - 1, (s * BINS / field.sMax) | 0);
        let row: Row | null = null;
        for (let k = 0; k < field.n; k++) {
          // sign +1: node must stay below (inside) the field petals; -1: above (outside)
          if (sign > 0 ? h < field.lo[k * BINS + bin] - reach : h > field.hi[k * BINS + bin] + reach) continue;
          if (!covers(field, k, s, phi, cov)) continue;
          const q = field.petals[k];
          if (!row) { row = setupRow(field, s, field.row2); row.owner = field; }
          for (let e = 0; e < cov.n; e++) {
            const f = cov.phi[e];
            const hk = heightAt(field, row, field.EXT * field.n + k, f);
            const gap = sign * (hk - h);
            let req = 0.5 * (tn + q.t) + c + 0.03;
            if (relief > 0) {
              const own = nodes.pads?.petals[i], other = field.pads?.petals[k];
              const face = sign > 0 ? own?.outer : own?.inner;
              // The 0.03 is for facets, and relief is not put on facets.
              req += Math.max(0, roomOf(nodes, face, j, m) + roomAt(field, (sign > 0 ? other?.inner : other?.outer) ?? null, k, e) - 0.03);
            }
            if (gap > 1.8 * req) continue;
            const h2 = heightAt(field, row, field.EXT * field.n + k, f + 0.02);
            const sl = (h2 - hk) / (0.02 * Math.max(1, row.R));
            const def = req * Math.sqrt(1 + sl * sl) - gap;
            let sd = s; let rp = row.ramp;
            if (sign < 0) { sd = nodes.sig[i * NR + j]; rp = smooth((sd - out.a) / (0.13 * out.maxL)); }
            const inner = sign > 0 ? nodes : field; const ii = sign > 0 ? i : k; const oi = sign > 0 ? k : i;
            const have = out.dOn ? splineAt(out, out.D, sd, phi) : 0;
            const d = cov.w[e] * (def + have * rp) - have * rp;
            if (d <= TOL) continue;
            if (record) {
              if (d > found.left.amount) Object.assign(found.left, { amount: d, inner: inner.petals[ii].id, outer: out.petals[oi].id, at: at, ring: nodes, expected: req, observed: gap, s: nodes.srow[i * NR + j] / nodes.petals[i].L });
              continue;
            }
            if (rp < ROOT) {
              // next to the fixed strip nothing may move; the shortfall is reported, not hidden
              if (def > out.root.amount) Object.assign(out.root, { amount: def, inner: inner.petals[ii].id, outer: out.petals[oi].id, ring: nodes, at, s: nodes.srow[i * NR + j] / nodes.petals[i].L, expected: req, observed: gap });
              continue;
            }
            if (d > worst) worst = d;
            const total = have + d / rp;
            raise(out, out.D2, sd, phi, d / rp);
            if (total * rp > out.demand.amount) Object.assign(out.demand, { amount: total * rp, inner: inner.petals[ii].id, outer: out.petals[oi].id, ring: nodes, at, s: nodes.srow[i * NR + j] / nodes.petals[i].L, expected: req, observed: gap });
          }
        }
      }
    }
  };
  step(inn, out, 1);
  step(out, inn, -1);
  return worst;
}

/**
 * What the rules above miss: measures the gaps on the smooth surface with the relief's bounds on it and
 * asks for the rest where one falls short. The last measurement stays in `rg.tight`.
 */
function gapDemand(rg: Ring, inner: readonly Ring[], record: boolean): number {
  sampleRing(rg);
  rg.tight = { amount: 0 };
  let worst = 0;
  for (const t of tightPlaces(rg, inner, rg.asked - GAP_TOL)) {
    const short = rg.asked - t.gap, own = t.ringA === t.ringB;
    if (short > rg.tight.amount) {
      const skin = t.ringA.skins![t.petalA];
      rg.tight = {
        amount: short, inner: t.ringA.petals[t.petalA].id, outer: t.ringB.petals[t.petalB].id, ring: t.ringA, at: skin.node[t.a],
        s: skin.s[Math.floor(t.a / skin.columns)] / skin.s[skin.rows - 1], expected: rg.asked, observed: t.gap,
      };
    }
    if (record) continue;
    // The place on this ring: its spacing grows for two of its own sheets, and all of it moves out for a sheet inside.
    const mine = t.ringA === rg ? { petal: t.petalA, sample: t.a } : { petal: t.petalB, sample: t.b };
    const ramp = freedom(rg, mine.petal, mine.sample);
    if (ramp < ROOT || (own && rg.dir === 0)) continue;
    const at = rg.skins![mine.petal].node[mine.sample], s = rg.sig[Math.floor(at / rg.NC)];
    worst = Math.max(worst, short);
    if (own) raise(rg, rg.E2, s, rg.phi[at], Math.min(E_STEP, short / rg.gapRow[Math.floor(at / rg.NC)]) / ramp);
    else raise(rg, rg.D2, s, rg.phi[at], short / ramp);
  }
  return worst;
}

/** The node of a ring that its neighbours pushed furthest from where its sheet would lie alone. */
export function furthest(rg: Ring): { amount: number; at: number } {
  const most = { amount: 0, at: 0 };
  for (let q = 0; q < rg.h.length; q++) {
    const d = Math.abs(rg.h[q] - rg.S[q] - rg.alone[q]);
    if (d > most.amount) { most.amount = d; most.at = q; }
  }
  return most;
}

/** Start from demands found by an earlier exact check. */
function plant(rg: Ring, list: readonly Seed[]): void {
  rg.D2.fill(0); rg.E2.fill(0);
  let d = 0; let e = 0;
  for (const q of list) { if (q.kind === 'D') { raise(rg, rg.D2, q.s, q.phi, q.value); d++; } else { raise(rg, rg.E2, q.s, q.phi, q.value); e++; } }
  if (d) { spread(rg, rg.D2, rg.D, D_REACH); rg.dOn = true; }
  if (e) { spread(rg, rg.E2, rg.E, E_REACH); rg.eOn = true; }
}

/**
 * Turn crossing triangles into extra room: spacing between petals of one ring, displacement of the outer ring otherwise.
 * `nodes` lists {ringA, ringB, petalA, petalB, atA, atB} with grid nodes of the crossing triangles.
 */
export function seedsFrom(rings: readonly Ring[], nodes: readonly { ringA: number; atA: number; ringB: number; atB: number }[], old: Seed[][] | null): Seed[][] | null {
  const seeds: Seed[][] = old || rings.map(() => []);
  let added = 0;
  const done = new Set<string>();
  for (const c of nodes) {
    const r = Math.min(c.ringA, c.ringB);
    const rg = rings[r];
    const at = c.ringA === r ? c.atA : c.atB;
    const s = rg.sig[Math.floor(at / rg.NC)]; const phi = rg.phi[at];
    const kind = c.ringA === c.ringB ? 'E' : 'D';
    const key = `${r}|${kind}|${Math.round(s / 2)}|${Math.round(phi * 4)}`;
    if (done.has(key)) continue;
    done.add(key);
    const ramp = smooth((s - rg.a) / (0.13 * rg.maxL));
    if (ramp < 0.1) continue;
    const coef = kind === 'E' ? rg.E : rg.D;
    const have = splineAt(rg, coef, s, phi);
    seeds[r].push({ kind, s, phi, value: have + (kind === 'E' ? 0.2 : 0.15) });
    added++;
  }
  return added ? seeds : null;
}

/** Solve all rings for one opening. Returns fit diagnostics; geometry stays in the ring arrays. */
export function solveRings(rings: readonly Ring[], request: PackedRequest, opening: number, lean: Lean, seeds: Seed[][] | null = null): Found {
  const { enabled, iterations, maxOffset } = request.fit;
  const found: Found = { core: { amount: 0 }, left: { amount: 0 }, passes: 0, converged: true, stopped: false };
  // Dense relief can make the spacing chase itself: more of it steepens the sheets, and steeper petals
  // come closer. Nothing shrinks again, so past the budget the answer is known. Bare buds go on as the prototype does.
  const spent = (rg: Ring): boolean => rg.skins !== null && furthest(rg).amount > maxOffset;
  for (let r = rings.length - 1; r >= 0; r--) {
    const rg = rings[r];
    setOpening(rg, opening, lean);
    rg.row2.owner = null;
    rg.demand = { amount: 0 }; rg.root = { amount: 0 }; rg.tight = { amount: 0 };
    // Once given up, the rings that are left are only laid out, so that there is something to look at.
    const fitted = enabled && !found.stopped;
    if (fitted) coreDemand(rg, rg.row2, found);
    if (seeds && seeds[r]) plant(rg, seeds[r]);
    rg.row2.owner = null;
    generateRing(rg);
    heightRange(rg);
    found.passes++;
    const inner = rings.slice(r + 1);
    if (!fitted) { if (rg.skins && !enabled) gapDemand(rg, inner, true); continue; }
    let done = false, measured = 0;
    for (let it = 0; it < iterations + measured; it++) {
      let w = 0;
      rg.D2.fill(0); rg.E2.fill(0);
      if ((rg.shaped || rg.dOn || rg.pads) && rg.n > 1) {
        rg.row2.owner = null; rg.pads?.sec.fill(1); rg.pads?.slope.fill(0); w = slopeDemand(rg);
        if (rg.pads) w = Math.max(w, reliefDemand(rg));
        if (w > 0) rg.eOn = true;
      }
      let d = rg.dir === 0 ? 0 : axisDemand(rg, found);
      rg.row2.owner = null;
      for (let q = r + 1; q < rings.length; q++) d = Math.max(d, nestingDemand(rg, rings[q], found, false));
      if (d > 0) rg.dOn = true;
      if (w <= 0 && d <= 0) {
        if (!rg.skins || measured >= GAP_PASSES || !(gapDemand(rg, inner, false) > 0)) { done = true; break; }
        measured++;
        if (rg.E2.some((x) => x > 0)) { w = 1; rg.eOn = true; }
        if (rg.D2.some((x) => x > 0)) { d = 1; rg.dOn = true; }
      }
      if (d > 0) spread(rg, rg.D2, rg.D, D_REACH, rg.add);
      if (w > 0) spread(rg, rg.E2, rg.E, E_REACH, rg.add);
      rg.row2.owner = null;
      generateRing(rg);
      heightRange(rg);
      found.passes++;
      if (spent(rg)) { found.stopped = true; break; }
    }
    if (found.stopped) continue;
    if (!done) {
      for (let q = r + 1; q < rings.length; q++) nestingDemand(rg, rings[q], found, true);
      if (found.left.amount > 0.03) found.converged = false;
    }
    if (rg.skins && (!done || measured >= GAP_PASSES)) gapDemand(rg, inner, true);
  }
  return found;
}
