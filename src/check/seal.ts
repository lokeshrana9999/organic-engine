// Does a contact really keep two places in free space apart?
//
// Free space is where the surfaces of all parts together wrap around nothing. Every triangle is cut along the lines on which
// others cross it. The pieces that have free space on their outer side hang together as closed skins, and two places are in the
// same space exactly when they are inside the same skins. That needs no lid drawn over an opening, and holds for a part that rests
// on itself. The signs behind it are exact.
//
// Faces that lie flat on each other have no crossing line, so every surface is first grown by a hair: by as little as a gap has to
// have to count as one at all. What touches then crosses, and nothing else does. Where the signs still don't fit together, it is
// done again with another hair, and at last left undecided.
//
// Where the two places are not kept apart there is always a way, for a straight line that enters a skin leaves the same one again
// further on: along the straight line, and over the skin in between.
import { orient3d } from '../../vendor/study/gasket/inspect/predicates.js';
import type { CheckItem, CheckSubject, Issue, Mesh, SealFinding, SealDeclaration, Vec3 } from '../contract/types.ts';
import { ON_SURFACE, winding } from './bodies.ts';
import { capWitnesses, centroidOf, corner, NEAR_MM, normalOf, partsOf, prepare, unionFind, type Prepared } from './prepare.ts';
import { coverOf } from './rules.ts';
import { pairsOf } from './tree.ts';
import { add, cross, distance, dot, lerp, mid, scale, sub, unit } from './vec.ts';

/** By how much a surface is grown, and how unevenly, so that no two faces stay in one plane. */
const HAIR = NEAR_MM, UNEVEN = 0.15;
const TRIES = 5;
/** Points of the way whose room is measured, and points of the line that is given. */
const LOOKS = 300, POINTS = 400;

/** Signs that don't fit together. Another hair may do. */
class Odd extends Error {}

type Point2 = readonly [number, number];
/** A piece of a cut triangle: its border runs to the left round it, and right round what is left out of it. */
interface Piece { t: number; border: Point2[]; out: Point2[][] }
interface Skins {
  m: Prepared;
  /** How often the surfaces wrap around a place just off the outer side of each face. */
  around: Int32Array;
  skin(face: number): number;
  /** The face that holds a point of a triangle, or undefined too close to the border of one. */
  faceAt(t: number, p: Vec3): number | undefined;
  triangleOf(face: number): number;
  /** Faces of the same skin that a face borders on, with the middle of the border. */
  beside(face: number): [face: number, at: Vec3][];
}

/** The way from a point that goes in by 1 square to every face about it, or as nearly as one way can. */
function inwards(m: Prepared, i: number): Vec3 {
  const a = [[1e-6, 0, 0], [0, 1e-6, 0], [0, 0, 1e-6]], b: [number, number, number] = [0, 0, 0];
  for (let k = m.fanStart[i]; k < m.fanStart[i + 1]; k++) if (!m.degenerate[m.fan[k]]) { const n = normalOf(m, m.fan[k]); for (let x = 0; x < 3; x++) { b[x] -= n[x]; for (let y = 0; y < 3; y++) a[x][y] += n[x] * n[y]; } }
  const [r, s, t] = a as unknown as [Vec3, Vec3, Vec3], all = dot(r, cross(s, t)), out: Vec3 = [dot(b, cross(s, t)) / all, dot(r, cross(b, t)) / all, dot(r, cross(s, b)) / all], long = Math.sqrt(dot(out, out));
  return long > 4 ? scale(out, 4 / long) : out;
}

/** Every point a little further out along the surface about it, each by a little more or less than the others. With `less`, drawn in by half of that first, square to each face about it. */
function grown(m: Prepared, seed: number, less?: Float64Array): Mesh {
  const to = m.P.map((p, i): Vec3 => {
    let n: Vec3 = [0, 0, 0];
    for (let k = m.fanStart[i]; k < m.fanStart[i + 1]; k++) { const t = m.fan[k]; n = add(n, scale(normalOf(m, t), m.area[t])); }
    const some = (k: number): number => { let x = Math.imul(i + 1, 0x9e3779b1) ^ Math.imul(k + 4 * seed + 1, 0x85ebca6b); x = Math.imul(x ^ (x >>> 15), 0x2c1b3c6d); x = Math.imul(x ^ (x >>> 12), 0x297a2d39); return ((x ^ (x >>> 15)) >>> 0) / 2 ** 31 - 1; };
    const q = less?.[i] ? add(p, scale(inwards(m, i), less[i] / 2)) : p;
    return add(add(q, scale(unit(n), HAIR)), scale([some(0), some(1), some(2)], UNEVEN * HAIR));
  });
  const positions = new Float64Array(m.mesh.positions.length);
  for (let v = 0; v < m.point.length; v++) positions.set(to[m.point[v]], 3 * v);
  return { ...m.mesh, positions };
}

