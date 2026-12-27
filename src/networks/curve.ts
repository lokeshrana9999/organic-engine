// Smooth curves through points, in the plane of a flat pattern or in space, and which place of a set of them lies nearest to a point.
// After vendor/study/botanical/core/curves.js, which knows the plane only.

/** A point or a direction with two or three numbers. */
export type Point = readonly number[];

export const minus = (a: Point, b: Point): number[] => a.map((x, i) => x - b[i]);
export const inner = (a: Point, b: Point): number => a.reduce((s, x, i) => s + x * b[i], 0);
export const size = (a: Point): number => Math.sqrt(inner(a, a));
export const mixed = (a: Point, b: Point, t: number): number[] => a.map((x, i) => x + (b[i] - x) * t);

/** One curve: places, the way it runs there with length 1, and how far along that is, mm. */
export interface Curve { at: readonly Point[]; way: readonly Point[]; s: readonly number[]; length: number; /** Which way the surface faces at each place, for a curve on a closed shape. */ out?: readonly Point[] }

/** Points that lie on top of each other say nothing about the way a curve runs. */
const kept = (points: readonly Point[]): boolean[] => { let last: Point | undefined; return points.map((p) => { const keep = !last || size(minus(p, last)) > 1e-9; if (keep) last = p; return keep; }); };
const apart = (points: readonly Point[]): Point[] => { const keep = kept(points); return points.filter((_, i) => keep[i]); };

/** Directions of the parabolas through each point and its neighbours. `closed`: the last point is the first one again. */
function ways(at: readonly Point[], closed: boolean): number[][] {
  const n = at.length, chord = at.slice(1).map((p, i) => size(minus(p, at[i]))), dir = at.slice(1).map((p, i) => minus(p, at[i]).map((x) => x / chord[i]));
  const between = (a: number, b: number): number[] => mixed(dir[a], dir[b], chord[a] / (chord[a] + chord[b]));
  return at.map((_, i) => {
    const end = i === 0 || i === n - 1;
    let way = n === 2 ? dir[0] : !end ? between(i - 1, i) : closed ? between(n - 2, 0) : i ? dir[n - 2].map((x, d) => 2 * x - between(n - 3, n - 2)[d]) : dir[0].map((x, d) => 2 * x - between(0, 1)[d]);
    // Where a path doubles back on itself there is no way between the two.
    if (size(way) < 1e-9) way = dir[Math.min(i, n - 2)];
    const long = size(way);
    return way.map((x) => x / long);
  });
}

const blend = (a: Point, b: Point, ta: Point, tb: Point, h: number, t: number): number[] => {
  const p = t * t * (3 - 2 * t), q = t * (1 - t) * (1 - t) * h, r = -t * t * (1 - t) * h;
  return a.map((x, i) => x + p * (b[i] - x) + q * ta[i] + r * tb[i]);
};

/** A smooth curve through points with pieces of at most `step` mm. */
export function curveThrough(points: readonly Point[], step: number, closed = false): Curve {
  const given = apart(points);
  if (given.length === 1) return { at: given, way: [given[0].map((_, i) => (i ? 0 : 1))], s: [0], length: 0 };
  const way = ways(given, closed), fine: Point[] = [given[0]];
  for (let i = 1; i < given.length; i++) {
    const h = size(minus(given[i], given[i - 1])), pieces = Math.max(1, Math.ceil(h / step));
    for (let k = 1; k <= pieces; k++) fine.push(k === pieces ? given[i] : blend(given[i - 1], given[i], way[i - 1], way[i], h, k / pieces));
  }
  return curveOf(fine, closed);
}

/** The curve whose places are given closely already. */
export function curveOf(places: readonly Point[], closed = false, faces?: readonly Point[]): Curve {
  const keep = kept(places), at = places.filter((_, i) => keep[i]), s = [0], out = faces && { out: faces.filter((_, i) => keep[i]) };
  if (at.length === 1) return { at, way: [at[0].map((_, i) => (i ? 0 : 1))], s, length: 0, ...out };
  for (let i = 1; i < at.length; i++) s.push(s[i - 1] + size(minus(at[i], at[i - 1])));
  return { at, way: ways(at, closed), s, length: s[s.length - 1], ...out };
}

/** Where a curve comes closest to a point: how far off, how far along, and how both change as the point moves. */
export interface Near { d: number; s: number; /** Slope of d and of s in space. */ off: number[]; on: number[]; piece: number; t: number }

