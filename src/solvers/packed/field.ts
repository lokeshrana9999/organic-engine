// Adapted from vendor/study/bud/core/field.js. New here: every sheet also stands off the ones below it
// by the room their relief needs at that very place (reliefLift). Without relief the arithmetic, and
// so every bit of the result, is the prototype's.
/**
 * Ring field: every sheet of a ring is a height function h(sigma, phi) over one shared ring profile.
 * sigma is arc length along the profile, phi the azimuth, h the offset along the half-plane normal.
 *
 *   rho = rhat(phi) * R(sigma) + h * Nrho        z = Z(sigma) + h * Nz
 *
 * Petals of a ring are ordered in every column (sigma, phi). The order is kept by construction:
 *   h_J = S(phi - c_J) + E * (S(phi - c_J) + lift) + up_J - down_J + D
 * S is increasing and shared, so equal columns differ by S(x) - S(x - gapAngle). `up_J` is a running p-norm over
 * the sheets at or below J, `down_J` one over the sheets at or above J, so both are monotone in the order.
 * D (outward displacement) and E (extra spacing) are non-negative splines shared by the ring.
 */
import { envelope, outline, widestAt } from './outline.ts';
import { padAt } from './pads.ts';
import { ringProgress } from './params.ts';
import { DEG, smooth, Profile, closedPitch, openPitch, samplePitch, keepOutside, type Pitch } from './profile.ts';
import type { PackedRequest, Lean, RingSheet, Ring, Row, Swap } from './types.ts';

export const MI = 13;      // spline coefficients along sigma
export const MJ = 24;      // spline coefficients around phi
export const BINS = 40;    // height ranges per petal along sigma, used to skip clear nodes
const TAU = 2 * Math.PI;
const REACH = 2.2;         // shape fields fade out at this multiple of the half width
const FADE = REACH - 1;
const ROLL0 = 0.5;
const ROLL_FADE = 0.7;
const CURL0 = 0.62;

const SHARE = 0.22;        // share of the budget that a shape may claim from its neighbours in the closed pack

const cupProfile = (q: number): number => {
  if (q <= 1) return q * q;
  if (q >= REACH) return 0;
  const t = (q - 1) / FADE; const t2 = t * t; const t3 = t2 * t;
  return 2 * t3 - 3 * t2 + 1 + 2 * FADE * (t3 - 2 * t2 + t);
};
const rollProfile = (q: number): number => {
  if (q <= ROLL0) return 0;
  if (q <= 1) { const r = (q - ROLL0) / (1 - ROLL0); return r * r; }
  const t = (q - 1) / ROLL_FADE;
  if (t >= 1) return 0;
  const t2 = t * t; const t3 = t2 * t;
  return 2 * t3 - 3 * t2 + 1 + (2 * ROLL_FADE / (1 - ROLL0)) * (t3 - 2 * t2 + t);
};
const plateau = (q: number): number => (q <= 1 ? 1 : q >= REACH ? 0 : 1 - smooth((q - 1) / FADE));

/** Static data of one ring for a request. Depends on counts, dimensions and shape values, not on opening. */
function makeRing(request: PackedRequest, ringIndex: number): Ring {
  const g = request.rings[ringIndex];
  const n = g.count;
  const { along, across, strip } = request.resolution;
  const NR = along + 1;
  const NC = across + 1;
  const half = across / 2;
  const a = g.petal.attachLength;
  const rx = request.base.radiusX; const ry = request.base.radiusY;
  const rm = Math.sqrt(rx * ry);
  const petals: RingSheet[] = [];
  for (let i = 0; i < n; i++) {
    const id = `${g.id}P${i}`;
    const o = request.petals[id] || {};
    const pick = (k: keyof typeof o, d: number): number => o[k] ?? d;
    const L = g.petal.length * pick('lengthScale', 1);
    const W = g.petal.width * pick('widthScale', 1);
    const t = pick('thickness', g.petal.thickness);
    const bias = 0.35 * pick('sideBias', 0);
    petals.push({
      id, i, L, W, t, bias,
      baseW: Math.min(g.petal.baseWidth, W), taper: g.petal.taper, ...(g.petal.widths ? { widths: g.petal.widths } : {}),
      cup: pick('cup', 0) * DEG, roll: pick('edgeRoll', 0) * DEG, curl: pick('tipCurl', 0) * DEG,
      hold: pick('hold', 0),
      phi: (g.angularOffset + (360 * i) / n + pick('azimuthShift', 0)) * DEG,
      phiNominal: (g.angularOffset + (360 * i) / n) * DEG, c: 0,
    });
  }
  const c = request.clearance;
  let total = 0;
  const cum: number[] = [];
  for (let i = 0; i < n; i++) { cum.push(total); total += 0.5 * (petals[i].t + petals[(i + 1) % n].t) + c; }
  let mean = 0;
  for (let i = 0; i < n; i++) { petals[i].c = petals[0].phiNominal + (TAU * cum[i]) / total; mean += petals[i].c - petals[i].phi; }
  for (const p of petals) p.c -= mean / n;

  const maxL = Math.max(g.petal.length, ...petals.map((p) => p.L));
  const maxW = Math.max(...petals.map((p) => p.W));
  const sMax = maxL * 1.08 + 3;
  const closed = closedPitch(g);
  const z0 = request.base.height * Math.sqrt(Math.max(0, 1 - (g.radius / rm) ** 2)) - 0.6;
  let ovalSec = 1;
  for (let k = 0; k < 90; k++) {
    const h = 1e-4; const f = (k * TAU) / 90;
    const d = (rhat(rx, ry, f + h) - rhat(rx, ry, f - h)) / (2 * h) / rhat(rx, ry, f);
    ovalSec = Math.max(ovalSec, Math.sqrt(1 + d * d));
  }

  const tMax = Math.max(...petals.map((p) => p.t));
  const pitchOpen = closed.error ? new Float64Array(0) : samplePitch(openPitch(g), a, sMax);

  const rest = new Float64Array(n * NR * NC);       // signed cross-spine arc length of each node
  const srow = new Float64Array(n * NR);
  const N = n * NR * NC;
  const EXT = 3;
  const ext = 2 * EXT * n + n;
  const extI = new Int32Array(ext); const extPhi = new Float64Array(ext); const extC = new Float64Array(ext);
  for (let k = 0; k < ext; k++) {
    const w = Math.floor(k / n) - EXT; const i = k % n;
    extI[k] = i; extPhi[k] = petals[i].phi + TAU * w; extC[k] = petals[i].c + TAU * w;
  }
  return {
    index: ringIndex, id: g.id, g, n, petals, rx, ry, rm, NR, NC, half, along, across, strip, a,
    dir: g.overlapDirection, total, clearance: c, sMax, maxL, minL: Math.min(...petals.map((p) => p.L)), maxW, z0, ovalSec,
    tMax, asked: c,
    profileError: closed.error || null,
    profile: closed.error ? NO_PROFILE : new Profile(samplePitch(closed.theta, a, sMax), pitchOpen, a, sMax, g.radius, z0),
    thetaClosed: closed.theta ?? (() => 0), pitchOpen, wrap: new Float64Array(TABLE + 2).fill(1), rowStep: stepTable(maxL, a, along - strip, sMax),
    rest, srow, EXT, extI, extPhi, extC, swaps: null,
    sig: new Float64Array(n * NR), gapRow: new Float64Array(n * NR), k0Row: new Float64Array(n * NR), nrRow: new Float64Array(n * NR), phi: new Float64Array(N), h: new Float64Array(N), own: new Float64Array(N), pin: new Float64Array(N), alone: new Float64Array(N), S: new Float64Array(N),
    rho: new Float64Array(N), z: new Float64Array(N), x: new Float64Array(N), y: new Float64Array(N), nrm: new Float64Array(3 * N),
    D: new Float64Array(MI * MJ), E: new Float64Array(MI * MJ), D2: new Float64Array(MI * MJ), E2: new Float64Array(MI * MJ), add: new Float64Array(MI * MJ), dOn: false, eOn: false,
    row: makeRow(n), row2: makeRow(n),
    lo: new Float64Array(n * BINS), hi: new Float64Array(n * BINS), p: 0, cupA: new Float64Array(n), rollA: new Float64Array(n), curlA: new Float64Array(n), shaped: false,
    lean: { amount: 0, cx: 1, cy: 0, z0: 0, z1: 1 }, fit: request.fit.enabled, give: SHARE * request.fit.maxOffset,
    demand: { amount: 0 }, root: { amount: 0 }, pads: null, skins: null, tight: { amount: 0 },
  };
}