function skinsOf(m: Prepared): Skins {
  const { tp, P, nt, degenerate, neighbour } = m, SHIFT = 2 ** 26, edgeOf = (a: number, b: number): number => (a < b ? a * SHIFT + b : b * SHIFT + a);
  for (let i = 0; i < 3 * nt; i++) if (neighbour[i] < 0) throw new Odd('the surface is not closed');
  // ---- where edges run through triangles, and with them the lines on which triangles cross
  const at: Vec3[] = [...P], known = new Map<string, number>(), onEdge = new Map<number, number[]>();
  const node = (key: string, make: () => Vec3): number => { let n = known.get(key); if (n === undefined) { known.set(key, (n = at.length)); at.push(make()); } return n; };
  const pierced = new Map<string, number>();
  const sign = (a: Vec3, b: Vec3, c: Vec3, d: Vec3): number => { const s = orient3d(a, b, c, d); if (s === 0) throw new Odd('a point lies in the plane of a triangle'); return s; };
  /** The point where the edge from a to b runs through triangle t, or -1. */
  const pierce = (a: number, b: number, t: number): number => {
    if (a > b) [a, b] = [b, a];
    const key = `${edgeOf(a, b)} ${t}`, had = pierced.get(key);
    if (had !== undefined) return had;
    const [A, B] = [P[a], P[b]], [x, y, z] = [corner(m, t, 0), corner(m, t, 1), corner(m, t, 2)];
    let got = -1;
    if (sign(x, y, z, A) > 0 !== sign(x, y, z, B) > 0) {
      const s = [[x, y], [y, z], [z, x]].map(([p, q]) => sign(A, B, p, q) > 0);
      if (s[0] === s[1] && s[1] === s[2]) {
        const n = cross(sub(y, x), sub(z, x)), h = dot(sub(A, x), n), k = dot(sub(B, x), n);
        got = node(key, () => lerp(A, B, Math.min(1, Math.max(0, h / (h - k)))));
        const e = edgeOf(a, b), list = onEdge.get(e);
        if (list) list.push(got); else onEdge.set(e, [got]);
      }
    }
    pierced.set(key, got);
    return got;
  };
  interface Line { id: number; t: number; u: number; ends: [number, number]; middle: number[] }
  const lines: Line[] = [], linesOf = new Map<number, Line[]>(), found = pairsOf(m.tree().bvh, 0);
  for (let i = 0; i < found.count; i++) {
    const t = found.pairs[2 * i], u = found.pairs[2 * i + 1];
    if (degenerate[t] || degenerate[u]) continue;
    const mine = [tp[3 * t], tp[3 * t + 1], tp[3 * t + 2]], other = [tp[3 * u], tp[3 * u + 1], tp[3 * u + 2]], shared = mine.filter((p) => other.includes(p));
    if (shared.length > 1) continue;
    const ends: number[] = [];
    for (const [own, tri] of [[mine, u], [other, t]] as const) for (let k = 0; k < 3; k++) {
      const a = own[k], b = own[(k + 1) % 3];
      if (a === shared[0] || b === shared[0]) continue;
      const n = pierce(a, b, tri);
      if (n >= 0) ends.push(n);
    }
    if (!ends.length) continue;
    if (shared.length) ends.unshift(shared[0]);
    if (ends.length !== 2) throw new Odd('two triangles cross in more than a line');
    const line: Line = { id: lines.length, t, u, ends: ends as [number, number], middle: [] };
    lines.push(line);
    for (const q of [t, u]) { const list = linesOf.get(q); if (list) list.push(line); else linesOf.set(q, [line]); }
  }
  // ---- where three triangles meet
  const flat = (t: number): ((p: Vec3) => Point2) => { const o = corner(m, t, 0), x = unit(sub(corner(m, t, 1), o)), y = cross(normalOf(m, t), x); return (p) => { const d = sub(p, o); return [dot(d, x), dot(d, y)]; }; };
  const seen = new Map<number, number>();
  for (const [t, list] of linesOf) {
    if (list.length < 2) continue;
    const to = flat(t), ends = list.map((l) => l.ends.map((n) => to(at[n])) as [Point2, Point2]);
    for (let i = 0; i < list.length; i++) for (let j = 0; j < i; j++) {
      const [a, b] = ends[i], [c, d] = ends[j];
      if (Math.max(a[0], b[0]) < Math.min(c[0], d[0]) || Math.max(c[0], d[0]) < Math.min(a[0], b[0]) || Math.max(a[1], b[1]) < Math.min(c[1], d[1]) || Math.max(c[1], d[1]) < Math.min(a[1], b[1])) continue;
      if (list[i].ends.some((n) => list[j].ends.includes(n))) continue;
      const side = (p: Point2, q: Point2, r: Point2): number => (q[0] - p[0]) * (r[1] - p[1]) - (q[1] - p[1]) * (r[0] - p[0]), [s, e, f, g] = [side(a, b, c), side(a, b, d), side(c, d, a), side(c, d, b)];
      if (!(s > 0 !== e > 0 && f > 0 !== g > 0)) continue;
      const other = (l: Line): number => (l.t === t ? l.u : l.t), key = [t, other(list[i]), other(list[j])].sort((x, y) => x - y).join(' '), n = node(key, () => lerp(at[list[i].ends[0]], at[list[i].ends[1]], f / (f - g)));
      seen.set(n, (seen.get(n) ?? 0) + 1);
      for (const l of [list[i], list[j]]) if (!l.middle.includes(n)) l.middle.push(n);
    }
  }
  for (const n of seen.values()) if (n !== 3) throw new Odd('three triangles do not agree on where they meet');
  /** Points between two others, in the order they come. */
  const inOrder = (from: number, to: number, between: readonly number[]): number[] => {
    const way = sub(at[to], at[from]), far = between.map((n): [number, number] => [n, dot(sub(at[n], at[from]), way)]).sort((a, b) => a[1] - b[1]);
    return [from, ...far.map(([n]) => n), to];
  };

  // ---- the pieces of each cut triangle
  const pieces: Piece[] = [], cut = new Map<number, number[]>(), borders = new Map<string, [number, number][]>(), links = new Map<number, [face: number, more: number, at: Vec3][]>();
  const link = (f: number, g: number, more: number, where: Vec3): void => { for (const [x, y, d] of [[f, g, more], [g, f, -more]] as const) { const list = links.get(x); if (list) list.push([y, d, where]); else links.set(x, [[y, d, where]]); } };
  const sides = new Map<string, { line: Line; a: number; b: number; of: { t: number; plus?: number; minus?: number }[] }>(), cutTriangles = new Set(linesOf.keys());
  for (let t = 0; t < nt; t++) if (onEdge.size) for (let k = 0; k < 3; k++) if (onEdge.has(edgeOf(tp[3 * t + k], tp[3 * t + (k + 1) % 3]))) cutTriangles.add(t);
  for (const t of cutTriangles) {
    const to = flat(t), spot = new Map<number, Point2>(), place = (n: number): Point2 => { let p = spot.get(n); if (!p) spot.set(n, (p = to(at[n]))); return p; };
    interface Half { from: number; to: number; edge?: string; line?: Line; next?: Half; face?: number }
    const halves: Half[] = [], out = new Map<number, Half[]>(), put = (h: Half): void => { halves.push(h); const list = out.get(h.from); if (list) list.push(h); else out.set(h.from, [h]); };
    for (let k = 0; k < 3; k++) {
      const a = tp[3 * t + k], b = tp[3 * t + (k + 1) % 3], e = edgeOf(a, b), low = Math.min(a, b), list = inOrder(low, Math.max(a, b), onEdge.get(e) ?? []);
      if (a !== low) list.reverse();
      for (let i = 1; i < list.length; i++) put({ from: list[i - 1], to: list[i], edge: `${e} ${Math.min(list[i - 1], list[i])} ${Math.max(list[i - 1], list[i])}` });
    }
    for (const line of linesOf.get(t) ?? []) { const list = inOrder(...line.ends, line.middle); for (let i = 1; i < list.length; i++) { put({ from: list[i - 1], to: list[i], line }); put({ from: list[i], to: list[i - 1], line }); } }
    const angle = (from: number, end: number): number => { const [p, q] = [place(from), place(end)]; return Math.atan2(q[1] - p[1], q[0] - p[0]); };
    for (const h of halves) {
      // The first way on to the right of the way back, so that the piece stays on the left.
      const back = angle(h.to, h.from);
      let best = Infinity;
      for (const g of out.get(h.to) ?? []) { if (g.to === h.from && g.line === h.line && g.edge === h.edge) continue; let turn = back - angle(g.from, g.to); while (turn <= 0) turn += 2 * Math.PI; while (turn > 2 * Math.PI) turn -= 2 * Math.PI; if (turn < best) { best = turn; h.next = g; } }
      if (!h.next) throw new Odd('a line ends inside a triangle');
    }
    const loops: { halves: Half[]; line: Point2[]; area: number }[] = [], done = new Set<Half>();
    for (const h of halves) {
      if (done.has(h)) continue;
      const loop: Half[] = [];
      for (let g = h; !done.has(g); g = g.next!) { done.add(g); loop.push(g); }
      if (loop.at(-1)!.next !== h) throw new Odd('a piece does not close');
      const line = loop.map((g) => place(g.from));
      loops.push({ halves: loop, line, area: areaOf(line) });
    }
    const outer = loops.filter((l) => l.area > 0), mine = outer.map((l) => { pieces.push({ t, border: l.line, out: [] }); const f = nt + pieces.length - 1; for (const h of l.halves) h.face = f; return f; });
    for (const l of loops) if (!(l.area > 0)) {
      const home = outer.map((o, i) => ({ o, i })).filter(({ o }) => !o.halves.some((h) => l.halves.some((g) => g.from === h.from)) && within(o.line, l.line[0])).sort((a, b) => a.o.area - b.o.area)[0];
      if (!home) throw new Odd('a hole lies in no piece');
      pieces[mine[home.i] - nt].out.push(l.line);
      for (const h of l.halves) h.face = mine[home.i];
    }
    cut.set(t, mine);
    for (const h of halves) {
      if (h.edge) { const list = borders.get(h.edge); if (list) list.push([h.face!, t]); else borders.set(h.edge, [[h.face!, t]]); continue; }
      const line = h.line!, a = Math.min(h.from, h.to), b = Math.max(h.from, h.to), key = `${line.id} ${a} ${b}`, other = line.t === t ? line.u : line.t;
      if (!sides.has(key)) sides.set(key, { line, a, b, of: [] });
      const s = sides.get(key)!;
      let own = s.of.find((x) => x.t === t);
      if (!own) s.of.push((own = { t }));
      // Its left side lies before the other triangle or behind it.
      const left = cross(normalOf(m, t), sub(at[h.to], at[h.from]));
      if (dot(left, normalOf(m, other)) > 0) own.plus = h.face; else own.minus = h.face;
    }
  }
  for (const t of cutTriangles) for (let k = 0; k < 3; k++) {
    const other = neighbour[3 * t + k], a = tp[3 * t + k], b = tp[3 * t + (k + 1) % 3];
    if (!cutTriangles.has(other)) { const got = borders.get(`${edgeOf(a, b)} ${Math.min(a, b)} ${Math.max(a, b)}`); if (got?.length !== 1) throw new Odd('two triangles do not share their edge'); link(got[0][0], other, 0, mid(P[a], P[b])); }
  }
  for (const [key, list] of borders) {
    if (list.length === 1) { const [, a, b] = key.split(' ').map(Number); if (a < P.length && b < P.length) continue; }
    if (list.length !== 2) throw new Odd('the pieces of two triangles do not share their borders');
    const [, a, b] = key.split(' ').map(Number);
    link(list[0][0], list[1][0], 0, mid(at[a], at[b]));
  }
  // Behind the other surface it wraps around once more. The two sides that lie before each other run on into one another there.
  const turns: [number, number, Vec3][] = [];
  for (const { a, b, of } of sides.values()) {
    if (of.length !== 2 || of.some((x) => x.plus === undefined || x.minus === undefined)) throw new Odd('a line does not part both triangles');
    for (const x of of) link(x.plus!, x.minus!, 1, mid(at[a], at[b]));
    turns.push([of[0].plus!, of[1].plus!, mid(at[a], at[b])]);
  }

  // ---- how often everything wraps around each face, from one of each connected surface
  const faces = nt + pieces.length, UNKNOWN = -(2 ** 30), around = new Int32Array(faces).fill(UNKNOWN), every = m.names.map((_, i) => i);
  const whole = Array.from({ length: nt }, (_, t) => t).filter((t) => !cutTriangles.has(t) && !degenerate[t]).sort((a, b) => m.area[b] - m.area[a]);
  const next = (f: number): [number, number, Vec3][] => {
    const own = links.get(f) ?? [];
    if (f >= nt) return own;
    const out = [...own];
    for (let k = 0; k < 3; k++) { const g = neighbour[3 * f + k]; if (!cutTriangles.has(g)) out.push([g, 0, mid(P[tp[3 * f + k]], P[tp[3 * f + (k + 1) % 3]])]); }
    return out;
  };
  for (const start of whole) {
    if (around[start] !== UNKNOWN) continue;
    const w = winding(m, every, centroidOf(m, start), start);
    if (typeof w !== 'number') continue;
    around[start] = w;
    for (const queue = [start]; queue.length;) {
      const f = queue.pop()!;
      for (const [g, more] of next(f)) {
        const w2 = around[f] + more;
        if (around[g] === UNKNOWN) { around[g] = w2; queue.push(g); } else if (around[g] !== w2) throw new Odd('two ways round a line do not agree');
      }
    }
  }
  const isFace = (f: number): boolean => f >= nt || !cutTriangles.has(f);
  for (let f = 0; f < faces; f++) if (isFace(f) && around[f] === UNKNOWN) throw new Odd('a surface has no place to start from');

  // ---- the skins
  const { find, join } = unionFind(faces), over = new Map<number, [number, Vec3][]>();
  for (let f = 0; f < faces; f++) if (isFace(f) && around[f] === 0) for (const [g, more] of next(f)) if (!more && g > f) join(f, g);
  for (const [f, g, where] of turns) {
    if ((around[f] === 0) !== (around[g] === 0)) throw new Odd('two sides of a line do not agree');
    if (around[f] !== 0) continue;
    join(f, g);
    for (const [x, y] of [[f, g], [g, f]]) { const list = over.get(x); if (list) list.push([y, where]); else over.set(x, [[y, where]]); }
  }
  return {
    m, around, skin: find, triangleOf: (f) => (f < nt ? f : pieces[f - nt].t),
    beside: (f) => [...next(f).filter(([, more]) => !more).map(([g, , where]): [number, Vec3] => [g, where]), ...(over.get(f) ?? [])],
    faceAt: (t, p) => {
      if (!cutTriangles.has(t)) return t;
      const q = flat(t)(p), holding = cut.get(t)!.filter((f) => { const { border, out } = pieces[f - nt]; return within(border, q) && !out.some((l) => within(l, q)); });
      return holding.length === 1 && cut.get(t)!.every((f) => [pieces[f - nt].border, ...pieces[f - nt].out].every((l) => offLine(l, q) > 1e-10)) ? holding[0] : undefined;
    },
  };
}

