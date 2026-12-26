// Looks for the support between the places where the solver measured. The lattice's points are up to
// 5 mm apart, and a thin shoot fits between them; the exact skin also bulges past the flat facets.
//
// The skin is cut into cells. A cell is settled when each quarter of it is shown to stay clear from the
// corner it belongs to, in one of two ways:
//   - the distance at the corner is larger than the way across the quarter, since distance changes no
//     faster than one moves;
//   - only one stretch of the support comes near the quarter, and its tangent plane at the corner's
//     closest point leaves room. The plane holds for a support that curves away. One that curves
//     towards the leaf is allowed twice the curving that the cell's other corners show.
// Other cells are cut in four and measured again on the exact skin. What is still open at the end is
// reported as open, never as clear.
import type { Vec3 } from 'file:///E:/projects/personal/engine/src/contract/types.ts';
import { dist, dot, sub } from 'file:///E:/projects/personal/engine/src/math/vec.ts';
import type { LeafCarrier } from './carrier.ts';
import { beside, type Clearance, type Clip } from './measure.ts';
import type { Leaf } from './spec.ts';
import type { Support } from './obstacle.ts';

export interface SkinReading {
  /** Least distance measured on the skin, mm, and the deepest place past the tolerance. */
  least: number;
  hit?: Clip;
  /** A cell that could not be settled, if any. */
  open?: { at: Vec3; s: number };
  evaluated: number;
}

/** Times that a cell may be cut in four, and places that may be measured in all. */
const MOST_CUTS = 7;
const MOST_PLACES = 12_000;

interface Spot {
  p: Vec3;
  /** Distance to the support: measured when there is a normal, else only a lower bound. */
  c: number;
  n?: Vec3;
  /** Distance to the closest other stretch of the support. */
  other?: number;
  /** Change of the skin's place per u and per v. */
  du?: Vec3;
  dv?: Vec3;
}

/** Corners in the order (u0,v0), (u1,v0), (u0,v1), (u1,v1): the neighbour along u is i ^ 1, along v i ^ 2. */
type Corners = readonly [Spot, Spot, Spot, Spot];