/** Stands in where the closed curve cannot be reached; such a ring is refused before it is used. */
const NO_PROFILE = new Profile(new Float64Array(177), new Float64Array(177), 1, 2, 0, 0);

const TABLE = 128;
const NECK = 0.22;         // the axis shifts within this top share of the pack, or over three times the shift if that is more
const CURVE_ALLOWANCE = 0.012;
/** Values of f on [0, sMax]; the functions behind it are too slow to call for every row in every pass. */
function table(f: Pitch, sMax: number): Float64Array { const t = new Float64Array(TABLE + 2); for (let i = 0; i < TABLE + 2; i++) t[i] = f((i * sMax) / TABLE); return t; }
function tableAt(t: Float64Array, sMax: number, s: number): number { const q = Math.min(TABLE, Math.max(0, (s / sMax) * TABLE)); const i = q | 0; return t[i] + (q - i) * (t[i + 1] - t[i]); }
/** Station of row fraction u in [0,1] along the free part of a sheet: rows are closer together in the outer part, where the pack is tightest. */
const ROW_A = 0.28; const ROW_B = 0.36; const ROW_C = 0.6;
const rowSum = (u: number): number => { const t = (u - ROW_A) / ROW_B; return u - ROW_C * (t <= 0 ? 0 : t < 1 ? ROW_B * t * t * t * (1 - 0.5 * t) : u - ROW_A - 0.5 * ROW_B); };
const ROW_ALL = rowSum(1);
const rowAt = (u: number): number => rowSum(u) / ROW_ALL;
const rowSlope = (u: number): number => (1 - ROW_C * smooth((u - ROW_A) / ROW_B)) / ROW_ALL;
/** Distance between neighbouring rows at arc length s. */
function stepTable(L: number, a: number, cells: number, sMax: number): Float64Array {
  return table((s) => {
    const x = Math.min(1, Math.max(0, (s - a) / (L - a)));
    let u = x; for (let i = 0; i < 20; i++) u = Math.min(1, Math.max(0, u - (rowAt(u) - x) / rowSlope(u)));
    return ((L - a) / cells) * rowSlope(u);
  }, sMax);
}

/** Rows and columns of every sheet in arc length. On the inner side all facets of the closed pack turn by the same angle. */
function layRows(rg: Ring): void {
  const { NR, NC, half, along, strip, a, g } = rg;
  for (const p of rg.petals) {
    const Lm = p.L - 0.5 * p.t;                      // the rounded rim adds the last half thickness
    for (let j = 0; j < NR; j++) {
      const s = j <= strip ? (a * j) / strip : a + (Lm - a) * rowAt((j - strip) / (along - strip));
      rg.srow[p.i * NR + j] = s;
      const w = 0.5 * p.W * outline(s / Lm, p.baseW / p.W, p.taper, p.widths);
      const q = j <= strip ? 1 : tableAt(rg.wrap, rg.sMax, s);
      for (let m = 0; m < NC; m++) {
        let v = (m - half) / half;
        if (v * g.overlapDirection < 0 && q < 1) { const x = 1 - Math.abs(v) * (1 - q); v = (Math.sign(v) * (1 - x * x)) / (1 - q * q); }
        const side = w * (1 + (v >= 0 ? p.bias : -p.bias));
        const mid = (side * side) / (side + 0.5 * p.t);
        rg.rest[(p.i * NR + j) * NC + m] = v * mid;
      }
    }
  }
}

/** Widest inner half (the half that lies toward the axis) of any sheet at arc length s. */
function innerWidth(rg: Ring, s: number): number {
  let w = 0;
  for (const p of rg.petals) w = Math.max(w, 0.5 * p.W * outline(Math.min(1, s / p.L), p.baseW / p.W, p.taper, p.widths) * (1 - rg.dir * p.bias) * (1 - smooth((s - p.L) / 3)));
  return w;
}

