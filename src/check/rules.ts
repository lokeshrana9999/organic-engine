// Rules between named places, or whole parts: what may touch, what must not and what has to.
//
//   never    the least distance between the two, triangle against triangle, against `gap`. On one surface two places also lie
//            close where they run into each other, and across a wall. Neither is room between them: pairs that are less than
//            three walls apart along the surface are left out, and pairs with solid between them.
//   may      what contact.ts and places.ts found. A pair of parts that may touch by a rule alone may do so in its places only.
//   must     a point of `a` is covered when the line through it square to the surface meets `b` no further off than asked,
//            facing it. Triangles are looked at in pieces about as large as those of `b`, and cut where the covered part ends,
//            for the measure only. Something open that is smaller than such a piece can be missed.
//
// Rules can only take validity away: contact deeper than the resting mark fails in contact.ts whatever a rule says.
import { MARKS, NO_CHART } from '../contract/types.ts';
import type { CheckItem, CheckSubject, ContactFinding, Issue, Mesh, OpenStretch, RuleDeclaration, RuleFinding, RuleSide, Vec2, Vec3 } from '../contract/types.ts';
import { castRay } from '../../vendor/study/gasket/inspect/bvh.js';
import { HIT, meetingPoint, type Hits } from './crossings.ts';
import { distanceOfPieces, type Apart, type Piece } from './distance.ts';
import { holds, shares } from './places.ts';
import { NEAR_MM, capWitnesses, centroidOf, corner, normalOf, prepare, type Prepared } from './prepare.ts';
import type { BoxTree } from './tree.ts';
import { add, cross, distance, dot, mid, scale, sub } from './vec.ts';

/** Way along the surface that is no room between two places, in walls. */
const WALLS = 3;
/** Largest angle between two faces that lie on each other, degrees, where a rule names none. */
export const FACING = 15;
/** How often a triangle that a place covers in part is halved, and how closely a border is found in it. */
const SPLITS = 3, HALVINGS = 20;
/** Pieces that the covered place is looked at in, about, and how often one triangle is halved at most. */
const PIECES = 60_000, DEEPEST = 6;
/** Stations along a place at which its covered width is measured. */
const STATIONS = 64;
/** How far off `b` is still looked for where it does not cover `a`, mm, and at how many places. */
const LOOKED = 5, SAMPLES = 300;

type Bary = readonly [number, number, number];
const CORNERS: readonly [Bary, Bary, Bary] = [[1, 0, 0], [0, 1, 0], [0, 0, 1]];
const between = (a: Bary, b: Bary, t = 0.5): Bary => [a[0] + t * (b[0] - a[0]), a[1] + t * (b[1] - a[1]), a[2] + t * (b[2] - a[2])];
const halves = ([a, b, c]: readonly [Bary, Bary, Bary]): [Bary, Bary, Bary][] => { const [p, q, r] = [between(a, b), between(b, c), between(c, a)]; return [[a, p, r], [p, b, q], [r, q, c], [p, q, r]]; };
const pointIn = (m: Prepared, t: number, w: Bary): Vec3 => add(add(scale(corner(m, t, 0), w[0]), scale(corner(m, t, 1), w[1])), scale(corner(m, t, 2), w[2]));

/** The triangles of a side of a rule, and which points of those that it covers only in part belong to it. */
interface Region { triangles: number[]; partly: ReadonlySet<number>; has(t: number, w: Bary): boolean }

/** Does a line from p to q come into a triangle of the plane, or touch it? */
function meets(p: Vec2, q: Vec2, t: readonly Vec2[]): boolean {
  if (Math.max(p[0], q[0]) < Math.min(t[0][0], t[1][0], t[2][0]) || Math.min(p[0], q[0]) > Math.max(t[0][0], t[1][0], t[2][0])) return false;
  if (Math.max(p[1], q[1]) < Math.min(t[0][1], t[1][1], t[2][1]) || Math.min(p[1], q[1]) > Math.max(t[0][1], t[1][1], t[2][1])) return false;
  const side = (a: Vec2, b: Vec2, c: Vec2): number => (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]);
  const s = t.map((c) => side(p, q, c));
  if (s.every((x) => x > 0) || s.every((x) => x < 0)) return false;
  const turn = Math.sign(side(t[0], t[1], t[2]));
  return ![0, 1, 2].some((k) => turn * side(t[k], t[(k + 1) % 3], p) < 0 && turn * side(t[k], t[(k + 1) % 3], q) < 0);
}

/** An outline without the points that lie on a straight stretch of it. */
function cornersOf(outline: readonly Vec2[]): readonly Vec2[] {
  const out: Vec2[] = [];
  for (const p of outline) {
    for (; out.length > 1; out.pop()) { const [a, b] = out.slice(-2), x = p[0] - a[0], y = p[1] - a[1]; if (Math.abs((b[0] - a[0]) * y - (b[1] - a[1]) * x) > 1e-12 * Math.hypot(x, y) || (b[0] - a[0]) * (p[0] - b[0]) + (b[1] - a[1]) * (p[1] - b[1]) < 0) break; }
    out.push(p);
  }
  return out;
}

