// Sheet: a leaf or petal as one closed thin shell.
//
// The middle surface is a flat outline, rolled up: its spine may bend, twist and sway, and every
// crosswise line may cup and curl, and all of them keep their length. Front and back lie half a
// thickness to either side; the rim is a half-round bead that joins them without a crease.
//
// Pinch points. The outline is a smooth closed curve that is rounded at base and tip, never a
// needle, and the face charts do not squeeze a whole side into the tip. A face is a stretched
// disc, and the square of (u, v) covers that disc by the elliptical grid map
//   x = X sqrt(1 - Y^2 / 2),   y = Y sqrt(1 - X^2 / 2),   X = 1 - 2u,  Y = 2v - 1,
// so base and tip are ordinary points in the middle of the sides v = 0 and v = 1. The map is only
// flat at the square's four corners, which land on the outline. Normals and curvature do not use
// it, and the mesh is not laid out along u and v but in rings around the midrib.
import { Remembered } from '../math/remember.ts';
import { attempt, blame, checkSum, readEffects, runOn, turningOf, type Effect, type Share, type Turning } from './effects.ts';
import { Compiled, compiledSheet, usesCompiled } from '../compiled/index.ts';
import { tableOf } from '../compiled/table.ts';
import { fade } from '../fields/regions.ts';
import type { Spot } from '../fields/field.ts';
import type { FineZone, Carrier, Chart, Issue, Mesh, RestShape, RestPoint, SurfacePoint, Vec3 } from '../contract/types.ts';
import { principal } from '../math/curvature.ts';
import { between, falloff, smooth, steady, type Fn } from '../math/interpolate.ts';
import { inverse, plus, root, scaled, still, through, times, type Jet2 } from '../math/jet.ts';
import { gaussLegendre } from '../math/quadrature.ts';
import { TurningSpine } from '../math/spine.ts';
import { DEG, add, angle, combine, cross, dist, dot, len, mad, mul, reject, sub, unit } from '../math/vec.ts';
import { PartBuilder } from '../mesh/builder.ts';
import { buildFacing } from '../mesh/facing.ts';
import { edgeNear, placeStations } from '../mesh/stations.ts';
import { bestStrip, type Flat } from '../mesh/strip.ts';
import { edgeOf, featureOf, finestOf, LEAST_LEFT, listOfChange, moved, namesOf, pivots, pushAt, STEP, still as unmoved, without, type Change, type First, type Push } from './reshape.ts';
import { edgeAt, struck, type Ground, type Stroked } from './strokes.ts';
import { smoothSlant, smoothSpan } from './outline.ts';
import { checkAddress, checkEdge, checkTriangles, noFacing, TRIANGLE_LIMIT, Reader, type Hold, type Made, type Profile, type Range } from './input.ts';

type Rows = readonly (readonly [number, number])[];

export interface SheetSpec {
  part: string;
  /** Length of the spine from base to tip, mm. Every pose keeps it. */
  length: number;
  /**
   * [position 0..1 (ends excluded), full width in mm], measured flat. At least one station. Or one such list for each side of
   * the middle line with half widths; `left` is the side of u = 0.
   */
  width: Rows | { left: Rows; right: Rows };
  /**
   * [position 0..1 (ends excluded), mm] by which the edge of each row lies closer to the base than its middle, so that an outline
   * can reach behind the base, or below 0 past the tip. One list for both sides, or one for each. Default: rows run straight across.
   */
  slant?: Rows | { left: Rows; right: Rows };
  /**
   * How the outline runs between the widths. `smooth`: evenly from one to the next, and round past the outer ones. `loose`, the
   * default: the older curve, which can swing in and out where widths stay large close to an end.
   */
  outline?: 'smooth' | 'loose';
  /** Radius of the outline at its base and tip, mm. Default: as round as the nearest width gives. */
  baseRadius?: number;
  tipRadius?: number;
  /** Thickness in mm: one number, or [position 0..1, mm] along the length. */
  thickness: Profile;
  /** Shares of that thickness across, from [1, share] at the left edge of the widest place to [-1, share] at its right one. Default: the same all across. */
  thicknessAcross?: Rows;
  /** Where the base sits. `direction` runs towards the tip; the front faces `facing`. */
  base: { position: Vec3; direction: Vec3; facing: Vec3 };
  /**
   * Turning of the spine, in degrees per whole length: a plain number is the total turn from base
   * to tip, spread evenly; stations place it. bend goes towards the front, sway towards u = 0,
   * twist turns u = 0 towards the front. Default 0.
   */
  bend?: Profile;
  sway?: Profile;
  twist?: Profile;
  /** Turn of the surface from midrib to edge at the widest place, degrees, towards the front. */
  cup?: Profile;
  /** Extra turn that gathers at each edge, degrees, towards the front. */
  curl?: { left?: number; right?: number };
  /** Named turns on top of all these, each limited to a place if wanted. */
  effects?: readonly Effect[];
  /** What stays put at the base. Default: 2% of the length, fading over the next 10%. */
  hold?: Hold;
}

export const FRONT = 'front', BACK = 'back', RIM = 'rim';

/** Guards against mistyped angles; real collisions are for the checker to find. */
const TURN_LIMIT = 1080, CUP_LIMIT = 150, CURL_LIMIT = 270;
/** Largest share of its tightest inner radius that half the thickness may fill. */
const THICKNESS_FILL = 0.9;
/** Least share of its flat area that a patch may keep on the inside of a bend. */
const LEAST_STRETCH = 0.1;
/** Least share of its area that a patch of a slanted outline may keep. */
const LEAST_AREA = 0.05;
const SECTION = gaussLegendre(32);
/** Turn limit for the rim's frame, as a share of the limit for the faces. */
const EDGE_SHARE = 2 / 3;

/** Middle surface at (s, w): point, derivatives, normal and the normal's derivatives. */
interface Middle {
  point: Vec3;
  s: Vec3;
  w: Vec3;
  ss: Vec3;
  sw: Vec3;
  ww: Vec3;
  n: Vec3;
  ns: Vec3;
  nw: Vec3;
  /** Local share of flat length kept along the spine; at or below 0 the sheet would be folded. */
  stretch: number;
  /** Whether a change to the finished sheet leaves this place alone. */
  same?: boolean;
}

/** A material place and how it moves with the two chart coordinates. */
interface Place {
  s: number;
  w: number;
  su: number;
  sv: number;
  wu: number;
  wv: number;
}

interface SheetShape {
  part: string;
  length: number;
  /** Half the thickness, mm. Where that changes, the most it comes to. */
  half: number;
  /** Half the thickness at a place of the flat pattern, and how it changes along and across. Without it `half` holds everywhere. */
  thick?(s: number, w: number): readonly [number, number, number];
  spine: TurningSpine;
  /** Half width before the closing scale, by position 0..1, on the side of u = 0 and on the other. */
  spans: readonly [Fn, Fn];
  /** How far a row is set back at its edge, before the square of the closing scale, in mm on both sides. */
  slants?: readonly [Fn, Fn];
  /** Largest half width, mm, and the same for each side. */
  widest: number;
  widths: readonly [number, number];
  /** Turns by position 0..1, radians. */
  cup: Fn;
  curls?: readonly [Fn, Fn];
  /** A cup of one side only, by position 0..1, radians: on the side of u = 0 and on the other. */
  lifts?: readonly [Fn, Fn];
  effects?: readonly Effect[];
  turnings: { bend: Turning; sway: Turning; twist: Turning; cup: Turning; lift: readonly [Turning, Turning]; curl: readonly [Turning, Turning] };
  hold: Hold;
  /** Positions 0..1 at which the width, a turning rate or the cup has a station. */
  stations: readonly number[];
  /** The same surface in the compiled library, which is faster. */
  compiled?: Compiled;
  /** Positions 0..1 on both sides of a crease, along which mesh points have to lie. */
  creases?: readonly number[];
  /** Whether it may be sent to the library as tables. Sheets that were there before the library could read them keep their own formulas, and with them every digit. */
  tables?: boolean;
  /** What was done to the finished sheet, and that sheet. */
  changed?: { change: Change; plain: SheetCarrier; centres: readonly Vec3[] };
}

/**
 * The section of a sheet without curl. Its direction turns evenly along the line, from 0 to `a` at the end, so the integrals of
 * its cosine and sine over the line, of length 1, are known. Gives both and their first two derivatives by whatever moves `a`.
 */
function evenArc({ a, s, ss }: { a: number; s: number; ss: number }): [number, number, number, number, number, number] {
  let x, x1, x2, y, y1, y2;
  if (Math.abs(a) < 0.3) {
    // Close to flat the quotients lose digits: their series, to rounding.
    const z = a * a;
    x = 1 + z * (-1 / 6 + z * (1 / 120 + z * (-1 / 5040 + z * (1 / 362880 - z / 39916800))));
    x1 = a * (-1 / 3 + z * (1 / 30 + z * (-1 / 840 + z * (1 / 45360 - z / 3991680))));
    x2 = -1 / 3 + z * (1 / 10 + z * (-1 / 168 + z * (1 / 6480 - z / 443520)));
    y = a * (1 / 2 + z * (-1 / 24 + z * (1 / 720 + z * (-1 / 40320 + z * (1 / 3628800 - z / 479001600)))));
    y1 = 1 / 2 + z * (-1 / 8 + z * (1 / 144 + z * (-1 / 5760 + z * (1 / 403200 - z / 43545600))));
    y2 = a * (-1 / 4 + z * (1 / 36 + z * (-1 / 960 + z * (1 / 50400 - z / 4354560))));
  } else {
    const n = Math.sin(a), c = Math.cos(a);
    x = n / a; x1 = (c - x) / a; x2 = (-n - 2 * x1) / a;
    y = (1 - c) / a; y1 = (n - y) / a; y2 = (c - 2 * y1) / a;
  }
  return [x, y, x1 * s, y1 * s, x2 * s * s + x1 * ss, y2 * s * s + y1 * ss];
}

interface Section { e: ReturnType<SheetCarrier['edge']>; h: number; p: number; turn: number; r: number; k: number }
/** Least half thickness, mm, and most it may change over a mm, where it is not the same everywhere. */
const LEAST_HALF = 0.0025, STEEPEST = 0.7;