/** Distance from the axis at which the inner margin ends when a half width w is wound inward from radius R. */
function woundMargin(k0: number, R: number, w: number): number {
  const at = { k0, R, Nr: 1, kR: pitchFactor(k0, R) };
  const n = 14; let x = 0; let rho = R;
  for (let i = 0; i < n; i++) {
    const guess = w / n / Math.sqrt(rho * rho + at.kR * at.kR);
    const next = R + spacing(at, x - guess);
    const step = (guess * (w / n)) / Math.hypot(rho - next, (0.5 * (rho + next)) * guess);
    x -= step; rho = Math.max(0.3 * k0, R + spacing(at, x));
  }
  return rho;
}
/** Profile radius that winds a half width w up to `margin`. */
function woundRadius(k0: number, w: number, margin: number): number {
  if (k0 === 0) return margin;
  let lo = margin; let hi = Math.sqrt(2 * k0 * w + margin * margin) + 0.4;
  for (let i = 0; i < 14; i++) { const m = 0.5 * (lo + hi); if (woundMargin(k0, m, w) < margin) lo = m; else hi = m; }
  return 0.5 * (lo + hi);
}

/**
 * Closed profiles of all rings, without petal edits. Each profile keeps to the authored curve and stops where the wound
 * inner margins reach the axis, so the tip is as tight as thickness and clearance allow. Spacing and profile depend on
 * each other, so this takes a few rounds. Room for inner rings and for petal edits is left to the fit, which counts it.
 */
interface Shape { theta: Pitch; wrap: Float64Array; sMax: number }
export interface ShapeCache { key?: string; shapes?: Shape[] | null }

function tighten(request: PackedRequest): Shape[] | null {
  const rings = request.rings.map((_, i) => makeRing({ ...request, petals: {} }, i));
  if (rings.some((rg) => rg.profileError)) return null;
  const shapes: Shape[] = [];
  for (let round = 0; round < 4; round++) {
    const lean = leanOf(request, rings, 1);
    rings.forEach((rg, r) => {
      rg.profile.setProgress(0);
      const w = table((s) => innerWidth(rg, s), rg.sMax);
      // Spacing as in setupRow, but with a fixed allowance for curvature along the spine: the profile must not chase its own bends.
      const k = table((s) => {
        if (rg.dir === 0) return 0;
        const pr = rg.profile.at(s); const ds = tableAt(rg.rowStep, rg.sMax, s);
        const dv = ((2 * tableAt(w, rg.sMax, s)) / rg.across) * (2 / (1 + tableAt(rg.wrap, rg.sMax, s)));
        return (leanSec(lean, pr, 1) * rg.ovalSec * (rg.total + rg.n * ((dv * dv) / (6.5 * Math.max(2, pr.R)) + ds * ds * CURVE_ALLOWANCE))) / TAU;
      }, rg.sMax);
      const margin = table((s) => innerLimit(tableAt(k, rg.sMax, s)), rg.sMax);
      const floor = new Float64Array(TABLE + 2);
      for (let i = 0; i <= TABLE; i += 2) {
        const v = tableAt(w, 1, i / TABLE); const mid = (v * v) / (v + 0.5 * rg.tMax);     // the rounded rim adds the rest
        floor[i] = woundRadius(k[i], mid, margin[i]);
        if (i > 0) floor[i - 1] = 0.5 * (floor[i] + floor[i - 2]);
      }
      floor[TABLE + 1] = floor[TABLE];
      for (let pass = 0; pass < 12; pass++) for (let i = 1, last = floor[0]; i <= TABLE; i++) { const v = floor[i]; floor[i] = 0.25 * last + 0.5 * v + 0.25 * floor[i + 1]; last = v; }
      const need = (s: number): number => tableAt(floor, rg.sMax, s);
      const theta = keepOutside(rg.thetaClosed, need, rg.g.radius + rg.a * Math.sin(rg.g.attachAngle * DEG), rg.a, rg.g.petal.length, rg.sMax);
      rg.profile = new Profile(samplePitch(theta, rg.a, rg.sMax), rg.pitchOpen, rg.a, rg.sMax, rg.g.radius, rg.z0);
      rg.profile.setProgress(0);
      if (rg.dir !== 0) rg.wrap = table((s) => {
        if (s <= rg.a) return 1;
        const R = rg.profile.at(s).R; const k0 = tableAt(k, rg.sMax, s);
        const q = Math.sqrt(Math.max(innerLimit(k0) ** 2, R * R - 2 * k0 * tableAt(w, rg.sMax, s))) / R;
        return 1 + (Math.min(1, q) - 1) * smooth((s - rg.a) / (0.13 * rg.maxL));
      }, rg.sMax);
      shapes[r] = { theta, wrap: rg.wrap, sMax: rg.sMax };
    });
  }
  return shapes;
}

/** All rings of a request. `cache` keeps the closed profiles between edits that touch single sheets only. */
export function makeRings(request: PackedRequest, cache: ShapeCache = {}): Ring[] {
  const { petals, opening, name, orderExceptions, ...rest } = request;
  const key = JSON.stringify(rest);
  if (cache.key !== key) { cache.shapes = tighten(request); cache.key = key; }
  const rings = request.rings.map((_, i) => makeRing(request, i));
  if (cache.shapes) rings.forEach((rg, i) => {
    const q = cache.shapes![i];
    rg.profile = new Profile(samplePitch(q.theta, rg.a, rg.sMax), rg.pitchOpen, rg.a, rg.sMax, rg.g.radius, rg.z0);
    rg.wrap = rg.sMax === q.sMax ? q.wrap : table((s) => tableAt(q.wrap, q.sMax, s), rg.sMax);
  });
  rings.forEach(layRows);
  return rings;
}

/** Sideways shift of the neck of the pack between heights z0 and z1, scaled by how closed the pack is. */
export function leanOf(request: PackedRequest, rings: readonly Ring[], closedness: number): Lean {
  let z0 = 0; let z1 = 0;
  for (const r of rings) { z0 = Math.max(z0, r.z0 + r.a + 1); if (!r.profileError) { r.profile.setProgress(0); z1 = Math.max(z1, r.profile.at(r.g.petal.length).Z); } }
  const d = request.apexLean.direction * DEG;
  const amount = request.apexLean.amount * closedness * closedness * (3 - 2 * closedness);
  z0 = z1 - Math.max(NECK * (z1 - z0), 3 * request.apexLean.amount);
  return { amount, cx: Math.cos(d), cy: Math.sin(d), z0, z1 };
}

