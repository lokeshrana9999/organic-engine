// The closed surface swept by a section, an oval or a free closed curve, along a route. Tubes and bulk bodies are both this shape;
// they differ only in their outline: how station and size run from one pole to the other.
//
//   P(phi, w) = C(s) + f * Q,   Q = a cos(phi) A + b sin(phi) B
//
// s(w) runs along the route and f(w) is a scale that falls to 0 at both poles. A and B are the
// route's twist-free frame, turned by the roll. At a pole the ring shrinks to a point, so du is
// zero there, but dP/dphi / f = dQ/dphi is not: normal and curvature are built from that, and
// stay exact right up to and at the pole.
import { Compiled, usesCompiled } from '../compiled/index.ts';
import { tableOf } from '../compiled/table.ts';
import type { FineZone, Carrier, CarrierKind, Chart, Issue, Mesh, RestShape, SurfacePoint, Vec3 } from '../contract/types.ts';
import type { Path } from '../math/path.ts';
import type { Jet } from '../math/interpolate.ts';
import { between, falloff } from '../math/interpolate.ts';
import { principal } from '../math/curvature.ts';
import { plus, scaled, still, type Jet2 } from '../math/jet.ts';
import { add, angle, combine, cross, dist, dot, len, mad, mul, sub, unit } from '../math/vec.ts';
import { PartBuilder } from '../mesh/builder.ts';
import { buildFacing } from '../mesh/facing.ts';
import { edgeNear, placeStations } from '../mesh/stations.ts';
import { spotOn, type Spot } from '../fields/field.ts';
import { fade, offEnds } from '../fields/index.ts';
import { blame, type Share } from './effects.ts';
import { edgeOf, featureOf, finestOf, LEAST_LEFT, listOfChange, moved, namesOf, pivots, pushAt, STEP, still as unmoved, without, type Axis, type Change, type First, type Push } from './reshape.ts';
import { edgeAt, struck, type Ground, type Stroked } from './strokes.ts';
import { POINTS, curveAt, type Controls } from './section.ts';
import { checkAddress, checkEdge, checkTriangles, noFacing, TRIANGLE_LIMIT, type Hold, type Made } from './input.ts';

/** The oval at a station: half-axes along A and B, and the roll in radians. */
export interface Section {
  a: Jet;
  b: Jet;
  roll: Jet;
}
/** Any closed curve at a station: controls in mm along A and B with their derivatives by station. On a cap it turns into an oval towards the pole. */
export interface FreeSection { controls: Controls; roll: Jet }

/** Outline by v: station s and scale f with two derivatives, and ds/f, which stays finite at a pole. */
export interface Outline {
  s: Jet;
  f: Jet;
  ratio: number;
  /** True on an end cap: the section stays what it is at the body's end, whatever s rounds to. */
  capped?: boolean;
  /** By v, how much of a free section is left on a cap: 1 where the cap starts, 0 at the pole. */
  share?: Jet;
}

export interface SweepShape {
  part: string;
  kind: CarrierKind;
  route: Path;
  section(s: number, capped: boolean): Section | FreeSection;
  outline(v: number): Outline;
  /** v values where a mesh line must lie: both poles and any change of outline. */
  breaks: readonly number[];
  /** v values close enough together that neither a bend of the route nor a change of section hides between two. */
  stations: readonly number[];
  hold?: Hold;
  /** What each effect adds to how far the middle line bends towards a direction at a station, 1/mm. */
  shares?(s: number, towards: Vec3): Share[];
  /** How much closer than evenly mesh lines around must lie for a free section. */
  crowding?: number;
  /** The same surface in the compiled library, which is faster. */
  compiled?: Compiled;
  /** Whether it may be sent to the library as tables. Shapes that were there before the library could read them keep their own formulas, and with them every digit. */
  tables?: boolean;
  /** The roll of the section at a station by itself, for whoever needs only that. */
  roll?(s: number): Jet;
  /** The start closes in a flat floor: v up to which that and the rounding beside it reach. */
  floor?: number;
  /** It has no ends: v = 1 is v = 0, and nothing closes it. */
  round?: boolean;
  /** Stations at which the section changes its course. */
  places?: readonly number[];
  /** What was done to the finished surface, and that surface. */
  changed?: { change: Change; plain: SweepCarrier; centres: readonly Vec3[] };
}

export const SWEEP_CHART = 'side';
/** Largest share of its bend radius a section may fill before the inside of the bend folds. */
export const BEND_FILL = 0.95;
const PROBES = 8;
/** Most the straight line between two rows may lean off the surface at either end, as a sine, and how often a strip is halved for it. */
const STEEP = 0.6;
const SPLITS = 10;
const TAU = 2 * Math.PI;

const ZERO: Jet = [0, 0, 0], ONE: Jet = [1, 0, 0];
/** A free section by v instead of by station, and the oval of the same extents that a cap ends in. */
function freeRing([c, c1, c2]: Controls, s: Jet, share: Jet = ONE) {
  const [front, left, back, right] = [0, 0.25, 0.5, 0.75].map((u) => curveAt(c, u)[0]);
  return {
    c: [c, c1.map((x) => x * s[1]), c2.map((x, i) => x * s[1] * s[1] + c1[i] * s[2])] as const, w: share,
    half: [(front[0] - back[0]) / 2, (left[1] - right[1]) / 2] as const,
  };
}