/** Across and up from the start of a bead whose direction turns from -p by `turn`, while its radius is r + k cos(angle). */
function bead(r: number, k: number, p: number, turn: number): [number, number] {
  const a = turn - p, x = (t: number): number => r * Math.sin(t) + k * (t / 2 + Math.sin(2 * t) / 4), y = (t: number): number => r * Math.cos(t) + (k * Math.cos(t) ** 2) / 2;
  return [x(a) - x(-p), y(a) - y(-p)];
}

class SheetCarrier implements Carrier {
  readonly part: string;
  readonly kind = 'sheet' as const;
  readonly charts: readonly Chart[];
  readonly compiled?: Compiled;
  /** The same, where the library also knows its middle surface. */
  private readonly quick?: Compiled;
  private readonly shape: SheetShape;

  constructor(shape: SheetShape) {
    this.part = shape.part;
    this.shape = shape;
    this.compiled = shape.compiled ?? (shape.tables ? this.listed : undefined);
    if (!shape.compiled) this.quick = this.compiled;
    // Down the middle of the bead, v = 0.5, as the contract says: half a thickness outside the middle surface.
    let around = 0;
    for (let i = 0; i < 512; i++) around += len(this.rim((i + 0.5) / 512, 0.5).du) / 512;
    const face: Chart['restSize'] = [shape.spans[0](0.5)[0] + shape.spans[1](0.5)[0], shape.length];
    this.charts = [
      { id: FRONT, periodic: [false, false], restSize: face },
      { id: BACK, periodic: [false, false], restSize: face },
      { id: RIM, periodic: [true, false], restSize: [around, Math.PI * shape.half] },
    ];
  }

  private twin?: { made: Compiled | undefined };
  /** The sheet in the compiled library as tables, whether or not it is evaluated there. */
  get listed(): Compiled | undefined {
    if (!usesCompiled()) return undefined;
    if (!this.twin) { const list = this.list(); this.twin = { made: list && new Compiled(list) }; }
    return this.twin.made;
  }
  private plainList?: { made: number[] | undefined };
  private list(): number[] | undefined {
    const { changed, thick } = this.shape;
    if (thick) return undefined;
    if (changed) {
      const plain = changed.plain.list(), change = listOfChange(changed.change, changed.centres);
      return plain && change && [...plain.slice(0, -1), 1].concat(change);
    }
    return (this.plainList ??= { made: this.tables() }).made;
  }
  private tables(): number[] | undefined {
    const { length: L, half, widest, widths, spans, slants, cup, curls, lifts, spine: { rates }, stations } = this.shape;
    // A slanted outline reaches past the ends of the middle line, and what is worked out by differences a little further.
    let from = 0, to = L;
    if (slants) { for (let i = 0; i < 720; i++) { const { s } = this.outline((i * Math.PI) / 360); from = Math.min(from, s); to = Math.max(to, s); } from -= 0.02 * L; to += 0.02 * L; }
    const spine = tableOf((s) => {
      const { P, T, B, N } = this.spineAt(s), [k, k1] = rates.bend(s), [g, g1] = rates.sway(s), [z, z1] = rates.twist(s);
      return [...P, ...T, ...B, ...N, k, k1, g, g1, z, z1];
    }, [from, 0, ...stations.map((t) => t * L), L, to], [0, L]);
    const none: Fn = () => [0, 0, 0], all = [...spans, ...(slants ?? [none, none]), cup, ...(curls ?? [none, none]), ...(lifts ?? [none, none])];
    const profiles = spine && tableOf((t) => all.flatMap((fn) => fn(t)), [0, ...stations, 1], [0, 1]);
    return profiles && [3, L, half, widest, ...widths, +!!slants, +!!curls, +!!lifts, SECTION.x.length, ...SECTION.x.flatMap((x, i) => [x, SECTION.w[i]])].concat(spine, profiles, [0]);
  }

  evaluate(chart: string, u: number, v: number): SurfacePoint {
    const c = checkAddress(this, chart, u, v);
    return c === 2 ? this.rim(u, v) : this.face(c === 0 ? 1 : -1, u, v);
  }

  held(chart: string, u: number, v: number): number {
    const c = checkAddress(this, chart, u, v), { hold } = this.shape;
    return falloff(c === 2 ? this.outline(2 * Math.PI * u).s : this.place(u, v).s, hold.length, hold.fade);
  }

  // ---- the flat pattern

  /** A point of the disc, x across and t = (1 + y) / 2 along, on the flat pattern: mm along the middle line and mm across. */
  private flat(x: number, t: number): [number, number] {
    const { length: L, spans, slants } = this.shape, side = x < 0 ? 1 : 0;
    return [slants ? L * t - slants[side](t)[0] * x * x : L * t, spans[side](t)[0] * x];
  }

  private place(u: number, v: number): Place {
    const { length: L, spans, slants } = this.shape, X = 1 - 2 * u, Y = 2 * v - 1, side = X < 0 ? 1 : 0;
    const p = Math.sqrt(1 - (Y * Y) / 2), q = Math.sqrt(1 - (X * X) / 2), x = X * p, t = (1 + Y * q) / 2;
    const xu = -2 * p, xv = (-X * Y) / p, tu = (X * Y) / (2 * q), tv = q, [h, h1] = spans[side](t);
    const at = { s: L * t, w: h * x, su: L * tu, sv: L * tv, wu: h1 * tu * x + h * xu, wv: h1 * tv * x + h * xv };
    if (!slants) return at;
    const [b, b1] = slants[side](t);
    return { ...at, s: at.s - b * x * x, su: at.su - b1 * tu * x * x - 2 * b * x * xu, sv: at.sv - b1 * tv * x * x - 2 * b * x * xv };
  }

  /** The sheet at rest. Its two faces share one flat pattern, and the whole rim lies on the outline. */
  get rest(): RestShape {
    const { part, length, widest } = this.shape;
    return { part, sheet: true, length, wide: widest, at: (chart, u, v) => (checkAddress(this, chart, u, v) === 2 ? this.onOutline(u) : this.onPattern(u, v)) };
  }

  /** `place` again, with second derivatives. */
  private onPattern(u: number, v: number): RestPoint {
    const { length: L, spans, slants } = this.shape, side = u > 0.5 ? 1 : 0, X: Jet2 = [1 - 2 * u, -2, 0, 0, 0, 0], Y: Jet2 = [2 * v - 1, 0, 2, 0, 0, 0];
    const short = (a: Jet2): Jet2 => { const x = plus(still(1), scaled(times(a, a), -0.5)); return through(root(x[0]), x); };
    const x = times(X, short(Y)), y = times(Y, short(X)), t = scaled(plus(still(1), y), 0.5), half = through(spans[side](t[0]), t);
    const along = slants ? plus(t, scaled(times(through(slants[side](t[0]), t), times(x, x)), -1 / L)) : t;
    // The disc's own 1 - x^2 - y^2, written so that it is exactly 0 on the outline. Over its slope in mm, taken as if the width
    // stayed as it is there, it is the distance from the outline.
    const left = (a: Jet2): Jet2 => plus(still(1), scaled(times(a, a), -1)), inside = times(left(X), left(Y));
    const narrow = through(inverse(half[0]), half), steep = plus(times(times(narrow, narrow), plus(scaled(times(x, x), 4), inside)), scaled(times(y, y), 16 / (L * L)));
    return { along, across: times(half, x), edge: times(inside, through(inverse(Math.sqrt(steep[0])), through(root(steep[0]), steep))) };
  }

  private onOutline(u: number): RestPoint {
    const o = this.outline(2 * Math.PI * (u === 1 ? 0 : u)), k = 2 * Math.PI, by = (a: number, a1: number, a2: number): Jet2 => [a, a1 * k, 0, a2 * k * k, 0, 0];
    return { along: scaled(by(o.s, o.s1, o.s2), 1 / this.shape.length), across: by(o.w, o.w1, o.w2), edge: still(0) };
  }

  /** The outline by angle: 0 at the base, a quarter turn at the u = 0 edge, a half turn at the tip. */
  private outline(g: number) {
    const { length: L, spans, slants } = this.shape, c = Math.cos(g), n = Math.sin(g), t = (1 - c) / 2, side = n < 0 ? 1 : 0, [h, h1, h2] = spans[side](t);
    const at = {
      s: L * t, w: h * n,
      s1: (L * n) / 2, w1: (h1 * n * n) / 2 + h * c,
      s2: (L * c) / 2, w2: (h2 * n * n * n) / 4 + (3 * h1 * n * c) / 2 - h * n,
    };
    if (!slants) return at;
    const [b, b1, b2] = slants[side](t), back1 = (b1 * n) / 2, back2 = (b2 * n * n) / 4 + (b1 * c) / 2;
    return { ...at, s: at.s - b * n * n, s1: at.s1 - back1 * n * n - 2 * b * n * c, s2: at.s2 - back2 * n * n - 4 * back1 * n * c - 2 * b * (c * c - n * n) };
  }

  // ---- the rolled-up middle surface

  /** Turn of the crosswise line at (s, w) from the spine's own direction, and its derivatives. */
  private turning(w: number, t: number) {
    const { length: L, spans, slants, widest, widths, cup, lifts, curls } = this.shape, which = w >= 0 ? 0 : 1;
    const [side, side1, side2] = curls ? curls[which](t) : [0, 0, 0];
    // A side that cups alone starts flat at the middle line, or its curvature would jump there, and then takes up an even one: over
    // the half width z its turn is (10 z^3 - 3 z^5) / 7 of the whole. By the widest place, as the cup of both sides.
    const [one, one1, one2] = lifts ? lifts[which](t) : [0, 0, 0], reach = widths[which];
    // Rows that slant have no width at a distance along the middle line, so there the curl goes by the widest place of the side.
    const [h, h1, h2] = slants ? [widths[which], 0, 0] : spans[which](t), [c, c1, c2] = cup(t), k = h1 / h;
    // x is the position across, 1 at the edge of the uncut width. The fifth power gathers the
    // curl at the edge, and being odd and smooth it leaves no ridge at the midrib or at the tip.
    const from = 1 / (h * L), curl = side * 5;
    return (q: number) => {
      const ww = w * q, x = ww / h, x1 = (-x * k) / L, x2 = (x * (2 * k * k - h2 / h)) / (L * L), x4 = x ** 4;
      if (lifts) {
        const z = ww / reach, zz = z * z, g = (z * zz * (10 - 3 * zz)) / 7;
        return {
          a: (c * ww) / widest + side * x4 * x + one * g,
          s: (c1 * ww) / (widest * L) + curl * x4 * x1 + (side1 * x4 * x + one1 * g) / L,
          ss: (c2 * ww) / (widest * L * L) + curl * (4 * x ** 3 * x1 * x1 + x4 * x2) + (side2 * x4 * x + one2 * g) / (L * L) + (10 * side1 * x4 * x1) / L,
          w: c / widest + curl * x4 * from * L + (one * 15 * zz * (2 - zz)) / (7 * reach),
        };
      }
      return {
        a: (c * ww) / widest + side * x4 * x,
        s: (c1 * ww) / (widest * L) + curl * x4 * x1 + (side1 * x4 * x) / L,
        ss: (c2 * ww) / (widest * L * L) + curl * (4 * x ** 3 * x1 * x1 + x4 * x2) + (side2 * x4 * x) / (L * L) + (10 * side1 * x4 * x1) / L,
        w: c / widest + curl * x4 * from * L,
      };
    };
  }