function makeRow(n: number): Row {
  return {
    s: 0, lift: 0, R: 0, Z: 0, Nr: 1, Nz: 0, k0: 0, kR: 0, ramp: 0, room: 1e9, gap: 0, sag: 0,
    Dc: new Float64Array(MJ), Ec: new Float64Array(MJ), dOn: false, eOn: false,
    wL: new Float64Array(n), wR: new Float64Array(n), cL: new Float64Array(n), cR: new Float64Array(n),
    rL: new Float64Array(n), rR: new Float64Array(n), cu: new Float64Array(n), out: new Float64Array(n), act: new Uint8Array(n), any: false,
    nAct: 0, list: new Int32Array(n), span: new Float64Array(n),
    pr: { R: 0, Z: 0, st: 0, ct: 1, kap: 0 },
  };
}

/** Sideways shift of the pack axis at height z, as a share of the authored amount: all of it happens in the neck of the pack. */
function leanAt(L: Lean, z: number): number { return smooth((z - L.z0) / (L.z1 - L.z0)); }
/**
 * Factor by which the shift tightens the layers at a profile point: a sheet with pitch theta that is sheared by `slope`
 * on its steeper side keeps cos(theta + shear) / cos(theta) of its spacing.
 */
function leanSec(L: Lean, pr: Row['pr'], ramp: number): number {
  const q = (pr.Z - L.z0) / (L.z1 - L.z0);
  if (L.amount === 0 || q <= 0 || q >= 1 || pr.ct < 0.2) return 1;
  const slope = (6 * ramp * L.amount * q * (1 - q)) / (L.z1 - L.z0);
  const t = Math.abs(pr.st) / pr.ct;
  return Math.sqrt((1 + (t + slope) * (t + slope)) / (1 + t * t));
}

/** Base outline factor at azimuth phi relative to the mean radius; 1 on a circle. */
export function rhat(rx: number, ry: number, phi: number): number {
  const c = Math.cos(phi) / rx; const s = Math.sin(phi) / ry;
  return 1 / Math.sqrt((c * c + s * s) * rx * ry);
}

export function setOpening(rg: Ring, opening: number, lean: Lean): void {
  const p = rg.p = ringProgress(rg.g.schedule, opening);
  rg.profile.setProgress(p);
  rg.D.fill(0); rg.E.fill(0); rg.dOn = false; rg.eOn = false;
  rg.lean = lean;
  rg.shaped = false;
  const { closed, open } = rg.g;
  for (const q of rg.petals) {
    rg.cupA[q.i] = ((1 - p) * closed.cup + p * open.cup) * DEG + q.cup;
    rg.rollA[q.i] = ((1 - p) * closed.edgeRoll + p * open.edgeRoll) * DEG + q.roll;
    rg.curlA[q.i] = q.curl;
    if (rg.cupA[q.i] || rg.rollA[q.i] || q.curl) rg.shaped = true;
  }
  if (rg.swaps) rg.shaped = true;
}

const pitchFactor = (k0: number, rho: number): number => { const q = k0 / Math.max(1.1 * k0, rho); return k0 / Math.sqrt(1 - q * q); };

/** Smallest distance of an inner margin from the axis. */
const innerLimit = (k0: number): number => 1.1 * k0;

/** Smallest profile radius at which the inner half width fits around the core. */
export function coreRadius(k0: number, w: number): number {
  const rm = innerLimit(k0);
  return Math.sqrt(2 * k0 * w + rm * rm);
}

/**
 * Share of the ring spacing needed at arc length s. Past the tips of shorter petals only the remaining ones have to be
 * kept apart: two sheets m places apart need 1/m of the spacing, and a sheet wound over itself 1/n.
 */
function packing(rg: Ring, s: number): number {
  if (s <= rg.minL + 1) return 1;
  const n = rg.n; let f = 1 / n;
  const w = (p: RingSheet): number => 1 - smooth((s - p.L - 1) / 10);
  for (let i = 0; i < n; i++) {
    const wi = w(rg.petals[i]);
    if (wi > 0) for (let j = i + 1; j < n; j++) { const v = (wi * w(rg.petals[j])) / Math.min(j - i, n - j + i); if (v > f) f = v; }
  }
  return f;
}

