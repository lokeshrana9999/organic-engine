// Two named places of one part, or of two parts grown together, that rest on each other.
//
// Everywhere else one surface may not touch itself. A pair of triangles is excused only when one lies wholly in the first
// place of a touch and the other wholly in the second, and when the two places are shown to be a rest: by the argument
// of interval-contact.ts, which needs no inside and so does not mind that both belong to one closed surface. The
// triangles of both can be moved apart by no more than the resting mark in total, are then strictly clear of each
// other, and the move is too short to undo anything but a rest. A still mesh is a motion that stands still.
//
// A place that is not shown to rest is a fault where a point of one surface is found deeper than the mark under the
// other, and undecided otherwise.
import { MARKS, NO_CHART } from '../contract/types.ts';
import type { CheckSubject, ContactFinding, Issue, Mesh, PlaceArea, TouchDeclaration, Vec2, Vec3 } from '../contract/types.ts';
import { closestOnTriangle } from '../../vendor/study/gasket/inspect/distance.js';
import { winding as windingAt } from './bodies.ts';
import { forEachNear } from '../../vendor/study/gasket/inspect/bvh.js';
import { HIT, findHits, meetingPoint, type Hits } from './crossings.ts';
import { distanceOfTriangles } from './distance.ts';
import { buildMovingMesh, edgeLookup, pointAt, windingsOf, type MovingMesh, type Point } from './interval-body.ts';
import { PARTNER_REACH, certifyContact, type ContactGroup, type ContactResult, type Work } from './interval-contact.ts';
import { MovingBvh, PairTimeline, commonDirections, floorOf } from './interval-pair.ts';
import { NEAR_MM, capWitnesses, centroidOf, corner, normalOf, prepare, type Prepared } from './prepare.ts';
import { commonLine, headingUnder, wayOut } from './through.ts';
import { add, cross, distance, dot, scale, sub, unit } from './vec.ts';

/** How far off an outline, in u and v, a vertex still counts as lying on it. */
const ON_LINE = 1e-9;
/** Crossing lines looked at for depth, and the first step down from them, in resting marks. Each further step is twice as long. */
const LINES = 600, FIRST_STEP = 1.5;
/** Time pieces the still check spends on one pair of places before it gives up. */
const PIECES = 2_000_000;

/** One declared touch on one mesh. */
export interface Touch {
  a: string;
  b: string;
  /** Index of the part each place is on. Two that differ are grown together. */
  parts: readonly [number, number];
  /** For each triangle of the mesh, how many of its corners lie in the first and in the second place. */
  inA: Uint8Array;
  inB: Uint8Array;
}

/** 1 for a triangle of the first place, 2 for one of the second, 0 for any other. One that lies in both belongs to neither. */
export const sideOf = (x: Touch, t: number): 0 | 1 | 2 => (x.inA[t] === 3 ? (x.inB[t] === 3 ? 0 : 1) : x.inB[t] === 3 ? 2 : 0);

/** Faults in what the subject says about places. */
export function placeIssues({ mesh, places, touches, joins }: Pick<CheckSubject, 'mesh' | 'places' | 'touches' | 'joins'>): Issue[] {
  if (places === undefined && touches === undefined) return [];
  const issues: Issue[] = [], fail = (message: string, parts: string[] = []): void => { issues.push({ code: 'bad-declaration', message, parts }); };
  if ((places !== undefined && !Array.isArray(places)) || (touches !== undefined && !Array.isArray(touches))) { fail('places and touches must be lists'); return issues; }
  const known = new Map<string, string>();
  for (const p of places ?? []) {
    const part = mesh.parts.find((x) => x.name === p?.part);
    if (!part || typeof p.id !== 'string' || known.has(p.id)) { fail(`a place needs a name of its own and a part of the mesh, got '${String(p?.id)}' on '${String(p?.part)}'`, [String(p?.part)]); continue; }
    known.set(p.id, p.part);
    const sound = Array.isArray(p.areas) && p.areas.every((a: PlaceArea['areas'][number]) => part.charts.some((c) => c.id === a?.chart) && (a.outline === undefined || (Array.isArray(a.outline) && a.outline.length > 2 && a.outline.every((q: Vec2) => Array.isArray(q) && q.length === 2 && q.every(Number.isFinite)))));
    if (!sound) fail(`place '${p.id}' has an area that is no closed outline on a chart of its part`, [p.part]);
  }
  for (const t of touches ?? []) if (!t || t.a === t.b || !known.has(t.a) || !oneSurface(joins, known.get(t.a), known.get(t.b))) fail(`a touch must name two different places of one part, or of two that are grown together, got '${String(t?.a)}' and '${String(t?.b)}'`);
  return issues;
}