/** Curvature next to a pole is read this far from it, by v. */
const NEAR_POLE = 1e-3;
export interface Whole { point: Vec3; normal: Vec3; a: Vec3; b: Vec3; wide: number; forms: readonly [number, number, number] }
type Ring = ReturnType<SweepCarrier['ringAt']>;
/** How the normal turns along a direction, from how much the surface bends along it and `a`, and along it and `b`. */
const turning = (a: Vec3, b: Vec3): ((x: number, y: number) => Vec3) => { const E = dot(a, a), F = dot(a, b), G = dot(b, b), det = E * G - F * F; return (x, y) => combine(-(G * x - F * y) / det, a, -(E * y - F * x) / det, b, 0, a); };
/** Where a field on a ring, with its slopes, is not the same at the end of the length as at its start. */
export function openAt(ring: Carrier, field: (u: number, v: number) => readonly number[]): { u: number } | undefined {
  const { length } = ring.rest!, wide = ring.charts[0].restSize[0];
  for (let i = 0; i < 64; i++) {
    const u = i / 64, [h, hu, hv] = field(u, 0), [k, ku, kv] = field(u, 1 - 1e-9);
    if (Math.abs(h - k) > 1e-6 || Math.abs(hu - ku) / wide > 1e-4 || Math.abs(hv - kv) / length > 1e-4) return { u };
  }
  return undefined;
}
export const notClosed = (part: string, what: string, at?: Vec3): Issue => ({
  code: 'ring-does-not-close', parts: [part], ...(at ? { at } : {}), message: `${what} is not the same at the end of '${part}' as at its start, and on a ring the two are one place.`,
  hint: 'Let a pattern repeat a whole number of times along it (`count` with direction 0 or 90), keep an effect away from the start with `where.along`, and end rows with the value they start with.',
});
const RINGS = 512;
const tables = new WeakMap<object, number[] | undefined>();
/** Each route, section and outline is worked out once, also where shapes share it. */
const once = (of: object, make: () => number[] | undefined): number[] | undefined => { if (!tables.has(of)) tables.set(of, make()); return tables.get(of); };

export class SweepCarrier implements Carrier {
  readonly part: string;
  readonly kind: CarrierKind;
  readonly charts: readonly Chart[];
  readonly compiled?: Compiled;
  private readonly shape: SweepShape;
  /** What a whole ring shares. Neighbouring vertices ask for the same `v`, and most of the work is in here. */
  private readonly rings = new Map<number, Ring>();

  constructor(shape: SweepShape) {
    this.part = shape.part;
    this.kind = shape.kind;
    this.shape = { ...shape, stations: [...new Set([...shape.breaks, ...shape.stations])].sort((a, b) => a - b) };
    this.compiled = shape.compiled ?? (shape.tables && !shape.round ? this.listed : undefined);
    // Down the middle of the chart, u = 0.5, as the contract says.
    let along = 0;
    const v = between(this.shape.stations, Math.ceil(512 / this.shape.stations.length));
    for (let i = 1; i < v.length; i++) along += len(this.evaluateAt(0.5, (v[i - 1] + v[i]) / 2).dv) * (v[i] - v[i - 1]);
    this.charts = [{ id: SWEEP_CHART, periodic: [true, !!shape.round], restSize: [this.girth(0.5), along], ...(shape.floor === undefined ? {} : { floor: shape.floor }) }];
  }

  evaluate(chart: string, u: number, v: number): SurfacePoint {
    checkAddress(this, chart, u, v);
    return this.evaluateAt(u, v);
  }

  held(chart: string, u: number, v: number): number {
    checkAddress(this, chart, u, v);
    const { hold, outline } = this.shape;
    return hold ? falloff(outline(v).s[0], hold.length, hold.fade) : 0;
  }

  /** How far the section is turned about the line at a place, in rounds, and by v. */
  rollAt(v: number): readonly [number, number] {
    if (this.shape.changed) return this.shape.changed.plain.rollAt(v);
    const { s, capped = false } = this.shape.outline(v), roll = this.shape.roll?.(s[0]) ?? this.shape.section(s[0], capped).roll;
    return [roll[0] / TAU, capped ? 0 : (roll[1] * s[1]) / TAU];
  }

  /** The shape at rest. Along is the share of the route, so it runs beyond 0 and 1 on the end caps. */
  get rest(): RestShape {
    const { route, outline, part, round = false } = this.shape, { length } = route;
    return { part, sheet: false, ...(round ? { round } : {}), length, wide: this.charts[0].restSize[0], at: (chart, u, v) => {
      checkAddress(this, chart, u, v);
      const { s } = outline(this.turnsRound(v)), along: Jet2 = [s[0] / length, 0, s[1] / length, 0, 0, s[2] / length];
      return { along, across: [u === 1 ? 0 : u, 1, 0, 0, 0, 0], edge: round ? still(length) : scaled(along[0] <= 0.5 ? along : plus(still(1), scaled(along, -1)), length) };
    } };
  }