export function regionOf(m: Prepared, subject: Pick<CheckSubject, 'places'>, side: RuleSide): Region {
  const mesh: Mesh = m.mesh, triangles: number[] = [], partly = new Set<number>();
  if (side.parts) {
    const own = new Set(side.parts.map((p) => m.partIndex.get(p)));
    for (let t = 0; t < m.nt; t++) if (own.has(m.part[t]) && !m.degenerate[t]) triangles.push(t);
    return { triangles, partly, has: () => true };
  }
  // By part and chart: the outlines there. An area without one is the whole chart.
  const areas = new Map<string, (readonly Vec2[] | undefined)[]>();
  for (const id of side.places ?? []) {
    const place = subject.places!.find((p) => p.id === id)!, part = m.partIndex.get(place.part)!;
    for (const { chart, outline } of place.areas) { const key = `${part} ${mesh.parts[part].charts.findIndex((c) => c.id === chart)}`; areas.set(key, [...(areas.get(key) ?? []), outline && cornersOf(outline)]); }
  }
  const uv = (t: number, k: number): Vec2 => { const v = mesh.indices[3 * t + k]; return [mesh.uv[2 * v], mesh.uv[2 * v + 1]]; }, inside = (list: readonly (readonly Vec2[] | undefined)[], u: number, v: number): boolean => list.some((o) => !o || holds(o, u, v));
  const listOf = (t: number): (readonly Vec2[] | undefined)[] | undefined => { const c = mesh.vertexChart[mesh.indices[3 * t]]; return c === NO_CHART ? undefined : areas.get(`${m.part[t]} ${c}`); };
  for (let t = 0; t < m.nt; t++) {
    const list = m.degenerate[t] ? undefined : listOf(t);
    if (!list) continue;
    // Drawn in by a hair, so that an outline along its edge doesn't count as one across it.
    const c = [uv(t, 0), uv(t, 1), uv(t, 2)], mid = [0, 1].map((k) => (c[0][k] + c[1][k] + c[2][k]) / 3), own = c.map((p): Vec2 => [p[0] + 1e-4 * (mid[0] - p[0]), p[1] + 1e-4 * (mid[1] - p[1])]), cut = !list.includes(undefined) && list.some((o) => o!.some((p, i) => meets(p, o![(i + 1) % o!.length], own)));
    if (cut) { triangles.push(t); partly.add(t); } else if (inside(list, mid[0], mid[1])) triangles.push(t);
  }
  return { triangles, partly, has: (t, w) => { if (!partly.has(t)) return true; const [a, b, c] = [uv(t, 0), uv(t, 1), uv(t, 2)]; return inside(listOf(t)!, w[0] * a[0] + w[1] * b[0] + w[2] * c[0], w[0] * a[1] + w[1] * b[1] + w[2] * c[1]); } };
}

/** Triangles that lie in a named place, whole or in part. */
export const regionTriangles = (subject: Pick<CheckSubject, 'mesh' | 'places'>, id: string): readonly number[] => regionOf(prepare(subject.mesh), subject, { name: id, places: [id] }).triangles;

/** The region as pieces, with any piece that reaches into it. */
function piecesOf(m: Prepared, { triangles, partly, has }: Region): Piece[] {
  const out: Piece[] = [], cut = (t: number, w: readonly [Bary, Bary, Bary], left: number): void => {
    if (left) { for (const q of halves(w)) cut(t, q, left - 1); return; }
    if (w.some((q) => has(t, q))) out.push({ t, p: w.map((q) => pointIn(m, t, q)) as [Vec3, Vec3, Vec3] });
  };
  for (const t of triangles) cut(t, CORNERS, partly.has(t) ? SPLITS : 0);
  return out;
}

// ---------------------------------------------------------------- distance

/** How far apart two sides are, mm, leaving out what is no room between them. */
export interface ApartIn extends Apart { triangles: readonly [number, number] }
function apartIn(m: Prepared, a: Region, b: Region, gap = 0): ApartIn | undefined {
  const { skip, wallOf } = noRoom(m);
  const parts = new Set([...a.triangles, ...b.triangles].map((t) => m.part[t])), one = new Set(a.triangles.map((t) => m.component[t])), same = b.triangles.some((t) => one.has(m.component[t]));
  return same ? distanceOfPieces(piecesOf(m, a), piecesOf(m, b), Math.max(1, 1.01 * gap, 2 * Math.min(...[...parts].map(wallOf))), skip) : distanceOfPieces(piecesOf(m, a), piecesOf(m, b));
}

