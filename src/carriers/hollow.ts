// A closed swept shape made hollow: a wall of set thickness, measured square to the outside, with one or both ends open.
//
// The outer face, the inner face and the rounded rims at the openings are one closed surface. The outer face S is the shape itself
// and keeps its chart and addresses. With N its normal and w the thickness there,
//
//   inner(u, v) = S - w N
//   rim(u, q)   = C + w/2 (cos(pi q) N + sin(pi q) E),   C = S - w/2 N at the opening
//
// where E lies in the tangent plane, square to the way C runs around. So the rim is a tube of round section about C, its normal is
// that of its circle, and it meets both faces without a crease; for that the thickness is level at an opening.
//
// The inside can also be a swept shape of its own on the same line. Then the inner face is that shape turned inside out, with places
// around counted from the same side as outside, and a rim is a rounded arch (a cubic by q) that sets off along the one face and
// comes in along the other, two thirds of the wall deep, which is a half circle where both stand square to it.
import type { Carrier, CarrierKind, Chart, FineZone, Issue, Mesh, RestShape, SurfacePoint, Vec3 } from '../contract/types.ts';
import { principal } from '../math/curvature.ts';
import type { Fn } from '../math/interpolate.ts';
import { scaled, still } from '../math/jet.ts';
import { angle, combine, cross, dist, dot, len, mad, mul, sub, unit } from '../math/vec.ts';
import { PartBuilder } from '../mesh/builder.ts';
import { buildFacing } from '../mesh/facing.ts';
import { edgeNear, placeStations } from '../mesh/stations.ts';
import { Compiled, counted, usesCompiled } from '../compiled/index.ts';
import { tableOf } from '../compiled/table.ts';
import { checkAddress, checkEdge, checkTriangles, noFacing, TRIANGLE_LIMIT, type Made } from './input.ts';
import { SWEEP_CHART, type SweepCarrier } from './sweep.ts';
import type { Stroked } from './strokes.ts';

export const INNER = 'inner', RIM = 'rim', RIM_START = 'rim-start';
/** What an end is like: closed, open with a rim, or open and running on into another part, which leaves its edges bare. */
export type EndKind = 'closed' | 'open' | 'joined';
export interface Hollow {
  /** Thickness by the share of the way from one end to the other. Level at an open end. */
  wall: Fn;
  start: EndKind;
  end: EndKind;
  /** Where the inside of a closed start begins, by v of the outside: what lies before it is solid. */
  from?: number;
  /** A shape of its own for the inside, on the same line. The wall is then what lies between, and `wall` isn't used. */
  inside?: SweepCarrier;
  /** Least wall that has to be left, mm. */
  least?: number;
}

/** Least share of its size that a patch of the inner face may keep of the outer one, along the way it bends most. */
const LEAST_KEPT = 0.1;
/** Steps by u and v for slopes that are taken by differences, and for bends. */
const SMALL = 1e-4, STEP = 5e-4;
const TAU = 2 * Math.PI, PROBES = 8, ROUND = 256;

type At = (u: number, v: number) => SurfacePoint;
/** A stretch of the way over the surface, from one end of a chart to the other. */
interface Piece { chart: number; from: number; to: number; marks: readonly number[]; at: At }
/** Pieces one after the other. `ends`: whether the first and the last ring shrink to a point; `closed`: whether the way comes back to where it began. */
interface Way { pieces: readonly Piece[]; ends: readonly [boolean, boolean]; closed: boolean }

/** Middle of the wall at an opening, how it runs around, and the two directions of the circle that closes the wall there. `out1`: how `out` turns by u. */
interface Hoop { middle: Vec3; way: Vec3; out: Vec3; out1: Vec3; ahead: Vec3; half: number; s: SurfacePoint }

export class HollowCarrier implements Carrier {
  readonly part: string;
  readonly kind: CarrierKind;
  readonly charts: readonly Chart[];
  readonly rest: RestShape;
  /** The shape itself, without its hollow. */
  readonly outside: SweepCarrier;
  /** What the inner face is measured from: the outside, or the same with a start that closes later. */
  readonly core: SweepCarrier;
  readonly hollow: Hollow;
  /** The same surface in the compiled library, which is faster. */
  readonly compiled?: Compiled;
  /** With an inside of its own: the thinnest place found in a coarse look, by the places on both faces. */
  private readonly thin?: { mm: number; at: Vec3; v: number };
  /** The names of its charts, in their order. */
  private readonly ids: readonly string[];

