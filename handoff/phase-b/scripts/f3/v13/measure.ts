// How the margins answer the support, and what the finished shape measures. Adapted from
// vendor/study/leaf/core/measure.js, with every question to the branch now put to an Obstacle.
// These are the solver's own readings. They may refuse a shape; only the checker may call one valid.
import type { Obstacle, Vec3 } from 'file:///E:/projects/personal/engine/src/contract/types.ts';
import { DEG, cross, dot, sub } from 'file:///E:/projects/personal/engine/src/math/vec.ts';
import { SECTION_STEPS, fillSection, halfSection, sideTerms, widthAt, type Lattice, type Margins, type Sections } from './blade.ts';
import type { Support } from './obstacle.ts';
import type { Leaf } from './spec.ts';
import type { Pose, Segment } from './spine.ts';

/** Smallest function >= a whose slope never exceeds `rate`, so the sheet stays smooth. */
function spread(a: Float64Array, rate: number, ds: number): void {
  for (let i = 1; i < a.length; i++) a[i] = Math.max(a[i], a[i - 1] - rate * ds);
  for (let i = a.length - 2; i >= 0; i--) a[i] = Math.max(a[i], a[i + 1] - rate * ds);
}

export interface Blocked {
  side: 'left' | 'right';
  s: number;
  at: Vec3;
}

/** Room below which a margin is lifted, less this, mm: resting exactly would never be found by halving. */
const TOUCH = 5e-4;
/** Steps along the room of one place, before halving takes over. */
const SECANTS = 10;
/** Allowance when one clearance is judged from another, mm. */
const ROUNDING = 1e-7;

/**
 * Two responses of each margin: cup and curl open where the spine bends hard, and the smallest
 * extra curvature that clears the support is added. `spineRoom` is the clearance of the spine at each
 * station, and `sign` the way out from the support. The room is looked at in every third step of the
 * section, as in the study. `fine` looks at the steps between them too, for supports thinner than that,
 * and lets those rest up to half the tolerance deep: next to the spine a lift moves them very little.
 */