/** Whether what lies between two triangles of a mesh is room at all. */
export function roomBetween(m: Prepared): (t: number, u: number) => boolean {
  const { skip } = noRoom(m);
  return (t, u) => { if (m.component[t] !== m.component[u]) return true; const piece = (x: number): Piece[] => [{ t: x, p: [corner(m, x, 0), corner(m, x, 1), corner(m, x, 2)] }], got = distanceOfPieces(piece(t), piece(u)); return !!got && !skip(t, u, got.at); };
}

/** Pairs of one surface that have no room between them, and how thick the wall of a part is. */
function noRoom(m: Prepared): { skip(t: number, u: number, at: readonly [Vec3, Vec3]): boolean; wallOf(part: number): number } {
  const walls = new Map<number, number>(), ways = new Map<number, Map<number, number>>();
  const surface = { P: m.P, idx: m.tp }, all = new Uint8Array(m.nt).fill(1), { bvh } = m.tree();
  /** The wall of a part: from points of it straight through to its other side, the middle one of those lengths. */
  const wallOf = (part: number): number => {
    const known = walls.get(part);
    if (known !== undefined) return known;
    const own: number[] = [], found: number[] = [];
    for (let t = 0; t < m.nt; t++) if (m.part[t] === part && !m.degenerate[t]) own.push(t);
    for (let i = 0; i < own.length; i += Math.max(1, Math.floor(own.length / 400))) {
      const hit = { tri: -1, distance: null as number | null };
      if (castRay(bvh, surface, centroidOf(m, own[i]), scale(normalOf(m, own[i]), -1), NEAR_MM, Infinity, all, 1, hit)) found.push(hit.distance!);
    }
    found.sort((x, y) => x - y);
    const wall = found[found.length >> 1] ?? 0;
    walls.set(part, wall);
    return wall;
  };
  /** The way along edges from the corners of a triangle to every point no further than `far`. */
  const wayFrom = (t: number, far: number): Map<number, number> => {
    const known = ways.get(t);
    if (known) return known;
    const done = new Map<number, number>(), open = new Map<number, number>([0, 1, 2].map((k) => [m.tp[3 * t + k], 0]));
    while (open.size) {
      let at = -1, least = Infinity;
      for (const [p, d] of open) if (d < least) { least = d; at = p; }
      open.delete(at);
      done.set(at, least);
      for (let i = m.fanStart[at]; i < m.fanStart[at + 1]; i++) for (let k = 0; k < 3; k++) {
        const q = m.tp[3 * m.fan[i] + k], d = least + distance(m.P[at], m.P[q]);
        if (d <= far && !done.has(q) && d < (open.get(q) ?? Infinity)) open.set(q, d);
      }
    }
    ways.set(t, done);
    return done;
  };
  const skip = (t: number, u: number, [p, q]: readonly [Vec3, Vec3]): boolean => {
    if (m.component[t] !== m.component[u]) return false;
    if (t === u || shares(m, t, u)) return true;
    const to = sub(q, p), one = dot(to, normalOf(m, t)), two = -dot(to, normalOf(m, u)), far = distance(p, q);
    // Into the solid on both sides: a wall lies between them.
    if (one <= 1e-9 * far && two <= 1e-9 * far && one + two < -1e-6 * far) return true;
    const limit = WALLS * Math.max(wallOf(m.part[t]), wallOf(m.part[u])), way = wayFrom(t, limit);
    let least = Infinity;
    // The way starts at corners, so what lies between them and the two places is taken off or put on, whichever is shorter.
    for (let k = 0; k < 3; k++) { const c = m.tp[3 * u + k], d = way.get(c); if (d !== undefined) least = Math.min(least, d + distance(m.P[c], q)); }
    return least < limit;
  };
  return { skip, wallOf };
}

/** How far apart two sides are on a mesh, for whoever measures and does not judge. Undefined when one of them has no surface. */
export function placesApart(subject: Pick<CheckSubject, 'mesh' | 'places'>, a: RuleSide, b: RuleSide): Apart | undefined { const m = prepare(subject.mesh); return apartIn(m, regionOf(m, subject, a), regionOf(m, subject, b)); }

// ---------------------------------------------------------------- what is covered

/** The triangles of a tree that come into a box. */
export function inBox({ bvh, ids }: { bvh: BoxTree; ids: Int32Array | null }, lo: Vec3, hi: Vec3, take: (t: number) => void): void {
  if (!bvh.nt) return;
  const apart = (b: Float64Array, i: number): boolean => b[6 * i] > hi[0] || b[6 * i + 3] < lo[0] || b[6 * i + 1] > hi[1] || b[6 * i + 4] < lo[1] || b[6 * i + 2] > hi[2] || b[6 * i + 5] < lo[2];
  const stack = [0];
  while (stack.length) {
    const n = stack.pop()!;
    if (apart(bvh.bounds, n)) continue;
    if (bvh.left[n] >= 0) { stack.push(bvh.left[n], bvh.left[n] + 1); continue; }
    for (let i = bvh.first[n]; i < bvh.first[n] + bvh.count[n]; i++) if (!apart(bvh.boxes, bvh.order[i])) take(ids ? ids[bvh.order[i]] : bvh.order[i]);
  }
}