  /** The spine, which runs on past both ends where a slanted outline does. */
  private spineAt(s: number): ReturnType<TurningSpine['at']> {
    const { spine, length } = this.shape;
    return s >= 0 && s <= length ? spine.at(s) : spine.beyond(s);
  }

  /** Place on the flat pattern as a field asks for it, by mm along and across instead of a chart's u and v. */
  private spotAt(s: number, w: number): Spot {
    const { length: L, spans, slants } = this.shape, side = w < 0 ? 1 : 0, S: Jet2 = [s, 1, 0, 0, 0, 0], W: Jet2 = [w, 0, 1, 0, 0, 0];
    let x: Jet2, t: Jet2;
    if (!slants) { t = scaled(S, 1 / L); x = times(W, through(inverse(spans[side](t[0])[0]), through(spans[side](t[0]), t))); } else {
      // Rows that are set back have to be looked for: s = L t - b(t) x^2, w = h(t) x.
      const h = runOn(spans[side]), b = runOn(slants[side]);
      let at = s / L, a = w / h(at)[0], inverted = [0, 0, 0, 0];
      for (let i = 0; i < 30; i++) {
        const [h0, h1] = h(at), [b0, b1] = b(at), st = L - b1 * a * a, sx = -2 * b0 * a, wt = h1 * a, wx = h0, det = st * wx - sx * wt, ds = s - (L * at - b0 * a * a), dw = w - h0 * a;
        inverted = [wx / det, -sx / det, -wt / det, st / det];
        const dt = inverted[0] * ds + inverted[1] * dw, dx = inverted[2] * ds + inverted[3] * dw;
        at += dt; a += dx;
        if (Math.abs(dt) + Math.abs(dx) < 1e-15) break;
      }
      t = [at, inverted[0], inverted[1], NaN, NaN, NaN]; x = [a, inverted[2], inverted[3], NaN, NaN, NaN];
    }
    // Halves of different widths would each have their own distance to the edge on the middle line, and a push that goes by it a step
    // there. So the width runs over from one half to the other between the edges, from the mean of both on the middle line.
    const [own, other] = [side, 1 - side].map((k) => through((slants ? runOn(spans[k]) : spans[k])(t[0]), t)), far = side ? scaled(x, -1) : x;
    const half = plus(own, times(scaled(plus(other, scaled(own, -1)), 0.5), plus(still(1), scaled(through(fade(far[0]), far), -1)))), y = plus(scaled(t, 2), still(-1)), inside = plus(plus(still(1), scaled(times(x, x), -1)), scaled(times(y, y), -1));
    const narrow = through(inverse(half[0]), half), steep = plus(times(times(narrow, narrow), plus(scaled(times(x, x), 4), inside)), scaled(times(y, y), 16 / (L * L)));
    const rest: RestPoint = { along: scaled(S, 1 / L), across: W, edge: times(inside, through(inverse(Math.sqrt(steep[0])), through(root(steep[0]), steep))) };
    return { chart: FRONT, u: NaN, v: NaN, rest, get surface(): never { throw new Error('A sheet is changed by its flat pattern.'); } };
  }

  /** The place at (s, w) on the flat pattern as strokes ask for it. */
  private groundAt(s: number, w: number, m: Middle, pushes: readonly Push[]): Ground {
    const { length: L } = this.shape;
    return {
      q: [s, w, 0], qa: [1, 0, 0], qb: [0, 1, 0], p: m.point, pa: m.s, pb: m.w, n: m.n, na: m.ns, nb: m.nw, s: [s, 1, 0], ends: () => [1, 0, 0],
      field: (f) => { const j = f.at(this.spotAt(s, w)); return [j[0], j[1], j[2]]; },
      // Beyond its ends a pattern goes on as it is there.
      pushes: ([x, y]) => { const at = Math.min(L, Math.max(0, s + x)), [h, hs, hw] = pushAt(pushes, this.spotAt(at, w + y)); return [h, at === s + x ? hs : 0, hw]; },
    };
  }
  /** What strokes made of it, and the sheet as it was without them. */
  get stroked(): Stroked<SheetCarrier> | undefined {
    const { change, plain } = this.shape.changed ?? {}, strokes = change?.strokes;
    if (!strokes?.length) return undefined;
    const { pushes, moves } = change!, { changed: _, ...own } = this.shape;
    return {
      strokes, from: () => (pushes.length || moves.length ? new SheetCarrier({ ...own, changed: { ...this.shape.changed!, change: { pushes, moves } } }) : plain!),
      edgeAt: (chart, u, v) => { const { along, across } = this.rest.at(chart, u, v), s = along[0] * this.shape.length; return edgeAt(strokes, { q: [s, across[0], 0], n: [0, 0, 1], s: [s, 0, 0] }); },
    };
  }

  /** The changed middle surface at (s, w) and its first derivatives. `kept`: how much of its area is left, below 0 where it is turned over. */
  private firstAt(s: number, w: number, { pushes, moves, strokes }: Change): { m: Middle; first: First; kept: number; same: boolean } {
    const { plain, centres } = this.shape.changed!, m = plain.middle(s, w), L = this.shape.length, calm = unmoved(moves, s / L), by = strokes?.length ? struck(strokes, this.groundAt(s, w, m, pushes), !!pushes.length) : undefined;
    const [h, hs, hw] = by?.h ?? (pushes.length ? pushAt(pushes, this.spotAt(s, w)) : [0, 0, 0]);
    if (calm && h === 0 && hs === 0 && hw === 0 && (by?.still ?? true)) return { m, first: { point: m.point, a: m.s, b: m.w, out: m.n }, kept: 1, same: true };
    const area = (f: First): number => dot(cross(f.a, f.b), f.out), before = len(cross(m.s, m.w));
    let first: First = { point: mad(m.point, m.n, h), a: mad(mad(m.s, m.n, hs), m.ns, h), b: mad(mad(m.w, m.n, hw), m.nw, h), out: m.n };
    if (by && !by.still) first = { point: add(first.point, by.d), a: add(first.a, by.a), b: add(first.b, by.b), out: m.n };
    let kept = area(first) / before;
    if (!calm) {
      const middle = plain.middle(s, 0), was = area(first);
      first = moved(moves, centres, s / L, [1 / L, 0], first, { point: middle.point, way: mul(middle.s, L) });
      kept = Math.min(kept, area(first) / was);
    }
    return { m, first, kept, same: false };
  }

  private changedMiddle(s: number, w: number, change: Change): Middle {
    const { m, first, kept, same } = this.firstAt(s, w, change);
    if (same) return m.same ? m : { ...m, same };
    const { length: L, widest, slants } = this.shape, h = STEP * Math.min(finestOf(change), widest, L / 10), at = (ds: number, dw: number): First => this.firstAt(s + ds, w + dw, change).first;
    // Straight rows end where the sheet does, so there the step goes inwards only.
    const lower = !slants && s - h < 0, upper = !slants && s + h > L;
    const by = (k: 'a' | 'b'): Vec3 => (lower || upper
      ? ((e) => { const p = at(e, 0)[k], q = at(2 * e, 0)[k]; return first[k].map((x, d) => (-3 * x + 4 * p[d] - q[d]) / (2 * e)) as unknown as Vec3; })(lower ? h : -h)
      : mul(sub(at(h, 0)[k], at(-h, 0)[k]), 1 / (2 * h)));
    const up = at(0, h), down = at(0, -h), ss = by('a'), ww = mul(sub(up.b, down.b), 1 / (2 * h)), sw = mul(sub(up.a, down.a), 1 / (2 * h));
    const area = cross(first.a, first.b), size = len(area), normal = mul(area, 1 / size), turned = (d: Vec3): Vec3 => mul(reject(d, normal), 1 / size);
    return {
      point: first.point, s: first.a, w: first.b, ss, sw, ww, n: normal, stretch: kept,
      ns: turned(add(cross(ss, first.b), cross(first.a, sw))), nw: turned(add(cross(sw, first.b), cross(first.a, ww))),
    };
  }

  /** The same sheet with a change on top. Its addresses stay what they are. */
  changedBy(change: Change): Made {
    const axis = (t: number): { point: Vec3; way: Vec3 } => { const m = this.middle(t * this.shape.length, 0); return { point: m.point, way: mul(m.s, this.shape.length) }; };
    let { pushes } = change;
    for (const p of pushes) if (p.longer) {
      const amount = this.heightFor(p, pushes.filter((q) => q !== p && !q.longer));
      if (typeof amount !== 'number') return { status: 'infeasible', issues: [amount] };
      pushes = pushes.map((q) => (q.name === p.name ? { ...q, amount, longer: undefined } : q));
    }
    const all = { ...change, pushes }, carrier = new SheetCarrier({ ...this.shape, compiled: undefined, tables: true, changed: { change: all, plain: this, centres: pivots(change.moves, axis) } }), faults = carrier.faults();
    return faults.length ? { status: 'infeasible', issues: faults } : { status: 'ok', carrier, issues: [] };
  }