export function solveMargins(leaf: Leaf, frames: readonly Pose[], segments: readonly Segment[], on: Obstacle, spineRoom: Float64Array, sign: 1 | -1, fine: boolean): { margins: Margins; blocked: Blocked[] } {
  const { blade, response } = leaf, S = leaf.sampling.stations, ds = blade.length / S, blocked: Blocked[] = [];
  const margins: Margins = { liftLeft: new Float64Array(S + 1), liftRight: new Float64Array(S + 1), openLeft: new Float64Array(S + 1).fill(1), openRight: new Float64Array(S + 1).fill(1) };
  if (response.strain === 'relax') relaxSections(leaf, segments, margins);
  if (response.margins === 'rigid') return { margins, blocked };
  // By side and step: the last place asked about and the room there. It holds from one station to the next.
  const rooms = [1, 2].map(() => new Float64Array(4 * (SECTION_STEPS + 1)).fill(NaN));
  const buf = halfSection(), h = blade.thickness / 2 + on.facetError, need = h - TOUCH, maxTurn = response.maxLift * DEG, step = fine ? 1 : 3, tightest = [step, step];
  for (let i = 0; i <= S; i++) {
    const s = (blade.length * i) / S, half = widthAt(blade, s) / 2, { P, B, N } = frames[i], base = spineRoom[i];
    if (base > half + h || base < need - 0.05) continue; // out of reach, or the spine itself is the problem
    for (const side of [1, -1] as const) {
      const { cup, curl } = sideTerms(leaf, s, half, side, (side > 0 ? margins.openLeft : margins.openRight)[i]);
      const seen = rooms[side > 0 ? 0 : 1];
      let failed = tightest[side > 0 ? 0 : 1], filled = NaN;
      const fill = (lift: number): void => {
        if (lift !== filled) fillSection(half, cup, curl, lift, buf);
        filled = lift;
      };
      /** Room at step k of the section in buf. With `enough`, only a lower bound when that is already more than this. */
      const roomAt = (k: number, enough = Infinity): number => {
        const o = 4 * k, u = side * buf.x[k], w = buf.z[k], x = P[0] + u * B[0] + w * N[0], y = P[1] + u * B[1] + w * N[1], z = P[2] + u * B[2] + w * N[2];
        // Clearance changes no faster than one moves, so most places are settled by the last answer there.
        const moved = Math.sqrt((x - seen[o]) ** 2 + (y - seen[o + 1]) ** 2 + (z - seen[o + 2]) ** 2);
        if (moved === 0 || seen[o + 3] - moved > enough) return seen[o + 3] - moved;
        seen[o] = x; seen[o + 1] = y; seen[o + 2] = z;
        return (seen[o + 3] = on.clearance([x, y, z]));
      };
      /** Room of step k at a lift, less what it needs. */
      const spare = (lift: number, k: number): number => {
        fill(lift);
        return roomAt(k) - (k % 3 ? need - leaf.limits.penetration / 2 : need);
      };
      const clears = (lift: number): boolean => {
        fill(lift);
        // The step that failed last is the likeliest to fail again, so it comes first.
        for (let n = 0, k = failed; n <= SECTION_STEPS / step; n++, k = n * step) {
          if (n && k === failed) continue;
          if (!(roomAt(k, need + ROUNDING) >= (k % 3 ? need - leaf.limits.penetration / 2 : need))) { failed = k; return false; }
        }
        return true;
      };
      if (clears(0)) continue;
      const max = maxTurn / half;
      let lo = 0, hi = Math.min(max, 0.02), clear = false;
      for (;;) {
        if (clears(sign * hi)) { clear = true; break; }
        lo = hi;
        if (hi >= max) break;
        hi = Math.min(max, hi * 2);
      }
      if (!clear) { blocked.push({ s, side: side > 0 ? 'left' : 'right', at: P }); continue; }
      // The answer is the one that 16 halvings give, as in the study. Most of them need no look: a few steps
      // along the room of the place that hits find a narrow range, below which the margin hits and above which it clears.
      let under = lo, over = hi;
      const narrow = (hi - lo) / 2 ** 18;
      // The place that holds the margin back is mostly the same from one station to the next.
      for (let n = 0, k = failed, a = lo, fa = spare(sign * lo, k), b = hi, fb = spare(sign * hi, k); n < SECANTS && over - under > 4 * narrow; n++) {
        const root = b - (fb * (b - a)) / (fb - fa), m = over - root > 2 * narrow ? root + narrow : root - narrow;
        // Off the range, or no slope to follow: leave the rest to halving.
        if (!(m > under && m < over)) break;
        if (clears(sign * m)) over = m;
        else {
          under = m;
          if (k !== failed) { k = failed; b = over; fb = spare(sign * over, k); }
        }
        a = b; fa = fb; b = m; fb = spare(sign * m, k);
      }
      for (let k = 0; k < 16; k++) {
        const m = (lo + hi) / 2;
        if (m >= over || (m > under && clears(sign * m))) hi = m; else lo = m;
      }
      tightest[side > 0 ? 0 : 1] = failed;
      (side > 0 ? margins.liftLeft : margins.liftRight)[i] = hi * half; // edge angle for now, radians
    }
  }
  for (const a of [margins.liftLeft, margins.liftRight]) {
    spread(a, 0.6 / blade.maxWidth, ds);
    for (let i = 0; i <= S; i++) a[i] *= sign / (widthAt(blade, (blade.length * i) / S) / 2);
  }
  return { margins, blocked };
}

/**
 * Opens cup and curl where the spine's bend would overstretch the margins. A fibre at height z and
 * width w changes length by about |bend * z| + (|twist * w| + slope)^2 / 2, with slope the rate at
 * which the section may open along the blade. The target is 80% of the limit. The finished surface is
 * measured afterwards; this estimate decides nothing.
 */
function relaxSections(leaf: Leaf, segments: readonly Segment[], margins: Margins): void {
  const { blade } = leaf, S = leaf.sampling.stations, ds = blade.length / S, target = 0.8 * leaf.limits.maxStretch, slope = 0.06;
  const bend = new Float64Array(S + 1), twist = new Float64Array(S + 1), buf = halfSection();
  for (const [a, b, k, q] of segments) {
    for (let i = Math.max(0, Math.ceil(a / ds - 1 - 1e-9)); i <= Math.min(S, Math.floor(b / ds + 1 + 1e-9)); i++) {
      bend[i] = Math.max(bend[i], Math.abs(k));
      twist[i] = Math.max(twist[i], Math.abs(q));
    }
  }
  for (const side of [1, -1] as const) {
    if (side < 0 && leaf.controls.curlLeft === leaf.controls.curlRight) { margins.openRight.set(margins.openLeft); break; }
    const cut = new Float64Array(S + 1), open = side > 0 ? margins.openLeft : margins.openRight;
    let tallest = 0;
    for (let i = 0; i <= S; i++) {
      const s = (blade.length * i) / S, half = widthAt(blade, s) / 2;
      const height = (k: number): number => {
        const { cup, curl } = sideTerms(leaf, s, half, side, k);
        let m = 0;
        for (const z of fillSection(half, cup, curl, 0, buf).z) m = Math.max(m, Math.abs(z));
        return m;
      };
      const full = height(1), max = Math.max(0, target - (twist[i] * half + slope) ** 2 / 2) / Math.max(bend[i], 1e-9);
      tallest = Math.max(tallest, full);
      if (full <= max) continue;
      let lo = 0, hi = 1;
      for (let k = 0; k < 20; k++) {
        const m = (lo + hi) / 2;
        if (height(m) <= max) lo = m; else hi = m;
      }
      cut[i] = 1 - lo;
    }
    spread(cut, slope / Math.max(tallest, 0.5), ds);
    for (let i = 0; i <= S; i++) open[i] = 1 - cut[i];
  }
}