/** How far a triangle lies from a point, along the line square to the surface there and measured square to the triangle: above 0 off the surface, below 0 under it. */
function opposite(m: Prepared, p: Vec3, n: Vec3, t: number, cos: number, has?: (t: number, w: Bary) => boolean): number | undefined {
  const k = normalOf(m, t), slant = dot(n, k);
  if (slant > -cos) return undefined;
  const [a, b, c] = [corner(m, t, 0), corner(m, t, 1), corner(m, t, 2)], x = dot(sub(a, p), k) / slant, q = add(p, scale(n, x));
  const w = [[b, c], [c, a], [a, b]].map(([d, e]) => dot(cross(sub(d, q), sub(e, q)), k)), all = w[0] + w[1] + w[2];
  if (!(all > 0) || w.some((y) => y < -1e-9 * all)) return undefined;
  if (has && !has(t, [w[0] / all, w[1] / all, w[2] / all])) return undefined;
  return -x * slant;
}

/** A covered piece: a polygon with how far along the part each of its corners lies. */
interface Patch { p: Vec3[]; s: number[] }
/** Stricter than a still: how much closer than asked `b` has to be to each triangle of `a`, mm, and pairs that don't count, as the one times the number of triangles plus the other. */
export interface Tight { less: ReadonlyMap<number, number>; unsure: ReadonlySet<number> }
export interface Cover {
  within: number;
  mm2: number;
  of: number;
  least?: { mm: number; along: number; at: Vec3 };
  open: OpenStretch[];
  /** Where it is worst: the emptiest station, or the middle of what is open. */
  at: Vec3;
  /** How far off `b` lies there, above 0 off the surface and below 0 under it, if it lies opposite at all. */
  off?: number;
  /** Another part that covers what `b` leaves open there. */
  by?: string;
  witnesses: number[];
}