  /** What a mesh made elsewhere has to know: where to look along v, and how much closer than evenly lines lie around. */
  get lines(): Pick<SweepShape, 'stations' | 'crowding'> { return this.shape; }

  private twin?: { made: Compiled | undefined };
  /** The shape in the compiled library as tables, whether or not it is evaluated there. */
  get listed(): Compiled | undefined {
    if (!usesCompiled() || this.shape.round) return undefined;
    if (!this.twin) { const list = this.list(); this.twin = { made: list && new Compiled(list) }; }
    return this.twin.made;
  }
  private list(): number[] | undefined {
    const { changed } = this.shape;
    if (changed) {
      const plain = changed.plain.list(), change = listOfChange(changed.change, changed.centres);
      return plain && change && [...plain.slice(0, -1), 1].concat(change);
    }
    const { route, section, outline, breaks, stations, places = [] } = this.shape, { length } = route, free = !('a' in section(0, false)), inside = (s: number): boolean => s > 0 && s < length;
    const rows = once(outline, () => tableOf((v) => { const { s, f, ratio, share = ONE, capped } = outline(v); return [...s, ...f, ratio, ...share, +!!capped]; }, stations, breaks));
    const way = once(route, () => tableOf((s) => { const p = route.at(s); return [...p.point, ...p.tangent, ...p.bend, ...p.bendRate, ...p.side]; }, [outline(0).s[0], ...route.knots, 0, length, outline(1).s[0]]));
    const cuts = once(section, () => tableOf((s) => {
      const q = section(s, false);
      if ('a' in q) return [...q.roll, ...q.a, ...q.b];
      const [c, c1, c2] = q.controls, out = new Float64Array(5 + 6 * POINTS);
      out.set([...q.roll, ...freeRing(q.controls, ONE).half]);
      [c, c1, c2].forEach((x, i) => out.set(x, 5 + 2 * i * POINTS));
      return out;
    }, [0, ...places.filter(inside), length], [0, length]));
    return way && cuts && rows && [2, length, +free].concat(way, cuts, rows, [0]);
  }

  /** @internal */
  ringAt(v: number) {
    const { route, section, outline } = this.shape;
    const { s, f, ratio, capped = false, share } = outline(v), at = route.at(s[0]), found = section(s[0], capped), { roll } = found;
    const T = at.tangent, K = at.bend, J = at.bendRate;

    // The rolled frame and its first two derivatives by station.
    const cr = Math.cos(roll[0]), sr = Math.sin(roll[0]);
    const A = combine(cr, at.side, sr, at.other, 0, T), B = combine(-sr, at.side, cr, at.other, 0, T);
    const ak = dot(A, K), bk = dot(B, K);
    const A1 = combine(roll[1], B, -ak, T, 0, K), B1 = combine(-roll[1], A, -bk, T, 0, K);
    const A2 = mad(combine(roll[2], B, -roll[1] * roll[1], A, -ak, K), T, -2 * roll[1] * bk - dot(A, J));
    const B2 = mad(combine(-roll[2], A, -roll[1] * roll[1], B, -bk, K), T, 2 * roll[1] * ak - dot(B, J));
    const { a, b } = 'a' in found ? found : { a: ZERO, b: ZERO }, free = 'a' in found ? undefined : freeRing(found.controls, s, share);
    return { s, f, ratio, at, a, b, free, T, K, A, B, A1, B1, A2, B2 };
  }

  private evaluateAt(u: number, w: number): SurfacePoint {
    const v = this.turnsRound(w);
    if (this.compiled) return this.compiled.evaluate(0, u, v);
    if (this.shape.changed) return this.changedAt(u, v);
    const { point, normal, a, b, wide, forms: [ring, mixed, along] } = this.wholeAt(u, v);
    return { point, normal, du: mul(a, wide), dv: b, curvature: principal(a, b, ring, mixed, along) };
  }

  /**
   * A place with two directions along the surface that are there at a pole as well: `a` once around over the scale `wide`, which
   * falls to 0 at a pole, and `b` along. `forms`: how much the surface bends towards its normal along a and a, a and b, b and b.
   */
  private wholeAt(u: number, w: number): Whole {
    const v = this.turnsRound(w);
    let shared = this.rings.get(v);
    if (!shared) {
      shared = this.ringAt(v);
      if (this.rings.size >= RINGS) this.rings.clear();
      this.rings.set(v, shared);
    }
    if (shared.free) return this.freeAt(shared, shared.free, u);
    const { s, f, ratio, at, a, b, T, K, A, B, A1, B1, A2, B2 } = shared;
    // u = 1 is u = 0: taking the same phase makes the seam exact, not just close.
    const phi = TAU * (u === 1 ? 0 : u), c = Math.cos(phi), n = Math.sin(phi);
    const Q = combine(a[0] * c, A, b[0] * n, B, 0, T), Qu = combine(-a[0] * n, A, b[0] * c, B, 0, T);
    const Qs = add(combine(a[1] * c, A, a[0] * c, A1, 0, T), combine(b[1] * n, B, b[0] * n, B1, 0, T));
    const Qus = add(combine(-a[1] * n, A, -a[0] * n, A1, 0, T), combine(b[1] * c, B, b[0] * c, B1, 0, T));
    const Qss = add(combine(a[2] * c, A, 2 * a[1] * c, A1, a[0] * c, A2), combine(b[2] * n, B, 2 * b[1] * n, B1, b[0] * n, B2));

    const point = mad(at.point, Q, f[0]);
    const drift = mad(T, Qs, f[0]);
    const dv = combine(s[1], drift, f[1], Q, 0, T);
    const normal = unit(cross(Qu, dv));

    // Second form on the basis (dP/dphi / f, dP/dv). d2Q/dphi2 = -Q, so the ring term is -Q.n / f.
    // Close to a pole both parts vanish; dv.n = 0 turns it into the second, finite expression.
    const ring = f[0] < 0.5 && f[1] !== 0 ? (ratio / f[1]) * dot(drift, normal) : -dot(Q, normal) / f[0];
    const mixed = s[1] * dot(Qus, normal);
    const bendAlong = add(
      combine(s[1] * s[1], K, s[2], drift, f[2], Q),
      combine(2 * f[1] * s[1], Qs, f[0] * s[1] * s[1], Qss, 0, T),
    );
    return { point, normal, a: Qu, b: dv, wide: TAU * f[0], forms: [ring, mixed, dot(bendAlong, normal)] };
  }