export interface Stretch {
  /** Largest and smallest change of length, as a share. */
  max: number;
  min: number;
  atMax: { s: number; w: number };
  atMin: { s: number; w: number };
}

/**
 * Principal stretch of the middle surface, on the continuous strip rather than on triangles, so it
 * does not depend on where stations fall. With section coordinates x(w), z(w) at station s:
 *   X_w = cos(a) B + sin(a) N
 *   X_s = (1 - bend z) T + (x_s - twist z) B + (z_s + twist x) N
 * Each spine segment is taken with the sections at both of its stations, so a jump in bend or twist
 * at an end of the contact is seen from both sides.
 */
export function measureStretch(leaf: Leaf, segments: readonly Segment[], sections: Sections): Stretch {
  const { stations: S, across: A } = leaf.sampling, { blade } = leaf, H = A / 2, ds = blade.length / S, row = A + 1, { x, z, cosine, sine, half: hw } = sections;
  const out: Stretch = { max: -Infinity, min: Infinity, atMax: { s: 0, w: 0 }, atMin: { s: 0, w: 0 } };
  for (const [a, b, bend, twist] of segments) {
    const i = Math.min(S - 1, Math.max(0, Math.floor((a + b) / 2 / ds)));
    for (let j = 0; j <= A; j++) {
      const v = (j - H) / H, k0 = i * row + j, k1 = k0 + row;
      const slide = (v * (hw[i + 1] - hw[i])) / ds; // fixed w, not fixed share of the width
      for (let k = k0; k <= k1; k += row) {
        const c = cosine[k], n = sine[k];
        const xs = (x[k1] - x[k0]) / ds - c * slide, zs = (z[k1] - z[k0]) / ds - n * slide;
        const t = 1 - bend * z[k], u = xs - twist * z[k], y = zs + twist * x[k];
        const E = t * t + u * u + y * y, F = u * c + y * n, m = (E + 1) / 2, d = Math.sqrt(((E - 1) * (E - 1)) / 4 + F * F);
        const hi = Math.sqrt(m + d) - 1, lo = Math.sqrt(Math.max(0, m - d)) - 1, at = k === k0 ? i : i + 1;
        if (hi > out.max) { out.max = hi; out.atMax = { s: ds * at, w: v * hw[at] }; }
        if (lo < out.min) { out.min = lo; out.atMin = { s: ds * at, w: v * hw[at] }; }
      }
    }
  }
  return out;
}

export interface Clearance {
  /** Signed distance of each face point of the lattice, NaN where it was proven not to touch. */
  perPoint: Float64Array;
  /** What each face point's distance is known to be at least, also where it was not measured. */
  atLeast: Float64Array;
  /** The support's normal at the closest point, NaN where it was not asked for, and the distance to its closest other stretch. */
  normals: Float64Array;
  elsewhere: Float64Array;
  /** Least at a lattice point, and least, to 1e-4 mm, in the middle of an edge or a triangle between points that touch. */
  min: number;
  faceMin: number;
  faceAt: Vec3 | null;
  evaluated: number;
  /** Points for which the obstacle gave no answer. */
  unresolved: number;
}

/**
 * The support's normal beside p, at distance d, and how far its closest other stretch is. A support that
 * cannot say is taken to be one smooth body: the contract has no way to ask. Where its closest point is
 * not at the distance it gives, its normal tells nothing, and other parts may be anywhere.
 */