export function setupRow(rg: Ring, s: number, row: Row): Row {
  const pr = rg.profile.at(s, row.pr);
  row.s = s; row.R = pr.R; row.Z = pr.Z; row.Nr = pr.ct; row.Nz = -pr.st;
  const u = s / rg.maxL;
  const inStrip = s <= rg.a;
  row.ramp = inStrip ? 0 : smooth((s - rg.a) / (0.13 * rg.maxL));
  let wide = 0.5 * rg.maxW * outline(Math.min(1, u), rg.g.petal.baseWidth / rg.maxW, rg.g.petal.taper, rg.g.petal.widths);
  if (row.ramp < 1 && (rg.maxL !== rg.g.petal.length || rg.maxW !== rg.g.petal.width)) {
    // at the strip the spacing follows the authored ring size, so a longer or wider petal does not shift its neighbours' roots
    const nominal = 0.5 * rg.g.petal.width * outline(Math.min(1, s / rg.g.petal.length), rg.g.petal.baseWidth / rg.g.petal.width, rg.g.petal.taper, rg.g.petal.widths);
    wide = nominal + row.ramp * (wide - nominal);
  }
  const dv = ((2 * wide) / rg.across) * (inStrip ? 1 : 2 / (1 + tableAt(rg.wrap, rg.sMax, s)));
  const ds = tableAt(rg.rowStep, rg.sMax, s);
  const sag = Math.min(0.25, (dv * dv) / (6.5 * Math.max(2, pr.R)) + (inStrip ? 0 : (ds * ds * Math.abs(pr.kap)) / 8));
  const tilt = leanSec(rg.lean, pr, row.ramp) * rg.ovalSec;
  const k0 = row.k0 = rg.dir === 0 ? 0 : (tilt * rg.n * packing(rg, s) * (rg.total / rg.n + sag)) / TAU;
  row.gap = tilt * (rg.total / rg.n + sag);
  row.sag = s <= rg.minL + 1 ? tilt * sag : 0;
  row.kR = k0 ? pitchFactor(k0, pr.R) : 0;
  row.dOn = rg.dOn && row.ramp > 0; row.eOn = rg.eOn && row.ramp > 0;
  if (row.dOn || row.eOn) {
    const q = Math.min(MI - 3 - 1e-9, Math.max(0, (s / rg.sMax) * (MI - 3)));
    const i = q | 0; const f = q - i; const g = 1 - f; const f2 = f * f; const f3 = f2 * f;
    const b0 = (row.ramp * g * g * g) / 6; const b1 = (row.ramp * (3 * f3 - 6 * f2 + 4)) / 6;
    const b2 = (row.ramp * (-3 * f3 + 3 * f2 + 3 * f + 1)) / 6; const b3 = (row.ramp * f3) / 6;
    const o = i * MJ;
    if (row.dOn) { const D = rg.D; for (let j = 0; j < MJ; j++) row.Dc[j] = b0 * D[o + j] + b1 * D[o + MJ + j] + b2 * D[o + 2 * MJ + j] + b3 * D[o + 3 * MJ + j]; }
    if (row.eOn) { const E = rg.E; for (let j = 0; j < MJ; j++) row.Ec[j] = b0 * E[o + j] + b1 * E[o + MJ + j] + b2 * E[o + 2 * MJ + j] + b3 * E[o + 3 * MJ + j]; }
  }
  if (row.eOn) {
    // extra spacing opens outward from the innermost margin, so it never takes room from the core
    const w = 0.5 * rg.maxW * outline(Math.min(1, u), rg.g.petal.baseWidth / rg.maxW, rg.g.petal.taper, rg.g.petal.widths);
    row.lift = row.ramp * Math.min(-spacing(row, -w / Math.max(k0 * 1.2, pr.R)), Math.max(0.3, pr.R - k0));
  }
  row.any = false; row.nAct = 0;
  let inner = 0;
  if (rg.shaped && (row.ramp > 0 || rg.swaps)) {
    const rs = smooth((s - rg.a - 0.04 * rg.maxL) / (0.18 * rg.maxL));   // shapes start where spacing can follow them
    for (let i = 0; i < rg.n; i++) {
      const p = rg.petals[i];
      const ua = s / p.L;
      const w = 0.5 * p.W * envelope(ua, p.baseW / p.W, p.taper, p.widths);
      const wL = w * (1 - p.bias); const wR = w * (1 + p.bias);
      row.wL[i] = wL; row.wR[i] = wR;
      const past = ua <= 1 ? 1 : 1 - smooth((ua - 1) / 0.16);
      const A = rs * past;
      const tc = 0.5 * Math.tan(rg.cupA[i]) * A; row.cL[i] = -tc * wL; row.cR[i] = -tc * wR;
      const tr = 0.5 * (1 - ROLL0) * Math.tan(rg.rollA[i]) * A; row.rL[i] = tr * wL; row.rR[i] = tr * wR;
      let cu = 0;
      const curl = rg.curlA[i];
      if (curl !== 0 && ua > CURL0) {
        const span = (1 - CURL0) * p.L;
        const tau = Math.min(1, (ua - CURL0) / (1 - CURL0));
        cu = (Math.log(Math.cos(curl * tau)) * span) / curl;
        if (ua > 1) cu = (cu - Math.tan(curl) * (s - p.L)) * past;
      }
      row.cu[i] = cu;
      row.out[i] = p.hold >= 1 ? 1e9 : (rg.give + 14 * rg.p) / (1 - p.hold);
      row.act[i] = tc !== 0 || tr !== 0 || cu !== 0 ? 1 : 0;
      if (row.act[i]) { row.any = true; row.list[row.nAct] = i; row.span[row.nAct++] = (REACH * Math.max(wL, wR)) / pr.R; }
      if (ua < 1.02) inner = Math.max(inner, w * (rg.dir >= 0 ? 1 - p.bias : 1 + p.bias) * (ua > widestAt(p.widths) ? outline(Math.min(1, ua), p.baseW / p.W, p.taper, p.widths) / envelope(ua, p.baseW / p.W, p.taper, p.widths) : 1));
    }
    if (rg.swaps) row.any = true;
    const left = (pr.R - coreRadius(k0, inner)) / Math.max(0.35, row.Nr);
    row.room = row.Nr > 0.05 ? 0.1 + 0.5 * (left + Math.sqrt(left * left + 0.25)) : 1e9;     // never quite zero, without a kink
  }
  return row;
}

function spline1(c: Float64Array, phi: number): number {
  let q = (phi / TAU) * MJ;
  q -= MJ * Math.floor(q / MJ);
  let j = q | 0; if (j >= MJ) j = 0;
  const f = q - j; const g = 1 - f; const f2 = f * f; const f3 = f2 * f;
  const j1 = j + 1 < MJ ? j + 1 : j + 1 - MJ; const j2 = j + 2 < MJ ? j + 2 : j + 2 - MJ; const j3 = j + 3 < MJ ? j + 3 : j + 3 - MJ;
  return (g * g * g * c[j] + (3 * f3 - 6 * f2 + 4) * c[j1] + (-3 * f3 + 3 * f2 + 3 * f + 1) * c[j2] + f3 * c[j3]) / 6;
}

const BLEND = 0.35;        // share of a cell over which a demand passes on to the next cell

/**
 * Record a demand: the spline at (s, phi) must reach `value`. Applied by `spread`. Near a cell border the neighbouring
 * cell takes a growing part of the demand, so the solution does not jump when a demand moves from one cell to the next.
 */