  /** The same for a free section. Its place around is u itself, and W is the section's point as seen from the middle line. */
  private freeAt({ s, f, ratio, at, T, K, A, B, A1, B1, A2, B2 }: Ring, free: NonNullable<Ring['free']>, u: number): Whole {
    const { c, w, half } = free, e = TAU * (u === 1 ? 0 : u), oval = [half[0] * Math.cos(e), half[1] * Math.sin(e)], ovalU = [-TAU * half[0] * Math.sin(e), TAU * half[1] * Math.cos(e)];
    const [C, Cu, Cuu] = curveAt(c[0], u), [D, Du] = curveAt(c[1], u), [E] = curveAt(c[2], u);
    // Section and oval mixed, with derivatives by u and v.
    const X = [0, 1].map((i) => {
      const d = C[i] - oval[i], du = Cu[i] - ovalU[i];
      return { at: w[0] * d + oval[i], u: w[0] * du + ovalU[i], v: w[0] * D[i] + w[1] * d, uv: w[0] * Du[i] + w[1] * du, vv: w[0] * E[i] + 2 * w[1] * D[i] + w[2] * d, round: Cuu[i] + TAU * TAU * C[i] };
    });
    const [x, y] = X, turned = (p: number, q: number, r: number, t: number): Vec3 => add(combine(p, A, q, B, 0, T), combine(r * s[1], A1, t * s[1], B1, 0, T));
    const W = combine(x.at, A, y.at, B, 0, T), Wu = combine(x.u, A, y.u, B, 0, T), Wv = turned(x.v, y.v, x.at, y.at), Wuv = turned(x.uv, y.uv, x.u, y.u);
    const Wvv = add(turned(x.vv, y.vv, 2 * x.v, 2 * y.v), add(combine(x.at * s[1] * s[1], A2, y.at * s[1] * s[1], B2, 0, T), combine(x.at * s[2], A1, y.at * s[2], B1, 0, T)));
    const point = mad(at.point, W, f[0]), dv = add(combine(s[1], T, f[1], W, 0, T), mul(Wv, f[0])), normal = unit(cross(Wu, dv));
    // Second form on the basis (dW/du, dP/dv). The oval's share of d2W/du2 is -W times a number; what is left of the section has
    // died out faster than f where both vanish, at a pole.
    const out = f[0] < 0.5 && f[1] !== 0 ? -(ratio * dot(T, normal) + dot(Wv, normal)) / f[1] : dot(W, normal) / f[0];
    const ring = -TAU * TAU * out + (f[0] > 0 ? (w[0] / f[0]) * dot(combine(x.round, A, y.round, B, 0, T), normal) : 0);
    const bendAlong = add(combine(s[1] * s[1], K, s[2], T, f[2], W), combine(2 * f[1], Wv, f[0], Wvv, 0, T));
    return { point, normal, a: Wu, b: dv, wide: f[0], forms: [ring, dot(Wuv, normal), dot(bendAlong, normal)] };
  }

  /** The middle line at a place along, and how it runs by the share of the length. */
  private axisAt(t: number): Axis {
    const { length } = this.shape.route, at = this.shape.route.at(t * length);
    return { point: at.point, way: mul(at.tangent, length) };
  }

  /** The changed surface at a place, by the directions of `wholeAt`. `kept`: how much of its area is left, below 0 where it is turned over. */
  /** On a ring v = 1 is v = 0, so the seam there is exact and not just close. */
  private turnsRound(v: number): number { return v === 1 && this.shape.round ? 0 : v; }