  /** The amount at which the edge of the middle surface gets as many times longer as asked, next to what else pushes the sheet. */
  private heightFor(push: Push, others: readonly Push[]): number | Issue {
    const { times: wanted, along: [from, to], side } = push.longer!, L = this.shape.length, places: { d: Vec3; n: Vec3; n1: Vec3; one: [number, number] }[] = [];
    const count = 4 * Math.ceil(Math.max(256, (24 * L) / push.field.feature));
    for (const left of [true, false]) if (!side || (side === 'left') === left) for (let i = 0; i < count; i++) {
      const g = Math.PI * ((i + 0.5) / count), o = this.outline(left ? g : 2 * Math.PI - g);
      if (o.s < from * L || o.s > to * L) continue;
      const m = this.middle(o.s, o.w), spot = this.spotAt(o.s, o.w), along = ([h, hs, hw]: readonly number[]): [number, number] => [h, hs * o.s1 + hw * o.w1], [h, h1] = along(pushAt(others, spot)), one = along(push.field.at(spot));
      const n1 = combine(o.s1, m.ns, o.w1, m.nw, 0, m.n);
      places.push({ d: add(combine(o.s1, m.s, o.w1, m.w, h1, m.n), mul(n1, h)), n: m.n, n1, one });
    }
    const long = (k: number): number => places.reduce((sum, { d, n, n1, one: [h, h1] }) => sum + len(add(d, combine(k * h1, n, k * h, n1, 0, n))), 0), plain = long(0);
    let high = push.field.feature / 4;
    for (let i = 0; i < 12 && long(high) < wanted * plain; i++) high *= 2;
    if (!(long(high) >= wanted * plain)) return { code: 'no-edge-there', parts: [this.part], message: `Effect '${push.name}': no height of its pattern makes the edge of '${this.part}' ${wanted} times longer.`, hint: 'Let it reach the edge: give it where.fromEdge, and a stretch along that is wide enough.' };
    let low = 0;
    for (let i = 0; i < 50; i++) { const k = (low + high) / 2; if (long(k) < wanted * plain) low = k; else high = k; }
    return (low + high) / 2;
  }

  private readonly seen = new Remembered<Middle>((w, s) => (this.shape.changed ? this.changedMiddle(s, w, this.shape.changed.change) : this.middleOf(s, w)));
  private middle(s: number, w: number): Middle { return this.quick ? this.quick.middle(s, w) : this.seen.at(w, s); }

  private middleOf(s: number, w: number): Middle {
    const { length: L, spine, curls, lifts } = this.shape;
    const { P, T, B, N } = this.spineAt(s), turn = this.turning(w, s / L);
    const [k, k1] = spine.rates.bend(s), [g, g1] = spine.rates.sway(s), [z, z1] = spine.rates.twist(s);

    // Section (x across, y towards the front) by integrating its direction: length is kept.
    let x = 0, y = 0, xs = 0, ys = 0, xss = 0, yss = 0;
    if (!curls && !lifts) [x, y, xs, ys, xss, yss] = evenArc(turn(1));
    else for (let i = 0; i < SECTION.x.length; i++) {
      const a = turn(SECTION.x[i]), c = Math.cos(a.a) * SECTION.w[i], n = Math.sin(a.a) * SECTION.w[i];
      x += c;
      y += n;
      xs -= n * a.s;
      ys += c * a.s;
      xss -= c * a.s * a.s + n * a.ss;
      yss += c * a.ss - n * a.s * a.s;
    }
    x *= w; y *= w; xs *= w; ys *= w; xss *= w; yss *= w;
    const e = turn(1), c = Math.cos(e.a), n = Math.sin(e.a);

    const T1 = combine(k, N, g, B, 0, T), B1 = combine(z, N, -g, T, 0, B), N1 = combine(-k, T, -z, B, 0, N);
    const B2 = add(combine(z1, N, z, N1, -g1, T), mul(T1, -g));
    const N2 = add(combine(-k1, T, -k, T1, -z1, B), mul(B1, -z));
    const Ms = add(combine(1, T, xs, B, x, B1), combine(ys, N, y, N1, 0, T));
    const Mw = combine(c, B, n, N, 0, T);
    const Mss = add(add(T1, combine(xss, B, 2 * xs, B1, x, B2)), combine(yss, N, 2 * ys, N1, y, N2));
    const Msw = add(combine(-n * e.s, B, c, B1, 0, T), combine(c * e.s, N, n, N1, 0, T));
    const Mww = combine(-n * e.w, B, c * e.w, N, 0, T);

    const area = cross(Ms, Mw), size = len(area), normal = mul(area, 1 / size);
    const change = (d: Vec3) => mul(reject(d, normal), 1 / size);
    return {
      point: mad(mad(P, B, x), N, y), s: Ms, w: Mw, ss: Mss, sw: Msw, ww: Mww, n: normal,
      ns: change(add(cross(Mss, Mw), cross(Ms, Msw))), nw: change(add(cross(Msw, Mw), cross(Ms, Mww))),
      stretch: dot(Ms, T),
    };
  }

  // ---- the three charts

  private face(sign: 1 | -1, u: number, v: number): SurfacePoint {
    if (this.compiled) return this.compiled.evaluate(sign > 0 ? 0 : 1, u, v);
    const at = this.place(u, v), m = this.middle(at.s, at.w), h = sign * this.shape.half;
    if (m.same) return this.shape.changed!.plain.face(sign, u, v);
    if (this.shape.thick) {
      const { point, a, b, normal } = this.faceAt(sign, at.s, at.w), leaning = (): SurfacePoint['curvature'] => this.leaning(sign, at.s, at.w, a, b);
      return { point, normal, du: combine(at.su, a, at.wu, b, 0, a), dv: combine(at.sv, a, at.wv, b, 0, a), get curvature() { return leaning(); } };
    }
    const Fs = mad(m.s, m.ns, h), Fw = mad(m.w, m.nw, h);
    const [k1, k2] = principal(m.s, m.w, dot(m.ss, m.n), dot(m.sw, m.n), dot(m.ww, m.n));
    // Moving along the normal by h brings a centre of curvature closer: k becomes k / (1 - h k).
    const a = (sign * k1) / (1 - h * k1), b = (sign * k2) / (1 - h * k2);
    return {
      point: mad(m.point, m.n, h), normal: mul(m.n, sign),
      du: combine(at.su, Fs, at.wu, Fw, 0, m.n), dv: combine(at.sv, Fs, at.wv, Fw, 0, m.n),
      curvature: a >= b ? [a, b] : [b, a],
    };
  }

  // ---- a thickness that changes from place to place

  /** A face at a place of the flat pattern, `a` along and `b` across, where half the thickness h changes: M + h N moves by dM + h dN + dh N. */
  private faceAt(sign: 1 | -1, s: number, w: number): { point: Vec3; a: Vec3; b: Vec3; normal: Vec3 } {
    const m = this.middle(s, w), [h, hs, hw] = this.shape.thick!(s, w), a = mad(mad(m.s, m.ns, sign * h), m.n, sign * hs), b = mad(mad(m.w, m.nw, sign * h), m.n, sign * hw), out = unit(cross(a, b));
    return { point: mad(m.point, m.n, sign * h), a, b, normal: dot(out, m.n) * sign < 0 ? mul(out, -1) : out };
  }

  /** Its curvature, from the change of the exact normal over a small step. */
  private leaning(sign: 1 | -1, s: number, w: number, a: Vec3, b: Vec3): readonly [number, number] {
    const { length: L, widest, slants, changed } = this.shape, h = STEP * Math.min(changed ? finestOf(changed.change) : Infinity, widest, L / 10), n = (ds: number, dw: number): Vec3 => this.faceAt(sign, s + ds, w + dw).normal;
    // Straight rows end where the sheet does, so there the step goes inwards only.
    const e = !slants && s - h < 0 ? h : !slants && s + h > L ? -h : 0;
    const along = e ? mul(add(add(mul(n(0, 0), -3), mul(n(e, 0), 4)), mul(n(2 * e, 0), -1)), 1 / (2 * e)) : mul(sub(n(h, 0), n(-h, 0)), 1 / (2 * h)), over = mul(sub(n(0, h), n(0, -h)), 1 / (2 * h));
    return principal(a, b, -dot(along, a), -(dot(along, b) + dot(over, a)) / 2, -dot(over, b));
  }

  /**
   * The bead where the thickness changes. Its section lies in the plane of the normal n and the way out o of the outline. Seen there the
   * front leaves it at an angle p and the back at q, both 0 where the thickness is level. The way it runs turns evenly from one to
   * the other while its radius is r + k cos(angle), with r and k such that it gets from h above the middle to h below it.
   */
  private section(u: number): Section { return this.sections.at(u, 0); }
  /** Every row of the bead asks for the same places along the outline. */
  private readonly sections = new Remembered<Section>((u) => this.sectionOf(u));
  private sectionOf(u: number): Section {
    const o = this.outline(2 * Math.PI * (u === 1 ? 0 : u)), e = this.edge(u), [h] = this.shape.thick!(o.s, o.w);
    const lean = (sign: 1 | -1): number => { const { normal } = this.faceAt(sign, o.s, o.w); return Math.atan2(-dot(normal, e.out), sign * dot(normal, e.n)); };
    const p = lean(1), turn = Math.PI + p + lean(-1), [x0, y0] = bead(1, 0, p, turn), [x1, y1] = bead(0, 1, p, turn), det = x0 * y1 - x1 * y0;
    return { e, h, p, turn, r: (2 * h * x1) / det, k: (-2 * h * x0) / det };
  }
  private beadAt(u: number, v: number): Vec3 {
    const { e, h, p, turn, r, k } = this.section(u - Math.floor(u)), [x, y] = bead(r, k, p, turn * v);
    return mad(mad(e.point, e.out, x), e.n, h + y);
  }
  private beadFirst(u: number, v: number): { point: Vec3; du: Vec3; dv: Vec3; normal: Vec3 } {
    const { e, h, p, turn, r, k } = this.section(u - Math.floor(u)), [x, y] = bead(r, k, p, turn * v), a = turn * v - p, speed = turn * (r + k * Math.cos(a)), d = 2e-4;
    const dv = combine(speed * Math.cos(a), e.out, -speed * Math.sin(a), e.n, 0, e.n);
    // Along the outline by differences of the exact points, to the fourth order.
    const du = mul(sub(mul(sub(this.beadAt(u + d, v), this.beadAt(u - d, v)), 8), sub(this.beadAt(u + 2 * d, v), this.beadAt(u - 2 * d, v))), 1 / (12 * d));
    const normal = unit(cross(dv, du)), out = combine(Math.cos(a), e.n, Math.sin(a), e.out, 0, e.n);
    return { point: mad(mad(e.point, e.out, x), e.n, h + y), du, dv, normal: dot(normal, out) < 0 ? mul(normal, -1) : normal };
  }
  private changingRim(u: number, v: number): SurfacePoint {
    u -= Math.floor(u);
    const at = this.beadFirst(u, v), d = 5e-5, by = (a: Vec3, b: Vec3): Vec3 => mul(sub(a, b), 1 / (2 * d));
    const curvature = (): SurfacePoint['curvature'] => {
      const along = by(this.beadFirst(u + d, v).normal, this.beadFirst(u - d, v).normal), round = by(this.beadFirst(u, v + d).normal, this.beadFirst(u, v - d).normal);
      return principal(at.du, at.dv, -dot(along, at.du), -(dot(along, at.dv) + dot(round, at.du)) / 2, -dot(round, at.dv));
    };
    // It takes many places of the bead, so it waits until something asks.
    return { ...at, get curvature() { return curvature(); } };
  }