const areaOf = (p: readonly Point2[]): number => p.reduce((s, a, i) => { const b = p[(i + 1) % p.length], o = p[0]; return s + (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]); }, 0) / 2;
function within(line: readonly Point2[], [u, v]: Point2): boolean {
  let odd = false;
  for (let i = 0, j = line.length - 1; i < line.length; j = i++) { const [a, b] = line[i], [c, d] = line[j]; if (b > v !== d > v && u < ((v - b) * (c - a)) / (d - b) + a) odd = !odd; }
  return odd;
}
const offLine = (line: readonly Point2[], [u, v]: Point2): number => line.reduce((least, [a, b], i) => { const [c, d] = line[(i + 1) % line.length], x = c - a, y = d - b, l = x * x + y * y, s = l > 0 ? Math.min(1, Math.max(0, ((u - a) * x + (v - b) * y) / l)) : 0; return Math.min(least, Math.hypot(u - a - s * x, v - b - s * y)); }, Infinity);

interface Hit { face: number; t: number; at: Vec3; far: number; in: boolean }
/** What a straight line runs through that has free space on its outer side, or undefined when it grazes something. */
function hitsAlong({ m, around, faceAt }: Skins, p: Vec3, q: Vec3): Hit[] | undefined {
  const out: Hit[] = [], lo = [0, 1, 2].map((k) => Math.min(p[k], q[k])), hi = [0, 1, 2].map((k) => Math.max(p[k], q[k]));
  for (let t = 0; t < m.nt; t++) {
    if (m.degenerate[t] || [0, 1, 2].some((k) => m.boxes[6 * t + k] > hi[k] || m.boxes[6 * t + 3 + k] < lo[k])) continue;
    const [a, b, c] = [corner(m, t, 0), corner(m, t, 1), corner(m, t, 2)], s = orient3d(a, b, c, p), e = orient3d(a, b, c, q);
    if (s > 0 && e > 0 || s < 0 && e < 0) continue;
    const [x, y, z] = [orient3d(p, q, a, b), orient3d(p, q, b, c), orient3d(p, q, c, a)];
    if ((x > 0 || y > 0 || z > 0) && (x < 0 || y < 0 || z < 0)) continue;
    if (!s || !e || !x || !y || !z) return undefined;
    const n = normalOf(m, t), h = dot(sub(p, a), n), k = dot(sub(q, a), n), far = h / (h - k), at = lerp(p, q, far), face = faceAt(t, at);
    if (face === undefined) return undefined;
    if (around[face] === 0) out.push({ face, t, at, far, in: s > 0 });
  }
  return out.sort((a, b) => a.far - b.far);
}