  private firstAt(u: number, v: number, { pushes, moves, strokes }: Change): { first: First; wide: number; kept: number; same: boolean } {
    const { plain, centres } = this.shape.changed!, p = plain.wholeAt(u, v), spot = spotOn(plain, SWEEP_CHART, u, v), { along } = spot.rest;
    const [ring, mixed, bent] = p.forms, turned = turning(p.a, p.b), by = strokes?.length ? struck(strokes, this.groundAt(u, v, p, spot, pushes, [turned(ring, mixed), turned(mixed, bent)]), !!pushes.length) : undefined;
    const [h, hu, hv] = by?.h ?? (pushes.length ? pushAt(pushes, spot) : [0, 0, 0]), calm = unmoved(moves, along[0]);
    let first: First = { point: p.point, a: p.a, b: p.b, out: p.normal };
    if (calm && h === 0 && hu === 0 && hv === 0 && (by?.still ?? true)) return { first, wide: p.wide, kept: 1, same: true };
    const area = (f: First): number => dot(cross(f.a, f.b), f.out), before = area(first);
    first = { ...first, point: mad(p.point, p.normal, h), a: mad(mad(p.a, p.normal, by ? hu : hu && hu / p.wide), turned(ring, mixed), h), b: mad(mad(p.b, p.normal, hv), turned(mixed, bent), h) };
    if (by && !by.still) first = { ...first, point: add(first.point, by.d), a: add(first.a, by.a), b: add(first.b, by.b) };
    let kept = area(first) / before;
    if (!calm) {
      const was = area(first);
      first = moved(moves, centres, along[0], [0, along[2]], first, this.axisAt(along[0]));
      kept = Math.min(kept, area(first) / was);
    }
    return { first, wide: p.wide, kept, same: false };
  }

  /** A place as strokes ask for it. Slopes by u are taken over the scale of its ring, so that they are there at a pole as well. */
  private groundAt(u: number, v: number, p: Whole, spot: Spot, pushes: readonly Push[], [na, nb]: readonly [Vec3, Vec3]): Ground {
    const { plain } = this.shape.changed!, { along } = spot.rest, { length } = this.shape.route, { round } = this.shape, over = (j: readonly number[]): [number, number, number] => [j[0], j[1] && j[1] / p.wide, j[2]];
    return {
      ...(round ? { loop: length } : {}), q: p.point, qa: p.a, qb: p.b, p: p.point, pa: p.a, pb: p.b, n: p.normal, na, nb, s: [along[0] * length, 0, along[2] * length], field: (f) => over(f.at(spot)),
      ends: () => { const { rest } = plain; return round ? [1, 0, 0] : over(offEnds(rest, Math.min(rest.wide / TAU, rest.length / 4)).at(spot)); },
      pushes: ([x, y]) => {
        if (!x && !y) return over(pushAt(pushes, spot));
        const [around, far] = plain.charts[0].restSize, w = v + x / far, at = round ? w - Math.floor(w) : Math.min(1, Math.max(0, w)), q = u + y / around, [h, hu, hv] = pushAt(pushes, spotOn(plain, SWEEP_CHART, q - Math.floor(q), at));
        return over([h, hu, round || at === w ? hv : 0]);
      },
    };
  }
  /** What strokes made of it, and the shape as it was without them. */
  get stroked(): Stroked<SweepCarrier> | undefined {
    const { change, plain } = this.shape.changed ?? {}, strokes = change?.strokes;
    if (!strokes?.length) return undefined;
    const { pushes, moves } = change!, { changed: _, ...own } = this.shape;
    return {
      strokes, from: () => (pushes.length || moves.length ? new SweepCarrier({ ...own, changed: { ...this.shape.changed!, change: { pushes, moves } } }) : plain!),
      edgeAt: (chart, u, v) => { const p = plain!.evaluate(chart, u, v); return edgeAt(strokes, { q: p.point, n: p.normal, s: [this.rest.at(chart, u, v).along[0] * this.shape.route.length, 0, 0], ...(this.shape.round ? { loop: this.shape.route.length } : {}) }); },
    };
  }

  /** A place with two directions along the surface that are there at a pole as well, and how much it bends along them: see `wholeAt`. */
  formsAt(u: number, v: number): Whole & { by: readonly [Vec3, Vec3] } { return this.shape.changed ? this.changedWhole(u, v) : this.byItself(this.wholeAt(u, v)); }

  /** How the normal turns by u and by v. */
  turnsAt(u: number, v: number): readonly [Vec3, Vec3] {
    if (this.compiled && this.listed) { const { wide, turns: [a, b] } = this.listed.whole(u, v); return [mul(a, wide), b]; }
    const { wide, forms: [ring, mixed, along], by: [a, b] } = this.shape.changed ? this.changedWhole(u, v) : this.byItself(this.wholeAt(u, v)), turned = turning(a, b);
    return [mul(turned(ring, mixed), wide), turned(mixed, along)];
  }
  private byItself(w: Whole): Whole & { by: readonly [Vec3, Vec3] } { return { ...w, by: [w.a, w.b] }; }