/** Are two parts one surface, by themselves or through others they are grown together with? */
function oneSurface(joins: CheckSubject['joins'], a?: string, b?: string): boolean {
  const found = new Set([a]);
  for (const x of found) for (const j of Array.isArray(joins) ? joins : []) if (j?.a === x) found.add(j.b); else if (j?.b === x) found.add(j.a);
  return b !== undefined && found.has(b);
}

/** The touches of a subject whose places have no faults, with the triangles in each place. */
export function touchesOf({ mesh, places = [], touches = [] }: Pick<CheckSubject, 'mesh' | 'places' | 'touches'>): Touch[] {
  const count = new Map<string, Uint8Array>();
  const within = (id: string): Uint8Array => {
    const known = count.get(id);
    if (known) return known;
    const place = places.find((p) => p.id === id)!, part = mesh.parts.findIndex((p) => p.name === place.part), { charts } = mesh.parts[part];
    const areas = place.areas.map(({ chart, outline }) => ({ chart: charts.findIndex((c) => c.id === chart), outline }));
    const inside = Uint8Array.from(mesh.vertexPart, (p, v) => +(p === part && mesh.vertexChart[v] !== NO_CHART && areas.some((a) => a.chart === mesh.vertexChart[v] && (!a.outline || holds(a.outline, mesh.uv[2 * v], mesh.uv[2 * v + 1])))));
    const out = Uint8Array.from(mesh.trianglePart, (p, t) => (p === part ? inside[mesh.indices[3 * t]] + inside[mesh.indices[3 * t + 1]] + inside[mesh.indices[3 * t + 2]] : 0));
    count.set(id, out);
    return out;
  };
  const partOf = (id: string): number => mesh.parts.findIndex((p) => p.name === places.find((q) => q.id === id)!.part);
  return touches.map(({ a, b }) => ({ a, b, parts: [partOf(a), partOf(b)], inA: within(a), inB: within(b) }));
}

/** Does a closed polygon hold a point, its border included? */
export function holds(outline: readonly Vec2[], u: number, v: number): boolean {
  let odd = false;
  for (let i = 0, j = outline.length - 1; i < outline.length; j = i++) {
    const [a, b] = outline[i], [c, d] = outline[j], x = c - a, y = d - b, l = x * x + y * y, s = l > 0 ? Math.min(1, Math.max(0, ((u - a) * x + (v - b) * y) / l)) : 0;
    if (Math.hypot(u - a - s * x, v - b - s * y) <= ON_LINE) return true;
    if (b > v !== d > v && u < ((v - b) * x) / y + a) odd = !odd;
  }
  return odd;
}

// ---------------------------------------------------------------- the certificate

/** The touch that a pair of welded triangles belongs to, with the triangle of its first place in front. */
export function pairIn(m: MovingMesh, touches: readonly Touch[], i: number, j: number): { touch: number; a: number; b: number } | undefined {
  for (let k = 0; k < touches.length; k++) {
    const s = sideOf(touches[k], m.source[i]), t = s && sideOf(touches[k], m.source[j]);
    if (s && t && s !== t) return s === 1 ? { touch: k, a: i, b: j } : { touch: k, a: j, b: i };
  }
  return undefined;
}

/**
 * For the triangles of the parts named, the others of the same body that may be the far side of the wall they are on. Two
 * places that rest on each other also lie close and face each other, with air between them or a hair of overlap; they are
 * left out unless there is solid between them at either end of the motion.
 */
