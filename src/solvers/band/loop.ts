// What a plane cuts out of a support, as the closed line that a taut band follows round it: the outline without its hollows,
// a set distance further out. It is a smooth line through places on the exact surface.
//
// All of this is in the plane of the band: x along `ahead`, y along `left`, counted from one place.
import type { Carrier, Vec2, Vec3 } from '../../contract/types.ts';
import { IssueError } from '../../carriers/input.ts';
import { add, combine, dot, sub } from '../../math/vec.ts';
import type { Support } from '../strip/obstacle.ts';

/** The plane of the band, and the way across it. ahead x across = left. */
export interface Plane { origin: Vec3; ahead: Vec3; left: Vec3; across: Vec3 }
export const into = (p: Plane, q: Vec3): Vec2 => { const d = sub(q, p.origin); return [dot(d, p.ahead), dot(d, p.left)]; };
export const outOf = (p: Plane, [x, y]: Vec2, side = 0): Vec3 => add(p.origin, combine(x, p.ahead, y, p.left, side, p.across));

/** Most that the outline turns from one of its places to the next, radians, and how often a stretch is halved for that. */
const TURN = (1.5 * Math.PI) / 180, HALVINGS = 14;
/** Steps in which a place is brought on to the surface. */
const SETTLE = 6;
const TAU = 2 * Math.PI;

interface Node { p: Vec2; /** The way out, as an angle. */ out: number }
/** Angle from a to b the short way, -pi to pi. */
export const turnTo = (a: number, b: number): number => { const d = (b - a) % TAU; return d > Math.PI ? d - TAU : d <= -Math.PI ? d + TAU : d; };

/** A closed line that turns only one way, counterclockwise. `place` counts its stretches: 2.5 is halfway along the third. */
export class Loop {
  readonly part: string;
  readonly middle: Vec2;
  private readonly nodes: readonly Node[];
  private readonly lengths: readonly number[];

  constructor(part: string, nodes: readonly Node[]) {
    this.part = part;
    this.nodes = nodes;
    this.middle = [0, 1].map((k) => nodes.reduce((s, n) => s + n.p[k], 0) / nodes.length) as unknown as Vec2;
    // By Simpson's rule on short, nearly round stretches.
    this.lengths = nodes.map((_, i) => { const at = (t: number): number => Math.hypot(...this.stretch(i, t).d); return (at(0) + 4 * at(0.25) + 2 * at(0.5) + 4 * at(0.75) + at(1)) / 12; });
  }

  get size(): number { return this.nodes.length; }

  private stretch(i: number, t: number): { p: Vec2; d: Vec2; dd: Vec2 } {
    const n = this.nodes.length, a = this.nodes[i % n], b = this.nodes[(i + 1) % n], c = Math.hypot(b.p[0] - a.p[0], b.p[1] - a.p[1]), half = turnTo(a.out, b.out) / 2, pull = Math.abs(half) < 1e-6 ? c : (c * half) / Math.sin(half);
    const s = 1 - t, A = [-Math.sin(a.out) * pull, Math.cos(a.out) * pull], B = [-Math.sin(b.out) * pull, Math.cos(b.out) * pull];
    const mix = (w: readonly number[]): Vec2 => [0, 1].map((k) => w[0] * a.p[k] + w[1] * A[k] + w[2] * b.p[k] + w[3] * B[k]) as unknown as Vec2;
    return { p: mix([1 - t * t * (3 - 2 * t), t * s * s, t * t * (3 - 2 * t), -t * t * s]), d: mix([-6 * t * s, s * (1 - 3 * t), 6 * t * s, t * (3 * t - 2)]), dd: mix([12 * t - 6, 6 * t - 4, 6 - 12 * t, 6 * t - 2]) };
  }

  /** Place, way on counterclockwise, and bend, 1/mm. */
  at(place: number): { p: Vec2; way: Vec2; bend: number } {
    const n = this.nodes.length, x = ((place % n) + n) % n, i = Math.min(n - 1, Math.floor(x)), { p, d, dd } = this.stretch(i, x - i), size = Math.hypot(...d) || 1;
    return { p, way: [d[0] / size, d[1] / size], bend: (d[0] * dd[1] - d[1] * dd[0]) / size ** 3 };
  }

  /** The place that lies furthest out towards an angle. */
  furthest(angle: number): number {
    const n = this.nodes.length;
    for (let i = 0; i < n; i++) {
      const whole = turnTo(this.nodes[i].out, this.nodes[(i + 1) % n].out), to = turnTo(this.nodes[i].out, angle);
      if (!(whole > 0) || to < 0 || to > whole) continue;
      let lo = 0, hi = 1;
      for (let k = 0; k < 50; k++) { const t = (lo + hi) / 2, { d } = this.stretch(i, t); if (turnTo(this.nodes[i].out, Math.atan2(-d[0], d[1])) < to) lo = t; else hi = t; }
      return i + (lo + hi) / 2;
    }
    return 0;
  }

  /** Length counterclockwise from one place to another, and the place that share of it along. */
  between(from: number, to: number): { length: number; place(share: number): number } {
    const n = this.nodes.length, end = to + (to < from - 1e-9 ? n : 0), stops = [from, ...Array.from({ length: Math.max(0, Math.ceil(end) - Math.floor(from) - 1) }, (_, i) => Math.floor(from) + 1 + i), Math.max(from, end)], sums = [0];
    for (let i = 1; i < stops.length; i++) sums.push(sums[i - 1] + this.lengths[Math.floor((stops[i - 1] + stops[i]) / 2) % n] * (stops[i] - stops[i - 1]));
    const length = sums.at(-1)!;
    return { length, place: (share) => { const want = share * length; let i = 1; while (i < sums.length - 1 && sums[i] < want) i++; const wide = sums[i] - sums[i - 1]; return stops[i - 1] + (wide > 0 ? (want - sums[i - 1]) / wide : 0) * (stops[i] - stops[i - 1]); } };
  }
}