function cover(m: Prepared, subject: Pick<CheckSubject, 'places' | 'along'>, rule: Pick<RuleDeclaration, 'a' | 'b' | 'gap' | 'width' | 'facing'>, tight?: Tight, keep?: Patch[]): Cover {
  const [a, b] = [regionOf(m, subject, rule.a), regionOf(m, subject, rule.b)], within = Math.max(MARKS.restingDepth, rule.gap ?? 0), reach = within + 1e-9, cos = Math.cos(((rule.facing ?? FACING) * Math.PI) / 180);
  const own = new Set(b.triangles), wide = (reach / cos) * 1.01, mesh = m.mesh;
  let whole = 0;
  for (const t of a.triangles) whole += m.area[t];
  const fine = Math.sqrt((2 * whole) / PIECES), longest = (p: readonly Vec3[]): number => Math.max(distance(p[0], p[1]), distance(p[1], p[2]), distance(p[2], p[0]));
  // How far along a place of a triangle lies, by its address there. Corners of the mesh are asked for often, so they are kept.
  const far = new Map<number, readonly [number, number] | undefined>(), alongAt = (t: number, w: Bary): readonly [number, number] | undefined => {
    const v = [0, 1, 2].map((k) => mesh.indices[3 * t + k]), one = w.findIndex((x) => x === 1), chart = mesh.vertexChart[v[0]], part = mesh.vertexPart[v[0]];
    if (chart === NO_CHART || !subject.along) return undefined;
    if (one >= 0 && far.has(v[one])) return far.get(v[one]);
    const uv = [0, 1].map((c) => Math.min(1, Math.max(0, w[0] * mesh.uv[2 * v[0] + c] + w[1] * mesh.uv[2 * v[1] + c] + w[2] * mesh.uv[2 * v[2] + c]))), got = subject.along(m.names[part], mesh.parts[part].charts[chart].id, uv[0], uv[1]);
    if (one >= 0) far.set(v[one], got);
    return got;
  };
  const covered: Patch[] = [], bare: { p: Vec3; n: Vec3; t: number; s?: number; mm2: number }[] = [];
  let mm2 = 0, of = 0, from = Infinity, to = -Infinity, perMm = 1;
  const areaOf = (p: readonly Vec3[]): number => { let sum = 0; for (let i = 1; i + 1 < p.length; i++) { const c = cross(sub(p[i], p[0]), sub(p[i + 1], p[0])); sum += Math.sqrt(dot(c, c)) / 2; } return sum; };
  /** What of a piece has a property, as a polygon: cut between corners that differ. */
  const cutTo = (w: readonly Bary[], has: (w: Bary) => boolean): Bary[] => w.flatMap((p, i) => {
    const q = w[(i + 1) % w.length], [one, two] = [has(p), has(q)];
    if (one === two) return one ? [p] : [];
    let lo = 0, hi = 1;
    for (let k = 0; k < HALVINGS; k++) { const c = (lo + hi) / 2; if (has(between(p, q, c)) === one) lo = c; else hi = c; }
    return one ? [p, between(p, q, lo)] : [between(p, q, hi)];
  });
  for (const t of a.triangles) {
    const n = normalOf(m, t), P = [0, 1, 2].map((k) => corner(m, t, k)), near: number[] = [], s = alongAt(t, CORNERS[0]), at = (w: Bary): Vec3 => pointIn(m, t, w), alongOf = (w: Bary): number => alongAt(t, w)![1];
    inBox(m.tree(), [0, 1, 2].map((k) => Math.min(P[0][k], P[1][k], P[2][k]) - wide) as unknown as Vec3, [0, 1, 2].map((k) => Math.max(P[0][k], P[1][k], P[2][k]) + wide) as unknown as Vec3, (u) => { if (own.has(u) && u !== t && dot(n, normalOf(m, u)) <= -cos && !tight?.unsure.has(t * m.nt + u)) near.push(u); });
    const allowed = reach - (tight?.less.get(t) ?? 0);
    if (s && s[0] > 1e-3) perMm = s[0] / s[1];
    const covers = (list: readonly number[], w: Bary): boolean => { const p = at(w); return list.some((u) => { const d = opposite(m, p, n, u, cos, b.has); return d !== undefined && Math.abs(d) <= allowed; }); };
    const size = near.length ? Math.max(fine, near.reduce((sum, u) => sum + longest([corner(m, u, 0), corner(m, u, 1), corner(m, u, 2)]), 0) / near.length) : Infinity;
    const look = (w: readonly [Bary, Bary, Bary], left: number, among: readonly number[]): void => {
      const box = w.map(at), list = among.length < 5 ? among : among.filter((u) => [0, 1, 2].every((k) => m.boxes[6 * u + k] <= Math.max(box[0][k], box[1][k], box[2][k]) + wide && m.boxes[6 * u + 3 + k] >= Math.min(box[0][k], box[1][k], box[2][k]) - wide));
      if (left > 0 && (list.length || a.partly.has(t))) { for (const q of halves(w)) look(q, left - 1, list); return; }
      const isCovered = (q: Bary): boolean => covers(list, q);
      const mine = a.partly.has(t) ? cutTo(w, (q) => a.has(t, q)) : [...w];
      if (mine.length < 3) return;
      const p = mine.map(at), area = areaOf(p);
      of += area;
      if (s) for (const q of mine) { const x = alongOf(q); from = Math.min(from, x); to = Math.max(to, x); }
      const got = list.length ? cutTo(mine, isCovered) : [];
      let full = 0;
      if (got.length > 2) { const q = got.map(at); full = areaOf(q); mm2 += full; covered.push({ p: q, s: s ? got.map(alongOf) : [] }); keep?.push(covered.at(-1)!); }
      if (area - full > 0.01 * area) {
        const c = scale(mine.reduce<Vec3>((sum, q) => add(sum, q), [0, 0, 0]), 1 / mine.length) as Bary;
        if (!full || !isCovered(c)) bare.push({ p: at(c), n, t, mm2: area - full, ...(s ? { s: alongOf(c) } : {}) });
      }
    };
    // One look closer than the corners, always, so that something small on a large triangle is seen.
    look(CORNERS, near.length ? Math.min(DEEPEST, Math.max(1, Math.ceil(Math.log2(longest(P) / size)))) : a.partly.has(t) ? SPLITS : 0, near);
  }

  // ---- along the place
  const runs = to > from, asked = rule.width ?? 0, weld = 1e-6 + 0.1 * fine;
  /** The widest unbroken run of what is covered at a station, and its middle. */
  const widthAt = (x: number): { mm: number; at?: Vec3 } => {
    const lines: [Vec3, Vec3][] = [];
    for (const { p, s } of covered) {
      const ends: Vec3[] = [];
      for (let i = 0; i < p.length; i++) { const j = (i + 1) % p.length; if (s[i] < x !== s[j] < x) ends.push(add(p[i], scale(sub(p[j], p[i]), (x - s[i]) / (s[j] - s[i])))); }
      if (ends.length === 2) lines.push([ends[0], ends[1]]);
    }
    const group = lines.map((_, i) => i), top = (i: number): number => { while (group[i] !== i) i = group[i]; return i; };
    for (let i = 0; i < lines.length; i++) for (let j = 0; j < i; j++) if (lines[i].some((p) => lines[j].some((q) => distance(p, q) <= weld))) group[top(i)] = top(j);
    const sum = new Map<number, { mm: number; at: Vec3 }>();
    lines.forEach(([p, q], i) => { const g = top(i), d = distance(p, q), known = sum.get(g) ?? { mm: 0, at: [0, 0, 0] as Vec3 }; sum.set(g, { mm: known.mm + d, at: add(known.at, scale(mid(p, q), d)) }); });
    let best: { mm: number; at?: Vec3 } = { mm: 0 };
    for (const { mm, at } of sum.values()) if (mm > best.mm) best = { mm, at: scale(at, 1 / mm) };
    return best;
  };
  const open: OpenStretch[] = [];
  let least: Cover['least'], worst: number | undefined;
  if (runs) {
    const isOpen = (x: number): boolean => { const { mm } = widthAt(x); return mm < asked - 1e-6 || !(mm > 0); }, station = (i: number): number => from + ((i + 0.5) / STATIONS) * (to - from);
    let start: number | undefined, was = false;
    const border = (x: number, y: number, first: boolean): number => { for (let i = 0; i < 10; i++) { const c = (x + y) / 2; if (isOpen(c) === first) x = c; else y = c; } return (x + y) / 2; };
    const stretch = (x: number, y: number): void => { open.push({ from: x * perMm, to: y * perMm, mm: y - x }); };
    for (let i = 0; i < STATIONS; i++) {
      const x = station(i), { mm, at } = widthAt(x), now = mm < asked - 1e-6 || !(mm > 0);
      if (!least || mm < least.mm) { worst = x; least = { mm, along: x * perMm, at: at ?? nearest(bare, x)?.p ?? centroidOf(m, a.triangles[0]) }; }
      if (now && !was) start = i ? border(station(i - 1), x, false) : from;
      if (!now && was) stretch(start!, border(station(i - 1), x, true));
      was = now;
    }
    if (was) stretch(start!, to);
    // Of many stations that are as empty, the middle of the longest stretch says the most.
    const [longest] = [...open].sort((x, y) => y.mm - x.mm), x = longest && (longest.from + longest.to) / 2 / perMm;
    if (longest && widthAt(x).mm <= least!.mm + 1e-6) { worst = x; least = { ...least!, along: x * perMm, at: nearest(bare, x)?.p ?? least!.at }; }
  }

  // ---- what lies there instead
  // Where it is worst: about the emptiest station, or all that is open.
  const beside = worst === undefined ? bare : bare.filter((q) => q.s !== undefined && Math.abs(q.s - worst!) <= (to - from) / STATIONS), looked = beside.length ? beside : bare, off: { d: number; p: Vec3; t: number }[] = [], by = new Map<number, number>(), behind = !!rule.a.parts;
  const spot = looked.length ? looked[looked.length >> 1] : { p: a.triangles.length ? centroidOf(m, a.triangles[0]) : ([0, 0, 0] as Vec3), t: a.triangles[0] ?? 0 };
  const mine = new Set(a.triangles.length ? [m.part[a.triangles[0]]] : []);
  for (let i = 0; i < looked.length; i += Math.max(1, Math.ceil(looked.length / SAMPLES))) {
    const { p, n, t } = looked[i], [lo, hi] = [-LOOKED, LOOKED].map((x) => add(p, scale(n, x)));
    let best: number | undefined, other: number | undefined;
    inBox(m.tree(), [0, 1, 2].map((k) => Math.min(lo[k], hi[k])) as unknown as Vec3, [0, 1, 2].map((k) => Math.max(lo[k], hi[k])) as unknown as Vec3, (u) => {
      const d = opposite(m, p, n, u, cos, own.has(u) ? b.has : undefined);
      if (d === undefined || u === t) return;
      if (own.has(u)) { if (Math.abs(d) <= LOOKED && (best === undefined || Math.abs(d) < Math.abs(best))) best = d; } else if (!mine.has(m.part[u]) && Math.abs(d) <= reach) other = m.part[u];
    });
    if (best !== undefined && Math.abs(best) > reach) off.push({ d: best, p, t });
    // Of a whole part most sides face elsewhere: only where `b` lies across does something else take its place.
    if (other !== undefined && (best !== undefined || !behind)) by.set(other, (by.get(other) ?? 0) + 1);
  }
  off.sort((x, y) => x.d - y.d);
  const middle = off[off.length >> 1], [first] = [...by].sort((x, y) => y[1] - x[1]);
  return { within, mm2, of, ...(least ? { least } : {}), open, at: middle?.p ?? least?.at ?? spot.p, ...(middle ? { off: middle.d } : {}), ...(first ? { by: m.names[first[0]] } : {}), witnesses: capWitnesses([middle?.t ?? spot.t]) };
}
const nearest = <T extends { s?: number }>(list: readonly T[], x: number): T | undefined => list.reduce<T | undefined>((best, q) => (q.s !== undefined && (!best || Math.abs(q.s - x) < Math.abs(best.s! - x)) ? q : best), undefined);