  /** The outline as a space curve, with the frame the bead is built on. */
  private edge(u: number) {
    const o = this.outline(2 * Math.PI * (u === 1 ? 0 : u)), m = this.middle(o.s, o.w);
    const d1 = combine(o.s1, m.s, o.w1, m.w, 0, m.n);
    const d2 = add(combine(o.s1 * o.s1, m.ss, 2 * o.s1 * o.w1, m.sw, o.w1 * o.w1, m.ww), combine(o.s2, m.s, o.w2, m.w, 0, m.n));
    const speed = len(d1), t = mul(d1, 1 / speed), bend = mul(reject(d2, t), 1 / (speed * speed));
    const n1 = combine(o.s1, m.ns, o.w1, m.nw, 0, m.n), out = cross(m.n, t);
    return { point: m.point, d1, bend, n: m.n, n1, same: m.same, out, out1: add(cross(n1, t), mul(cross(m.n, bend), speed)) };
  }

  private rim(u: number, v: number): SurfacePoint {
    if (this.compiled) return this.compiled.evaluate(2, u, v);
    const e = this.edge(u);
    if (e.same) return this.shape.changed!.plain.rim(u, v);
    if (this.shape.thick) return this.changingRim(u, v);
    const h = this.shape.half, a = Math.PI * v, c = Math.cos(a), n = Math.sin(a);
    const normal = combine(c, e.n, n, e.out, 0, e.n), k = dot(e.bend, normal);
    const d1 = add(e.d1, combine(h * c, e.n1, h * n, e.out1, 0, e.n));
    // A bead of constant radius: its lines of curvature run around the bead and along the outline.
    const along = k / (1 - h * k), round = -1 / h;
    return {
      point: mad(e.point, normal, h), normal,
      du: mul(d1, 2 * Math.PI), dv: combine(-Math.PI * h * n, e.n, Math.PI * h * c, e.out, 0, e.n),
      curvature: along >= round ? [along, round] : [round, along],
    };
  }

  // ---- limits

  /** Places where the shell would fold: sheet turned over itself, or thickness past a bend's radius. */
  faults(): Issue[] {
    const { half, thick } = this.shape, found: Issue[] = [], halfAt = (s: number, w: number): number => {
      if (!thick) return half;
      const [h, hs, hw] = thick(s, w), slope = Math.hypot(hs, hw);
      if (!(h >= thinnest.h)) thinnest = { h, s, w };
      if (slope > steepest.slope) steepest = { slope, s, w };
      return h;
    };
    let thinnest = { h: Infinity, s: 0, w: 0 }, steepest = { slope: 0, s: 0, w: 0 };
    let least = Infinity, leastAt: Vec3 = [0, 0, 0], leastOf: [number, number] = [0, 0], fill = 0, fillAt: Vec3 = [0, 0, 0], fillOf: [number, number] = [0, 0];
    // Rows follow the stations of the profiles, so a crease between two close ones cannot hide.
    const small = this.shape.changed ? featureOf(this.shape.changed.change) : Infinity, dense = (extent: number, least: number): number => Math.min(400, Math.max(least, Math.ceil((8 * extent) / small)));
    const rows = [...new Set([...between([0, 1], dense(this.shape.length, 48)), ...between([0, ...this.shape.stations, 1], 8)])].sort((a, b) => a - b), beside = dense(this.shape.widest, 16);
    const look = (s: number, w: number): void => {
      const m = this.middle(s, w), [a, b] = principal(m.s, m.w, dot(m.ss, m.n), dot(m.sw, m.n), dot(m.ww, m.n)), k = halfAt(s, w) * Math.max(Math.abs(a), Math.abs(b));
      if (m.stretch < least) { least = m.stretch; leastAt = m.point; leastOf = [s, w]; }
      if (k > fill) { fill = k; fillAt = m.point; fillOf = [s, w]; }
    };
    for (const t of rows) {
      const reach = 2 * Math.sqrt(t * (1 - t));
      for (let j = -beside; j <= beside; j++) look(...this.flat((reach * j) / beside, t));
    }
    // Turns go by the place along the middle line, which slanted rows cross: look where each line across the rows passes those too.
    if (this.shape.slants) for (let j = -16; j <= 16; j++) {
      let next = 0, last = this.flat(0, 0);
      for (const t of rows) {
        const x = (2 * Math.sqrt(t * (1 - t)) * j) / 16, here = this.flat(x, t);
        while (next < rows.length && rows[next] * this.shape.length <= here[0]) {
          const s = rows[next++] * this.shape.length;
          if (s > last[0]) look(s, last[1] + ((here[1] - last[1]) * (s - last[0])) / (here[0] - last[0]));
        }
        if (here[0] < last[0]) next = Math.max(0, rows.findIndex((r) => r * this.shape.length > here[0]));
        last = here;
      }
    }
    const rim = rows.flatMap((t) => { const u = Math.acos(1 - 2 * t) / (2 * Math.PI); return [u, 1 - u]; });
    for (const u of [...Array.from({ length: dense(this.shape.length * 2, 512) }, (_, i, all = dense(this.shape.length * 2, 512)) => i / all), ...rim]) {
      const e = this.edge(u), n = dot(e.bend, e.n), o = dot(e.bend, e.out);
      const o2 = this.outline(2 * Math.PI * u), k = halfAt(o2.s, o2.w) * (o > 0 ? Math.hypot(n, o) : Math.abs(n));
      if (k > fill) { fill = k; fillAt = e.point; fillOf = [o2.s, o2.w]; }
    }
    if (thinnest.h < LEAST_HALF) found.push({ code: 'too-thin', parts: [this.part], at: this.middle(thinnest.s, thinnest.w).point, observed: 2 * thinnest.h, limit: 2 * LEAST_HALF, unit: 'mm', message: `'${this.part}' gets thinner than ${2 * LEAST_HALF} mm, at ${(thinnest.s / this.shape.length).toFixed(2)} of its length: ${(2 * thinnest.h).toFixed(3)} mm.`, hint: 'Raise thickness or thicknessAcross there.' });
    if (steepest.slope > STEEPEST) found.push({ code: 'thickness-too-steep', parts: [this.part], at: this.middle(steepest.s, steepest.w).point, observed: steepest.slope, limit: STEEPEST, unit: 'ratio', message: `The thickness of '${this.part}' changes by ${(2 * steepest.slope).toFixed(2)} mm per mm at ${(steepest.s / this.shape.length).toFixed(2)} of its length, and ${2 * STEEPEST} is the most.`, hint: 'Let it change over a longer stretch.' });
    if (this.shape.changed) return this.changeFaults(least, leastAt, leastOf, fill, fillAt, fillOf);
    if (!(least >= LEAST_STRETCH)) {
      found.push(blame({
        code: 'sheet-fold', parts: [this.part], at: leastAt, observed: least, limit: LEAST_STRETCH, unit: 'ratio',
        message: `'${this.part}' folds over itself: its spine turns inside the reach of its cupped or curled sides (${least.toFixed(2)} of the length is left there).`,
        hint: 'Bend, sway or twist it less there, or make it narrower or flatter.',
      }, this.sharesAt(...leastOf, true)));
    }
    if (!(fill <= THICKNESS_FILL)) {
      found.push(blame({
        code: 'too-thick-for-bend', parts: [this.part], at: fillAt, observed: fill, limit: THICKNESS_FILL, unit: 'ratio',
        message: `'${this.part}' is too thick for its tightest curve: half its thickness fills ${fill.toFixed(2)} of the radius.${this.localTight(fill, ...fillOf)}`,
        hint: 'Make it thinner, or curl it more gently.',
      }, this.sharesAt(...fillOf, false)));
    }
    return found;
  }

  /** The place whose curve is tightest against what is allowed inside it there, mm by the share of the length, when it is too tight. */
  tooTight(least: (t: number) => number): Issue | undefined {
    const { length: L, half, thick, stations } = this.shape, rows = [...new Set([...between([0, 1], 128), ...between([0, ...stations.filter((t) => t > 0 && t < 1), 1].sort((a, b) => a - b), 8)])].sort((a, b) => a - b);
    let worst = 0, found: { s: number; w: number; radius: number; limit: number; half: number; at: Vec3 } | undefined;
    for (const t of rows) for (let j = -8; j <= 8; j++) {
      const [s, w] = this.flat((2 * Math.sqrt(t * (1 - t)) * j) / 8, t), limit = least(Math.min(1, Math.max(0, s / L)));
      if (!(limit > 0)) continue;
      const m = this.middle(s, w), bent = Math.max(...principal(m.s, m.w, dot(m.ss, m.n), dot(m.sw, m.n), dot(m.ww, m.n)).map(Math.abs)), h = thick?.(s, w)[0] ?? half, over = bent * (limit + h);
      if (over > worst) { worst = over; found = { s, w, radius: 1 / bent - h, limit, half: h, at: m.point }; }
    }
    // As much more than allowed as rounding may bring.
    if (!found || worst <= 1 + 1e-9) return undefined;
    const { s, w, radius, limit, half: h, at } = found, all = this.sharesAt(s, w, false), top = all.reduce((a, b) => (b.size > a.size ? b : a)), others = all.reduce((sum, x) => sum + x.size, 0) - top.size, effect = this.shape.effects?.find((e) => e.name === top.name), fits = Math.max(0, 1 / (limit + h) - others) / top.size;
    const angle = effect && !effect.fold && fits < 1 ? ` Of '${effect.name}', ${+(effect.amount * fits).toPrecision(3)} degrees fit over the same stretch.` : '';
    return {
      code: 'fold-too-tight', parts: [this.part], at, observed: radius, limit, unit: 'mm',
      message: `'${this.part}' curves with a radius of ${radius.toFixed(3)} mm inside, ${(s / L).toFixed(3)} of its length along, and leastRadius asks for ${+limit.toFixed(4)} mm there.${angle}`,
      hint: effect?.fold ? `Give the fold '${effect.name}' a radius of ${+limit.toFixed(4)} mm or more.` : 'Turn it by less there, or spread the turn over a longer stretch.',
    };
  }