export function partnersIn(m: MovingMesh, bvh: InstanceType<typeof MovingBvh>, resting: ReadonlySet<number>, touches: readonly Touch[]): Map<number, number[]> {
  const partners = new Map<number, number[]>(), known = new Map<number, (p: Point) => number>();
  const wraps = (body: number, u: 0 | 1): ((p: Point) => number) => { const key = 2 * body + u; let got = known.get(key); if (!got) known.set(key, got = windingsOf(m.bodies[body].triangles, (t, k) => pointAt(m.p0, m.p1, m.indices[3 * t + k], u))); return got; };
  bvh.forEachPair(PARTNER_REACH + 1.25 * floorOf(m.p0, m.p1), (i, j) => {
    if (m.part[i] !== m.part[j] && m.bodyOf[i] !== m.bodyOf[j]) return;
    if (!resting.has(m.part[i]) && !resting.has(m.part[j])) return;
    if (touches.length && pairIn(m, touches, i, j) && !solidBetween(m, i, j, 0, wraps) && !solidBetween(m, i, j, 1, wraps)) return;
    for (const [t, x] of [[i, j], [j, i]]) {
      const near = partners.get(t);
      if (near) near.push(x); else partners.set(t, [x]);
    }
  });
  return partners;
}

/**
 * Is there one layer of solid between two triangles that face away from each other, where one lies right across from the
 * other? Between two that rest on each other there is none, and where they sink in there are two. Where neither lies across
 * from the other no wall runs from one to the other, and those that the wall does run between say so.
 */
function solidBetween(m: MovingMesh, i: number, j: number, u: 0 | 1, wraps: (body: number, u: 0 | 1) => (p: Point) => number): boolean {
  const at = (t: number, k: number): Point => pointAt(m.p0, m.p1, m.indices[3 * t + k], u), [A, B] = [i, j].map((t) => [at(t, 0), at(t, 1), at(t, 2)] as [Vec3, Vec3, Vec3]);
  const n = unit(cross(sub(A[1], A[0]), sub(A[2], A[0]))), k = unit(cross(sub(B[1], B[0]), sub(B[2], B[0])));
  if (dot(n, k) >= 0) return true;
  const way = unit(sub(n, k)), side = unit(cross(way, Math.abs(way[0]) < 0.6 ? [1, 0, 0] : [0, 1, 0])), other = cross(way, side), flat = (p: Vec3): [number, number] => [dot(p, side), dot(p, other)];
  // What of the first lies across from the second, seen along the way between them.
  let shared = A.map(flat);
  const [p, q, r] = B.map(flat), turn = Math.sign((q[0] - p[0]) * (r[1] - p[1]) - (q[1] - p[1]) * (r[0] - p[0]));
  for (const [a, b] of [[p, q], [q, r], [r, p]]) {
    const off = ([x, y]: [number, number]): number => turn * ((b[0] - a[0]) * (y - a[1]) - (b[1] - a[1]) * (x - a[0]));
    shared = shared.flatMap((c, l) => {
      const d = shared[(l + 1) % shared.length], [e, f] = [off(c), off(d)], cut = e / (e - f);
      return [...(e >= 0 ? [c] : []), ...((e > 0 && f < 0) || (e < 0 && f > 0) ? [[c[0] + cut * (d[0] - c[0]), c[1] + cut * (d[1] - c[1])] as [number, number]] : [])];
    });
  }
  if (shared.length < 3) return false;
  const height = (o: Vec3, normal: Vec3, [x, y]: [number, number]): number => (dot(o, normal) - x * dot(side, normal) - y * dot(other, normal)) / dot(way, normal);
  const middle: [number, number] = [0, 1].map((l) => shared.reduce((sum, c) => sum + c[l], 0) / shared.length) as [number, number];
  let most = -1, spot: Vec3 = A[0];
  // Drawn in a little, to keep off the edges of either.
  for (const c of shared) {
    const x: [number, number] = [middle[0] + 0.9 * (c[0] - middle[0]), middle[1] + 0.9 * (c[1] - middle[1])], [g, h] = [height(A[0], n, x), height(B[0], k, x)];
    if (Math.abs(g - h) > most) { most = Math.abs(g - h); spot = add(add(scale(side, x[0]), scale(other, x[1])), scale(way, (g + h) / 2)); }
  }
  return wraps(m.bodyOf[i], u)(spot as unknown as Point) === 1;
}