  /** `wholeAt` of the changed shape. `by`: the directions its forms are for, which beside a pole are those of a place close by. */
  private changedWhole(u: number, v: number): Whole & { by: readonly [Vec3, Vec3] } {
    const { change, plain } = this.shape.changed!, { first: { point, a, b }, wide, same } = this.firstAt(u, v, change);
    if (same) return this.byItself(plain.shape.changed ? plain.changedWhole(u, v) : plain.wholeAt(u, v));
    // At a pole there is no going around it, so its curvature is that of a place close by.
    const small = STEP * Math.min(finestOf(change), this.shape.route.length / 10, len(a) * TAU), { round } = this.shape, y = round ? v : Math.min(1 - NEAR_POLE, Math.max(NEAR_POLE, v));
    const { first: f, wide: w } = this.firstAt(u, y, change), n = unit(cross(f.a, f.b)), hu = Math.min(1e-3, small / (len(f.a) * w)), hv = Math.min(NEAR_POLE / 2, small / len(f.b)), at = (p: number, q: number) => { const g = this.firstAt(p - Math.floor(p), round ? q - Math.floor(q) : q, change); return { a: mul(g.first.a, g.wide), b: g.first.b }; };
    const right = at(u + hu, y), left = at(u - hu, y), up = at(u, y + hv), down = at(u, y - hv), by = (p: Vec3, q: Vec3, h: number): number => dot(sub(p, q), n) / (2 * h);
    return { point, normal: unit(cross(a, b)), a, b, wide, forms: [by(right.a, left.a, hu) / (w * w), by(up.a, down.a, hv) / w, by(up.b, down.b, hv)], by: [f.a, f.b] };
  }
  private changedAt(u: number, v: number): SurfacePoint {
    const { point, normal, a, b, wide, forms, by } = this.changedWhole(u, v);
    return { point, normal, du: mul(a, wide), dv: b, curvature: principal(...by, ...forms) };
  }

  /** The same shape with a change on top. Its addresses stay what they are. */
  changedBy(change: Change): Made {
    const carrier = new SweepCarrier({ ...this.shape, compiled: undefined, tables: true, changed: { change, plain: this, centres: pivots(change.moves, (t) => this.axisAt(t)) } }), faults = carrier.changeFaults();
    return faults.length ? { status: 'infeasible', issues: faults } : { status: 'ok', carrier, issues: [] };
  }

  /** The place by v from which on every ring lies at least `gap` beyond a plane, for a shape that starts behind it. Undefined where none does. */
  clearOf(place: Vec3, out: Vec3, gap: number): number | undefined {
    const least = (v: number): number => { let low = Infinity; for (let i = 0; i < 32; i++) low = Math.min(low, dot(sub(this.evaluateAt(i / 32, v).point, place), out)); return low - gap; };
    const n = 200;
    let i = 1;
    while (i < n && least(i / n) < 0) i++;
    if (i === n) return undefined;
    let [lo, hi] = [(i - 1) / n, i / n];
    for (let k = 0; k < 40; k++) { const m = (lo + hi) / 2; if (least(m) < 0) lo = m; else hi = m; }
    return hi;
  }

  /**
   * The same shape with its start closed later, at `from` by v, by a round end that is about as deep as the shape is thick there.
   * From there on it is the shape itself.
   */
  startingAt(from: number): SweepCarrier {
    const { outline, changed, stations, breaks } = this.shape, at = outline(from).s, radius = this.girth(from) / TAU;
    let deep = Math.min(0.5 * (1 - from), radius / Math.max(1e-9, at[1]));
    // The place where it is as thick as the shape lies one radius further on.
    for (let i = 0; i < 6; i++) deep = Math.min(0.5 * (1 - from), (deep * radius) / Math.max(1e-9, outline(from + deep).s[0] - at[0]));
    // By its own v: a quarter of a circle up to `end`, and evenly from there, at the pace the circle ends with.
    const end = 1 / (1 + (2 * (1 - from - deep)) / (Math.PI * deep)), pace = (deep * Math.PI) / (2 * end), turn = Math.PI / (2 * end);
    const own = (v: number): number => (v < end ? from + deep * (1 - Math.cos(turn * v)) : v === 1 ? 1 : from + deep + pace * (v - end));
    const back = (x: number): number => (x < from + deep ? Math.acos(1 - (x - from) / deep) / turn : Math.min(1, end + (x - from - deep) / pace));
    const later = (v: number): Outline => {
      const o = outline(own(v)), low = v < end, c = low ? Math.cos(turn * v) : 0, n = low ? Math.sin(turn * v) : 1, [V1, V2] = [pace * n, pace * turn * c];
      const f1 = o.f[1] * V1, f2 = o.f[2] * V1 * V1 + o.f[1] * V2, share = o.share ?? ONE, [y, y1, y2] = low ? fade(v / end) : ONE, w = [share[0], share[1] * V1, share[2] * V1 * V1 + share[1] * V2], s = [y, y1 / end, y2 / (end * end)];
      return {
        s: [o.s[0], o.s[1] * V1, o.s[2] * V1 * V1 + o.s[1] * V2], ratio: (o.s[1] / o.f[0]) * pace, capped: o.capped,
        f: [o.f[0] * n, f1 * n + o.f[0] * turn * c, f2 * n + 2 * f1 * turn * c - o.f[0] * turn * turn * (low ? n : 0)],
        share: [w[0] * s[0], w[1] * s[0] + w[0] * s[1], w[2] * s[0] + 2 * w[1] * s[1] + w[0] * s[2]],
      };
    };
    const kept = (list: readonly number[]): number[] => list.filter((v) => v > from).map(back);
    return new SweepCarrier({ ...this.shape, compiled: undefined, tables: true, outline: later, breaks: [0, end, ...kept(breaks), 1], stations: [...Array.from({ length: 9 }, (_, i) => (end * i) / 8), ...kept(stations), 1], ...(changed ? { changed: { ...changed, plain: changed.plain.startingAt(from) } } : {}) });
  }

