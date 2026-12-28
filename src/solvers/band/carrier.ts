// A band along a line in a plane: flat on both faces, its edges half round, its ends cut straight.
//
// With C the line, T its way on, N = T x Y the way out of the front and Y the way across, a place of it is C + x Y + n N. v runs
// from one end to the other. Every straight stretch and every one on a support has a share of v of its own, whatever its length,
// so that a place keeps its address on the band when the supports move.
//
// u runs across from +Y to -Y on 'front' and 'back', from the front to the back on 'left', at +Y, and on 'right'. On the ends
// 'start' and 'end' it runs across too, and v from front to back.
import { flatRest } from '../../fields/flat.ts';
import type { Carrier, Chart, Mesh, RestShape, SurfacePoint, Vec3 } from '../../contract/types.ts';
import { checkAddress, checkEdge, checkTriangles, noFacing, TRIANGLE_LIMIT } from '../../carriers/input.ts';
import { angle, combine, dist, mul } from '../../math/vec.ts';
import { PartBuilder } from '../../mesh/builder.ts';
import { buildFacing } from '../../mesh/facing.ts';
import { placeStations } from '../../mesh/stations.ts';
import { outOf, type Plane } from './loop.ts';
import type { Piece } from './route.ts';

/** A stretch on a support gets rows for this much more turn than it has, radians, as it may grow in a clip, which keeps its triangles. Rows lie at least this far apart for that, mm. */
const SPARE = Math.PI / 3, LEAST_ROW = 0.05;
/** Rows of a stretch that may hang. */
const LOOSE = 64;

const CHARTS = ['front', 'back', 'left', 'right', 'start', 'end'] as const;

export interface Line { point: Vec3; way: Vec3; out: Vec3; /** mm by v. */ pace: number; /** Towards the front, 1/mm. */ bend: number }

export class BandCarrier implements Carrier {
  readonly part: string;
  readonly kind = 'sheet' as const;
  readonly even = true as const;
  readonly charts: readonly Chart[];
  readonly length: number;
  readonly pieces: readonly Piece[];
  protected readonly plane: Plane;
  /** Half the thickness, and half the width of what is flat. */
  protected readonly half: number;
  protected readonly flat: number;
  /** Most that a straight mesh edge may leave the line, mm. */
  protected readonly sag: number;

  /** Its two ends are one place. */
  private readonly closed: boolean;
  constructor(part: string, plane: Plane, pieces: readonly Piece[], width: number, thickness: number, sag: number, closed = false) {
    this.closed = closed;
    this.part = part; this.plane = plane; this.pieces = pieces; this.half = thickness / 2; this.flat = width / 2 - thickness / 2; this.sag = sag;
    this.length = pieces.reduce((s, p) => s + p.length, 0);
    const face = [2 * this.flat, this.length] as const, edge = [Math.PI * this.half, this.length] as const, end = [width, thickness] as const;
    this.charts = CHARTS.slice(0, closed ? 4 : 6).map((id, i) => ({ id, periodic: [false, closed], restSize: i < 2 ? face : i < 4 ? edge : end }));
  }

  held(chart: string, u: number, v: number): number { checkAddress(this, chart, u, v); return 0; }
  evaluate(chart: string, u: number, v: number): SurfacePoint { return this.on(checkAddress(this, chart, u, v), u, v); }

  /** The line at v, with its way on, the way out of the front, mm by v, and bend towards the front. */
  protected line(v: number): Line {
    const n = this.pieces.length, i = Math.min(n - 1, Math.floor(v * n)), piece = this.pieces[i], { p, way: [x, y], bend } = piece.at(Math.min(1, Math.max(0, v * n - i))), { ahead, left, across } = this.plane;
    return { point: outOf(this.plane, p), way: combine(x, ahead, y, left, 0, across), out: combine(-y, ahead, x, left, 0, across), pace: piece.length * n, bend };
  }

  /** How many rows it takes for turning about its middle between two places. */
  protected winds(_a: Line, _b: Line, _turn: number): number { return 0; }

