// The closed surface swept by a section, an oval or a free closed curve, along a route. Tubes and bulk bodies are both this shape;
// they differ only in their outline: how station and size run from one pole to the other.
//
//   P(phi, w) = C(s) + f * Q,   Q = a cos(phi) A + b sin(phi) B
//
// s(w) runs along the route and f(w) is a scale that falls to 0 at both poles. A and B are the
// route's twist-free frame, turned by the roll. At a pole the ring shrinks to a point, so du is
// zero there, but dP/dphi / f = dQ/dphi is not: normal and curvature are built from that, and
// stay exact right up to and at the pole.
import type { Compiled } from '../compiled/index.ts';
import type { FineZone, Carrier, CarrierKind, Chart, Issue, Mesh, RestShape, SurfacePoint, Vec3 } from '../contract/types.ts';
import type { Path } from '../math/path.ts';
import type { Jet } from '../math/interpolate.ts';
import { between, falloff } from '../math/interpolate.ts';
import { principal } from '../math/curvature.ts';
import { plus, scaled, still, type Jet2 } from '../math/jet.ts';
import { add, angle, combine, cross, dist, dot, len, mad, mul, unit } from '../math/vec.ts';
import { PartBuilder } from '../mesh/builder.ts';
import { buildFacing } from '../mesh/facing.ts';
import { edgeNear, placeStations } from '../mesh/stations.ts';
import { blame, type Share } from './effects.ts';
import { POINTS, curveAt, type Controls } from './section.ts';
import { checkAddress, checkEdge, checkTriangles, noFacing, TRIANGLE_LIMIT, type Hold } from './input.ts';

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

type Ring = ReturnType<SweepCarrier['ringAt']>;
const RINGS = 512;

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
    this.compiled = shape.compiled;
    this.shape = { ...shape, stations: [...new Set([...shape.breaks, ...shape.stations])].sort((a, b) => a - b) };
    // Down the middle of the chart, u = 0.5, as the contract says.
    let along = 0;
    const v = between(this.shape.stations, Math.ceil(512 / this.shape.stations.length));
    for (let i = 1; i < v.length; i++) along += len(this.evaluateAt(0.5, (v[i - 1] + v[i]) / 2).dv) * (v[i] - v[i - 1]);
    this.charts = [{ id: SWEEP_CHART, periodic: [true, false], restSize: [this.girth(0.5), along] }];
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

  /** The shape at rest. Along is the share of the route, so it runs beyond 0 and 1 on the end caps. */
  get rest(): RestShape {
    const { route, outline, part } = this.shape, { length } = route;
    return { part, sheet: false, length, wide: this.charts[0].restSize[0], at: (chart, u, v) => {
      checkAddress(this, chart, u, v);
      const { s } = outline(v), along: Jet2 = [s[0] / length, 0, s[1] / length, 0, 0, s[2] / length];
      return { along, across: [u === 1 ? 0 : u, 1, 0, 0, 0, 0], edge: scaled(along[0] <= 0.5 ? along : plus(still(1), scaled(along, -1)), length) };
    } };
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

  private evaluateAt(u: number, v: number): SurfacePoint {
    if (this.compiled) return this.compiled.evaluate(0, u, v);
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
    return { point, normal, du: mul(Qu, TAU * f[0]), dv, curvature: principal(Qu, dv, ring, mixed, dot(bendAlong, normal)) };
  }

  /** The same for a free section. Its place around is u itself, and W is the section's point as seen from the middle line. */
  private freeAt({ s, f, ratio, at, T, K, A, B, A1, B1, A2, B2 }: Ring, free: NonNullable<Ring['free']>, u: number): SurfacePoint {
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
    return { point, normal, du: mul(Wu, f[0]), dv, curvature: principal(Wu, dv, ring, dot(Wuv, normal), dot(bendAlong, normal)) };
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

  tessellate(edge: number, fine: readonly FineZone[] = []): Mesh {
    checkEdge(this.part, edge);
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
    const middle = (v: number): Vec3 => this.shape.route.at(this.shape.outline(v).s[0]).point, along = this.charts[0].restSize[1];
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
    const ring = (v: number, n: number): number[] => {
      const ids: number[] = [];
      for (let j = 0; j <= n; j++) ids.push(out.vertex(0, j / n, v, this.evaluateAt(j / n, v), j === n ? ids[0] : -1));
      return ids;
    };

    const first = pole(rows[0], sides[1]);
    let low = ring(rows[1], sides[1]);
    for (let j = 0; j < sides[1]; j++) out.triangle(first[j], low[j + 1], low[j]);
    for (let i = 2; i < last; i++) {
      const high = ring(rows[i], sides[i]), n = sides[i - 1], m = sides[i];
      // Zip the two rings together, always taking the step that lags behind.
      for (let j = 0, k = 0; j < n || k < m;) {
        if (k === m || (j < n && (j + 1) * m <= (k + 1) * n)) { out.triangle(low[j], low[j + 1], high[k]); j++; }
        else { out.triangle(low[j], high[k + 1], high[k]); k++; }
      }
      low = high;
    }
    const n = sides[last - 1], tip = pole(rows[last], n);
    for (let j = 0; j < n; j++) out.triangle(low[j], low[j + 1], tip[j]);
    return out.finish();
  }
}