  /** Places where moving the surface has folded it. The refusal names the effect without which most would be left there. */
  private changeFaults(): Issue[] {
    const { change, plain } = this.shape.changed!, [around, along] = this.charts[0].restSize, small = featureOf(change), many = (extent: number, least: number): number => Math.min(400, Math.max(least, Math.ceil((8 * extent) / small)));
    const rows = [...new Set([...between([0, 1], many(along, 64)), ...this.shape.stations])], columns = many(around, 24);
    const { compiled } = this, left = (x: number, y: number): number => (compiled ? compiled.whole(x, y) : this.firstAt(x, y, change)).kept;
    if (this.shape.round) for (const { name, amount, field } of change.pushes) {
      const gap = openAt(plain, (x, y) => field.at(spotOn(plain, SWEEP_CHART, x, y)));
      if (gap && amount) return [notClosed(this.part, `Effect '${name}'`, this.evaluateAt(gap.u, 0).point)];
    }
    let least = Infinity, u = 0, v = 0;
    for (const y of rows) for (let i = 0; i < columns; i++) { const kept = left(i / columns, y); if (kept < least) { least = kept; u = i / columns; v = y; } }
    if (least >= LEAST_LEFT) return [];
    return [blame({
      code: 'surface-fold', parts: [this.part], at: this.firstAt(u, v, change).first.point, observed: least, limit: LEAST_LEFT, unit: 'ratio',
      message: `'${this.part}' folds over itself where its surface is moved: ${least.toFixed(2)} of its area is left there.`,
    }, namesOf(change).map((name) => ({ name, size: Math.max(1e-12, this.firstAt(u, v, without(change, name)).kept - least) })))];
  }

  /** Length once around at v. The trapezoid rule converges very fast on a closed smooth ring. */
  private girth(v: number): number {
    let sum = 0;
    for (let i = 0; i < 64; i++) sum += len(this.evaluateAt(i / 64, v).du) / 64;
    return sum;
  }

  /** Places where the section is wider than the bend it sits in, so the surface would fold. */
  faults(): Issue[] {
    const { route, section, outline, stations } = this.shape;
    let worst = 0, at: Vec3 = [0, 0, 0], station = 0, towards: Vec3 = [0, 0, 0];
    const fill = (v: number): number => {
      const { s, f, capped = false } = outline(v);
      const p = route.at(s[0]), found = section(s[0], capped), { roll } = found, c = Math.cos(roll[0]), n = Math.sin(roll[0]);
      const x = dot(p.side, p.bend), y = dot(p.other, p.bend), bent = [c * x + n * y, c * y - n * x];
      let got = 0;
      if ('a' in found) got = f[0] * Math.hypot(found.a[0] * bent[0], found.b[0] * bent[1]);
      else for (let j = 0; j < POINTS; j++) { const [q] = curveAt(found.controls[0], j / POINTS); got = Math.max(got, f[0] * (q[0] * bent[0] + q[1] * bent[1])); }
      if (got > worst) { worst = got; at = p.point; station = s[0]; towards = p.bend; }
      return got;
    };
    const seen = stations.map(fill);
    // Close in on every peak that could turn out to be the highest.
    const high = 0.5 * worst;
    for (let i = 1; i + 1 < seen.length; i++) {
      if (seen[i] < high || seen[i] < seen[i - 1] || seen[i] < seen[i + 1]) continue;
      let lo = stations[i - 1], hi = stations[i + 1];
      for (let k = 0; k < 24; k++) {
        const p = lo + (hi - lo) * 0.382, q = lo + (hi - lo) * 0.618;
        if (fill(p) > fill(q)) hi = q; else lo = p;
      }
    }
    if (worst <= BEND_FILL) return [];
    return [blame({
      code: 'bend-too-tight', parts: [this.part], at, observed: worst, limit: BEND_FILL, unit: 'ratio',
      message: `'${this.part}' bends too tightly for its thickness ${station.toFixed(2)} mm along: it fills ${worst.toFixed(2)} of the bend radius.`,
      hint: 'Make it thinner there, or spread the bend over more length.',
    }, this.shape.shares?.(station, unit(towards)) ?? [])];
  }

  tessellate(asked: number, fine: readonly FineZone[] = []): Mesh {
    checkEdge(this.part, asked);
    const edge = this.shape.changed ? Math.min(asked, edgeOf(this.shape.changed.change)) : asked;
    const [around, along] = this.charts[0].restSize, count = (e: number): number => (2 * around * along) / (e * e);
    checkTriangles(this.part, edge, count(edge));
    return buildFacing(edge, (e, turn, careful) => this.mesh(e, turn, careful, e / edge, edgeNear(edge, fine), fine), (e) => count(e) <= TRIANGLE_LIMIT) ?? noFacing(this.part, edge);
  }