export function beside(on: Support, p: Vec3, d: number): { n: Vec3; other: number } {
  const f = on.foot(p), off = sub(p, f.point);
  return { n: f.normal, other: Math.abs(dot(off, f.normal) - d) < 1e-6 ? on.elsewhere?.(p, Infinity) ?? Infinity : -Infinity };
}

/** Points further than this from the support are not measured one by one, mm. */
const CLOSE = 6;

export function measureClearance(leaf: Leaf, faces: Float64Array, spineRoom: Float64Array, on: Support): Clearance {
  const { stations: S, across: A } = leaf.sampling, { blade } = leaf, row = A + 1, sheet = (S + 1) * row;
  const perPoint = new Float64Array(2 * sheet).fill(NaN), atLeast = new Float64Array(2 * sheet).fill(-Infinity);
  const normals = new Float64Array(6 * sheet).fill(NaN), elsewhere = new Float64Array(2 * sheet).fill(NaN);
  const near = 0.06 + on.facetError;
  let min = Infinity, evaluated = 0, unresolved = 0;
  for (let i = 0; i <= S; i++) {
    // Clearance changes no faster than one moves, so a whole row far enough away is settled by one question.
    const reach = widthAt(blade, (blade.length * i) / S) / 2 + blade.thickness, c = spineRoom[i];
    if (c - reach > CLOSE) {
      min = Math.min(min, c - reach);
      for (let g = 0; g < 2; g++) atLeast.fill(c - reach, g * sheet + i * row, g * sheet + (i + 1) * row);
      continue;
    }
    for (const g of leaf.route.face === 'back' ? [1, 0] : [0, 1]) for (let j = 0, last = -1; j <= A; j++) {
      const v = g * sheet + i * row + j, twin = v < sheet ? v + sheet : v - sheet;
      if (j !== A / 2 && perPoint[twin] >= -near && elsewhere[twin] > 2 * blade.thickness) {
        // The other face rests here and this one lies straight above it: the plane it rests on tells the distance.
        const above = perPoint[twin] + (faces[3 * v] - faces[3 * twin]) * normals[3 * twin] + (faces[3 * v + 1] - faces[3 * twin + 1]) * normals[3 * twin + 1] + (faces[3 * v + 2] - faces[3 * twin + 2]) * normals[3 * twin + 2];
        if (above > near && above > 0.8 * blade.thickness) { atLeast[v] = 0.9 * above; continue; }
      }
      if (last >= 0 && j !== A / 2) {
        const least = perPoint[last] - Math.sqrt((faces[3 * v] - faces[3 * last]) ** 2 + (faces[3 * v + 1] - faces[3 * last + 1]) ** 2 + (faces[3 * v + 2] - faces[3 * last + 2]) ** 2);
        if (least > near + ROUNDING) { min = Math.min(min, least); atLeast[v] = least; continue; }
      }
      const p: Vec3 = [faces[3 * v], faces[3 * v + 1], faces[3 * v + 2]], d = on.clearance(p);
      evaluated++;
      if (!Number.isFinite(d)) { unresolved++; last = -1; continue; }
      last = v;
      perPoint[v] = d;
      atLeast[v] = d;
      if (d < CLOSE) {
        // Asked for straight away, while the obstacle still knows the answer.
        const f = beside(on, p, d);
        normals[3 * v] = f.n[0]; normals[3 * v + 1] = f.n[1]; normals[3 * v + 2] = f.n[2];
        elsewhere[v] = f.other;
      }
      if (d < min) min = d;
    }
  }
  // Flat triangles sag between the points of the lattice, so where those touch look in between too. The
  // distances and normals at two corners tell how deep the middle of their edge sags. It is measured when
  // that is deeper than what was found so far, or near the tolerance, or when it may be something else.
  let faceMin = Infinity, faceAt: Vec3 | null = null;
  const sag = (a: number, b: number): number => ((faces[3 * a] - faces[3 * b]) * (normals[3 * a] - normals[3 * b]) + (faces[3 * a + 1] - faces[3 * b + 1]) * (normals[3 * a + 1] - normals[3 * b + 1]) + (faces[3 * a + 2] - faces[3 * b + 2]) * (normals[3 * a + 2] - normals[3 * b + 2])) / 8;
  const passes = (a: number, b: number, c: number): boolean => {
    // Under a round surface the middle of a triangle lies 4/9 of its three edges' sags below its corners' mean.
    const deep = c < 0 ? sag(a, b) : (4 * (sag(a, b) + sag(b, c) + sag(c, a))) / 9, room = c < 0 ? (perPoint[a] + perPoint[b]) / 2 : (perPoint[a] + perPoint[b] + perPoint[c]) / 3;
    const reach = 2 * near + Math.abs(faces[3 * a] - faces[3 * b]) + Math.abs(faces[3 * a + 1] - faces[3 * b + 1]) + Math.abs(faces[3 * a + 2] - faces[3 * b + 2]);
    return deep >= 0 && room - deep > faceMin - 1e-4 && room - 1.5 * deep > -0.75 * leaf.limits.penetration && Math.min(elsewhere[a], elsewhere[b]) > reach;
  };
  const probe = (a: number, b: number, c = -1): void => {
    if (!(perPoint[a] < near && perPoint[b] < near && (c < 0 || perPoint[c] < near)) || passes(a, b, c)) return;
    const x = 3 * a, y = 3 * b, z = 3 * c;
    const p: Vec3 = c < 0 ? [(faces[x] + faces[y]) / 2, (faces[x + 1] + faces[y + 1]) / 2, (faces[x + 2] + faces[y + 2]) / 2]
      : [(faces[x] + faces[y] + faces[z]) / 3, (faces[x + 1] + faces[y + 1] + faces[z + 1]) / 3, (faces[x + 2] + faces[y + 2] + faces[z + 2]) / 3];
    const d = on.clearance(p);
    evaluated++;
    if (!Number.isFinite(d)) unresolved++;
    else if (d < faceMin) { faceMin = d; faceAt = p; }
  };
  for (let g = 0; g < 2; g++) for (let i = 0; i < S; i++) for (let j = 0; j <= A; j++) {
    const a = g * sheet + i * row + j, b = a + row;
    probe(a, b);
    if (j < A) { probe(a, a + 1); probe(a, b + 1); probe(a, b, b + 1); probe(a, b + 1, a + 1); }
  }
  return { perPoint, atLeast, normals, elsewhere, min, faceMin, faceAt, evaluated, unresolved };
}

