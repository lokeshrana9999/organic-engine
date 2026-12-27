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
import { compiledSheet, type Compiled } from '../compiled/index.ts';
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
import { checkAddress, checkEdge, checkTriangles, noFacing, TRIANGLE_LIMIT, Reader, type Hold, type Made, type Profile } from './input.ts';

export interface SheetSpec {
  part: string;
  /** Length of the spine from base to tip, mm. Every pose keeps it. */
  length: number;
  /** [position 0..1 (ends excluded), full width in mm], measured flat. At least one station. */
  width: readonly (readonly [number, number])[];
  /** Radius of the outline at its base and tip, mm. Default: as round as the nearest width gives. */
  baseRadius?: number;
  tipRadius?: number;
  /** Thickness in mm, the same everywhere. */
  thickness: number;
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
  half: number;
  spine: TurningSpine;
  /** Half width before the closing scale, by position 0..1. */
  span: Fn;
  /** Largest half width, mm. */
  widest: number;
  cup: Fn;
  curl: { left: number; right: number };
  hold: Hold;
  /** Positions 0..1 at which the width, a turning rate or the cup has a station. */
  stations: readonly number[];
  /** The same surface in the compiled library, which is faster. */
  compiled?: Compiled;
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

class SheetCarrier implements Carrier {
  readonly part: string;
  readonly kind = 'sheet' as const;
  readonly charts: readonly Chart[];
  readonly compiled?: Compiled;
  private readonly shape: SheetShape;