/** Closed lines in which a plane cuts the mesh of a shape. */
function cutsOf(shape: Carrier, plane: Plane): Vec2[][] {
  const mesh = shape.tessellate(Math.max(...shape.charts.map((c) => Math.min(...c.restSize))) / 16), { positions: P, indices, pointId } = mesh, next = new Map<string, { to: string; p: Vec2 }>();
  const corner = (v: number): Vec3 => [P[3 * v], P[3 * v + 1], P[3 * v + 2]], height = (v: number): number => dot(sub(corner(v), plane.origin), plane.across) || 1e-300;
  for (let t = 0; t < indices.length; t += 3) {
    const v = [indices[t], indices[t + 1], indices[t + 2]], h = v.map(height), cuts = [0, 1, 2].flatMap((k) => { const m = (k + 1) % 3; return h[k] > 0 === h[m] > 0 ? [] : [{ up: h[m] > 0, key: [pointId[v[k]], pointId[v[m]]].sort((a, b) => a - b).join(), p: into(plane, combine(h[m] / (h[m] - h[k]), corner(v[k]), -h[k] / (h[m] - h[k]), corner(v[m]), 0, corner(v[k]))) }]; });
    if (cuts.length === 2) { const [a, b] = cuts[0].up ? cuts : [cuts[1], cuts[0]]; next.set(a.key, { to: b.key, p: a.p }); }
  }
  const out: Vec2[][] = [];
  for (const start of [...next.keys()]) { const line: Vec2[] = []; for (let at = start, e = next.get(at); e; at = e.to, e = next.get(at)) { line.push(e.p); next.delete(at); } if (line.length > 2) out.push(line); }
  return out;
}

/** The line that a band's middle keeps to round a support: `off` mm from the outline. Undefined where the plane misses it. */
export function loopOf(shape: Carrier, support: Support, plane: Plane, off: number): Loop | undefined {
  const settled = (q: Vec2): Node => {
    let [x, y] = q, out = 0;
    for (let i = 0; i < SETTLE; i++) {
      const at = outOf(plane, [x, y]), { normal } = support.foot(at), n = [dot(normal, plane.ahead), dot(normal, plane.left)], size = Math.hypot(...n), c = support.clearance(at);
      if (size < 0.05) break;
      out = Math.atan2(n[1], n[0]);
      const step = c / size;
      x -= (step * n[0]) / size; y -= (step * n[1]) / size;
      if (Math.abs(step) < 1e-10) break;
    }
    return { p: [x, y], out };
  };
  const all: Node[] = [];
  for (const line of cutsOf(shape, plane)) {
    const nodes = line.map(settled), put = (a: Node, b: Node, left: number): void => {
      const turn = turnTo(a.out, b.out);
      if (Math.abs(turn) <= TURN) return;
      if (left) { const m = settled([(a.p[0] + b.p[0]) / 2, (a.p[1] + b.p[1]) / 2]); put(a, m, left - 1); all.push(m); put(m, b, left - 1); return; }
      // An edge: the band goes round it with the distance it keeps.
      const count = Math.ceil(Math.abs(turn) / TURN);
      for (let i = 1; i < count; i++) all.push({ p: a.p, out: a.out + (turn * i) / count });
    };
    nodes.forEach((a, i) => { all.push(a); put(a, nodes[(i + 1) % nodes.length], HALVINGS); });
  }
  if (all.length < 3) return undefined;
  const moved = all.map(({ p, out }): Node => ({ p: [p[0] + off * Math.cos(out), p[1] + off * Math.sin(out)], out })), round = hull(moved), n = round.length;
  if (n < 3) throw new IssueError({ code: 'support-too-rough', message: `'${shape.part}' is too thin where the band crosses it.`, parts: [shape.part] });
  const chord = round.map(({ p }, i) => { const q = round[(i + 1) % n].p; return Math.atan2(q[1] - p[1], q[0] - p[0]) - Math.PI / 2; });
  // Between the ways of the lines to either side, so that the outline never turns back.
  return new Loop(shape.part, round.map(({ p, out }, i) => { const before = chord[(i + n - 1) % n], wide = turnTo(before, chord[i]); return { p, out: before + Math.min(wide, Math.max(0, turnTo(before, out))) }; }));
}

/** The places on the outline of all of them, counterclockwise. */
function hull(nodes: readonly Node[]): Node[] {
  const sorted = [...nodes].sort((a, b) => a.p[0] - b.p[0] || a.p[1] - b.p[1]), size = Math.hypot(sorted.at(-1)!.p[0] - sorted[0].p[0], sorted.at(-1)!.p[1] - sorted[0].p[1]) || 1, apart = 1e-7 * size;
  const half = (list: readonly Node[]): Node[] => {
    const out: Node[] = [];
    for (const n of list) {
      if (out.length && Math.hypot(n.p[0] - out.at(-1)!.p[0], n.p[1] - out.at(-1)!.p[1]) < apart) continue;
      while (out.length > 1) { const [a, b] = out.slice(-2).map((x) => x.p); if ((b[0] - a[0]) * (n.p[1] - a[1]) - (b[1] - a[1]) * (n.p[0] - a[0]) > 0) break; out.pop(); }
      out.push(n);
    }
    return out;
  };
  const low = half(sorted), high = half([...sorted].reverse());
  return [...low.slice(0, -1), ...high.slice(0, -1)];
}