/** The shortest way over a skin from one of its faces to another, from border to border. */
function over(skins: Skins, from: Hit, to: Hit): { at: Vec3; t: number }[] {
  const best = new Map<number, { far: number; at: Vec3; from?: number }>([[from.face, { far: 0, at: from.at }]]), heap: [number, number][] = [[0, from.face]], done = new Set<number>();
  const push = (x: [number, number]): void => { heap.push(x); for (let i = heap.length - 1; i > 0;) { const up = (i - 1) >> 1; if (heap[up][0] <= heap[i][0]) break; [heap[up], heap[i]] = [heap[i], heap[up]]; i = up; } };
  const pop = (): [number, number] => { const top = heap[0], last = heap.pop()!; if (heap.length) { heap[0] = last; for (let i = 0; ;) { let k = 2 * i + 1; if (k >= heap.length) break; if (k + 1 < heap.length && heap[k + 1][0] < heap[k][0]) k++; if (heap[i][0] <= heap[k][0]) break; [heap[k], heap[i]] = [heap[i], heap[k]]; i = k; } } return top; };
  while (heap.length) {
    const [, f] = pop();
    if (done.has(f)) continue;
    done.add(f);
    if (f === to.face) break;
    const own = best.get(f)!;
    for (const [g, at] of skins.beside(f)) { const far = own.far + distance(own.at, at); if (!done.has(g) && far < (best.get(g)?.far ?? Infinity)) { best.set(g, { far, at, from: f }); push([far, g]); } }
  }
  const way = [{ at: to.at, t: to.t }];
  for (let f: number | undefined = to.face; f !== undefined; f = best.get(f)?.from) { const b = best.get(f); if (!b) throw new Odd('a skin does not hang together'); way.push({ at: b.at, t: skins.triangleOf(f) }); }
  return way.reverse();
}