export function raise(rg: Ring, cells: Float64Array, s: number, phi: number, value: number): void {
  const q = Math.min(MI - 3 - 1e-9, Math.max(0, (s / rg.sMax) * (MI - 3)));
  const i = q | 0; const u = q - i;
  let r = (phi / TAU) * MJ; r -= MJ * Math.floor(r / MJ);
  let j = r | 0; if (j >= MJ) j = 0;
  const v = r - j;
  const wi = u < BLEND ? smooth(1 - u / BLEND) : u > 1 - BLEND ? smooth(1 - (1 - u) / BLEND) : 0;
  const wj = v < BLEND ? smooth(1 - v / BLEND) : v > 1 - BLEND ? smooth(1 - (1 - v) / BLEND) : 0;
  const i2 = u < BLEND ? i - 1 : i + 1;
  const j2 = v < BLEND ? (j + MJ - 1) % MJ : (j + 1) % MJ;
  const c = i * MJ + j;
  if (cells[c] < value) cells[c] = value;
  if (wj > 0 && cells[i * MJ + j2] < wj * value) cells[i * MJ + j2] = wj * value;
  if (wi > 0 && i2 >= 0 && i2 < MI - 3) {
    if (cells[i2 * MJ + j] < wi * value) cells[i2 * MJ + j] = wi * value;
    if (wj > 0 && cells[i2 * MJ + j2] < wi * wj * value) cells[i2 * MJ + j2] = wi * wj * value;
  }
}

/**
 * Turn recorded demands into coefficients. A cell raises its whole 4x4 support to the demand, which guarantees the
 * demanded value inside the cell, and further coefficients by a share that fades over `reach` mm, which bounds the slope.
 */
export function spread(rg: Ring, cells: Float64Array, coef: Float64Array, reach: number, add: Float64Array | null = null): void {
  if (add) add.fill(0);
  const out = add || coef;
  const hs = rg.sMax / (MI - 3);
  for (let i = 0; i < MI - 3; i++) {
    const rho = Math.max(1.5, rg.profile.at((i + 0.5) * hs, rg.row2.pr).R);
    const hp = (rho * TAU) / MJ;
    const mi = Math.ceil(reach / hs); const mj = Math.min(MJ >> 1, Math.ceil(reach / hp));
    for (let j = 0; j < MJ; j++) {
      const v = cells[i * MJ + j];
      if (!(v > 0)) continue;
      for (let a = Math.max(0, i - mi); a <= Math.min(MI - 1, i + 3 + mi); a++) {
        const da = a < i ? (i - a) * hs : a > i + 3 ? (a - i - 3) * hs : 0;
        for (let b = -mj; b <= 3 + mj; b++) {
          const db = b < 0 ? -b * hp : b > 3 ? (b - 3) * hp : 0;
          const d = Math.sqrt(da * da + db * db);
          if (d >= reach) continue;
          const w = v * (1 - smooth(d / reach));
          const k = a * MJ + ((j + b + 2 * MJ) % MJ);
          if (out[k] < w) out[k] = w;
        }
      }
    }
  }
  if (add) for (let k = 0; k < add.length; k++) coef[k] += add[k];
}
export function splineAt(rg: Ring, coef: Float64Array, s: number, phi: number): number {
  const q = Math.min(MI - 3 - 1e-9, Math.max(0, (s / rg.sMax) * (MI - 3)));
  const i = q | 0; const f = q - i; const g = 1 - f; const f2 = f * f; const f3 = f2 * f;
  const b = [(g * g * g) / 6, (3 * f3 - 6 * f2 + 4) / 6, (-3 * f3 + 3 * f2 + 3 * f + 1) / 6, f3 / 6];
  let v = 0;
  for (let a = 0; a < 4; a++) v += b[a] * spline1(coef.subarray((i + a) * MJ, (i + a + 1) * MJ), phi);
  return v;
}

/** Authored shape height of extended petal copy k at azimuth phi (outward positive). */
function shapeAt(rg: Ring, row: Row, k: number, phi: number): number {
  const i = rg.extI[k];
  if (!row.act[i]) return 0;
  const v = row.R * (phi - rg.extPhi[k]);
  let q: number; let d: number;
  if (v >= 0) { q = v / row.wR[i]; if (q >= REACH) return 0; d = row.cR[i] * cupProfile(q) + row.rR[i] * rollProfile(q); }
  else { q = -v / row.wL[i]; if (q >= REACH) return 0; d = row.cL[i] * cupProfile(q) + row.rL[i] * rollProfile(q); }
  return row.cu[i] ? d + row.cu[i] * plateau(q) : d;
}

/** Order spacing at angle x from the sheet centre; R is the ring radius after displacement, the same for a column. */
const spacing = (row: Pick<Row, 'R' | 'k0' | 'kR' | 'Nr'>, x: number, R = row.R): number => {
  const k = R === row.R ? row.kR : pitchFactor(row.k0, R);
  return x * pitchFactor(row.k0, R + 0.5 * row.Nr * x * k);
};

/** Shape heights saturate smoothly at the room they have; increasing in v, so the order survives. */
function limited(v: number, room: number): number {
  const r = v / room;
  if (r < 0.05) return v;
  const r2 = r * r;
  return v / Math.sqrt(Math.sqrt(1 + r2 * r2));
}

const probe = { h: 0, own: 0, pin: 0, D: 0, alone: 0, S: 0 };

/** Height of sheet copy k at azimuth phi. Results also in `probe` (own shape, order spacing, displacement). */
export function heightAt(rg: Ring, row: Row, k: number, phi: number): number {
  const x = rg.dir * (phi - rg.extC[k]);
  const D = row.dOn ? spline1(row.Dc, phi) : 0;
  const R = D > 0 && row.Nr > 0 ? row.R + row.Nr * D : row.R;
  const S = row.k0 ? spacing(row, x, R) : 0;
  let pin = S;
  const E = row.eOn ? spline1(row.Ec, phi) : 0;
  if (E > 0) pin += E * (S + row.lift);
  let y = 0; let own = 0; let held = 0;
  if (row.any) {
    if (!rg.fit) { own = shapeAt(rg, row, k, phi); held = own; y = own; }
    else {
      let dn = 0; let up = 0;
      const dir = rg.dir || 1;
      if (rg.swaps) y = swapShift(rg, row, k, phi, S, R) * (1 + E);
      const nn = rg.n;
      for (let c = 0; c < row.nAct; c++) {
        const i = row.list[c];
        const span = row.span[c];                         // azimuth beyond which the shape has faded out
        const rel = phi - rg.extPhi[rg.EXT * nn + i];
        const w1 = Math.min(rg.EXT, Math.floor((rel + span) / TAU));
        for (let w = Math.max(-rg.EXT, Math.ceil((rel - span) / TAU)); w <= w1; w++) {
          const kk = (rg.EXT + w) * nn + i;
          const free = shapeAt(rg, row, kk, phi);
          if (free === 0) continue;
          const q = row.out[i];
          const d = free > 0 ? limited(free, q) : -limited(-free, q);
          if (kk === k) { own = free; held = d; }
          if (rg.dir === 0) continue;
          let above = kk === k ? 0 : dir * (kk - k) < 0 ? 1 : -1;       // +1: copy kk lies over k
          if (above && rg.swaps && swapped(rg, row, k, kk, phi)) above = -above;
          const d2 = d * d;
          if (d < 0) { if (above >= 0) dn += d2 * d2; } else if (above <= 0) up += d2 * d2;
        }
      }
      if (rg.dir === 0) { if (held < 0) dn = held ** 4; else up = held ** 4; }
      if (dn > 0) {
        y -= limited(Math.sqrt(Math.sqrt(dn)), row.room);
      }
      if (up > 0) y += Math.sqrt(Math.sqrt(up));
    }
  }
  if (rg.pads && row.ramp > 0) y += reliefLift(rg, row, k, phi, R);
  probe.S = S; probe.alone = held < 0 && rg.fit ? -limited(-held, row.room) : held;
  probe.own = own; probe.pin = pin; probe.D = D;
  return (probe.h = pin + y + D);
}