  /** What strokes made of it, inside and out, and the shape as it was without them. */
  get stroked(): Stroked<HollowCarrier> | undefined {
    const { stroked } = this.outside, { inside } = this.hollow;
    return stroked && {
      strokes: stroked.strokes, from: () => new HollowCarrier(stroked.from(), { ...this.hollow, ...(inside ? { inside: inside.stroked?.from() ?? inside } : {}) }),
      edgeAt: (chart, u, v) => stroked.edgeAt(SWEEP_CHART, u, chart === RIM ? 1 : chart === RIM_START ? 0 : v),
    };
  }

  constructor(outside: SweepCarrier, hollow: Hollow) {
    this.outside = outside;
    this.core = hollow.inside ?? (hollow.from === undefined ? outside : outside.startingAt(hollow.from));
    this.hollow = hollow;
    if (hollow.inside) this.thin = this.closest();
    this.part = outside.part;
    this.kind = outside.kind;
    const periodic = [true, false] as const, ring = (at: At, v: number): number => { let sum = 0; for (let i = 0; i < 64; i++) sum += dist(at(i / 64, v).point, at((i + 1) / 64, v).point); return sum; };
    const long = (at: At): number => { let sum = 0; for (let i = 0; i < 256; i++) sum += dist(at(0.5, i / 256).point, at(0.5, (i + 1) / 256).point); return sum; };
    const rims = ([[RIM, hollow.end, 1], [RIM_START, hollow.start, 0]] as const).filter(([, kind]) => kind === 'open');
    const own = outside.rest, [from, to] = [0, 1].map((v) => own.at(SWEEP_CHART, 0, v).along[0]), first = hollow.start === 'closed' ? 0 : from, last = hollow.end === 'closed' ? 1 : to, k = 1 / (last - first), length = own.length / k;
    const inside = this.core.rest, mapped = (u: number, v: number, of = own) => {
      const p = of.at(SWEEP_CHART, u, v), a = p.along, along = [(a[0] - first) * k, a[1] * k, a[2] * k, a[3] * k, a[4] * k, a[5] * k] as const;
      return { along, across: p.across, edge: scaled(along[0] <= 0.5 ? along : ([1 - along[0], -along[1], -along[2], -along[3], -along[4], -along[5]] as const), length) };
    };
    this.rest = { ...own, part: this.part, length, open: { start: hollow.start !== 'closed', end: hollow.end !== 'closed' }, at: (chart, u, v) => {
      checkAddress(this, chart, u, v);
      if (chart === SWEEP_CHART || chart === INNER) return mapped(u, v, chart === INNER ? inside : own);
      const { across } = mapped(u, 0.5);
      return { along: still(chart === RIM ? 1 : 0), across, edge: still(0) };
    } };
    this.ids = [SWEEP_CHART, INNER, ...rims.map(([id]) => id)];
    this.compiled = hollow.inside ? undefined : this.twin(rims.map(([, , v]) => v), first, k);
    const on = (id: string): At => (u, v) => this.at(id, u, v);
    this.charts = [
      outside.charts[0], { id: INNER, periodic, restSize: [ring(on(INNER), 0.5), long(on(INNER))] },
      ...rims.map(([id, , v]) => ({ id, periodic, restSize: [ring((u) => this.at(id, u, 0.5), 0), (Math.PI / 2) * this.wallAt(v)[0]] as const })),
    ];
  }

  /** The twin in the compiled library: the shapes that both faces are measured from, and the thickness as a table. */
  private twin(rims: readonly number[], first: number, k: number): Compiled | undefined {
    if (!usesCompiled()) return undefined;
    const on = [this.outside.listed, this.core.listed], wall = tableOf((v) => this.wallAt(v), this.core.lines.stations, [0, 1]);
    return on[0] && on[1] && wall && new Compiled([4, ...wall, ...counted(rims), first, k, this.rest.length], [on[0], on[1]]);
  }
  get listed(): Compiled | undefined { return this.compiled; }