/** The same, stricter, with the area and the way round each piece that is covered. */
export function coverOver(m: Prepared, subject: CheckSubject, rule: RuleDeclaration, tight: Tight): { cover: Cover; pieces: { mm2: number; round: number }[] } {
  const keep: Patch[] = [], got = cover(m, subject, rule, tight, keep);
  return { cover: got, pieces: keep.map(({ p }) => { let twice: Vec3 = [0, 0, 0]; for (let i = 1; i + 1 < p.length; i++) twice = add(twice, cross(sub(p[i], p[0]), sub(p[i + 1], p[0]))); return { mm2: Math.sqrt(dot(twice, twice)) / 2, round: p.reduce((sum, x, i) => sum + distance(x, p[(i + 1) % p.length]), 0) }; }) };
}

/** What of `a` is covered by `b`, for whoever measures and does not judge. */
export const coverOf = (subject: CheckSubject, rule: Parameters<typeof cover>[2]): Cover => cover(prepare(subject.mesh), subject, rule);

// ---------------------------------------------------------------- the verdict

/** Faults in what the subject says about its rules. */
function ruleIssues(m: Prepared, { rules, places }: CheckSubject): Issue[] {
  const issues: Issue[] = [], fail = (message: string): void => { issues.push({ code: 'bad-declaration', message, parts: [] }); };
  if (!Array.isArray(rules)) { fail('rules must be a list'); return issues; }
  const known = new Set((places ?? []).map((p) => p?.id)), sound = (s: RuleSide | undefined): boolean => !!s && ((Array.isArray(s.places) && s.places.length > 0 && s.places.every((p) => known.has(p))) !== (Array.isArray(s.parts) && s.parts.length > 0 && s.parts.every((p) => m.partIndex.has(p))));
  for (const r of rules as (RuleDeclaration | undefined)[]) {
    if (!r || typeof r.name !== 'string' || !['never', 'may', 'must'].includes(r.is) || !sound(r.a) || !sound(r.b)) { fail(`the rule '${String(r?.name)}' does not name two sides of the mesh and what holds between them`); continue; }
    for (const k of ['gap', 'width', 'area', 'facing'] as const) if (r[k] !== undefined && !(Number.isFinite(r[k]) && r[k]! >= 0 && (k !== 'facing' || r[k]! < 90))) fail(`the rule '${r.name}' has no sound ${k}`);
  }
  return issues;
}