/**
 * How far copy k has to stand off the shared spiral for relief: the room asked for by every face
 * below its middle surface in this column, its own inner face included. Whatever lies over k carries
 * at least the same sum, so the order holds, and only what is stacked here is paid for here.
 *
 * The spiral already holds the coarse facets of this solver apart. Relief goes on the smooth surface,
 * never on those facets, so that allowance serves it too: h * h / (h + sag) is a smooth stand-in for
 * the h - sag that is still missing, and never less.
 */
function reliefLift(rg: Ring, row: Row, k: number, phi: number, R: number): number {
  const pads = rg.pads!;
  if (rg.dir === 0) return 0;
  const span = (2 * pads.reachAcross) / R;
  const across = (kk: number, d: number): number => {
    // Mean of the radius at the sheet's middle and here: close to its arc length up to this column.
    const rho = Math.max(0.3, R + row.Nr * spacing(row, rg.dir * (phi - rg.extC[kk]), R));
    return 0.5 * d * (R + rho);
  };
  const sag = row.sag * pads.sagShare, missing = (h: number): number => (h > 0 ? (h * h) / (h + sag) : 0);
  let sum = missing(padAt(pads, pads.petals[rg.extI[k]].inner, row.s, across(k, phi - rg.extPhi[k])));
  for (let kk = 0; kk < rg.extI.length; kk++) {
    if (kk === k) continue;
    const d = phi - rg.extPhi[kk];
    if (d > span || d < -span) continue;
    let under = rg.dir * (kk - k) > 0 ? 1 : 0;
    if (rg.swaps && Math.abs(kk - k) <= rg.n / 2) {
      const e = rg.swaps.get(rg.extI[k] * 64 + rg.extI[kk]);
      if (e) under = Math.abs(under - swapWeight(rg, row, e, kk, phi, Math.abs(kk - k) === 1));
    }
    if (under === 0) continue;
    const pad = pads.petals[rg.extI[kk]], v = across(kk, d);
    sum += under * (missing(padAt(pads, pad.inner, row.s, v)) + missing(padAt(pads, pad.outer, row.s, v)));
  }
  return row.ramp * sum;
}

/** Copies that an exception puts on the other side of copy k trade levels with it. */
function swapShift(rg: Ring, row: Row, k: number, phi: number, S: number, R: number): number {
  let y = 0;
  const h = rg.n / 2; const dir = rg.dir || 1;
  for (let m = -Math.floor(h); m <= h; m++) {
    const kk = k + m;
    if (m === 0 || kk < 0 || kk >= rg.extI.length) continue;
    const e = rg.swaps!.get(rg.extI[k] * 64 + rg.extI[kk]);
    if (!e) continue;
    const b = swapWeight(rg, row, e, kk, phi, Math.abs(m) === 1);
    if (b > 0) y += (dir * m < 0 ? 1 : -1) * b * Math.abs(S - spacing(row, dir * (phi - rg.extC[kk]), R));
  }
  return y;
}
function swapped(rg: Ring, row: Row, k: number, kk: number, phi: number): boolean {
  if (Math.abs(kk - k) > rg.n / 2) return false;
  const e = rg.swaps!.get(rg.extI[k] * 64 + rg.extI[kk]);
  return !!e && swapWeight(rg, row, e, kk, phi, Math.abs(kk - k) === 1) > 0.5;
}

/** Strength of an exchange. Direct neighbours may trade levels all around; others only where they overlap. */
function swapWeight(rg: Ring, row: Row, e: Swap, kk: number, phi: number, direct: boolean): number {
  const i = rg.extI[kk];
  const p = rg.petals[i];
  const u = row.s / e.L;
  if (u < e.sMin - 0.04 || (e.sMax < 1 && u > e.sMax + 0.04)) return 0;
  let w = 1;
  if (e.sMin > 0) w *= smooth((u - e.sMin + 0.04) / 0.08);
  if (e.sMax < 1) w *= 1 - smooth((u - e.sMax + 0.04) / 0.08);
  if (direct) return w;
  const v = row.R * (phi - rg.extPhi[kk]);
  const half = 0.5 * p.W * envelope(u, p.baseW / p.W, p.taper, p.widths) * (1 + (v >= 0 ? p.bias : -p.bias));
  return w * (1 - smooth((Math.abs(v) / half - 1.1) / 0.6));
}

const pos = { x: 0, y: 0, z: 0, rho: 0 };
function placeAt(rg: Ring, row: Row, phi: number, h: number): typeof pos {
  const c = Math.cos(phi); const s = Math.sin(phi);
  const a = c / rg.rx; const b = s / rg.ry;
  const rh = 1 / Math.sqrt((a * a + b * b) * rg.rx * rg.ry);
  let rho = rh * row.R + row.Nr * h;
  if (rho < 0.02) rho = 0.02;
  const z = row.Z + row.Nz * h;
  pos.rho = rho; pos.z = z; pos.x = rho * c; pos.y = rho * s;
  const L = rg.lean;
  if (L.amount !== 0 && z > L.z0) { const f = L.amount * leanAt(L, z); pos.x += f * L.cx; pos.y += f * L.cy; }
  return pos;
}