/** Judges one touch on a mesh that stands still. */
function certifyStill(m: MovingMesh, touches: readonly Touch[], wanted: ReadonlySet<number>): Map<number, ContactResult | undefined> {
  const directions = commonDirections(m.p0, m.p1, m.indices), bvh = new MovingBvh(m.p0, m.p1, m.indices, directions), groups = new Map<number, ContactGroup>(), out = new Map<number, ContactResult | undefined>();
  const own = touches.filter((_, k) => wanted.has(k)), partners = partnersIn(m, bvh, new Set(own.flatMap((x) => x.parts)), touches);
  bvh.forEachPair(MARKS.restingDepth + 1.25 * floorOf(m.p0, m.p1), (i, j) => {
    const p = pairIn(m, touches, i, j);
    if (!p || !wanted.has(p.touch)) return;
    const g = groups.get(p.touch), [partA, partB] = touches[p.touch].parts;
    if (g) g.pairs.push(p.a, p.b); else groups.set(p.touch, { partA, partB, pairs: [p.a, p.b] });
  });
  const timeline = new PairTimeline(m.p0, m.p1, m.indices, directions, edgeLookup(m.indices, m.p0.length / 3));
  for (const [k, group] of groups) {
    let left = PIECES;
    const spent = new Error('work limit'), work: Work = { spend(n) { left -= n; if (left < 0) throw spent; } };
    try { out.set(k, certifyContact(m, group, 1, work, timeline, partners)); } catch (error) { if (error !== spent) throw error; out.set(k, undefined); }
  }
  return out;
}

// ---------------------------------------------------------------- depth

export interface Deepest { depth: number; at?: Vec3; triangles: number[] }

/** The deepest point found of one place under the surface of the other. A lower bound: it only looks down from the lines where they cross. */
export function touchDepth(m: Prepared, x: Touch, hits: Hits): Deepest {
  const lines: [number, number][] = [], best: Deepest = { depth: 0, triangles: [] }, triangles: [number[], number[]] = [[], []];
  for (let i = 0; i < hits.data.length; i += 3) { const [s, t] = [hits.data[i], hits.data[i + 1]], one = sideOf(x, s), two = one && sideOf(x, t); if (one && two && one !== two && hits.data[i + 2] !== HIT.near) lines.push([s, t]); }
  if (!lines.length) return best;
  for (let t = 0; t < m.nt; t++) { const s = sideOf(x, t); if (s && !m.degenerate[t]) triangles[s - 1].push(t); }
  // Inside and outside belong to the whole surface that the two places are on.
  const surface = new Set<number>(), whole = new Set<number>();
  for (let t = 0; t < m.nt; t++) if (sideOf(x, t)) surface.add(m.component[t]);
  for (let t = 0; t < m.nt; t++) if (surface.has(m.component[t])) whole.add(m.part[t]);
  const parts = [...whole];
  /** Distance to the surface of a place, or 0 as soon as it is no more than what is known already. */
  const under = (p: Vec3, side: 1 | 2): number => {
    let least = Infinity;
    for (const t of triangles[side - 1]) {
      let box = 0;
      for (let k = 0; k < 3; k++) box += Math.max(0, m.boxes[6 * t + k] - p[k], p[k] - m.boxes[6 * t + 3 + k]) ** 2;
      if (box >= least * least) continue;
      least = Math.min(least, distance(p, closestOnTriangle(p, corner(m, t, 0), corner(m, t, 1), corner(m, t, 2)) as Vec3));
      if (least <= best.depth) return 0;
    }
    return least;
  };
  for (let i = 0; i < lines.length; i += Math.max(1, Math.ceil(lines.length / LINES))) for (const [t, u] of [lines[i], [lines[i][1], lines[i][0]]]) {
    const line = commonLine(m, t, u);
    if (!line) continue;
    const way = headingUnder(m, t, u, line.along), { end } = wayOut(m, t, line.start, way), other = sideOf(x, u) as 1 | 2;
    for (let step = FIRST_STEP * MARKS.restingDepth, last = false; !last; step *= 2) {
      last = step >= end;
      const p = add(line.start, scale(way, last ? end * (1 - 1e-9) : step)), w = windingAt(m, parts, p, t);
      if (typeof w !== 'number') continue;
      if (w < 1) break; // out again on the far side, or never under
      const depth = under(p, other);
      if (depth > best.depth && Number.isFinite(depth)) Object.assign(best, { depth, at: p, triangles: [t, u] });
    }
  }
  return best;
}