/** The room before a face: how far it is to the first surface that looks back at it. */
function roomAt({ m }: Skins, { at, t }: { at: Vec3; t: number }): number {
  const n = normalOf(m, t);
  let least = Infinity;
  for (let u = 0; u < m.nt; u++) {
    const back = -dot(normalOf(m, u), n);
    if (u === t || !(back > 0.05)) continue;
    const a = corner(m, u, 0), far = dot(sub(a, at), normalOf(m, u)) / -back;
    if (!(far > 1e-9) || far >= least) continue;
    const p = add(at, scale(n, far)), k = normalOf(m, u);
    if ([0, 1, 2].every((i) => dot(cross(sub(corner(m, u, (i + 1) % 3), corner(m, u, i)), sub(p, corner(m, u, i))), k) >= -1e-12)) least = far;
  }
  return least;
}

/** Leaves out points of a line that lie on it within a small distance, and more of them where there are too many. */
function plain(line: readonly Vec3[], off = 1e-3): Vec3[] {
  const keep = new Uint8Array(line.length), stack: [number, number][] = [[0, line.length - 1]];
  keep[0] = keep[line.length - 1] = 1;
  while (stack.length) {
    const [i, j] = stack.pop()!, way = sub(line[j], line[i]), l = dot(way, way);
    let most = off, at = -1;
    for (let k = i + 1; k < j; k++) { const d = sub(line[k], line[i]), s = l > 0 ? Math.min(1, Math.max(0, dot(d, way) / l)) : 0, far = distance(line[k], add(line[i], scale(way, s))); if (far > most) { most = far; at = k; } }
    if (at > 0) { keep[at] = 1; stack.push([i, at], [at, j]); }
  }
  const out = line.filter((_, i) => keep[i]);
  return out.length > POINTS && off < 1e3 ? plain(line, 2 * off) : out;
}