/** The closest place of one piece of a curve. */
export function nearOn({ at, way, s }: Curve, piece: number, p: Point): Near {
  const a = at[piece];
  if (at.length === 1) { const off = minus(p, a), d = size(off); return { d, s: 0, off: d > 0 ? off.map((x) => x / d) : off, on: off.map(() => 0), piece, t: 0 }; }
  const b = at[piece + 1], ta = way[piece], tb = way[piece + 1], h = s[piece + 1] - s[piece], chord = minus(b, a), rise = chord.map((x, i) => ({ c: 3 * x - h * (2 * ta[i] + tb[i]), d: -2 * x + h * (ta[i] + tb[i]), b: h * ta[i], a: a[i] }));
  const place = (t: number): number[] => rise.map((r) => r.a + t * (r.b + t * (r.c + t * r.d))), first = (t: number): number[] => rise.map((r) => r.b + t * (2 * r.c + 3 * t * r.d)), second = (t: number): number[] => rise.map((r) => 2 * r.c + 6 * t * r.d);
  let t = Math.min(1, Math.max(0, inner(minus(p, a), chord) / (h * h)));
  for (let i = 0; i < 4; i++) {
    const off = minus(p, place(t)), v = first(t), steep = inner(v, v) - inner(off, second(t));
    if (!(steep > 0)) break;
    const next = Math.min(1, Math.max(0, t + inner(off, v) / steep));
    if (Math.abs(next - t) < 1e-13) { t = next; break; }
    t = next;
  }
  const off = minus(p, place(t)), d = size(off), v = first(t), steep = inner(v, v) - inner(off, second(t));
  // At the very end of a curve the closest place stays where it is; at the end of a piece the next one goes on.
  const ends = (t === 0 && piece === 0 && inner(off, v) < 0) || (t === 1 && piece === at.length - 2 && inner(off, v) > 0);
  return { d, s: s[piece] + t * h, off: d > 1e-300 ? off.map((x) => x / d) : off.map(() => 0), on: ends || !(steep > 0) ? v.map(() => 0) : v.map((x) => (h * x) / steep), piece, t };
}

/** Finds the pieces of many curves that may lie within reach of a point. */
export class Finder {
  private readonly cells = new Map<string, number[]>();
  private readonly cell: number;
  private readonly curves: readonly Curve[];
  private readonly reach: readonly number[];
  /** `reach` of each curve: how far from it a point may lie, mm. */
  constructor(curves: readonly Curve[], reach: readonly number[]) {
    this.curves = curves;
    this.reach = reach;
    this.cell = Math.max(1e-6, 0.6 * Math.max(...reach));
    curves.forEach(({ at }, c) => {
      for (let i = 0; i < Math.max(1, at.length - 1); i++) {
        const a = at[i], b = at[Math.min(i + 1, at.length - 1)], wide = reach[c] + 0.5 * size(minus(b, a));
        const from = a.map((x, d) => Math.floor((Math.min(x, b[d]) - wide) / this.cell)), to = a.map((x, d) => Math.floor((Math.max(x, b[d]) + wide) / this.cell));
        const put = (key: number[]): void => {
          const d = key.length;
          if (d === from.length) { const k = key.join(); const list = this.cells.get(k); if (list) list.push(c, i); else this.cells.set(k, [c, i]); return; }
          for (let x = from[d]; x <= to[d]; x++) put([...key, x]);
        };
        put([]);
      }
    });
  }

  /** The closest place of every curve near a point, by the curve's number. */
  near(p: Point): Map<number, Near> {
    const out = new Map<number, Near>(), list = this.cells.get(p.map((x) => Math.floor(x / this.cell)).join()) ?? [];
    // Straight distances first: only pieces that could hold the closest place are worked out. A piece bulges far less than its length.
    const off = (a: Point): number => { let d = 0; for (let i = 0; i < a.length; i++) d += (a[i] - p[i]) ** 2; return Math.sqrt(d); }, best = new Map<number, number>(), rough = new Float64Array(list.length / 2);
    for (let k = 0; k < list.length; k += 2) {
      const { at, s } = this.curves[list[k]], i = list[k + 1], j = Math.min(i + 1, at.length - 1), a = off(at[i]), b = off(at[j]), h = s[j] - s[i];
      rough[k / 2] = Math.min(a, b) - 0.55 * h;
      best.set(list[k], Math.min(best.get(list[k]) ?? Infinity, a, b));
    }
    for (let k = 0; k < list.length; k += 2) {
      if (rough[k / 2] > best.get(list[k])! || rough[k / 2] > this.reach[list[k]]) continue;
      const got = nearOn(this.curves[list[k]], list[k + 1], p), known = out.get(list[k]);
      if (!known || got.d < known.d) out.set(list[k], got);
    }
    return out;
  }
}