  /** Thickness at a place along, with its slope by v. */
  private wallAt(v: number): [number, number] {
    if (this.thin) return [Math.max(this.thin.mm, 1e-3), 0];
    const own = this.core.rest.at(SWEEP_CHART, 0, v).along, { start, end } = this.hollow, at = (x: number): number => this.outside.rest.at(SWEEP_CHART, 0, x).along[0];
    const first = start === 'closed' ? 0 : at(0), last = end === 'closed' ? 1 : at(1), t = (own[0] - first) / (last - first);
    const [w, w1] = this.hollow.wall(Math.min(1, Math.max(0, t)));
    return [w, t <= 0 || t >= 1 ? 0 : (w1 * own[2]) / (last - first)];
  }

  private readonly outer: At = (u, v) => this.outside.evaluate(SWEEP_CHART, u, v);
  private readonly base: At = (u, v) => this.core.evaluate(SWEEP_CHART, u, v);

  /** The outside is costly where effects moved it, so slopes and bends of the inner face are only worked out when something asks. */
  private readonly inner: At = (u, v) => {
    const s = this.base(u, v), [w, w1] = this.wallAt(v), point = mad(s.point, s.normal, -w);
    let slopes: [Vec3, Vec3] | undefined, bends: readonly [number, number] | undefined;
    const slopesOf = (x: number, y: number, o: SurfacePoint, t: number, t1: number): [Vec3, Vec3] => { const [a, b] = this.core.turnsAt(x, y); return [mad(o.du, a, -t), mad(mad(o.dv, b, -t), o.normal, -t1)]; }, both = (): [Vec3, Vec3] => (slopes ??= slopesOf(u, v, s, w, w1));
    const across = w1 === 0 ? undefined : cross(both()[1], both()[0]), normal = across && len(across) > 0 ? unit(across) : mul(s.normal, -1);
    const bent = (): readonly [number, number] => {
      if (w1 === 0) { const [p, q] = s.curvature.map((k) => -k / (1 + w * k)); return p > q ? [p, q] : [q, p]; }
      // A wall that gets thicker tilts the inner face, and then its bend is taken from how its slopes change.
      const near = (x: number, y: number): [Vec3, Vec3] => { const q = x - Math.floor(x); return slopesOf(q, y, this.base(q, y), ...this.wallAt(y)); };
      const at = Math.min(1 - STEP, Math.max(STEP, v)), [r, l, f, b] = [near(u + STEP, at), near(u - STEP, at), near(u, at + STEP), near(u, at - STEP)], by = (p: Vec3, q: Vec3): number => dot(sub(p, q), normal) / (2 * STEP);
      return principal(both()[0], both()[1], by(r[0], l[0]), by(f[0], b[0]), by(f[1], b[1]));
    };
    return { point, normal, get du() { return both()[0]; }, get dv() { return both()[1]; }, get curvature() { return (bends ??= bent()); } };
  };

  /** The inside as a shape of its own, turned inside out, its places around counted as outside. */
  private readonly lining: At = (u, v) => {
    const [own, own1] = this.core.rollAt(v), [out, out1] = this.outside.rollAt(this.acrossFrom(v)), lag1 = own1 - out1, x = u - (own - out), s = this.core.evaluate(SWEEP_CHART, x - Math.floor(x), v), [p, q] = s.curvature.map((k) => -k);
    return { point: s.point, normal: mul(s.normal, -1), du: s.du, dv: lag1 ? mad(s.dv, s.du, -lag1) : s.dv, curvature: p > q ? [p, q] : [q, p] };
  };
  /** The place by v outside that lies as far along as one inside. */
  acrossFrom(v: number): number {
    if (!this.hollow.inside) return v;
    const known = this.facing.get(v);
    if (known !== undefined) return known;
    const along = (c: SweepCarrier, x: number): number => c.rest.at(SWEEP_CHART, 0, x).along[0], to = along(this.core, v);
    let lo = 0, hi = 1;
    for (let i = 0; i < 48; i++) { const m = (lo + hi) / 2; if (along(this.outside, m) < to) lo = m; else hi = m; }
    const found = v === 0 || v === 1 ? v : (lo + hi) / 2;
    if (this.facing.size > 20_000) this.facing.clear();
    this.facing.set(v, found);
    return found;
  }
  private readonly facing = new Map<number, number>();
  /** The same the other way round. */
  behind(v: number): number {
    if (!this.hollow.inside || v === 0 || v === 1) return v;
    let lo = 0, hi = 1;
    for (let i = 0; i < 48; i++) { const m = (lo + hi) / 2; if (this.acrossFrom(m) < v) lo = m; else hi = m; }
    return (lo + hi) / 2;
  }