  protected on(c: number, u: number, v: number): SurfacePoint {
    const { across } = this.plane, { half: h, flat } = this;
    if (c > 3) {
      const { point, way, out } = this.line(c - 4), [x, y, dx, dy] = this.rim(u), n = (1 - 2 * v) * y;
      return { point: combine(1, point, x, across, n, out), normal: mul(way, c === 4 ? -1 : 1), du: combine(dx, across, (1 - 2 * v) * dy, out, 0, out), dv: mul(out, -2 * y), curvature: [0, 0] };
    }
    const { point, way, out, pace, bend } = this.line(v);
    // Further out on the inside of a bend everything is shorter.
    const along = (n: number, facing: number): { dv: Vec3; k: number } => ({ dv: mul(way, pace * (1 - bend * n)), k: (bend * facing) / (1 - bend * n) });
    if (c < 2) {
      const sign = c ? -1 : 1, { dv, k } = along(sign * h, sign);
      return { point: combine(1, point, flat * (1 - 2 * u), across, sign * h, out), normal: mul(out, sign), du: mul(across, -2 * flat), dv, curvature: k > 0 ? [k, 0] : [0, k] };
    }
    const sign = c === 2 ? 1 : -1, a = Math.PI * u, [s, t] = [Math.sin(a), Math.cos(a)], { dv, k } = along(h * t, t), round = -1 / h;
    return { point: combine(1, point, sign * (flat + h * s), across, h * t, out), normal: combine(sign * s, across, t, out, 0, out), du: combine(sign * h * Math.PI * t, across, -h * Math.PI * s, out, 0, out), dv, curvature: k > round ? [k, round] : [round, k] };
  }

  /** The band laid out straight, by its length and not by stretches. It isn't its `rest`: what grows on a band has always found its place by v, and would move. */
  get laid(): RestShape {
    const { half: h, flat, length, pieces } = this, n = pieces.length, starts = pieces.map((_, i) => pieces.slice(0, i).reduce((s, p) => s + p.length, 0)), wide = flat + h;
    const along = (v: number): number => { const i = Math.min(n - 1, Math.max(0, Math.floor(v * n))); return (starts[i] + (v * n - i) * pieces[i].length) / length; };
    return flatRest(this.part, length, wide, (chart, u, v) => {
      const c = CHARTS.indexOf(chart as (typeof CHARTS)[number]), across = c < 2 ? flat * (1 - 2 * u) : c < 4 ? (c === 2 ? 1 : -1) * (flat + h * Math.sin(Math.PI * u)) : this.rim(u)[0], at = c < 4 ? along(v) : c - 4;
      return { along: at, across, edge: c < 2 ? Math.max(0, Math.min(wide - Math.abs(across), at * length, (1 - at) * length)) : 0 };
    }, true);
  }

  /** The same band as it was before anything pulled at it: straight, `length` long, with every place under the address it has here. */
  straight(length: number): BandCarrier {
    let far = 0;
    const share = length / this.length, pieces = this.pieces.map((p): Piece => { const from = far; far += p.length * share; return { length: p.length * share, turn: 0, at: (s) => ({ p: [from + s * p.length * share, 0], way: [1, 0], bend: 0 }) }; });
    return new BandCarrier(this.part, this.plane, pieces, 2 * (this.flat + this.half), 2 * this.half, this.sag, this.closed);
  }

  /** How far around half an end each of its roundings goes, by u. */
  private get turned(): number { const round = (Math.PI / 2) * this.half; return round / (2 * round + 2 * this.flat); }
  /** The outline of an end at u, from +Y to -Y: how far across, half the height there, and how both change. */
  protected rim(u: number): [number, number, number, number] {
    const { half: h, flat, turned: e } = this, k = Math.PI / 2 / e;
    if (u < e) { const a = k * (e - u); return [flat + h * Math.sin(a), h * Math.cos(a), -h * k * Math.cos(a), h * k * Math.sin(a)]; }
    if (u > 1 - e) { const a = k * (u - 1 + e); return [-flat - h * Math.sin(a), h * Math.cos(a), -h * k * Math.cos(a), -h * k * Math.sin(a)]; }
    const wide = (2 * flat) / (1 - 2 * e);
    return [flat - wide * (u - e), h, -wide, 0];
  }

  tessellate(edge: number): Mesh {
    checkEdge(this.part, edge);
    const count = (e: number): number => (4 * (this.flat + 2 * this.half) * this.length) / (e * e);
    checkTriangles(this.part, edge, count(edge));
    return buildFacing(edge, (e, turn) => this.mesh(e, turn), (e) => count(e) <= TRIANGLE_LIMIT) ?? noFacing(this.part, edge);
  }