  /** Where the thickness changes, how thick it is at its tightest curve and how tight that is. */
  private localTight(fill: number, s: number, w: number): string {
    const h = this.shape.thick?.(s, w)[0];
    return h === undefined ? '' : ` There it is ${(2 * h).toFixed(3)} mm thick and the radius is ${(h / fill).toFixed(3)} mm, at ${(s / this.shape.length).toFixed(2)} of its length.`;
  }

  /** The same for what was done to a sheet that was sound before: the refusal names the effect without which it would be best. */
  private changeFaults(least: number, leastAt: Vec3, leastOf: [number, number], fill: number, fillAt: Vec3, fillOf: [number, number]): Issue[] {
    const { change } = this.shape.changed!, h = this.shape.thick?.(...fillOf)[0] ?? this.shape.half, found: Issue[] = [];
    const tight = (m: Middle): number => h * Math.max(...principal(m.s, m.w, dot(m.ss, m.n), dot(m.sw, m.n), dot(m.ww, m.n)).map(Math.abs));
    const shares = (of: [number, number], size: (m: Middle) => number): Share[] => { const all = size(this.middle(...of)); return namesOf(change).map((name) => ({ name, size: Math.max(1e-12, all - size(this.changedMiddle(...of, without(change, name)))) })); };
    if (!(least >= LEAST_LEFT)) found.push(blame({
      code: 'surface-fold', parts: [this.part], at: leastAt, observed: least, limit: LEAST_LEFT, unit: 'ratio',
      message: `'${this.part}' folds over itself where its surface is moved: ${least.toFixed(2)} of its area is left there.`,
    }, shares(leastOf, (m) => -m.stretch)));
    if (!(fill <= THICKNESS_FILL)) found.push(blame({
      code: 'too-thick-for-bend', parts: [this.part], at: fillAt, observed: fill, limit: THICKNESS_FILL, unit: 'ratio',
      message: `'${this.part}' is too thick for the tightest curve that moving its surface makes: half its thickness fills ${fill.toFixed(2)} of the radius.${this.localTight(fill, ...fillOf)}`,
      hint: 'Or make it thinner, or its waves fewer and wider.',
    }, shares(fillOf, tight)));
    return found;
  }

  /** What each effect brings to a fold, or to the curvature at a place in 1/mm, and the sheet's own numbers together under ''. */
  private sharesAt(s: number, w: number, fold: boolean): Share[] {
    const { length: L, widest, turnings: { bend, sway, twist, cup, lift, curl } } = this.shape, t = s / L, which = w >= 0 ? 0 : 1, shares: Share[] = [];
    const x = Math.abs(w) / (this.shape.slants ? this.shape.widths[which] : this.shape.spans[which](Math.min(1, Math.max(0, t)))[0]);
    const each = (turning: Turning, size: (of: Fn) => number): void => { for (const { name, at } of [{ name: '', at: turning.own }, ...turning.parts]) shares.push({ name, size: size(at) }); };
    if (fold) {
      // The middle line folds a place that lies `side` and `up` off it by turning towards it. A twist only carries it round.
      const { P, B, N } = this.spineAt(s), off = sub(this.middle(s, w).point, P);
      each(sway, (of) => of(t)[0] * dot(off, B));
      each(bend, (of) => of(t)[0] * dot(off, N));
      return shares;
    }
    // Turning that works against the whole of its kind eases the curve.
    const take = (turning: Turning, unit: number, along: number): void => {
      const signs = turning.at(t).map(Math.sign);
      each(turning, (of) => { const [y, y1, y2] = of(t); return DEG * (signs[0] * y * unit + (signs[1] * y1 * along) / L + (signs[2] * y2 * along * Math.abs(w)) / (L * L)); });
    };
    for (const turning of [bend, sway, twist]) take(turning, 1 / L, 0);
    // What turns across also bends the sheet along its length where it comes and goes.
    take(cup, 1 / widest, Math.abs(w) / widest);
    const z = Math.abs(w) / this.shape.widths[which], zz = z * z;
    take(lift[which], (15 * zz * (2 - zz)) / (7 * this.shape.widths[which]), (z * zz * (10 - 3 * zz)) / 7);
    take(curl[which], (5 * x ** 4) / this.shape.widths[which], x ** 5);
    return shares;
  }

  /** Whether two places of a slanted outline lie on top of each other: rows that cross, or lobes that run into one another. */
  crossing(): Issue | undefined {
    const { length: L, slants, spans, widths } = this.shape;
    if (!slants) return undefined;
    const rows = [...new Set([...between([0, 1], 256), ...between([0, ...this.shape.stations, 1], 16)])].sort((a, b) => a - b);
    let least = Infinity, at = 0, crossed = false;
    for (const side of [0, 1] as const) {
      // Along a line at one distance from the middle, a later row always has to lie further on.
      const last = Array.from({ length: 65 }, () => -Infinity);
      for (const t of rows) {
        const [h, h1] = spans[side](t), [b, b1] = slants[side](t), reach = 4 * t * (1 - t);
        for (let j = 0; j <= 16; j++) { const q = (reach * j) / 16, area = 1 + (q * ((2 * h1 * b) / h - b1)) / L; if (area < least) { least = area; at = t; } }
        for (let j = 0; j < last.length; j++) {
          const x = (widths[side] * j) / 64 / h;
          if (x * x > reach) continue;
          const s = L * t - b * x * x;
          if (s <= last[j]) { crossed = true; at = least < LEAST_AREA ? at : t; }
          last[j] = s;
        }
      }
    }
    if (!crossed && least >= LEAST_AREA) return undefined;
    return {
      code: 'outline-crosses', parts: [this.part], observed: least, limit: LEAST_AREA, unit: 'ratio',
      message: `The slant of '${this.part}' folds it: rows of it cross near ${at.toFixed(2)} of its length.`,
      hint: 'Make neighbouring values of slant less different there, or slant it less.',
    };
  }

  // ---- mesh

  /**
   * A place on mesh ring r (0 = midrib, 1 = outline) at angle g around it, as a point of the disc.
   * Rings are the outline shrunk towards the midrib, whose own ends stop short of base and tip.
   * So no triangle has all three corners on the outline, where it would flatten as the mesh gets
   * finer: that is what goes wrong when a sheet's rows are simply run together at the tip.
   */
  private onRing(r: number, g: number): { x: number; y: number } {
    const inset = (1 - r) * Math.min(0.9, (2 * this.shape.widest) / this.shape.length);
    return { x: r * Math.sin(g), y: g === Math.PI ? 1 - inset : -Math.cos(g) * (1 - inset) };
  }

  /** The inverse of the disc map in `place`. */
  private static address(x: number, y: number, onOutline: boolean): [number, number] {
    let X: number, Y: number;
    if (onOutline) {
      // Taken side by side: the general formula loses half its digits at the square's corners.
      const k = Math.SQRT2;
      if (Math.abs(x) > Math.abs(y)) { X = Math.sign(x); Y = k * y; } else { X = k * x; Y = Math.sign(y); }
    } else {
      const root = (a: number, b: number) => {
        const m = 2 + a * a - b * b, k = 2 * Math.SQRT2 * a;
        return (Math.sqrt(Math.max(0, m + k)) - Math.sqrt(Math.max(0, m - k))) / 2;
      };
      X = root(x, y);
      Y = root(y, x);
    }
    const fit = (q: number) => Math.min(1, Math.max(0, q));
    return [fit((1 - X) / 2), fit((1 + Y) / 2)];
  }

  tessellate(asked: number, fine: readonly FineZone[] = []): Mesh {
    checkEdge(this.part, asked);
    const edge = this.shape.changed ? Math.min(asked, edgeOf(this.shape.changed.change)) : asked;
    const [wide, long] = this.charts[0].restSize;
    const count = (e: number): number => (4 * wide * long) / (e * e);
    checkTriangles(this.part, edge, count(edge));
    return buildFacing(edge, (e, turn) => this.mesh(e, turn, e / edge, edgeNear(edge, fine), Math.min(...fine.map((z) => z.rim ?? Infinity))), (e) => count(e) <= TRIANGLE_LIMIT) ?? noFacing(this.part, edge);
  }