  /** The middle of the inside from end to end, out of each open end by as much as the wall is thick, and short of the bottom of a closed one. */
  middle(): Vec3[] {
    const N = 48, on = this.hollow.inside ? this.lining : this.inner, ring = (v: number): Vec3 => { let sum: Vec3 = [0, 0, 0]; for (let i = 0; i < 32; i++) sum = mad(sum, on(i / 32, v).point, 1 / 32); return sum; };
    const { start, end } = this.hollow, low = start === 'closed' ? 0.02 : 0, high = end === 'closed' ? 0.98 : 1, line = Array.from({ length: N + 1 }, (_, i) => ring(low + ((high - low) * i) / N));
    const past = (at: Vec3, from: Vec3, v: number): Vec3 => mad(at, unit(sub(at, from)), dist(this.outer(0, v).point, on(0, v).point));
    return [...(start === 'open' ? [past(line[0], line[1], 0)] : []), ...line, ...(end === 'open' ? [past(line[N], line[N - 1], 1)] : [])];
  }

  /** A coarse look for the thinnest place between both faces. Below 0 where the inside comes out. */
  private closest(): { mm: number; at: Vec3; v: number } {
    const N = 48, M = 160, W = 12, outer = Array.from({ length: M + 1 }, (_, i) => Array.from({ length: N }, (_, j) => this.outer(j / N, i / M))), best = { mm: Infinity, at: outer[0][0].point, v: 0 };
    for (let i = 0; i <= 64; i++) {
      const v = i / 64, row = Math.round(this.acrossFrom(v) * M), rows = outer.slice(Math.max(0, row - W), row + W + 1);
      for (let j = 0; j < N; j++) {
        const { point } = this.lining(j / N, v);
        let near = Infinity, at: SurfacePoint | undefined;
        for (const r of rows) for (const s of r) { const d = dist(s.point, point); if (d < near) { near = d; at = s; } }
        const under = dot(sub(at!.point, point), at!.normal), mm = under < 0 ? -near : near;
        if (mm < best.mm) Object.assign(best, { mm, at: at!.point, v: this.core.rest.at(SWEEP_CHART, 0, v).along[0] });
      }
    }
    return best;
  }

  /** Both edges of an opening at a place around, and the way each face runs out there. */
  private arch(u: number, end: number): { out: SurfacePoint; from: Vec3; to: Vec3; one: Vec3; two: Vec3 } {
    const x = u - Math.floor(u), key = x + 2 * end, known = this.arches.get(key);
    if (known) return known;
    const out = this.outer(x, end), into = this.lining(x, end), deep = (2 / 3) * dist(out.point, into.point), sign = end === 1 ? 1 : -1;
    const made = { out, from: out.point, to: into.point, one: mad(out.point, unit(out.dv), sign * deep), two: mad(into.point, unit(into.dv), sign * deep) };
    if (this.arches.size > 20_000) this.arches.clear();
    this.arches.set(key, made);
    return made;
  }
  private readonly arches = new Map<number, ReturnType<HollowCarrier['arch']>>();

  private archRim(u: number, q: number, end: number): SurfacePoint {
    const place = (x: number, y: number): Vec3 => { const { from, one, two, to } = this.arch(x, end), z = 1 - y; return add3(mul(from, z * z * z), one, 3 * z * z * y, combine(3 * z * y * y, two, y * y * y, to, 0, to), 1); };
    const ahead = (x: number, y: number): Vec3 => { const { from, one, two, to } = this.arch(x, end), z = 1 - y; return add3(mul(sub(one, from), 3 * z * z), sub(two, one), 6 * z * y, sub(to, two), 3 * y * y); };
    const around = (y: number): Vec3 => mul(combine(8, sub(place(u + SMALL, y), place(u - SMALL, y)), -1, sub(place(u + 2 * SMALL, y), place(u - 2 * SMALL, y)), 0, [0, 0, 0]), 1 / (12 * SMALL));
    const { out, from, to } = this.arch(u, end), du = around(q), dv = ahead(u, q), sign = dot(cross(around(0), ahead(u, 0)), out.normal) < 0 ? -1 : 1, normal = q === 0 ? out.normal : mul(unit(cross(du, dv)), sign);
    return {
      point: q === 0 ? from : q === 1 ? to : place(u, q), normal, du, dv,
      get curvature() {
        const y = Math.min(1 - STEP, Math.max(STEP, q)), by = (a: Vec3, b: Vec3): number => dot(sub(a, b), normal) / (2 * STEP);
        const two = dot(add3(place(u + STEP, q), place(u - STEP, q), 1, place(u, q), -2), normal) / STEP ** 2;
        return principal(du, dv, two, by(ahead(u + STEP, q), ahead(u - STEP, q)), by(ahead(u, y + STEP), ahead(u, y - STEP)));
      },
    };
  }