  private mesh(edge: number, maxTurn: number): Mesh {
    const n = this.pieces.length, marks = [0];
    // A stretch of no length has no rows.
    for (let i = 0, s = 0; i < n; i++) { s += this.pieces[i].length; if (i === n - 1 || this.pieces[i].length > 1e-6) marks.push((i + 1) / n); }
    const rows = placeStations(marks, 1, (a, b) => {
      const p = this.line(a), q = this.line(b), far = dist(p.point, q.point), turn = angle(p.way, q.way);
      const own = this.pieces[Math.min(n - 1, Math.floor(((a + b) / 2) * n))], needed = Math.max(turn / maxTurn, Math.sqrt((far * turn) / 8 / this.sag), this.winds(p, q, maxTurn));
      return Math.max(far / edge, needed, own.loose ? LOOSE * ((b - a) * n) : own.on ? Math.min(needed * (1 + SPARE / Math.max(1e-9, Math.abs(own.turn))), far / LEAST_ROW) : 0);
    });
    const columns = 2 * Math.max(1, Math.ceil(this.flat / edge - 1e-6)), layers = 2 * Math.max(1, Math.ceil(Math.max(Math.PI / 2 / maxTurn, ((Math.PI / 2) * this.half) / edge) - 1e-6));
    const out = new PartBuilder(this.part, this.kind, this.charts), put = (c: number, u: number, v: number, weld = -1): number => out.vertex(c, u, v, this.on(c, u, v), weld);
    interface Row { front: number[]; back: number[]; left: number[]; right: number[] }
    const sheets: Row[] = [];
    for (const v of rows) {
      // The last row of a closed band is its first once more.
      const same = this.closed && v === 1 ? sheets[0] : undefined;
      const front = Array.from({ length: columns + 1 }, (_, k) => put(0, k / columns, v, same?.front[k])), back = front.map((_, k) => put(1, k / columns, v, same?.back[k]));
      const [left, right] = [0, 1].map((s) => Array.from({ length: layers + 1 }, (_, k) => put(2 + s, k / layers, v, k === 0 ? front[s * columns] : k === layers ? back[s * columns] : same?.[s ? 'right' : 'left'][k])));
      sheets.push({ front, back, left, right });
    }
    const cells = (a: readonly number[], b: readonly number[], turned: boolean): void => { for (let k = 0; k + 1 < a.length; k++) { const [p, q, r, s] = turned ? [a[k + 1], a[k], b[k], b[k + 1]] : [a[k], a[k + 1], b[k + 1], b[k]]; out.triangle(p, q, r); out.triangle(p, r, s); } };
    for (let i = 0; i + 1 < rows.length; i++) { const a = sheets[i], b = sheets[i + 1]; cells(a.front, b.front, false); cells(a.back, b.back, true); cells(a.left, b.left, true); cells(a.right, b.right, false); }
    if (!this.closed) for (const [c, { front, back, left, right }] of [[4, sheets[0]], [5, sheets.at(-1)!]] as const) {
      const mid = layers / 2, e = this.turned, half = (s: readonly number[], u: (k: number) => number): { u: number; top: number; low: number }[] => Array.from({ length: mid }, (_, k) => ({ u: u(k), top: s[mid - k], low: s[mid + k] }));
      const line = [...half(left, (k) => (e * k) / mid), ...front.map((top, k) => ({ u: e + (1 - 2 * e) * (k / columns), top, low: back[k] })), ...half(right, (k) => 1 - (e * k) / mid).reverse()];
      const made = line.map(({ u, top, low }, k) => { const a = put(c, Math.min(1, Math.max(0, u)), 0, top); return k === 0 || k === line.length - 1 ? [a, a] : [a, put(c, u, 1, low)]; });
      const triangle = (p: number, q: number, r: number): void => { if (c === 4) out.triangle(p, q, r); else out.triangle(p, r, q); };
      for (let k = 0; k + 1 < made.length; k++) { const [[a, b], [d, f]] = [made[k], made[k + 1]]; if (a !== b) triangle(a, b, d); if (d !== f) triangle(b, f, d); }
    }
    return out.finish();
  }
}