export interface Clip {
  part: 'spine' | 'left margin' | 'right margin';
  depth: number;
  s: number;
  at: Vec3;
}

/** The deepest point under the tolerance in each part of the blade. */
export function findClips(leaf: Leaf, clear: Clearance, faces: Float64Array): Clip[] {
  const { stations: S, across: A } = leaf.sampling, row = A + 1, sheet = (S + 1) * row, found = new Map<string, Clip>();
  for (let v = 0; v < clear.perPoint.length; v++) {
    const depth = -clear.perPoint[v];
    if (!(depth > leaf.limits.penetration)) continue;
    const k = v % sheet, j = k % row, w = 2 * (j / A) - 1, part = Math.abs(w) < 0.34 ? 'spine' : w > 0 ? 'left margin' : 'right margin', known = found.get(part);
    if (!known || depth > known.depth) found.set(part, { part, depth, s: (leaf.blade.length * Math.floor(k / row)) / S, at: [faces[3 * v], faces[3 * v + 1], faces[3 * v + 2]] });
  }
  return [...found.values()];
}

/** Stretches of the spine whose nearer face is within the contact gap of the support. */
export function touching(leaf: Leaf, clear: Clearance, gap: number): { start: number; end: number }[] {
  const { stations: S, across: A } = leaf.sampling, L = leaf.blade.length, row = A + 1, sheet = (S + 1) * row, out: { start: number; end: number }[] = [];
  const at = (i: number) => Math.min(clear.perPoint[i * row + A / 2], clear.perPoint[sheet + i * row + A / 2]);
  let open: number | null = null;
  for (let i = 0; i <= S; i++) {
    const v = at(i), s = (L * i) / S, before = i ? at(i - 1) : NaN;
    if (v <= gap && open === null) open = Number.isFinite(before) ? s - ((L / S) * (gap - v)) / (before - v) : s;
    if (!(v <= gap) && open !== null) {
      out.push({ start: open, end: Number.isFinite(v) ? s - ((L / S) * (v - gap)) / (v - before) : (L * (i - 1)) / S });
      open = null;
    }
  }
  if (open !== null) out.push({ start: open, end: L });
  return out;
}

/** Stretches of blade closer together than this, mm, are neighbours and may touch. */
const NEIGHBOURS = 8;