  private hoop(u: number, end: number): Hoop {
    const key = u + 2 * end, known = this.hoops.get(key);
    if (known) return known;
    const s = this.base(u, end), half = this.wallAt(end)[0] / 2, out1 = this.core.turnsAt(u, end)[0], way = mad(s.du, out1, -half), across = unit(cross(way, s.normal));
    const made = { middle: mad(s.point, s.normal, -half), way, out: s.normal, out1, ahead: dot(across, s.dv) > 0 === (end === 1) ? across : mul(across, -1), half, s };
    if (this.hoops.size > 20_000) this.hoops.clear();
    this.hoops.set(key, made);
    return made;
  }
  /** Every ring of a rim is made from the same places around the opening. */
  private readonly hoops = new Map<number, Hoop>();

  private rim(u: number, q: number, end: number): SurfacePoint {
    const { middle, way, out, out1, ahead, half, s } = this.hoop(u, end), c = Math.cos(Math.PI * q), n = Math.sin(Math.PI * q), normal = q === 0 ? out : q === 1 ? mul(out, -1) : unit(combine(c, out, n, ahead, 0, out));
    const point = q === 0 ? s.point : q === 1 ? mad(s.point, out, -2 * half) : mad(middle, normal, half), at = (x: number): Hoop => this.hoop(x - Math.floor(x), end);
    return {
      point, normal, dv: mul(combine(-n, out, c, ahead, 0, out), Math.PI * half),
      get du() {
        const by = (k: number): Vec3 => sub(at(u + k * SMALL).ahead, at(u - k * SMALL).ahead);
        return add3(way, out1, half * c, combine(8, by(1), -1, by(2), 0, way), (half * n) / (12 * SMALL));
      },
      // Around, the rim bends as a tube does about a line that bends itself.
      get curvature() { const line = dot(mul(sub(at(u + STEP).way, at(u - STEP).way), 1 / (2 * STEP)), normal) / dot(way, way), around = line / (1 - half * line); return around > -1 / half ? [around, -1 / half] as const : [-1 / half, around] as const; },
    };
  }

  evaluate(chart: string, u: number, v: number): SurfacePoint {
    checkAddress(this, chart, u, v);
    return this.at(chart, u, v);
  }
  private at(chart: string, u: number, v: number): SurfacePoint {
    const x = u === 1 ? 0 : u;
    if (this.compiled) return this.compiled.evaluate(this.ids.indexOf(chart), x, v);
    const lined = !!this.hollow.inside, end = chart === RIM ? 1 : 0;
    return chart === SWEEP_CHART ? this.outer(x, v) : chart === INNER ? (lined ? this.lining : this.inner)(x, v) : lined ? this.archRim(x, v, end) : this.rim(x, v, end);
  }

  held(chart: string, u: number, v: number): number {
    checkAddress(this, chart, u, v);
    return (chart === INNER ? this.core : this.outside).held(SWEEP_CHART, u, chart === RIM ? 1 : chart === RIM_START ? 0 : v);
  }