type Told = { state: 'closed' } | { state: 'leaks'; line: Vec3[]; at: Vec3; roomMm?: number; t: number } | { state: 'unresolved'; why: string };
/** Whether two places are in the same free space. */
function tell(skins: Skins, from: Vec3, to: Vec3): Told {
  const { m } = skins, all = m.names.map((_, i) => i);
  for (const [name, p] of [['from', from], ['to', to]] as const) {
    const w = winding(m, all, p);
    if (w !== 0) return { state: 'unresolved', why: w === ON_SURFACE || w === undefined ? `\`${name}\` lies on a surface` : `\`${name}\` does not lie in free space` };
  }
  const size = Math.max(1, distance(from, to));
  // Not quite straight, so that a line between two places in the middle of something does not run along an edge of it.
  for (let i = 0; i < 12; i++) {
    const by = (k: number): number => size * 0.04 * (1 + i / 4) * Math.sin(1.3 + 2.4 * i + 1.7 * k), turn = add(mid(from, to), [by(0), by(1), by(2)]), one = hitsAlong(skins, from, turn), two = one && hitsAlong(skins, turn, to);
    if (!one || !two) continue;
    const hits = [...one, ...two], net = new Map<number, number>();
    for (const h of hits) { const s = skins.skin(h.face); net.set(s, (net.get(s) ?? 0) + (h.in ? 1 : -1)); }
    if ([...net.values()].some((n) => n !== 0)) return { state: 'closed' };
    const line: Vec3[] = [from], walked: { at: Vec3; t: number }[] = [];
    let turned = false;
    for (let k = 0; k < hits.length; k++) {
      const skin = skins.skin(hits[k].face), last = hits.findLastIndex((h) => skins.skin(h.face) === skin);
      if (!turned && k >= one.length) line.push(turn);
      const way = over(skins, hits[k], hits[last]);
      walked.push(...way);
      line.push(...way.map((w) => w.at));
      turned = last >= one.length;
      k = last;
    }
    if (!turned) line.push(turn);
    line.push(to);
    let tight: { at: Vec3; t: number; mm: number } | undefined;
    // Evenly along it, for the tightest place may lie in the middle of a large face.
    const long = walked.map(({ at }, k) => (walked[k + 1] ? distance(at, walked[k + 1].at) : 0)), every = Math.max(1e-9, long.reduce((a, b) => a + b, 0) / LOOKS);
    let left = every / 2;
    for (let k = 0; k < walked.length - 1; k++) for (; left < long[k] || (left -= long[k], false); left += every) {
      const spot = { at: lerp(walked[k].at, walked[k + 1].at, left / long[k]), t: walked[k].t }, mm = roomAt(skins, spot);
      if (!tight || mm < tight.mm) tight = { ...spot, mm };
    }
    return { state: 'leaks', line: plain(line), at: tight?.at ?? mid(from, to), t: tight?.t ?? -1, ...(tight && Number.isFinite(tight.mm) ? { roomMm: tight.mm } : {}) };
  }
  return { state: 'unresolved', why: 'every line between the two places grazes a surface' };
}