/**
 * A rest speaks for the triangles that meet. What lies between those meets nothing, and may still be under the surface: a knob on one
 * of the places that ends inside the other. Cut along the triangles that cross, the surface falls into patches that are wholly in or
 * wholly out. Of one that is in, everything has to lie within the resting mark of what lies around the patch. Gives back the deepest
 * point found that does not, with the triangle it is on.
 */
function buried(m: Prepared, touches: readonly Touch[], hits: Hits): { triangle: number; near: number; depth: number; at: Vec3 } | undefined {
  const surface = new Set<number>(), whole = new Set<number>(), all: number[] = [], patch = new Int32Array(m.nt).fill(-1), CUT = -2;
  for (let t = 0; t < m.nt; t++) if (touches.some((x) => sideOf(x, t))) surface.add(m.component[t]);
  for (let t = 0; t < m.nt; t++) if (surface.has(m.component[t])) whole.add(m.part[t]);
  for (let t = 0; t < m.nt; t++) if (whole.has(m.part[t])) all.push(t);
  for (let i = 0; i < hits.data.length; i += 3) if (hits.data[i + 2] !== HIT.near) patch[hits.data[i]] = patch[hits.data[i + 1]] = CUT;
  const wraps = windingsOf(all, (t, k) => corner(m, t, k) as unknown as Point), limit = MARKS.restingDepth + 1e-9;
  /** Is there a triangle outside this patch as near to p as the mark? */
  const within = (p: Vec3, own: number): boolean => {
    let got = false;
    for (const part of whole) {
      if (got) break;
      const { bvh, ids } = m.partTree(part);
      forEachNear(bvh, p, p, limit, (i: number) => { const t = ids ? ids[i] : i; if (!got && patch[t] !== own && !m.degenerate[t]) got = distance(p, closestOnTriangle(p, corner(m, t, 0), corner(m, t, 1), corner(m, t, 2)) as Vec3) <= limit; });
    }
    return got;
  };
  const deep: [number, Vec3][] = [];
  let now = 0;
  for (const s of all) {
    if (patch[s] !== -1 || m.degenerate[s]) continue;
    const list = [s], own = now++;
    patch[s] = own;
    let largest = s;
    for (let i = 0; i < list.length; i++) {
      if (m.area[list[i]] > m.area[largest]) largest = list[i];
      for (let k = 0; k < 3; k++) { const u = m.neighbour[3 * list[i] + k]; if (u >= 0 && patch[u] === -1 && !m.degenerate[u]) { patch[u] = own; list.push(u); } }
    }
    // A hair outside its own surface there is nothing, unless something else is around it.
    if (wraps(add(centroidOf(m, largest), scale(normalOf(m, largest), NEAR_MM)) as unknown as Point) < 1) continue;
    for (const t of list) for (const p of [centroidOf(m, t), corner(m, t, 0), corner(m, t, 1), corner(m, t, 2)]) if (!within(p, own)) deep.push([t, p]);
  }
  // How deep it is, from some of the points found.
  let most: { triangle: number; near: number; depth: number; at: Vec3 } | undefined;
  for (let i = 0; i < deep.length; i += Math.max(1, Math.ceil(deep.length / LINES))) {
    const [t, p] = deep[i];
    let near = -1, least = Infinity;
    for (const u of all) {
      if (patch[u] === patch[t] || m.degenerate[u]) continue;
      let box = 0;
      for (let k = 0; k < 3; k++) box += Math.max(0, m.boxes[6 * u + k] - p[k], p[k] - m.boxes[6 * u + 3 + k]) ** 2;
      if (box >= least * least) continue;
      const d = distance(p, closestOnTriangle(p, corner(m, u, 0), corner(m, u, 1), corner(m, u, 2)) as Vec3);
      if (d < least) { least = d; near = u; }
    }
    if (!most || least > most.depth) most = { triangle: t, near, depth: Number.isFinite(least) ? least : 0, at: p };
  }
  return most;
}