  /** Where the wall is thicker than the bend of the outside allows, with the thickest that fits. */
  faults(): Issue[] {
    if (this.thin) {
      const { mm, at, v } = this.thin, least = this.hollow.least ?? 0.02;
      if (mm >= least) return [];
      return [{
        code: 'wall-too-thin', parts: [this.part], at, observed: Math.max(0, mm), limit: least, unit: 'mm',
        message: `The inside of '${this.part}' ${mm <= 0 ? `comes out through the outside, by ${Number((-mm).toPrecision(3))} mm,` : `leaves only ${Number(mm.toPrecision(3))} mm of wall`} at ${Math.min(1, Math.max(0, v)).toFixed(2)} of its length, and at least ${least} mm has to be left.`,
        hint: 'Make the inside narrower there, move it with inside.shift, or make the outside wider.',
      }];
    }
    const { stations } = this.core.lines;
    let least = Infinity, at: SurfacePoint | undefined, wide = 0, fits = 0, share = 0;
    const look = (u: number, v: number): number => {
      const s = this.base(u - Math.floor(u), v), [w] = this.wallAt(v), kept = 1 + w * Math.min(...s.curvature);
      if (kept < least) { least = kept; at = s; wide = w; fits = (LEAST_KEPT - 1) / Math.min(...s.curvature); share = this.rest.at(INNER, 0, v).along[0]; }
      return kept;
    };
    for (const v of stations) for (let i = 0; i < ROUND; i++) look(i / ROUND, v);
    if (least >= LEAST_KEPT) return [];
    return [{
      code: 'wall-too-thick', parts: [this.part], at: at!.point, observed: wide, limit: fits, unit: 'mm',
      message: `The wall of '${this.part}' is ${Number(wide.toPrecision(4))} mm thick at ${Math.min(1, Math.max(0, share)).toFixed(2)} of its length, and the outside bends so tightly there that at most ${Number(fits.toPrecision(4))} mm fits.`,
      hint: 'Make the wall thinner there, or the shape wider or rounder.',
    }];
  }

  private ways(): Way[] {
    const { start, end } = this.hollow, { stations } = this.outside.lines, even = Array.from({ length: 17 }, (_, i) => i / 16), on = (id: string): Pick<Piece, 'chart' | 'at'> => ({ chart: this.ids.indexOf(id), at: (u, v) => this.at(id, u, v) });
    const outer: Piece = { ...on(SWEEP_CHART), from: 0, to: 1, marks: stations }, inner: Piece = { ...on(INNER), from: 1, to: 0, marks: this.core.lines.stations };
    const far: Piece = { ...on(RIM), from: 0, to: 1, marks: even }, near: Piece = { ...on(RIM_START), from: 1, to: 0, marks: even };
    const low = start === 'closed', high = end === 'closed';
    if (end === 'open') return [{ pieces: [outer, far, inner, ...(start === 'open' ? [near] : [])], ends: [low, low], closed: start === 'open' }];
    if (start === 'open') return [{ pieces: [inner, near, outer], ends: [high, high], closed: false }];
    return [{ pieces: [outer], ends: [low, high], closed: false }, { pieces: [inner], ends: [high, low], closed: false }];
  }

  tessellate(edge: number, fine: readonly FineZone[] = []): Mesh {
    checkEdge(this.part, edge);
    const area = this.charts.reduce((sum, { restSize: [a, b] }) => sum + a * b, 0), count = (e: number): number => (2 * area) / (e * e);
    checkTriangles(this.part, edge, count(edge));
    return buildFacing(edge, (e, turn, careful) => this.mesh(e, careful ? 0.75 * turn : turn, e / edge, edgeNear(edge, fine), fine), (e) => count(e) <= TRIANGLE_LIMIT) ?? noFacing(this.part, edge);
  }