/** The first place where two stretches of the blade that are not neighbours cross. */
export function findSelfCrossing(leaf: Leaf, q: Lattice, faces: Float64Array): { s1: number; s2: number; at: Vec3 } | null {
  const S = q.stations, A = q.across, row = A + 1, sheet = (S + 1) * row, box = new Float64Array(6 * S), L = leaf.blade.length;
  for (let i = 0; i < S; i++) {
    const o = 6 * i;
    box.fill(Infinity, o, o + 3);
    box.fill(-Infinity, o + 3, o + 6);
    for (let g = 0; g < 2; g++) for (let r = 0; r < 2; r++) for (let j = 0; j <= A; j++) {
      const v = 3 * (g * sheet + (i + r) * row + j);
      for (let d = 0; d < 3; d++) {
        const x = faces[v + d];
        if (x < box[o + d]) box[o + d] = x;
        if (x > box[o + 3 + d]) box[o + 3 + d] = x;
      }
    }
  }
  const at = (v: number): Vec3 => [faces[3 * v], faces[3 * v + 1], faces[3 * v + 2]];
  const rowTriangles = (i: number): Vec3[][] => {
    const out: Vec3[][] = [], F = (a: number, j: number) => at(a * row + j), K = (a: number, j: number) => at(sheet + a * row + j);
    for (let j = 0; j < A; j++) {
      out.push([F(i, j), F(i + 1, j), F(i + 1, j + 1)], [F(i, j), F(i + 1, j + 1), F(i, j + 1)]);
      out.push([K(i, j), K(i + 1, j + 1), K(i + 1, j)], [K(i, j), K(i, j + 1), K(i + 1, j + 1)]);
      if (i === S - 1) out.push([F(S, j), K(S, j), K(S, j + 1)], [F(S, j), K(S, j + 1), F(S, j + 1)]);
    }
    for (const j of [0, A]) out.push([F(i, j), F(i + 1, j), K(i + 1, j)], [F(i, j), K(i + 1, j), K(i, j)]);
    return out;
  };
  const known = new Map<number, Vec3[][]>();
  const triangles = (i: number): Vec3[][] => {
    let t = known.get(i);
    if (!t) known.set(i, (t = rowTriangles(i)));
    return t;
  };
  /** Whether a triangle's own box meets that of row k. */
  const reaches = (t: readonly Vec3[], k: number): boolean => {
    for (let d = 0; d < 3; d++) {
      if (Math.min(t[0][d], t[1][d], t[2][d]) > box[6 * k + 3 + d] || Math.max(t[0][d], t[1][d], t[2][d]) < box[6 * k + d]) return false;
    }
    return true;
  };
  const gap = Math.max(2, Math.ceil(NEIGHBOURS / (L / S)));
  for (let i = 0; i < S; i++) for (let k = i + gap; k < S; k++) {
    let apart = false;
    for (let d = 0; d < 3 && !apart; d++) apart = box[6 * i + d] > box[6 * k + 3 + d] || box[6 * k + d] > box[6 * i + 3 + d];
    if (apart) continue;
    const own = triangles(i).filter((t) => reaches(t, k)), other = own.length ? triangles(k).filter((t) => reaches(t, i)) : [];
    for (const t of own) for (const u of other) {
      const p = meet(t, u);
      if (p) return { s1: (L * (i + 0.5)) / S, s2: (L * (k + 0.5)) / S, at: p };
    }
  }
  return null;
}

/** A point where two triangles cross, if any. */
function meet(a: readonly Vec3[], b: readonly Vec3[]): Vec3 | null {
  for (let d = 0; d < 3; d++) {
    if (Math.min(a[0][d], a[1][d], a[2][d]) > Math.max(b[0][d], b[1][d], b[2][d]) || Math.min(b[0][d], b[1][d], b[2][d]) > Math.max(a[0][d], a[1][d], a[2][d])) return null;
  }
  for (let i = 0; i < 3; i++) {
    const p = pierce(a[i], a[(i + 1) % 3], b) ?? pierce(b[i], b[(i + 1) % 3], a);
    if (p) return p;
  }
  return null;
}

function pierce(a: Vec3, b: Vec3, t: readonly Vec3[]): Vec3 | null {
  const e1 = sub(t[1], t[0]), e2 = sub(t[2], t[0]), d = sub(b, a), p = cross(d, e2), det = dot(e1, p);
  if (Math.abs(det) < 1e-14) return null;
  const s = sub(a, t[0]), u = dot(s, p) / det;
  if (u < 0 || u > 1) return null;
  const q = cross(s, e1), v = dot(d, q) / det;
  if (v < 0 || u + v > 1) return null;
  const r = dot(e2, q) / det;
  return r < 0 || r > 1 ? null : [a[0] + r * d[0], a[1] + r * d[1], a[2] + r * d[2]];
}