const SLACK = 1e-4;        // mm; larger errors of a node distance are solved again with a bracket
/** Step at which `reach`, zero at zero, attains `want`; used where the quick iteration does not settle on strongly bent rows. */
function bracketed(reach: (v: number) => number, want: number, step: number, c: number): number {
  let lo = 0; let flo = -want; let hi = step; let fhi = c - want;
  for (let i = 0; i < 20 && fhi < 0; i++) { lo = hi; flo = fhi; hi *= 1.5; fhi = reach(hi) - want; }
  for (let i = 0; i < 40; i++) {
    const v = i % 3 === 2 ? 0.5 * (lo + hi) : hi - (fhi * (hi - lo)) / (fhi - flo);
    const f = reach(v) - want;
    if (Math.abs(f) < 1e-5) return v;
    if (f < 0) { lo = v; flo = f; } else { hi = v; fhi = f; }
  }
  return 0.5 * (lo + hi);
}

/** Generate the node grid of every sheet of the ring from its current field. */
export function generateRing(rg: Ring): void {
  const { NR, NC, half, n, row } = rg;
  const base = rg.EXT * n;
  for (let i = 0; i < n; i++) {
    const p = rg.petals[i];
    const k = base + i;
    let s = 0; let px = 0; let py = 0; let pz = 0; let lead = 1;
    for (let j = 0; j < NR; j++) {
      const target = rg.srow[i * NR + j];
      if (j === 0) { setupRow(rg, 0, row); }
      else {
        const ds = target - rg.srow[i * NR + j - 1];
        let step = lead * ds;
        const reach = (v: number): number => {
          setupRow(rg, s + v, row);
          const q = placeAt(rg, row, p.phi, heightAt(rg, row, k, p.phi));
          return Math.hypot(q.x - px, q.y - py, q.z - pz);
        };
        let c = 0;
        for (let it = 0; it < 4; it++) { c = reach(step); if (it === 3 || Math.abs(c - ds) < 1e-5) break; step *= ds / c; }
        if (Math.abs(c - ds) > SLACK) { step = bracketed(reach, ds, step, c); setupRow(rg, s + step, row); }
        s += step; lead = step / ds;
      }
      rg.sig[i * NR + j] = s; rg.gapRow[i * NR + j] = row.gap || 1; rg.k0Row[i * NR + j] = row.k0; rg.nrRow[i * NR + j] = row.Nr;
      const o = (i * NR + j) * NC;
      const h0 = heightAt(rg, row, k, p.phi);
      const q0 = placeAt(rg, row, p.phi, h0);
      px = q0.x; py = q0.y; pz = q0.z;
      store(rg, o + half, p.phi, h0);
      for (const sgn of [1, -1]) {
        let phi = p.phi; let x = px; let y = py; let z = pz; let rho = rg.rho[o + half]; let lead = 1;
        for (let m = 1; m <= half; m++) {
          const at = o + half + sgn * m;
          const dv = Math.abs(rg.rest[at] - rg.rest[at - sgn]);
          const flat = dv / Math.max(rho, 0.35);
          let dphi = lead * flat;
          let h = 0;
          let c = 0;
          for (let it = 0; it < 4; it++) {
            h = heightAt(rg, row, k, phi + sgn * dphi);
            placeAt(rg, row, phi + sgn * dphi, h);
            c = Math.hypot(pos.x - x, pos.y - y, pos.z - z);
            if (it === 3 || Math.abs(c - dv) < 1e-4) break;
            dphi *= dv / c;
          }
          if (Math.abs(c - dv) > 2 * SLACK) {
            dphi = bracketed((v) => { h = heightAt(rg, row, k, phi + sgn * v); placeAt(rg, row, phi + sgn * v, h); return Math.hypot(pos.x - x, pos.y - y, pos.z - z); }, dv, dphi, c);
            h = heightAt(rg, row, k, phi + sgn * dphi); placeAt(rg, row, phi + sgn * dphi, h);
          }
          lead = dphi / flat;
          phi += sgn * dphi; x = pos.x; y = pos.y; z = pos.z; rho = pos.rho;
          store(rg, at, phi, h);
        }
      }
    }
  }
}

function store(rg: Ring, at: number, phi: number, h: number): void {
  rg.phi[at] = phi; rg.h[at] = h; rg.own[at] = probe.own; rg.pin[at] = probe.pin; rg.alone[at] = probe.alone; rg.S[at] = probe.S;
  rg.rho[at] = pos.rho; rg.z[at] = pos.z; rg.x[at] = pos.x; rg.y[at] = pos.y;
}

/**
 * Surface normals from the field itself (differences at fixed phi and fixed sigma). Strip rows only look back
 * into the strip, so they never depend on the moving part.
 */
export function ringNormals(rg: Ring): void {
  const { NR, NC, n, row, row2, nrm } = rg;
  const e = 2e-4;
  for (let i = 0; i < n; i++) {
    const k = rg.EXT * n + i;
    for (let j = 0; j < NR; j++) {
      const s = rg.sig[i * NR + j];
      const back = j > 0;
      setupRow(rg, s, row);
      setupRow(rg, back ? s - e : s + e, row2);
      const sg = back ? -1 : 1;
      for (let m = 0; m < NC; m++) {
        const at = (i * NR + j) * NC + m;
        const phi = rg.phi[at];
        const x = rg.x[at]; const y = rg.y[at]; const z = rg.z[at];
        const f = e / Math.max(0.3, rg.rho[at]);
        placeAt(rg, row, phi + f, heightAt(rg, row, k, phi + f));
        const ax = pos.x - x; const ay = pos.y - y; const az = pos.z - z;
        placeAt(rg, row2, phi, heightAt(rg, row2, k, phi));
        const bx = sg * (pos.x - x); const by = sg * (pos.y - y); const bz = sg * (pos.z - z);
        const nx = ay * bz - az * by; const ny = az * bx - ax * bz; const nz = ax * by - ay * bx;
        const l = 1 / Math.sqrt(nx * nx + ny * ny + nz * nz);
        nrm[3 * at] = nx * l; nrm[3 * at + 1] = ny * l; nrm[3 * at + 2] = nz * l;
      }
    }
  }
}