export function proveSkin(leaf: Leaf, shape: LeafCarrier, faces: Float64Array, clear: Clearance, spineRoom: Float64Array, on: Support): SkinReading {
  const { stations: S, across: A } = leaf.sampling, L = leaf.blade.length, limit = leaf.limits.penetration, row = A + 1, sheet = (S + 1) * row;
  const out: SkinReading = { least: Infinity, evaluated: 0 };

  const measure = (spot: Spot): void => {
    spot.c = on.clearance(spot.p);
    const f = beside(on, spot.p, spot.c);
    out.evaluated++;
    spot.n = f.n;
    spot.other = f.other;
    if (spot.c < out.least) out.least = spot.c;
  };

  /**
   * Whether the quarter of the cell next to corner i is clear. bu and bv say how far the middle of the
   * cell's two edges along u, and along v, stands off the straight line between their ends.
   */
  const quarter = (q: Corners, i: number, bu: readonly Vec3[], bv: readonly Vec3[], size: number): boolean => {
    const me = q[i], U = sub(q[i ^ 1].p, me.p), V = sub(q[i ^ 2].p, me.p), twist: Vec3 = sub(sub(q[i ^ 3].p, me.p), [U[0] + V[0], U[1] + V[1], U[2] + V[2]]);
    const reach = size / 2 + Math.sqrt(dot(twist, twist)) / 4;
    if (me.c - reach > 0) return true;
    if (!me.n) measure(me);
    if (me.c - reach > 0) return true;
    if (!(me.c >= -limit)) return false;
    if (me.other! < reach) return false;
    const n = me.n!;
    /** Least of n over half an edge that ends a away and whose middle bulges by e, or by f at the other side. */
    const half = (a: number, e: number, f: number): number => {
      const least = Math.min(e, f) - 0.1 * Math.max(Math.abs(e), Math.abs(f));
      return least >= 0 ? Math.min(0, a / 2 + least) : Math.min(0, a / 2) + least;
    };
    let concave = 0;
    for (let k = 0; k < 4; k++) {
      if (!q[k].n) measure(q[k]);
      concave = Math.max(concave, me.c + dot(n, sub(q[k].p, me.p)) - q[k].c);
    }
    // At half the way a curve has strayed a quarter as far; twice that is allowed.
    const low = me.c + half(dot(n, U), dot(n, bu[0]), dot(n, bu[1])) + half(dot(n, V), dot(n, bv[0]), dot(n, bv[1])) - Math.abs(dot(n, twist)) / 4 - concave / 2;
    return low >= -limit;
  };
  const bulge = (a: Vec3, b: Vec3, by: number): Vec3 => [((a[0] - b[0]) * by) / 8, ((a[1] - b[1]) * by) / 8, ((a[2] - b[2]) * by) / 8];
  const size = (q: Corners, bu: readonly Vec3[], bv: readonly Vec3[]): number => Math.max(dist(q[0].p, q[1].p), dist(q[2].p, q[3].p)) + Math.max(dist(q[0].p, q[2].p), dist(q[1].p, q[3].p))
    + 2.2 * (Math.sqrt(Math.max(dot(bu[0], bu[0]), dot(bu[1], bu[1]))) + Math.sqrt(Math.max(dot(bv[0], bv[0]), dot(bv[1], bv[1]))));

  const settle = (chart: string, u0: number, u1: number, v0: number, v1: number, q: Corners, depth: number): void => {
    const du = u1 - u0, dv = v1 - v0;
    const bu = [bulge(q[0].du!, q[1].du!, du), bulge(q[2].du!, q[3].du!, du)], bv = [bulge(q[0].dv!, q[2].dv!, dv), bulge(q[1].dv!, q[3].dv!, dv)], wide = size(q, bu, bv);
    let settled = true;
    for (let i = 0; i < 4 && settled; i++) settled = quarter(q, i, bu, bv, wide);
    if (settled) return;
    let hit = false;
    for (let i = 0; i < 4; i++) {
      if (!(q[i].c < -limit)) continue;
      hit = true;
      const v = i < 2 ? v0 : v1, u = i % 2 ? u1 : u0, side = chart === 'left' ? 1 : chart === 'right' ? -1 : chart === 'back' || chart === 'front' ? 1 - 2 * u : 0;
      if (-q[i].c > (out.hit?.depth ?? 0)) out.hit = { part: Math.abs(side) < 0.34 ? 'spine' : side > 0 ? 'left margin' : 'right margin', depth: -q[i].c, s: L * (chart === 'root' ? 0 : chart === 'tip' ? 1 : v), at: q[i].p };
    }
    if (hit) return;
    if (depth === MOST_CUTS || out.evaluated >= MOST_PLACES) {
      out.open ??= { at: q[0].p, s: L * (chart === 'root' ? 0 : chart === 'tip' ? 1 : v0) };
      return;
    }
    const um = (u0 + u1) / 2, vm = (v0 + v1) / 2, at = (u: number, v: number): Spot => spotAt(chart, u, v);
    const a = at(um, v0), b = at(u0, vm), c = at(um, vm), d = at(u1, vm), e = at(um, v1);
    settle(chart, u0, um, v0, vm, [q[0], a, b, c], depth + 1);
    settle(chart, um, u1, v0, vm, [a, q[1], c, d], depth + 1);
    settle(chart, u0, um, vm, v1, [b, c, q[2], e], depth + 1);
    settle(chart, um, u1, vm, v1, [c, d, e, q[3]], depth + 1);
  };
  const spotAt = (chart: string, u: number, v: number): Spot => {
    const s = shape.evaluate(chart, u, v), spot: Spot = { p: s.point, c: -Infinity, du: s.du, dv: s.dv };
    measure(spot);
    return spot;
  };

  // The lattice's own points come first, in plain numbers, with what is already known about them. The
  // two faces lie close together, so what was found beside one of them serves the other as well.
  const { atLeast, perPoint, normals, elsewhere } = clear, { alongway, acrossway, normals: up, widths, half } = shape.lattice, F = faces;
  const ask = (v: number): void => {
    const spot: Spot = { p: [F[3 * v], F[3 * v + 1], F[3 * v + 2]], c: 0 };
    measure(spot);
    atLeast[v] = perPoint[v] = spot.c;
    elsewhere[v] = spot.other!;
    for (let d = 0; d < 3; d++) normals[3 * v + d] = spot.n![d];
  };
  const far = (a: number, b: number): number => Math.sqrt((F[3 * a] - F[3 * b]) ** 2 + (F[3 * a + 1] - F[3 * b + 1]) ** 2 + (F[3 * a + 2] - F[3 * b + 2]) ** 2);
  /** How far the way from a to b runs along the normal kept for w. */
  const rise = (w: number, a: number, b: number): number => (F[3 * b] - F[3 * a]) * normals[3 * w] + (F[3 * b + 1] - F[3 * a + 1]) * normals[3 * w + 1] + (F[3 * b + 2] - F[3 * a + 2]) * normals[3 * w + 2];
  /** How far the middle of an edge from a to b, both on the middle surface, bulges along that normal. */
  const swell = (w: number, t: Float64Array, a: number, b: number, by: number): number => ((t[3 * a] - t[3 * b]) * normals[3 * w] + (t[3 * a + 1] - t[3 * b + 1]) * normals[3 * w + 1] + (t[3 * a + 2] - t[3 * b + 2]) * normals[3 * w + 2]) * (by / 8);
  const change = (t: Float64Array, a: number, b: number): number => Math.sqrt((t[3 * a] - t[3 * b]) ** 2 + (t[3 * a + 1] - t[3 * b + 1]) ** 2 + (t[3 * a + 2] - t[3 * b + 2]) ** 2);
  const halfway = (a: number, e: number, f: number, slack: number): number => {
    const least = Math.min(e, f) - 0.1 * Math.max(Math.abs(e), Math.abs(f)) - slack;
    return least >= 0 ? Math.min(0, a / 2 + least) : Math.min(0, a / 2) + least;
  };
  /** A place whose closest point on the support is known: v itself, or the same place on the other face. */
  const witness = (v: number): number => {
    if (!Number.isNaN(normals[3 * v])) return v;
    const twin = v < sheet ? v + sheet : v - sheet;
    if (!Number.isNaN(normals[3 * twin])) return twin;
    ask(v);
    return v;
  };
  const k = new Int32Array(4), m = new Int32Array(4);
  /**
   * The test of `quarter` on a cell between four lattice points, k. `wide` is the width of a column at
   * each of its two rows when u runs across the blade, and 0 on a side strip, where u runs through it.
   */
  const plain = (wide0: number, wide1: number): boolean => {
    for (let i = 0; i < 4; i++) m[i] = k[i] % sheet;
    const across = wide0 > 0, arcU = across ? Math.max(change(acrossway, m[0], m[1]) * wide0, change(acrossway, m[2], m[3]) * wide1) / 8 : 0;
    const arcV = Math.max(change(alongway, m[0], m[2]), change(alongway, m[1], m[3])) / 8;
    const reach = (Math.max(far(k[0], k[1]), far(k[2], k[3])) + Math.max(far(k[0], k[2]), far(k[1], k[3]))) / 2 + 1.5 * (arcU + arcV) + 0.05 * half;
    if (Math.min(atLeast[k[0]], atLeast[k[1]], atLeast[k[2]], atLeast[k[3]]) > reach) return true;
    // The faces lie half a thickness off the surface that the bulges are known for.
    const offU = across ? (half * Math.max(change(up, m[0], m[1]), change(up, m[2], m[3])) ** 2) / 8 : 0, offV = (half * Math.max(change(up, m[0], m[2]), change(up, m[1], m[3])) ** 2) / 8;
    for (let i = 0; i < 4; i++) {
      const v = k[i];
      if (atLeast[v] > reach) continue;
      const w = witness(v);
      if (atLeast[v] > reach) continue;
      const here = perPoint[w] + (w === v ? 0 : rise(w, w, v));
      if (!(perPoint[w] >= -limit && elsewhere[w] >= reach + (w === v ? 0 : far(v, w)))) return false;
      let concave = 0;
      for (let j = 0; j < 4; j++) {
        const known = witness(k[j]);
        concave = Math.max(concave, perPoint[w] + rise(w, w, known) - perPoint[known]);
      }
      const u = across ? halfway(rise(w, v, k[i ^ 1]), swell(w, acrossway, m[1], m[0], wide0), swell(w, acrossway, m[3], m[2], wide1), offU) : Math.min(0, rise(w, v, k[i ^ 1]) / 2);
      const along = halfway(rise(w, v, k[i ^ 2]), swell(w, alongway, m[0], m[2], 1), swell(w, alongway, m[1], m[3], 1), offV);
      const twist = Math.abs(rise(w, v, k[i ^ 3]) - rise(w, v, k[i ^ 1]) - rise(w, v, k[i ^ 2])) / 4;
      if (!(here + u + along - twist - concave / 2 >= -limit)) return false;
    }
    return true;
  };
  const seen = new Map<string, Spot>(), corner = (chart: string, u: number, v: number, at: number): Spot => {
    const key = `${chart} ${at}`;
    let s = seen.get(key);
    if (!s) {
      if (Number.isNaN(normals[3 * at])) ask(at);
      const e = shape.evaluate(chart, u, v);
      seen.set(key, (s = { p: e.point, c: perPoint[at], n: [normals[3 * at], normals[3 * at + 1], normals[3 * at + 2]], other: elsewhere[at], du: e.du, dv: e.dv }));
    }
    return s;
  };
  const cut = (chart: string, u0: number, u1: number, v0: number, v1: number): void =>
    settle(chart, u0, u1, v0, v1, [corner(chart, u0, v0, k[0]), corner(chart, u1, v0, k[1]), corner(chart, u0, v1, k[2]), corner(chart, u1, v1, k[3])], 0);

  const wide = leaf.blade.maxWidth / 2 + leaf.blade.thickness, ds = L / S;
  for (let i = 0; i < S; i++) {
    if (Math.min(spineRoom[i], spineRoom[i + 1]) > wide + 2 * ds) continue;
    const v0 = i / S, v1 = (i + 1) / S, a = i * row, b = a + row;
    // Half a cell is at most half a column and half a station along the skin. The rest is for stretch and thickness.
    const most = 0.9 * (Math.max(widths[i], widths[i + 1]) / A + ds);
    for (let g = 0; g < 2; g++) for (let j = 0; j < A; j++) {
      const o = g * sheet + j;
      // Columns are counted from the right edge, and u from the left one.
      k[0] = o + a + 1; k[1] = o + a; k[2] = o + b + 1; k[3] = o + b;
      if (atLeast[k[0]] > most && atLeast[k[1]] > most && atLeast[k[2]] > most && atLeast[k[3]] > most) continue;
      if (!plain(widths[i] / A, widths[i + 1] / A)) cut(g ? 'back' : 'front', 1 - (j + 1) / A, 1 - j / A, v0, v1);
    }
    for (let g = 0; g < 2; g++) {
      const j = g ? 0 : A;
      k[0] = a + j; k[1] = sheet + a + j; k[2] = b + j; k[3] = sheet + b + j;
      if (!plain(0, 0)) cut(g ? 'right' : 'left', 0, 1, v0, v1);
    }
  }
  for (const i of [0, S]) for (let j = 0; j < A; j++) {
    const o = i * row + j;
    k[0] = o + 1; k[1] = o; k[2] = sheet + o + 1; k[3] = sheet + o;
    if (Math.min(atLeast[k[0]], atLeast[k[1]], atLeast[k[2]], atLeast[k[3]]) <= widths[i] / A + 2 * half) cut(i ? 'tip' : 'root', 1 - (j + 1) / A, 1 - j / A, 0, 1);
  }
  return out;
}