  /**
   * Puts more rows wherever the straight line from one to the next leaves the surface too steeply at either end.
   * Rows are placed by how much the surface turns, and at a crest much shorter than the edge one can still step over it.
   */
  private split(rows: readonly number[]): number[] {
    const steep = (a: number, b: number): boolean => Array.from({ length: PROBES }, (_, i) => i / PROBES).some((u) => {
      const p = this.evaluateAt(u, a), q = this.evaluateAt(u, b), way = unit(combine(1, q.point, -1, p.point, 0, p.point));
      return Math.max(Math.abs(dot(way, p.normal)), Math.abs(dot(way, q.normal))) > STEEP;
    });
    const out = [rows[0]];
    const put = (a: number, b: number, depth: number): void => {
      if (depth && steep(a, b)) {
        put(a, (a + b) / 2, depth - 1);
        put((a + b) / 2, b, depth - 1);
      } else out.push(b);
    };
    for (let i = 1; i < rows.length; i++) put(rows[i - 1], rows[i], SPLITS);
    return out;
  }

  /** Rows to look at so that a fine place much shorter than the part is not stepped over. */
  private near(fine: readonly FineZone[]): number[] {
    const middle = (v: number): Vec3 => (this.shape.changed ? mul([0, 0.25, 0.5, 0.75].map((u) => this.evaluateAt(u, v).point).reduce(add), 0.25) : this.shape.route.at(this.shape.outline(v).s[0]).point), along = this.charts[0].restSize[1];
    return fine.flatMap(({ at, reach, edge }) => {
      let best = 0, least = Infinity;
      for (let i = 0; i <= 200; i++) { const d = dist(middle(i / 200), at); if (d < least) [best, least] = [i / 200, d]; }
      const wide = (2 * reach + 6 * edge) / along + 0.005;
      return Array.from({ length: 49 }, (_, i) => best + wide * (i / 24 - 1)).filter((v) => v > 0 && v < 1);
    });
  }

  private mesh(edge: number, maxTurn: number, careful: boolean, share: number, near: ((p: Vec3) => number) | undefined, fine: readonly FineZone[]): Mesh {
    const wanted = near ? (p: Vec3): number => share * near(p) : (): number => edge;
    let rows = placeStations(this.shape.breaks, 1, (a, b) => {
      let most = 0;
      for (let i = 0; i < PROBES; i++) {
        const p = this.evaluateAt(i / PROBES, a), q = this.evaluateAt(i / PROBES, b);
        most = Math.max(most, dist(p.point, q.point) / Math.min(wanted(p.point), wanted(q.point)), angle(p.normal, q.normal) / maxTurn);
      }
      return most;
    }, near ? [...this.shape.stations, ...this.near(fine)] : this.shape.stations);
    if (careful) rows = this.split(rows);

    // Steps of four sides: neighbouring rings then mostly match, which keeps the strips regular.
    const least = (v: number): number => (near ? Math.min(...Array.from({ length: PROBES }, (_, i) => wanted(this.evaluateAt(i / PROBES, v).point))) : edge);
    const crowded = this.shape.crowding ?? 1;
    const sides = rows.map((v) => 4 * Math.max(Math.ceil((crowded * TAU) / maxTurn / 4 - 1e-6), Math.ceil((crowded * this.girth(v)) / least(v) / 4 - 1e-6)));
    const last = rows.length - 1, out = new PartBuilder(this.part, this.kind, this.charts);

    // A pole is one point, but it gets one vertex per triangle around it, each with the u of its
    // own triangle. A single vertex would drag u to an arbitrary value across the whole cap.
    const pole = (v: number, n: number): number[] => {
      const ids: number[] = [];
      for (let j = 0; j < n; j++) {
        const u = (j + 0.5) / n;
        ids.push(out.vertex(0, u, v, this.evaluateAt(u, v), ids.length ? ids[0] : -1));
      }
      return ids;
    };
    const ring = (v: number, n: number, on?: readonly number[]): number[] => {
      const ids: number[] = [];
      for (let j = 0; j <= n; j++) ids.push(out.vertex(0, j / n, v, this.evaluateAt(j / n, v), on ? on[j] : j === n ? ids[0] : -1));
      return ids;
    };
    // Zip two rings together, always taking the step that lags behind.
    const zip = (low: readonly number[], high: readonly number[]): void => {
      const n = low.length - 1, m = high.length - 1;
      for (let j = 0, k = 0; j < n || k < m;) {
        if (k === m || (j < n && (j + 1) * m <= (k + 1) * n)) { out.triangle(low[j], low[j + 1], high[k]); j++; }
        else { out.triangle(low[j], high[k + 1], high[k]); k++; }
      }
    };

    if (this.shape.round) {
      const start = ring(rows[0], sides[0]);
      let low = start;
      for (let i = 1; i <= last; i++) { const high = i < last ? ring(rows[i], sides[i]) : ring(1, sides[0], start); zip(low, high); low = high; }
      return out.finish();
    }

    const first = pole(rows[0], sides[1]);
    let low = ring(rows[1], sides[1]);
    for (let j = 0; j < sides[1]; j++) out.triangle(first[j], low[j + 1], low[j]);
    for (let i = 2; i < last; i++) {
      const high = ring(rows[i], sides[i]);
      zip(low, high);
      low = high;
    }
    const n = sides[last - 1], tip = pole(rows[last], n);
    for (let j = 0; j < n; j++) out.triangle(low[j], low[j + 1], tip[j]);
    return out.finish();
  }
}