  private mesh(edge: number, maxTurn: number, share: number, near: ((p: Vec3) => number) | undefined, fine: readonly FineZone[]): Mesh {
    const wanted = near ? (p: Vec3): number => share * near(p) : (): number => edge, out = new PartBuilder(this.part, this.kind, this.charts), crowded = this.outside.lines.crowding ?? 1;
    // A flat triangle stands off a bend by an eighth of its edge times the turn along it. That stays well within the wall, or one face would cut through the other.
    const flat = SAG * 8 * Math.min(...Array.from({ length: 65 }, (_, i) => this.wallAt(i / 64)[0]));
    const girth = (at: At, v: number): number => { let sum = 0; for (let i = 0; i < 48; i++) sum += dist(at(i / 48, v).point, at((i + 1) / 48, v).point); return sum; };
    for (const way of this.ways()) {
      const rows = way.pieces.map(({ at, from, to, marks }) => {
        const seen = near ? [...marks, ...this.close(at, fine)] : marks;
        const cuts = placeStations([0, 1], 1, (a, b) => {
          let most = 0;
          for (let i = 0; i < PROBES; i++) { const p = at(i / PROBES, a), q = at(i / PROBES, b), d = dist(p.point, q.point), turn = angle(p.normal, q.normal); most = Math.max(most, d / Math.min(wanted(p.point), wanted(q.point)), turn / maxTurn, Math.sqrt((d * turn) / flat)); }
          return most;
        }, seen);
        return from < to ? cuts : cuts.reverse();
      });
      const sides = way.pieces.map(({ at }, k) => rows[k].map((v) => {
        const least = near ? Math.min(...Array.from({ length: PROBES }, (_, i) => wanted(at(i / PROBES, v).point))) : edge;
        return 4 * Math.max(Math.ceil((crowded * TAU) / maxTurn / 4 - 1e-6), Math.ceil((crowded * girth(at, v)) / least / 4 - 1e-6), Math.ceil((crowded * Math.sqrt((girth(at, v) * TAU) / flat)) / 4 - 1e-6));
      }));
      const last = rows.length - 1;
      // Where one piece ends and the next begins there is one ring, with the addresses of both.
      for (let k = 0; k <= last; k++) if (k < last || way.closed) { const j = (k + 1) % rows.length, most = Math.max(sides[k].at(-1)!, sides[j][0]); sides[k][sides[k].length - 1] = most; sides[j][0] = most; }
      const ring = (k: number, r: number, like?: readonly number[]): number[] => {
        const { chart, at } = way.pieces[k], n = sides[k][r], v = rows[k][r], ids: number[] = [];
        for (let j = 0; j <= n; j++) ids.push(out.vertex(chart, j / n, v, at(j === n ? 0 : j / n, v), like ? like[j] : j === n ? ids[0] : -1));
        return ids;
      };
      const pole = (k: number, v: number, n: number): number[] => { const ids: number[] = []; for (let j = 0; j < n; j++) { const u = (j + 0.5) / n; ids.push(out.vertex(way.pieces[k].chart, u, v, way.pieces[k].at(u, v), ids.length ? ids[0] : -1)); } return ids; };
      let begun: number[] | undefined, low: number[] | undefined;
      way.pieces.forEach((_, k) => {
        const n = rows[k].length;
        rows[k].forEach((v, r) => {
          if (k === 0 && r === 0 && way.ends[0]) { const m = sides[0][1], tip = pole(0, v, m), up = ring(0, 1); for (let j = 0; j < m; j++) out.triangle(tip[j], up[j + 1], up[j]); low = up; return; }
          if (k === 0 && r === 1 && way.ends[0]) return;
          if (k === last && r === n - 1 && way.ends[1]) { const m = low!.length - 1, tip = pole(k, v, m); for (let j = 0; j < m; j++) out.triangle(low![j], low![j + 1], tip[j]); return; }
          if (r === 0) { low = ring(k, 0, low); begun ??= low; return; }
          const high = ring(k, r, way.closed && k === last && r === n - 1 ? begun : undefined);
          zip(out, low!, high);
          low = high;
        });
      });
    }
    return out.finish();
  }

  /** Rows to look at so that a fine place much shorter than the part is not stepped over. */
  private close(at: At, fine: readonly FineZone[]): number[] {
    return fine.flatMap(({ at: place, reach, edge }) => {
      let best = 0, least = Infinity;
      for (let i = 0; i <= 200; i++) for (let j = 0; j < 16; j++) { const d = dist(at(j / 16, i / 200).point, place); if (d < least) [best, least] = [i / 200, d]; }
      const wide = (2 * reach + 6 * edge) / Math.max(1e-9, this.rest.length) + 0.005;
      return Array.from({ length: 49 }, (_, i) => best + wide * (i / 24 - 1)).filter((v) => v > 0 && v < 1);
    });
  }
}

/** Most that the flat triangles of either face may stand off it, as a share of the wall. */
const SAG = 0.25;

const add3 = (p: Vec3, a: Vec3, x: number, b: Vec3, y: number): Vec3 => mad(mad(p, a, x), b, y);

/** Two neighbouring rings, always taking the step that lags behind. */
function zip(out: PartBuilder, low: readonly number[], high: readonly number[]): void {
  const n = low.length - 1, m = high.length - 1;
  for (let j = 0, k = 0; j < n || k < m;) {
    if (k === m || (j < n && (j + 1) * m <= (k + 1) * n)) { out.triangle(low[j], low[j + 1], high[k]); j++; }
    else { out.triangle(low[j], high[k + 1], high[k]); k++; }
  }
}

export function makeHollow(outside: SweepCarrier, hollow: Hollow): Made {
  const carrier = new HollowCarrier(outside, hollow), faults = carrier.faults();
  return faults.length ? { status: 'infeasible', issues: faults } : { status: 'ok', carrier, issues: [] };
}