/** The triangles of a welded mesh at one instant, for the checks of a still one. */
export function stillAt(subject: CheckSubject, m: MovingMesh, touches: readonly Touch[], u: number): { mesh: Mesh; touches: Touch[] } {
  const nv = m.p0.length / 3, positions = new Float64Array(3 * nv);
  for (let v = 0; v < nv; v++) positions.set(pointAt(m.p0, m.p1, v, u), 3 * v);
  const mesh: Mesh = {
    units: 'mm', parts: subject.mesh.parts, positions, indices: m.indices, trianglePart: m.part, pointId: Uint32Array.from({ length: nv }, (_, v) => v),
    vertexPart: new Uint16Array(nv), vertexChart: new Uint16Array(nv), uv: new Float64Array(2 * nv), surfaceNormals: new Float64Array(3 * nv), relief: new Float64Array(nv), bend: new Float64Array(nv),
  };
  return { mesh, touches: touches.map((x) => ({ ...x, inA: Uint8Array.from(m.source, (t) => x.inA[t]), inB: Uint8Array.from(m.source, (t) => x.inB[t]) })) };
}

// ---------------------------------------------------------------- the still check

export interface Touched {
  findings: ContactFinding[];
  issues: Issue[];
  undecided: boolean;
  /** Triangles of a declared touch: what became of them. Undefined for a pair that no touch covers. */
  covers(s: number, t: number): 'resting' | 'judged' | undefined;
  /** For a pair of one part that no touch covers: the place it would have to lie in to be covered. */
  missed(s: number, t: number): { place: string; other: string } | undefined;
}
const NOTHING: Touched = { findings: [], issues: [], undecided: false, covers: () => undefined, missed: () => undefined };

/** The touch that a pair of triangles of a still mesh belongs to, or -1. */
export const touchOf = (m: Prepared, touches: readonly Touch[], s: number, t: number): number => touches.findIndex((x) => { const a = sideOf(x, s), b = a && sideOf(x, t); return !!a && !!b && a !== b && !shares(m, s, t); });