  private mesh(edge: number, maxTurn: number, share: number, near: ((p: Vec3) => number) | undefined, across = Infinity): Mesh {
    const { half } = this.shape, PI = Math.PI, wanted = near ? (p: Vec3): number => share * near(p) : (): number => edge;
    const front = (r: number, g: number) => {
      const { x, y } = this.onRing(r, g);
      return this.face(1, ...SheetCarrier.address(x, y, r === 1));
    };
    const apart = (a: SurfacePoint, b: SurfacePoint) => Math.max(dist(a.point, b.point) / Math.min(wanted(a.point), wanted(b.point)), angle(a.normal, b.normal) / maxTurn);
    // The bead's own facets already lean 45 degrees off the surface, so its frame may turn less.
    const swing = (a: number, b: number) => {
      const [p, q] = [a, b].map((g) => (this.quick || this.shape.thick ? { n: this.rim(g / (2 * PI), 0).normal, out: this.rim(g / (2 * PI), 0.5).normal } : this.edge(g / (2 * PI))));
      return Math.max(angle(p.n, q.n), angle(p.out, q.out)) / (EDGE_SHARE * maxTurn);
    };
    const rings = placeStations([0, 1], 2, (a, b) => {
      let most = 0;
      for (let i = 0; i < 12; i++) most = Math.max(most, apart(front(a, (i * PI) / 6), front(b, (i * PI) / 6)));
      return most;
    });
    // Each ring in two halves, base to tip and back, so both ends are always vertices.
    // Rings close together need short steps along them too: a long chord cuts the corner of its
    // curve, and once it cuts deeper than the gap to the next ring, triangles there turn over.
    // `gap` is that distance; a step may cut off a quarter of it.
    const flat = (r: number, g: number): Vec3 => {
      const { x, y } = this.onRing(r, g);
      return [...this.flat(x, (1 + y) / 2), 0];
    };
    // Where a ring crosses the sides of a crease, on its way to the tip.
    const { creases = [], length: L } = this.shape, crossed = (r: number): number[] => creases.flatMap((t) => {
      const along = (g: number): number => flat(r, g)[0] - t * L;
      if (!(along(0) < 0 && along(PI) > 0)) return [];
      let lo = 0, hi = PI;
      for (let i = 0; i < 52; i++) { const mid = (lo + hi) / 2; if (along(mid) < 0) lo = mid; else hi = mid; }
      return [(lo + hi) / 2];
    }).sort((a, b) => a - b);
    const least = creases.length ? 1 : 3;
    const cuts = rings.map((r, i, _, on = crossed(r)) => placeStations(r ? [0, ...on, PI, ...on.map((g) => 2 * PI - g).reverse(), 2 * PI] : [0, ...on, PI], least, (a, b) => {
      const p = front(r, a), q = front(r, b), ahead = (g: number) => sub(flat(r, g + 1e-4), flat(r, g - 1e-4));
      const mid = (a + b) / 2, here = flat(r, mid), along = unit(ahead(mid));
      const gap = [i - 1, i + 1].filter((k) => k >= 0 && k < rings.length)
        .reduce((d, k) => Math.min(d, len(cross(sub(flat(rings[k], mid), here), along))), Infinity);
      const bow = angle(p.normal, q.normal) + (r ? angle(ahead(a), ahead(b)) : 0);
      return Math.max(apart(p, q), Math.sqrt((dist(p.point, q.point) * bow) / (2 * gap)), r === 1 ? swing(a, b) : 0);
    }));

    const out = new PartBuilder(this.part, this.kind, this.charts);
    const outline: number[][] = [];
    // The midrib is walked up on one side and down on the other.
    const rib = cuts[0], lines = [[...rib, ...rib.map((g) => 2 * PI - g).reverse().slice(1)], ...cuts.slice(1)];
    // How each ring is tied to the next, worked out on the flat pattern and the same on both faces.
    const strips = lines.slice(1).map((to, i) => {
      const from = lines[i], points = (ring: number, gs: number[]) => gs.map((g): Flat => { const p = flat(rings[ring], g); return [p[0], p[1]]; });
      return bestStrip(points(i, from), from, points(i + 1, to), to);
    });
    for (const [chart, sign] of [[0, 1], [1, -1]] as const) {
      const ids = rings.map((r, i) => {
        const around = i ? cuts[i].slice(0, -1) : cuts[i], row = around.map((g) => {
          const { x, y } = this.onRing(r, g), [u, v] = SheetCarrier.address(x, y, r === 1);
          return out.vertex(chart, u, v, this.face(sign, u, v));
        });
        return i ? [...row, row[0]] : row;
      });
      const place = (a: number, b: number, c: number) => (sign > 0 ? out.triangle(a, b, c) : out.triangle(a, c, b));
      const walked = [[...ids[0], ...ids[0].slice(0, -1).reverse()], ...ids.slice(1)];
      strips.forEach((steps, i) => {
        const inner = walked[i], outer = walked[i + 1];
        let j = 0, k = 0;
        for (const alongInner of steps) {
          if (alongInner) { place(inner[j], inner[j + 1], outer[k]); j++; } else { place(inner[j], outer[k + 1], outer[k]); k++; }
        }
      });
      outline.push(ids[rings.length - 1]);
    }

    const around = cuts[rings.length - 1], last = around.length - 1;
    const rows = Math.max(2, Math.ceil((PI * half) / Math.min(edge, across) - 1e-6));
    let above: number[] = [];
    for (let i = 0; i <= rows; i++) {
      const row: number[] = [], v = i / rows;
      around.forEach((g, k) => {
        const u = k === last ? 1 : g / (2 * PI);
        const weld = i === 0 ? outline[0][k] : i === rows ? outline[1][k] : k === last ? row[0] : -1;
        row.push(out.vertex(2, u, v, this.rim(u, v), weld));
      });
      for (let k = 0; i > 0 && k < last; k++) {
        out.triangle(above[k], above[k + 1], row[k + 1]);
        out.triangle(above[k], row[k + 1], row[k]);
      }
      above = row;
    }
    return out.finish();
  }
}

const NONE = { x: [0], y: [0] };
/** Rows as places and values. */
interface Inner { x: number[]; y: number[] }