  constructor(shape: SheetShape) {
    this.part = shape.part;
    this.compiled = shape.compiled;
    this.shape = shape;
    // Down the middle of the bead, v = 0.5, as the contract says: half a thickness outside the middle surface.
    let around = 0;
    for (let i = 0; i < 512; i++) around += len(this.rim((i + 0.5) / 512, 0.5).du) / 512;
    const face: Chart['restSize'] = [2 * shape.span(0.5)[0], shape.length];
    this.charts = [
      { id: FRONT, periodic: [false, false], restSize: face },
      { id: BACK, periodic: [false, false], restSize: face },
      { id: RIM, periodic: [true, false], restSize: [around, Math.PI * shape.half] },
    ];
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

  private place(u: number, v: number): Place {
    const { length: L, span } = this.shape, X = 1 - 2 * u, Y = 2 * v - 1;
    const p = Math.sqrt(1 - (Y * Y) / 2), q = Math.sqrt(1 - (X * X) / 2), x = X * p, t = (1 + Y * q) / 2;
    const xu = -2 * p, xv = (-X * Y) / p, tu = (X * Y) / (2 * q), tv = q, [h, h1] = span(t);
    return { s: L * t, w: h * x, su: L * tu, sv: L * tv, wu: h1 * tu * x + h * xu, wv: h1 * tv * x + h * xv };
  }

  /** The sheet at rest. Its two faces share one flat pattern, and the whole rim lies on the outline. */
  get rest(): RestShape {
    const { part, length, widest } = this.shape;
    return { part, sheet: true, length, wide: widest, at: (chart, u, v) => (checkAddress(this, chart, u, v) === 2 ? this.onOutline(u) : this.onPattern(u, v)) };
  }

  /** `place` again, with second derivatives. */
  private onPattern(u: number, v: number): RestPoint {
    const { length: L, span } = this.shape, X: Jet2 = [1 - 2 * u, -2, 0, 0, 0, 0], Y: Jet2 = [2 * v - 1, 0, 2, 0, 0, 0];
    const short = (a: Jet2): Jet2 => { const x = plus(still(1), scaled(times(a, a), -0.5)); return through(root(x[0]), x); };
    const x = times(X, short(Y)), y = times(Y, short(X)), along = scaled(plus(still(1), y), 0.5), half = through(span(along[0]), along);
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
    const { length: L, span } = this.shape, c = Math.cos(g), n = Math.sin(g), t = (1 - c) / 2, [h, h1, h2] = span(t);
    return {
      s: L * t, w: h * n,
      s1: (L * n) / 2, w1: (h1 * n * n) / 2 + h * c,
      s2: (L * c) / 2, w2: (h2 * n * n * n) / 4 + (3 * h1 * n * c) / 2 - h * n,
    };
  }

  // ---- the rolled-up middle surface

  /** Turn of the crosswise line at (s, w) from the spine's own direction, and its derivatives. */
  private turning(w: number, side: number, t: number) {
    const { length: L, span, widest, cup } = this.shape;
    const [h, h1, h2] = span(t), [c, c1, c2] = cup(t), k = h1 / h;
    // x is the position across, 1 at the edge of the uncut width. The fifth power gathers the
    // curl at the edge, and being odd and smooth it leaves no ridge at the midrib or at the tip.
    const from = 1 / (h * L), curl = side * 5;
    return (q: number) => {
      const ww = w * q, x = ww / h, x1 = (-x * k) / L, x2 = (x * (2 * k * k - h2 / h)) / (L * L), x4 = x ** 4;
      return {
        a: (c * ww) / widest + side * x4 * x,
        s: (c1 * ww) / (widest * L) + curl * x4 * x1,
        ss: (c2 * ww) / (widest * L * L) + curl * (4 * x ** 3 * x1 * x1 + x4 * x2),
        w: c / widest + curl * x4 * from * L,
      };
    };
  }

  private readonly seen = new Remembered<Middle>((w, s) => this.middleOf(s, w));
  private middle(s: number, w: number): Middle { return this.seen.at(w, s); }

  private middleOf(s: number, w: number): Middle {
    const { length: L, spine, curl } = this.shape;
    const { P, T, B, N } = spine.at(s), turn = this.turning(w, w >= 0 ? curl.left : curl.right, s / L);
    const [k, k1] = spine.rates.bend(s), [g, g1] = spine.rates.sway(s), [z, z1] = spine.rates.twist(s);

    // Section (x across, y towards the front) by integrating its direction: length is kept.
    let x = 0, y = 0, xs = 0, ys = 0, xss = 0, yss = 0;
    if (!curl.left && !curl.right) [x, y, xs, ys, xss, yss] = evenArc(turn(1));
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

  /** The outline as a space curve, with the frame the bead is built on. */
  private edge(u: number) {
    const o = this.outline(2 * Math.PI * (u === 1 ? 0 : u)), m = this.middle(o.s, o.w);
    const d1 = combine(o.s1, m.s, o.w1, m.w, 0, m.n);
    const d2 = add(combine(o.s1 * o.s1, m.ss, 2 * o.s1 * o.w1, m.sw, o.w1 * o.w1, m.ww), combine(o.s2, m.s, o.w2, m.w, 0, m.n));
    const speed = len(d1), t = mul(d1, 1 / speed), bend = mul(reject(d2, t), 1 / (speed * speed));
    const n1 = combine(o.s1, m.ns, o.w1, m.nw, 0, m.n), out = cross(m.n, t);
    return { point: m.point, d1, bend, n: m.n, n1, out, out1: add(cross(n1, t), mul(cross(m.n, bend), speed)) };
  }

  private rim(u: number, v: number): SurfacePoint {
    if (this.compiled) return this.compiled.evaluate(2, u, v);
    const e = this.edge(u), h = this.shape.half, a = Math.PI * v, c = Math.cos(a), n = Math.sin(a);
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
    const h = this.shape.half, found: Issue[] = [];
    let least = Infinity, leastAt: Vec3 = [0, 0, 0], fill = 0, fillAt: Vec3 = [0, 0, 0];
    // Rows follow the stations of the profiles, so a crease between two close ones cannot hide.
    const rows = [...new Set([...between([0, 1], 48), ...between([0, ...this.shape.stations, 1], 8)])].sort((a, b) => a - b);
    for (const t of rows) {
      const reach = this.shape.span(t)[0] * 2 * Math.sqrt(t * (1 - t));
      for (let j = -16; j <= 16; j++) {
        const m = this.middle(this.shape.length * t, (reach * j) / 16);
        if (m.stretch < least) { least = m.stretch; leastAt = m.point; }
        const [a, b] = principal(m.s, m.w, dot(m.ss, m.n), dot(m.sw, m.n), dot(m.ww, m.n));
        const k = h * Math.max(Math.abs(a), Math.abs(b));
        if (k > fill) { fill = k; fillAt = m.point; }
      }
    }
    const rim = rows.flatMap((t) => { const u = Math.acos(1 - 2 * t) / (2 * Math.PI); return [u, 1 - u]; });
    for (const u of [...Array.from({ length: 512 }, (_, i) => i / 512), ...rim]) {
      const e = this.edge(u), n = dot(e.bend, e.n), o = dot(e.bend, e.out);
      const k = h * (o > 0 ? Math.hypot(n, o) : Math.abs(n));
      if (k > fill) { fill = k; fillAt = e.point; }
    }
    if (!(least >= LEAST_STRETCH)) {
      found.push({
        code: 'sheet-fold', parts: [this.part], at: leastAt, observed: least, limit: LEAST_STRETCH, unit: 'ratio',
        message: `'${this.part}' folds over itself: its spine turns inside the reach of its cupped or curled sides (${least.toFixed(2)} of the length is left there).`,
        hint: 'Bend, sway or twist it less there, or make it narrower or flatter.',
      });
    }
    if (!(fill <= THICKNESS_FILL)) {
      found.push({
        code: 'too-thick-for-bend', parts: [this.part], at: fillAt, observed: fill, limit: THICKNESS_FILL, unit: 'ratio',
        message: `'${this.part}' is too thick for its tightest curve: half its thickness fills ${fill.toFixed(2)} of the radius.`,
        hint: 'Make it thinner, or curl it more gently.',
      });
    }
    return found;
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

  tessellate(edge: number, fine: readonly FineZone[] = []): Mesh {
    checkEdge(this.part, edge);
    const [wide, long] = this.charts[0].restSize;
    const count = (e: number): number => (4 * wide * long) / (e * e);
    checkTriangles(this.part, edge, count(edge));
    return buildFacing(edge, (e, turn) => this.mesh(e, turn, e / edge, edgeNear(edge, fine)), (e) => count(e) <= TRIANGLE_LIMIT) ?? noFacing(this.part, edge);
  }

  private mesh(edge: number, maxTurn: number, share: number, near: ((p: Vec3) => number) | undefined): Mesh {
    const { half } = this.shape, PI = Math.PI, wanted = near ? (p: Vec3): number => share * near(p) : (): number => edge;
    const front = (r: number, g: number) => {
      const { x, y } = this.onRing(r, g);
      return this.face(1, ...SheetCarrier.address(x, y, r === 1));
    };
    const apart = (a: SurfacePoint, b: SurfacePoint) => Math.max(dist(a.point, b.point) / Math.min(wanted(a.point), wanted(b.point)), angle(a.normal, b.normal) / maxTurn);
    // The bead's own facets already lean 45 degrees off the surface, so its frame may turn less.
    const swing = (a: number, b: number) => {
      const p = this.edge(a / (2 * PI)), q = this.edge(b / (2 * PI));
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
      const { x, y } = this.onRing(r, g), t = (1 + y) / 2;
      return [this.shape.length * t, x * this.shape.span(t)[0], 0];
    };
    const cuts = rings.map((r, i) => placeStations(r ? [0, PI, 2 * PI] : [0, PI], 3, (a, b) => {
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
    const rows = Math.max(2, Math.ceil((PI * half) / edge - 1e-6));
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

export function makeSheet(spec: SheetSpec): Made {
  const read = new Reader(spec?.part);
  if (!read.fields(spec, ['part', 'length', 'width', 'baseRadius', 'tipRadius', 'thickness', 'base', 'bend', 'sway', 'twist', 'cup', 'curl', 'hold'])) return read.failed();
  const L = read.number('length', spec.length, { above: 0, unit: 'mm' });
  const thickness = read.number('thickness', spec.thickness, { above: 0, unit: 'mm' });
  let rows: { at: number; full: number }[] = [];
  if (!Array.isArray(spec.width) || !spec.width.length || !spec.width.every((r) => Array.isArray(r) && r.length === 2)) {
    read.refuse('bad-profile', 'width needs at least one [position, full width in mm] station.');
  } else {
    const before = read.issues.length;
    rows = spec.width.map((r, i) => ({ at: read.number(`width[${i}] position`, r[0]), full: read.number(`width[${i}]`, r[1], { above: 0, unit: 'mm' }) }));
    if (read.issues.length === before) read.positions('width', rows.map((r) => r.at), 'inside');
  }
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
  read.fields(spec.base ?? {}, ['position', 'direction', 'facing'], 'base');
  const position = read.vector('base.position', spec.base?.position);
  const direction = read.direction('base.direction', spec.base?.direction), facing = read.direction('base.facing', spec.base?.facing);
  const hold = read.hold(spec.hold, { length: 0.02 * L, fade: 0.1 * L });
  if (!read.issues.length) read.notParallel('base.direction', direction, 'base.facing', facing);
  if (read.issues.length) return read.failed();

  // Half width before the closing scale, which is sqrt(4t(1-t)) at position t. At an end that
  // scale turns a value e into an outline of radius 2 e^2 / length.
  const inner = rows.map((r) => r.full / 2 / (2 * Math.sqrt(r.at * (1 - r.at))));
  const ends = [baseRadius, tipRadius].map((r, i) => (r === undefined ? inner[i ? inner.length - 1 : 0] : Math.sqrt((r * L) / 2)));
  const values = [ends[0], ...inner, ends[1]], span = smooth([0, ...rows.map((r) => r.at), 1], values);
  const least = 0.25 * Math.min(...values);
  let widest = 0;
  for (const t of [...between([0, 1], 512), ...between([0, ...rows.map((r) => r.at), 1], 64)]) {
    const h = span(t)[0];
    widest = Math.max(widest, h * 2 * Math.sqrt(t * (1 - t)));
    if (!(h >= least)) {
      read.refuse('outline-pinch', `The outline of '${read.part}' swings to almost nothing at ${t.toFixed(2)}, between the widths that were given.`,
        { observed: 2 * h, limit: 2 * least, unit: 'mm', hint: 'Add a width there, or make neighbouring widths less different.' });
      return read.failed('infeasible');
    }
  }

  const T = unit(direction), N = unit(reject(facing, T)), B = cross(N, T);
  const rate = (p: { x: number[]; y: number[] }): Fn => {
    // Never past the stations: a leaf asked to be flat somewhere must be flat there.
    const fn = steady(p.x, p.y), k = DEG / L;
    return (s) => {
      const [y, y1, y2] = fn(s / L);
      return [y * k, (y1 * k) / L, (y2 * k) / (L * L)];
    };
  };
  const cupping = steady(cup.x, cup.y), turns = [bend, sway, twist].flatMap((p) => p.x);
  const carrier = new SheetCarrier({
    part: read.part, length: L, half: thickness / 2, span, widest, hold,
    stations: [...rows.map((r) => r.at), ...turns, ...cup.x],
    spine: new TurningSpine(L, { P: position, T, B, N }, { bend: rate(bend), sway: rate(sway), twist: rate(twist) }, turns.map((t) => t * L)),
    cup: (t) => {
      const [y, y1, y2] = cupping(t);
      return [y * DEG, y1 * DEG, y2 * DEG];
    },
    curl: { left: left * DEG, right: right * DEG },
    compiled: baseRadius && tipRadius && !left && !right
      ? compiledSheet({ length: L, baseRadius, tipRadius, thickness, position, direction, facing, width: { x: rows.map((r) => r.at), y: rows.map((r) => r.full) }, bend, sway, twist, cup }) : undefined,
  });
  const faults = carrier.faults();
  return faults.length ? { status: 'infeasible', issues: faults } : { status: 'ok', carrier, issues: [] };
}