/** Judges every declared touch of a mesh that stands still. */
export function judgeTouches(m: Prepared, subject: CheckSubject, hits: Hits): Touched {
  const wrong = placeIssues(subject);
  if (wrong.length) return { ...NOTHING, issues: wrong };
  const touches = touchesOf(subject);
  if (!touches.length) return NOTHING;
  const met = new Map<number, [number, number]>();
  for (let i = 0; i < hits.data.length; i += 3) { const k = touchOf(m, touches, hits.data[i], hits.data[i + 1]); if (k >= 0 && !met.has(k)) met.set(k, [hits.data[i], hits.data[i + 1]]); }
  const results = met.size ? certifyStill(buildMovingMesh(subject, subject), touches, new Set(met.keys())) : new Map<number, ContactResult | undefined>();
  const findings: ContactFinding[] = [], issues: Issue[] = [], rests = new Set<number>();
  let undecided = false;
  touches.forEach((x, k) => {
    const [part, other] = x.parts.map((p) => m.names[p]), finding: ContactFinding = { a: part, b: other, places: [x.a, x.b], state: 'apart', declared: true, depth: 0 }, first = met.get(k);
    findings.push(finding);
    if (!first) return;
    const deepest = touchDepth(m, x, hits), certified = !!results.get(k)?.moved, base = { parts: [...new Set([part, other])], at: deepest.at ?? meetingPoint(m, ...first), observed: deepest.depth, limit: MARKS.restingDepth, unit: 'mm' as const, witnesses: capWitnesses([...deepest.triangles, ...first]) };
    // What is shown to rest lies no deeper than the mark. The depth is told to the nearest of the place, which may be further away.
    finding.depth = certified ? Math.min(deepest.depth, MARKS.restingDepth) : deepest.depth;
    if (certified) { finding.state = 'resting'; rests.add(k); return; }
    if (deepest.depth > MARKS.restingDepth) {
      finding.state = 'fault';
      issues.push({ ...base, code: 'penetration', message: `the places '${x.a}' and '${x.b}' overlap deeper than resting contact allows` });
      return;
    }
    finding.state = 'unresolved';
    undecided = true;
    issues.push({ ...base, code: 'contact-unresolved', message: `could not show that the places '${x.a}' and '${x.b}' only rest on each other, face to face` });
  });
  const under = rests.size ? buried(m, touches.filter((_, k) => rests.has(k)), hits) : undefined;
  if (under) {
    const names = [...new Set([under.triangle, under.near].filter((t) => t >= 0).map((t) => m.names[m.part[t]]))];
    // Which touch hides it can't be said where there are several, so none of that surface counts as a rest.
    for (const k of rests) Object.assign(findings[k], { state: 'fault', depth: Math.max(findings[k].depth, under.depth) });
    issues.push({ code: 'penetration', message: `Beside the places that rest on each other, ${names.map((n) => `'${n}'`).join(' and ')} ${names.length > 1 ? 'overlap' : 'overlaps itself'}: what lies there meets nothing, as it is wholly inside.`, parts: names, at: under.at, observed: under.depth, limit: MARKS.restingDepth, unit: 'mm', witnesses: capWitnesses([under.triangle, ...(under.near >= 0 ? [under.near] : [])]) });
    rests.clear();
  }
  return {
    findings, issues, undecided,
    covers: (s, t) => { const k = touchOf(m, touches, s, t); return k < 0 ? undefined : rests.has(k) ? 'resting' : 'judged'; },
    missed: (s, t) => {
      let best: { place: string; other: string } | undefined, most = -1;
      for (const x of touches) for (const [p, q] of [[s, t], [t, s]]) {
        if (x.parts[0] !== m.part[p] || x.parts[1] !== m.part[q]) continue;
        const a = x.inA[p], b = x.inB[q];
        if (a + b > most) { most = a + b; best = a <= b ? { place: x.a, other: x.b } : { place: x.b, other: x.a }; }
      }
      return best;
    },
  };
}

/** How two places that are declared to touch lie: the least distance between them and where, and once they meet what the still check makes of it. */
export function measureTouch(subject: CheckSubject, touch: TouchDeclaration): { mm: number; at: Vec3; finding?: ContactFinding } | undefined {
  const own = { ...subject, touches: [touch] }, m = prepare(subject.mesh), [x] = touchesOf(own), sides: [number[], number[]] = [[], []];
  for (let t = 0; t < m.nt; t++) { const s = sideOf(x, t); if (s) sides[s - 1].push(t); }
  const least = distanceOfTriangles(m, sides[0], sides[1]);
  if (!least) return undefined;
  return { mm: least.mm, at: least.at[0], ...(least.mm > 0 ? {} : { finding: judgeTouches(m, own, findHits(m)).findings[0] }) };
}

/** Do two triangles have a corner in common? They hang together, so what they do there is no contact. */
export const shares = (m: Prepared, s: number, t: number): boolean => { for (let i = 3 * s; i < 3 * s + 3; i++) for (let j = 3 * t; j < 3 * t + 3; j++) if (m.tp[i] === m.tp[j]) return true; return false; };