const say = (x: number): string => String(Number(x.toPrecision(4)));

/** The rules that hold at this moment. What is asked for only during a clip is allowed at other times. */
const now = (rules: readonly RuleDeclaration[]): RuleDeclaration[] => rules.filter((r) => !r.during || r.is !== 'never').map(({ during, width, area, ...r }) => (during ? { ...r, is: 'may' } : { ...r, ...(width === undefined ? {} : { width }), ...(area === undefined ? {} : { area }) }));

/** Judges every rule of a mesh that stands still, or of one frame. */
export function rulesItem(m: Prepared, subject: CheckSubject, hits: Hits, contacts: readonly ContactFinding[]): { item: CheckItem; findings: RuleFinding[] } {
  const wrong = ruleIssues(m, subject), findings: RuleFinding[] = [], issues: Issue[] = [...wrong], rules = wrong.length ? [] : now(subject.rules!);
  const partsOf = (s: RuleSide): string[] => s.parts?.slice() ?? [...new Set(s.places!.map((id) => subject.places!.find((p) => p.id === id)!.part))];
  let undecided = false;
  for (const r of rules) {
    const f: RuleFinding = { rule: r.name, is: r.is, a: r.a.name, b: r.b.name, state: 'kept' }, [one, two] = [partsOf(r.a), partsOf(r.b)], parts = [...new Set([...one, ...two])];
    const broken = (message: string, more: Partial<Issue>): void => { f.state = 'broken'; issues.push({ code: 'rule-broken', message: `Rule '${r.name}': ${message}`, parts, ...more }); };
    findings.push(f);
    const [a, b] = [regionOf(m, subject, r.a), regionOf(m, subject, r.b)], empty = !a.triangles.length ? r.a.name : !b.triangles.length ? r.b.name : undefined;
    if (empty) { undecided = true; f.state = 'broken'; issues.push({ code: 'rule-unresolved', message: `Rule '${r.name}': '${empty}' has no triangle on this mesh.`, parts, hint: 'Widen the place, or ask for more vertices.' }); continue; }
    if (r.is === 'never') {
      const gap = r.gap ?? 0, got = apartIn(m, a, b, gap);
      if (got) f.apartMm = got.mm;
      if (got && (got.mm <= NEAR_MM || got.mm < gap - NEAR_MM)) {
        const deep = contacts.filter((c) => (one.includes(c.a) && two.includes(c.b)) || (one.includes(c.b) && two.includes(c.a))).reduce((d, c) => Math.max(d, c.depth), 0);
        broken(got.mm <= NEAR_MM ? `'${r.a.name}' and '${r.b.name}' ${deep > MARKS.restingDepth ? `run ${say(deep)} mm deep into` : 'touch'} each other, and they must never touch${gap ? `, with at least ${say(gap)} mm between them` : ''}.` : `'${r.a.name}' and '${r.b.name}' lie ${say(got.mm)} mm apart, and at least ${say(gap)} mm has to stay between them.`,
          { at: got.at[0], observed: got.mm, limit: gap, unit: 'mm', witnesses: capWitnesses([...got.triangles]) });
      }
      continue;
    }
    // ---- may, and what must rest may rest
    const ids = [r.a.places ?? [], r.b.places ?? []], met = contacts.filter((c) => (c.places ? ids.every((l, i) => l.includes(c.places![i])) || ids.every((l, i) => l.includes(c.places![1 - i])) : (one.includes(c.a) && two.includes(c.b)) || (one.includes(c.b) && two.includes(c.a))));
    const fault = met.find((c) => c.state === 'fault');
    if (fault) broken(`'${r.a.name}' and '${r.b.name}' ${fault.depth > MARKS.restingDepth ? `run into each other, at least ${say(fault.depth)} mm deep. Resting on each other goes no deeper than ${MARKS.restingDepth} mm.` : 'touch where or how they may not.'} See the finding on ${fault.places ? 'these places' : 'these parts'} for where.`, { observed: fault.depth, limit: MARKS.restingDepth, unit: 'mm' });
    if (r.only) {
      const [inA, inB, partA, partB] = [new Set(a.triangles), new Set(b.triangles), new Set(one.map((p) => m.partIndex.get(p))), new Set(two.map((p) => m.partIndex.get(p)))];
      // Another rule between the same parts may allow it there.
      const others = rules.filter((q) => q !== r && q.is !== 'never' && [partsOf(q.a), partsOf(q.b)].flat().every((p) => parts.includes(p))).map((q) => [new Set(regionOf(m, subject, q.a).triangles), new Set(regionOf(m, subject, q.b).triangles)] as const);
      for (let i = 0; i < hits.data.length; i += 3) {
        const [s, t] = [hits.data[i], hits.data[i + 1]], [p, q] = partA.has(m.part[s]) && partB.has(m.part[t]) ? [s, t] : [t, s];
        if (hits.data[i + 2] === HIT.near || !partA.has(m.part[p]) || !partB.has(m.part[q]) || (inA.has(p) && inB.has(q)) || others.some(([x, y]) => (x.has(p) && y.has(q)) || (x.has(q) && y.has(p)))) continue;
        broken(`'${m.names[m.part[p]]}' and '${m.names[m.part[q]]}' touch outside '${inA.has(p) ? r.b.name : r.a.name}', and may do so only where a rule says.`, { at: meetingPoint(m, s, t), witnesses: capWitnesses([s, t]), hint: 'Widen that place, or let the two parts rest on each other anywhere with the operation contact.' });
        break;
      }
    }
    if (r.is === 'may') continue;
    const c = cover(m, subject, r), low = c.least && r.width !== undefined && c.least.mm < r.width - NEAR_MM;
    Object.assign(f, { withinMm: c.within, coveredMm2: c.mm2, ofMm2: c.of, ...(c.least ? { leastWidth: c.least } : {}), ...(c.open.length ? { open: c.open } : {}) });
    const none = !(c.mm2 > 0), [longest] = [...c.open].sort((x, y) => y.mm - x.mm);
    if (r.width !== undefined && !c.least && !none) { undecided = true; f.state = 'broken'; issues.push({ code: 'rule-unresolved', message: `Rule '${r.name}': '${r.a.name}' has no length to measure a width along.`, parts }); }
    if (!none && !low && !(r.area !== undefined && c.mm2 < r.area)) continue;
    const there = [c.off !== undefined ? `There '${r.b.name}' lies ${say(Math.abs(c.off))} mm ${c.off > 0 ? 'away from it' : 'deep in it'}.` : `There '${r.b.name}' does not lie opposite it within ${LOOKED} mm.`, ...(c.by ? [`'${c.by}' covers it instead.`] : [])].join(' ');
    const base = { at: c.at, witnesses: c.witnesses }, opened = longest ? ` Open for ${say(longest.mm)} mm, from ${say(longest.from)} to ${say(longest.to)} along it.` : '';
    if (none) broken(`'${r.b.name}' has to rest on '${r.a.name}', and covers nothing of it within ${say(c.within)} mm. ${there}`, { ...base, ...(c.off === undefined ? {} : { observed: Math.abs(c.off), limit: c.within, unit: 'mm' as const }) });
    else if (low) broken(`'${r.b.name}' covers '${r.a.name}' only ${say(c.least!.mm)} mm wide at ${say(c.least!.along)} along it, and at least ${say(r.width!)} mm is asked for.${opened} ${there}`, { ...base, observed: c.least!.mm, limit: r.width, unit: 'mm' });
    else broken(`'${r.b.name}' covers ${say(c.mm2)} mm2 of '${r.a.name}', and at least ${say(r.area!)} mm2 is asked for.${opened} ${there}`, { ...base, observed: c.mm2, limit: r.area });
  }
  const measured = { rules: rules.length, broken: findings.filter((f) => f.state === 'broken').length };
  return { item: { name: 'rules', outcome: wrong.length || issues.some((i) => i.code === 'rule-broken') ? 'fail' : undecided ? 'unresolved' : 'pass', measured, issues }, findings };
}