export function makeSheet(spec: SheetSpec): Made {
  const read = new Reader(spec?.part);
  if (!read.fields(spec, ['part', 'length', 'width', 'slant', 'outline', 'baseRadius', 'tipRadius', 'thickness', 'thicknessAcross', 'base', 'bend', 'sway', 'twist', 'cup', 'curl', 'effects', 'hold'])) return read.failed();
  const L = read.number('length', spec.length, { above: 0, unit: 'mm' });
  const thickness = read.profile('thickness', spec.thickness, { above: 0, unit: 'mm' }), shares = spec.thicknessAcross && [...spec.thicknessAcross].sort(([a], [b]) => a - b);
  if (shares && !(shares.length > 1 && shares[0][0] === -1 && shares.at(-1)![0] === 1 && shares.every(([x, y], i) => y > 0 && (!i || x > shares[i - 1][0])))) read.refuse('bad-profile', 'thicknessAcross needs [position, share] from 1 at the left edge to -1 at the right one, each share above 0.');
  /** One list for both sides, or one for each. */
  const sided = (name: 'width' | 'slant', given: SheetSpec['width'], range: Range): [Inner, Inner] => {
    const list = (rows: Rows, as: string): Inner => {
      if (!Array.isArray(rows) || !rows.length || !rows.every((r) => Array.isArray(r) && r.length === 2)) { read.refuse('bad-profile', `${as} needs at least one [position, ${name === 'width' ? 'full width in mm' : 'mm'}] station.`); return { x: [], y: [] }; }
      const before = read.issues.length, x = rows.map((r, i) => read.number(`${as}[${i}] position`, r[0])), y = rows.map((r, i) => read.number(`${as}[${i}]`, r[1], range));
      if (read.issues.length === before) read.positions(as, x, 'inside');
      return { x, y };
    };
    if (Array.isArray(given) || typeof given !== 'object' || given === null) { const one = list(given as Rows, name); return [one, one]; }
    if (!read.fields(given, ['left', 'right'], name)) return [{ x: [], y: [] }, { x: [], y: [] }];
    const { left, right } = given as { left: Rows; right: Rows };
    // Two sides that are alike are one list, so that they are also worked out alike.
    const twice = (y: Inner): Inner => (name === 'width' ? { x: y.x, y: y.y.map((v) => 2 * v) } : y);
    const l = twice(list(left, `${name}.left`));
    return [l, JSON.stringify(left) === JSON.stringify(right) ? l : twice(list(right, `${name}.right`))];
  };
  const width = sided('width', spec.width, { above: 0, unit: 'mm' }), slant = spec.slant === undefined ? undefined : sided('slant', spec.slant, { unit: 'mm' });
  if (spec.outline !== undefined && spec.outline !== 'smooth' && spec.outline !== 'loose') read.refuse('unknown-choice', `outline must be smooth or loose, got ${JSON.stringify(spec.outline)}.`);
  const even = spec.outline === 'smooth';
  const rounding = (name: 'baseRadius' | 'tipRadius') =>
    spec[name] === undefined ? undefined : read.number(name, spec[name], { above: 0, unit: 'mm' });
  const baseRadius = rounding('baseRadius'), tipRadius = rounding('tipRadius');
  const turn = { min: -TURN_LIMIT, max: TURN_LIMIT, unit: 'deg' } as const;
  const bend = read.profile('bend', spec.bend ?? 0, turn), sway = read.profile('sway', spec.sway ?? 0, turn);
  const twist = read.profile('twist', spec.twist ?? 0, turn);
  const cup = read.profile('cup', spec.cup ?? 0, { min: -CUP_LIMIT, max: CUP_LIMIT, unit: 'deg' });
  read.fields(spec.curl ?? {}, ['left', 'right'], 'curl');
  const curling = { min: -CURL_LIMIT, max: CURL_LIMIT, unit: 'deg' } as const;
  const left = read.number('curl.left', spec.curl?.left ?? 0, curling), right = read.number('curl.right', spec.curl?.right ?? 0, curling);
  const effects = readEffects(read, spec.effects, ['bend', 'sway', 'twist', 'cup', 'curl'], { bend: TURN_LIMIT, sway: TURN_LIMIT, twist: TURN_LIMIT, cup: CUP_LIMIT, curl: CURL_LIMIT });
  read.fields(spec.base ?? {}, ['position', 'direction', 'facing'], 'base');
  const position = read.vector('base.position', spec.base?.position);
  const direction = read.direction('base.direction', spec.base?.direction), facing = read.direction('base.facing', spec.base?.facing);
  const hold = read.hold(spec.hold, { length: 0.02 * L, fade: 0.1 * L });
  if (!read.issues.length) read.notParallel('base.direction', direction, 'base.facing', facing);
  if (read.issues.length) return read.failed();

  // Half width before the closing scale, which is sqrt(4t(1-t)) at position t. At an end that
  // scale turns a value e into an outline of radius 2 e^2 / length.
  const uneven = width[0] !== width[1], halves = uneven ? width : [width[0]];
  const inner = halves.map(({ x, y }) => y.map((full, i) => full / 2 / (2 * Math.sqrt(x[i] * (1 - x[i])))));
  // The slant of a row closes with the square of its width towards both ends, so it is written over that.
  const over = slant?.map(({ x, y }) => y.map((v, i) => v / (4 * x[i] * (1 - x[i]))));
  // Both sides end alike, or the outline would have a corner in its curvature there. The narrower one decides, so it need not swing.
  const nearest = (i: number, of: readonly (readonly number[])[]): number => { const last = of.map((v) => v[i ? v.length - 1 : 0]); return last.reduce((a, b) => (Math.abs(b) < Math.abs(a) ? b : a)); };
  const back = over ? [nearest(0, over), nearest(1, over)] : [0, 0], places = [baseRadius, tipRadius];
  const ends = places.map((r, i) => {
    if (r === undefined || (even && slant)) return nearest(i, inner);
    // Rows set back at an end make the outline flatter there, and in the end hollow.
    const deep = i ? L + 4 * back[1] : L - 4 * back[0];
    if (!(deep > 0.01 * L)) read.refuse('hollow-end', `The slant of '${read.part}' makes its outline hollow at its ${i ? 'tip' : 'base'}, so ${i ? 'tipRadius' : 'baseRadius'} cannot be met.`, { hint: `Leave out ${i ? 'tipRadius' : 'baseRadius'}, or slant the rows near that end less.` });
    return Math.sqrt((r * (over ? deep : L)) / 2);
  });
  if (read.issues.length) return read.failed('infeasible');
  const spanOf = (i: number, [a, b]: readonly number[]): Fn => {
    const { x, y } = halves[i] ?? halves[0], values = inner[i] ?? inner[0];
    // One width alone makes an oval, and there is nothing to swing.
    return even && x.length > 1 ? smoothSpan(x, y.map((full) => full / 2), [a, b]) : smooth([0, ...x, 1], [a, ...values, b]);
  };
  /** For smooth rows: how far they are set back at both ends, over the square of the width there. Alike on both sides, for the same reason. */
  const rates = [0, 0];
  if (even && slant) {
    // The width at the outer slant changes with the roundness of an end if it lies past the outer width. A few rounds settle it.
    for (let round = 0; round < 40; round++) {
      const was = [...ends];
      for (const i of [0, 1]) {
        const [l, r] = slant.map(({ x, y }, side) => { const k = i ? x.length - 1 : 0, h = spanOf(side, was)(x[k])[0]; return y[k] / (h * h * 4 * x[k] * (1 - x[k])); });
        rates[i] = l * r <= 0 ? 0 : Math.abs(l) < Math.abs(r) ? l : r;
        const radius = places[i], deep = radius === undefined ? 1 : 1 + (i ? -2 : 2) * rates[i] * radius;
        if (radius === undefined) continue;
        if (!(deep > 0.01)) { read.refuse('hollow-end', `The slant of '${read.part}' makes its outline hollow at its ${i ? 'tip' : 'base'}, so ${i ? 'tipRadius' : 'baseRadius'} cannot be met.`, { hint: `Leave out ${i ? 'tipRadius' : 'baseRadius'}, or slant the rows near that end less.` }); return read.failed('infeasible'); }
        ends[i] = Math.sqrt((radius * L) / (2 * deep));
      }
      if (ends.every((e, i) => Math.abs(e - was[i]) <= 1e-14 * e)) break;
    }
  }
  const spans: Fn[] = [], widths: number[] = [];
  for (const [i, { x }] of halves.entries()) {
    // A smooth outline keeps to the widths it is between.
    const values = [ends[0], ...inner[i], ends[1]], span = spanOf(i, ends), least = even && x.length > 1 ? 0 : 0.25 * Math.min(...values);
    let widest = 0;
    for (const t of [...between([0, 1], 512), ...between([0, ...x, 1], 64)]) {
      const h = span(t)[0];
      widest = Math.max(widest, h * 2 * Math.sqrt(t * (1 - t)));
      if (!(h >= least)) {
        read.refuse('outline-pinch', `The outline of '${read.part}' swings to almost nothing at ${t.toFixed(2)}${uneven ? ` on its ${i ? 'right' : 'left'} side` : ''}, between the widths that were given.`,
          { observed: 2 * h, limit: 2 * least, unit: 'mm', hint: 'Add a width there, make neighbouring widths less different, or set the roundness of the nearer end.' });
        return read.failed('infeasible');
      }
    }
    spans.push(span);
    widths.push(widest);
  }
  if (!uneven) { spans.push(spans[0]); widths.push(widths[0]); }
  const widest = Math.max(...widths);
  const slants = slant?.map(({ x, y }, side) => even ? smoothSlant(x, y, spans[side], [rates[0], rates[1]]) : smooth([0, ...x, 1], [back[0], ...over![side], back[1]]));

  const T = unit(direction), N = unit(reject(facing, T)), B = cross(N, T);
  const turnings = attempt(read, (): SheetShape['turnings'] => ({
    bend: turningOf(read.part, 'bend', bend, effects), sway: turningOf(read.part, 'sway', sway, effects), twist: turningOf(read.part, 'twist', twist, effects), cup: turningOf(read.part, 'cup', cup, effects.filter((e) => !e.where?.side)),
    lift: [turningOf(read.part, 'cup', NONE, effects.filter((e) => e.where?.side), 'left'), turningOf(read.part, 'cup', NONE, effects.filter((e) => e.where?.side), 'right')],
    curl: [turningOf(read.part, 'curl', { x: [0], y: [left] }, effects, 'left'), turningOf(read.part, 'curl', { x: [0], y: [right] }, effects, 'right')],
  }));
  if (!turnings) return read.failed();
  const lifted = turnings.lift.some((c) => c.parts.length > 0);
  if (!lifted) checkSum(read, 'cup', turnings.cup, CUP_LIMIT);
  // A cup of both sides goes by the widest place of the sheet, so the edge of a narrower side has only a share of it.
  else for (const [i, { at, stations, parts }] of turnings.lift.entries()) if (!read.issues.length) {
    const share = widths[i] / widest, part = (fn: Fn): Fn => (t) => { const [y, y1, y2] = fn(t); return [share * y, share * y1, share * y2]; }, both = part(turnings.cup.at);
    checkSum(read, 'cup', {
      own: part(turnings.cup.own), parts: [...turnings.cup.parts.map((p) => ({ ...p, at: part(p.at) })), ...parts], stations: [...turnings.cup.stations, ...stations],
      at: (t) => { const a = both(t), b = at(t); return [a[0] + b[0], a[1] + b[1], a[2] + b[2]]; },
    }, CUP_LIMIT);
  }
  for (const side of turnings.curl) if (!read.issues.length) checkSum(read, 'curl', side, CURL_LIMIT);
  if (read.issues.length) return read.failed('infeasible');
  const own = (fn: Fn): Fn => (slants ? runOn(fn) : fn);
  const rate = (turning: Turning): Fn => {
    // Never past the stations: a sheet asked to be flat somewhere must be flat there.
    const fn = own(turning.at), k = DEG / L;
    return (s) => {
      const [y, y1, y2] = fn(s / L);
      return [y * k, (y1 * k) / L, (y2 * k) / (L * L)];
    };
  };
  const across = (turning: Turning): Fn => {
    const fn = own(turning.at);
    return (t) => {
      const [y, y1, y2] = fn(t);
      return [y * DEG, y1 * DEG, y2 * DEG];
    };
  };
  const level = thickness.y.every((y) => y === thickness.y[0]) && !shares?.some(([, y]) => y !== shares[0][1]), full = thickness.y[0] * (level ? shares?.[0][1] ?? 1 : 1);
  const byLength = runOn(steady(thickness.x, thickness.y)), byWidth = shares ? steady(shares.map(([x]) => x), shares.map(([, y]) => y)) : (): readonly [number, number, number] => [1, 0, 0];
  const thick = level ? undefined : (s: number, w: number): readonly [number, number, number] => { const [t, t1] = byLength(s / L), [a, a1] = byWidth(w / widest); return [(t * a) / 2, (t1 * a) / (2 * L), (t * a1) / (2 * widest)]; };
  const curled = left !== 0 || right !== 0 || turnings.curl.some((c) => c.parts.length > 0);
  const turns = [turnings.bend, turnings.sway, turnings.twist].flatMap((t) => t.stations);
  // The library has formulas of its own for even halves, straight rows, no curl, and one list of stations for each way to turn. Any
  // other sheet it reads as tables, but for those whose loose outline and curls were there before it could.
  const listed = [turnings.bend, turnings.sway, turnings.twist, turnings.cup].map((t) => t.row);
  const carrier = new SheetCarrier({
    part: read.part, length: L, half: level ? full / 2 : (Math.max(...thickness.y) * Math.max(1e-9, ...(shares ?? [[0, 1]]).map(([, y]) => y))) / 2, ...(thick ? { thick } : {}), spans: [spans[0], spans[1]], ...(slants ? { slants: [slants[0], slants[1]] as const } : {}), widest, widths: [widths[0], widths[1]], hold, turnings,
    stations: [...new Set([...width, ...(slant ?? [])])].flatMap((r) => r.x).concat(level ? [] : thickness.x.slice(1, -1), turns, [turnings.cup, ...turnings.lift, ...turnings.curl].flatMap((t) => t.stations)),
    ...(effects.length ? { effects } : {}),
    spine: new TurningSpine(L, { P: position, T, B, N }, { bend: rate(turnings.bend), sway: rate(turnings.sway), twist: rate(turnings.twist) }, turns.map((t) => t * L)),
    ...(effects.some((e) => e.fold?.crease && e.amount) ? { creases: effects.filter((e) => e.fold?.crease && e.amount).flatMap((e) => e.where!.along!) } : {}),
    cup: across(turnings.cup), ...(lifted ? { lifts: [across(turnings.lift[0]), across(turnings.lift[1])] as const } : {}), ...(curled ? { curls: [across(turnings.curl[0]), across(turnings.curl[1])] as const } : {}),
    tables: uneven || !!slants || lifted || (even && width[0].x.length > 1) || effects.some((e) => e.amount !== 0),
    compiled: level && baseRadius && tipRadius && !curled && !lifted && !uneven && !slants && !(even && width[0].x.length > 1) && listed.every((r) => r)
      ? compiledSheet({ length: L, baseRadius, tipRadius, thickness: full, position, direction, facing, width: width[0], bend: listed[0]!, sway: listed[1]!, twist: listed[2]!, cup: listed[3]! }) : undefined,
  });
  const crossed = carrier.crossing();
  if (crossed) return { status: 'infeasible', issues: [crossed] };
  const faults = carrier.faults();
  return faults.length ? { status: 'infeasible', issues: faults } : { status: 'ok', carrier, issues: [] };
}