function sealIssues({ seals, rules }: CheckSubject): Issue[] {
  const bad = (message: string): Issue => ({ code: 'bad-declaration', message, parts: [] }), sound = (p: unknown): boolean => Array.isArray(p) && p.length === 3 && p.every(Number.isFinite);
  if (!Array.isArray(seals)) return [bad('seals must be a list')];
  return (seals as readonly SealDeclaration[]).flatMap((s) => (typeof s?.name === 'string' && sound(s.from) && sound(s.to) && rules?.some((r) => r.name === s.rule && r.is === 'must') ? [] : [bad(`the seal '${String(s?.name)}' needs a rule that says must, and two places`)]));
}

const say = (x: number): string => String(Number(x.toPrecision(3)));

/** Whether the seals are closed with every point drawn in by half of `less`. */
export function sealed(m: Prepared, seals: readonly SealDeclaration[], less: Float64Array): boolean {
  for (let i = 0; i < TRIES; i++) {
    try { const skins = skinsOf(prepare(grown(m, i, less))); return seals.every((s) => tell(skins, s.from, s.to).state === 'closed'); } catch (error) { if (!(error instanceof Odd)) throw error; }
  }
  return false;
}

/** Judges every seal on a mesh that stands still, or on one frame. */
export function sealsItem(m: Prepared, subject: CheckSubject): { item: CheckItem; findings: SealFinding[] } {
  const issues = sealIssues(subject), findings: SealFinding[] = [], seals = issues.length ? [] : (subject.seals ?? []).filter((s) => !s.during), measured: Record<string, number> = { seals: subject.seals?.length ?? 0 };
  if (issues.length) return { item: { name: 'seals', outcome: 'fail', measured, issues }, findings };
  let skins: Skins | undefined, why = '';
  const told = new Map<string, Told>();
  for (let i = 0; i < TRIES && told.size < seals.length; i++) {
    try {
      skins = skinsOf(prepare(grown(m, i)));
      for (const s of seals) if (!told.has(s.name)) told.set(s.name, tell(skins, s.from, s.to));
    } catch (error) { if (!(error instanceof Odd)) throw error; why = error.message; if (why === 'the surface is not closed') break; }
  }
  for (const s of seals) {
    const got = told.get(s.name) ?? { state: 'unresolved', why }, rules = subject.rules!.filter((r) => r.name === s.rule), covers = rules.map((r) => coverOf(subject, r)), least = covers.flatMap((c) => (c.least ? [c.least] : [])).sort((a, b) => a.mm - b.mm)[0], open = covers.flatMap((c) => c.open);
    const finding: SealFinding = { seal: s.name, rule: s.rule, state: got.state, coveredMm2: covers.reduce((n, c) => n + c.mm2, 0), ...(least ? { leastWidth: least } : {}), ...(open.length ? { open } : {}) };
    findings.push(finding);
    if (got.state === 'leaks') {
      Object.assign(finding, { line: got.line, at: got.at, ...(got.roomMm === undefined ? {} : { roomMm: got.roomMm }) });
      issues.push({ code: 'seal-leaks', message: `Seal '${s.name}': there is a way from \`from\` to \`to\`${got.roomMm === undefined ? '' : `, with ${say(got.roomMm)} mm of room where it is tightest`}, by [${got.at.map((x) => x.toFixed(2)).join(', ')}]`, parts: got.t < 0 ? [] : partsOf(m, [got.t]), at: got.at, ...(got.roomMm === undefined ? {} : { observed: got.roomMm, limit: 0, unit: 'mm' as const }), witnesses: got.t < 0 ? [] : capWitnesses([got.t]) });
    } else if (got.state === 'unresolved') issues.push({ code: 'seal-unresolved', message: `Seal '${s.name}': ${got.why}`, parts: [] });
  }
  const states = findings.map((f) => f.state);
  return { item: { name: 'seals', outcome: states.includes('leaks') ? 'fail' : states.includes('unresolved') ? 'unresolved' : 'pass', measured: { ...measured, closed: states.filter((x) => x === 'closed').length }, issues }, findings };
}
