// Faults planted from outside on a finished mesh. Nothing here comes from the engine or the checker but the types of the
// contract, so a slip in either cannot hide in the damage. Each function also measures, by plain means of its own, the one
// thing it is meant to change, and throws when that did not change: a test must not pass on a mesh that is still whole.
import type { Mesh, Vec3 } from '../../src/contract/types.ts';
import { add, cross, dot, len, mul, sub, unit } from '../support.ts';

export interface Damaged {
  mesh: Mesh;
  /** The place, and the triangles of the damaged mesh there. */ at: Vec3; triangles: number[];
  measured: { what: string; before: number; after: number };
}

// ---------------------------------------------------------------- plain measurements

export const corners = (m: Mesh, t: number): [Vec3, Vec3, Vec3] => [0, 1, 2].map((k) => at(m, m.indices[3 * t + k])) as [Vec3, Vec3, Vec3];
const at = (m: Mesh, v: number): Vec3 => [m.positions[3 * v], m.positions[3 * v + 1], m.positions[3 * v + 2]];
const count = (m: Mesh): number => m.indices.length / 3;
const pointOf = (m: Mesh, t: number, k: number): number => m.pointId[m.indices[3 * t + (k % 3)]];
const middle = (p: readonly Vec3[]): Vec3 => mul(p.reduce(add), 1 / p.length);
export const middleOf = (m: Mesh, t: number): Vec3 => middle(corners(m, t));
const facing = (m: Mesh, t: number): Vec3 => { const [a, b, c] = corners(m, t); return cross(sub(b, a), sub(c, a)); };
export const areaOf = (m: Mesh, t: number): number => len(facing(m, t)) / 2;

/** How often each edge is run through from its first to its second point. */
function runs(m: Mesh): Map<string, number> {
  const out = new Map<string, number>();
  for (let t = 0; t < count(m); t++) for (let k = 0; k < 3; k++) { const key = `${pointOf(m, t, k)} ${pointOf(m, t, k + 1)}`; out.set(key, (out.get(key) ?? 0) + 1); }
  return out;
}
/** Edges with a triangle on one side only. */
export function openEdges(m: Mesh): number { const r = runs(m); let n = 0; for (const key of r.keys()) if (!r.has(key.split(' ').reverse().join(' '))) n++; return n; }
/** Edges that two triangles run through the same way, so that they face opposite ways. */
export const clashingEdges = (m: Mesh): number => [...runs(m).values()].filter((n) => n > 1).length;
/** Points less edges plus triangles: 2 for each closed surface without a hole through it, 2 less for each hole. */
export function euler(m: Mesh): number {
  const points = new Set<number>(), edges = new Set<string>();
  for (let t = 0; t < count(m); t++) for (let k = 0; k < 3; k++) { const a = pointOf(m, t, k), b = pointOf(m, t, k + 1); points.add(a); edges.add(a < b ? `${a} ${b}` : `${b} ${a}`); }
  return points.size - edges.size + count(m);
}
/** Where a ray first meets the triangles that `of` lets through: how far, and which one. Every triangle is tried. */
export function firstHit(m: Mesh, from: Vec3, way: Vec3, of: (t: number) => boolean): { mm: number; triangle: number } {
  let mm = Infinity, triangle = -1;
  for (let t = 0; t < count(m); t++) {
    if (!of(t)) continue;
    const [a, b, c] = corners(m, t), e = sub(b, a), f = sub(c, a), h = cross(way, f), det = dot(e, h);
    if (Math.abs(det) < 1e-14) continue;
    const s = sub(from, a), u = dot(s, h) / det, q = cross(s, e), v = dot(way, q) / det, far = dot(f, q) / det;
    if (u >= -1e-9 && v >= -1e-9 && u + v <= 1 + 1e-9 && far > 1e-9 && far < mm) { mm = far; triangle = t; }
  }
  return { mm, triangle };
}
const inPart = (m: Mesh, part: string): ((t: number) => boolean) => { const p = partIndex(m, part); return (t) => m.trianglePart[t] === p; };
function partIndex(m: Mesh, part: string): number { const p = m.parts.findIndex((x) => x.name === part); if (p < 0) throw new Error(`there is no part '${part}'`); return p; }
/** Wall behind the middle of a triangle: straight in, to the other side of the same part. */
export const wallBehind = (m: Mesh, t: number): number => firstHit(m, middleOf(m, t), mul(unit(facing(m, t)), -1), (x) => x !== t && m.trianglePart[x] === m.trianglePart[t]).mm;
/** The triangle of a part whose middle lies nearest a place, of those facing `way` where it is given. */
export function triangleAt(m: Mesh, part: string, place: Vec3, way?: Vec3): number {
  const mine = inPart(m, part);
  let best = -1, least = Infinity;
  for (let t = 0; t < count(m); t++) {
    if (!mine(t) || (way && dot(unit(facing(m, t)), unit(way)) < 0.5)) continue;
    const d = len(sub(middleOf(m, t), place));
    if (d < least) { least = d; best = t; }
  }
  if (best < 0) throw new Error(`no triangle of '${part}' faces that way`);
  return best;
}
/** The point of a part nearest a place, of those whose surface faces `way` where it is given. */
export function pointAt(m: Mesh, part: string, place: Vec3, way?: Vec3): number {
  const p = partIndex(m, part);
  let best = -1, least = Infinity;
  for (let v = 0; v < m.vertexPart.length; v++) {
    if (m.vertexPart[v] !== p || (way && dot(normalAt(m, v), unit(way)) < 0.5)) continue;
    const d = len(sub(at(m, v), place));
    if (d < least) { least = d; best = m.pointId[v]; }
  }
  if (best < 0) throw new Error(`no point of '${part}' faces that way`);
  return best;
}
const normalAt = (m: Mesh, v: number): Vec3 => [m.surfaceNormals[3 * v], m.surfaceNormals[3 * v + 1], m.surfaceNormals[3 * v + 2]];

// ---------------------------------------------------------------- changing a copy

const copy = (m: Mesh): Mesh => ({ ...m, positions: m.positions.slice(), indices: m.indices.slice(), trianglePart: m.trianglePart.slice(), pointId: m.pointId.slice(), surfaceNormals: m.surfaceNormals.slice() });

/** The damaged mesh, once its own measurement shows that there is damage. */
function done(mesh: Mesh, triangles: number[], place: Vec3, what: string, before: number, after: number): Damaged {
  if (!Number.isFinite(before) || !Number.isFinite(after)) throw new Error(`the damage cannot be measured: ${what} went from ${before} to ${after}`);
  if (Math.abs(after - before) <= 1e-9 * Math.max(1, Math.abs(before))) throw new Error(`nothing was damaged: ${what} is still ${before}`);
  return { mesh, triangles, at: place, measured: { what, before, after } };
}

/** Replaces the triangles of a mesh. `made` has three vertices for each new one, and the part it belongs to. */
function retile(m: Mesh, keep: (t: number) => boolean, made: readonly { v: readonly [number, number, number]; part: number }[]): { mesh: Mesh; first: number } {
  const kept = Array.from({ length: count(m) }, (_, t) => t).filter(keep);
  return {
    first: kept.length,
    mesh: { ...m, indices: Uint32Array.from([...kept.flatMap((t) => [...m.indices.subarray(3 * t, 3 * t + 3)]), ...made.flatMap((x) => x.v)]), trianglePart: Uint16Array.from([...kept.map((t) => m.trianglePart[t]), ...made.map((x) => x.part)]) },
  };
}
/** Adds a vertex like `like` at another place, with a point of its own. */
function withVertices(m: Mesh, more: readonly { like: number; to: Vec3 }[]): { mesh: Mesh; first: number } {
  const first = m.vertexPart.length, free = m.pointId.reduce((a, b) => Math.max(a, b), 0) + 1, pick = (a: { readonly [i: number]: number }, each: number): number[] => more.flatMap(({ like }) => Array.from({ length: each }, (_, k) => a[each * like + k]));
  return {
    first,
    mesh: {
      ...m, positions: Float64Array.from([...m.positions, ...more.flatMap((x) => x.to)]), vertexPart: Uint16Array.from([...m.vertexPart, ...pick(m.vertexPart, 1)]), vertexChart: Uint16Array.from([...m.vertexChart, ...pick(m.vertexChart, 1)]),
      uv: Float64Array.from([...m.uv, ...pick(m.uv, 2)]), pointId: Uint32Array.from([...m.pointId, ...more.map((_, i) => free + i)]), surfaceNormals: Float64Array.from([...m.surfaceNormals, ...pick(m.surfaceNormals, 3)]),
      relief: Float64Array.from([...m.relief, ...pick(m.relief, 1)]), bend: Float64Array.from([...m.bend, ...pick(m.bend, 1)]),
    },
  };
}

// ---------------------------------------------------------------- the damage

/** Turns one triangle over. */
export function turnTriangle(m: Mesh, t: number): Damaged {
  const out = copy(m);
  out.indices.set([m.indices[3 * t], m.indices[3 * t + 2], m.indices[3 * t + 1]], 3 * t);
  return done(out, [t], middleOf(m, t), 'edges run through twice the same way', clashingEdges(m), clashingEdges(out));
}

/** Takes the area out of one triangle: a corner moves onto the middle of the side across from it. All stays connected. */
export function flattenTriangle(m: Mesh, t: number): Damaged {
  const out = copy(m), [a, b] = corners(m, t), to = mul(add(a, b), 0.5), p = pointOf(m, t, 2);
  for (let v = 0; v < m.pointId.length; v++) if (m.pointId[v] === p) out.positions.set(to, 3 * v);
  return done(out, [t], to, 'area of the triangle, mm2', areaOf(m, t), areaOf(out, t));
}

export function deleteTriangle(m: Mesh, t: number): Damaged {
  const { mesh } = retile(m, (x) => x !== t, []), near = new Set([0, 1, 2].map((k) => pointOf(m, t, k)));
  return done(mesh, touching(mesh, near), middleOf(m, t), 'edges with one side', openEdges(m), openEdges(mesh));
}
const touching = (m: Mesh, points: ReadonlySet<number>): number[] => Array.from({ length: count(m) }, (_, t) => t).filter((t) => [0, 1, 2].some((k) => points.has(pointOf(m, t, k))));

/** The two sides of a line of points along edges: for each point between its ends, the triangles left of the line. */
function leftOf(m: Mesh, path: readonly number[]): Map<number, Set<number>> {
  const out = new Map<number, Set<number>>(), users = new Map<string, number>();
  for (let t = 0; t < count(m); t++) for (let k = 0; k < 3; k++) users.set(`${pointOf(m, t, k)} ${pointOf(m, t, k + 1)}`, t);
  for (let i = 1; i < path.length - 1; i++) {
    const [before, p, after] = path.slice(i - 1, i + 2), found = new Set<number>();
    // From the triangle left of the edge p-after, round p, until the edge back to `before`.
    for (let t = users.get(`${p} ${after}`); t !== undefined && !found.has(t);) {
      found.add(t);
      const third = pointOf(m, t, [0, 1, 2].findIndex((k) => pointOf(m, t!, k) === p) + 2);
      if (third === before) break;
      t = users.get(`${p} ${third}`);
    }
    if (!found.size || !users.has(`${before} ${p}`)) throw new Error('the line does not run along edges of the mesh');
    out.set(p, found);
  }
  return out;
}
/** Gives what lies left of the line points of its own. The new vertex of each old one is in `twin`. */
function split(m: Mesh, path: readonly number[]): { mesh: Mesh; twin: Map<number, number>; touched: number[] } {
  if (path.length < 3) throw new Error('a line needs three points or more: its two ends stay whole');
  const left = leftOf(m, path), wanted: { like: number; to: Vec3 }[] = [], fresh = new Map<number, number>(), moves: [number, number][] = [], points: number[] = [];
  for (const [p, triangles] of left) for (const t of triangles) for (let k = 0; k < 3; k++) {
    const v = m.indices[3 * t + k];
    if (m.pointId[v] !== p) continue;
    if (!fresh.has(v)) { fresh.set(v, wanted.length); wanted.push({ like: v, to: at(m, v) }); points.push(p); }
    moves.push([3 * t + k, fresh.get(v)!]);
  }
  const { mesh, first } = withVertices(copy(m), wanted), own = new Map([...left.keys()].map((p, i) => [p, mesh.pointId[first] + i]));
  points.forEach((p, i) => { mesh.pointId[first + i] = own.get(p)!; });
  for (const [corner, i] of moves) mesh.indices[corner] = first + i;
  return { mesh, twin: own, touched: [...new Set([...left.values()].flatMap((s) => [...s]))] };
}

/** Parts the weld along a line of points. Both sides stay where they are, so nothing can be seen. */
export function partEdge(m: Mesh, path: readonly number[]): Damaged {
  const { mesh, touched } = split(m, path), v = m.pointId.indexOf(path[path.length >> 1]);
  return done(mesh, touched, at(m, v), 'edges with one side', openEdges(m), openEdges(mesh));
}

/** Smoothly 1 inside half the radius and 0 from the radius on. */
const fade = (d: number, radius: number): number => { const s = Math.min(1, Math.max(0, 2 - (2 * d) / radius)); return s * s * (3 - 2 * s); };

interface Patch { part: string; at: Vec3; radius: number }
/** Moves the points of a part in a round pillar along `by`. */
function move(m: Mesh, { part, at: place, radius }: Patch, by: Vec3, takes: (v: number) => boolean): { mesh: Mesh; triangles: number[] } {
  const p = partIndex(m, part), way = unit(by), out = copy(m), moved = new Set<number>();
  for (let v = 0; v < m.vertexPart.length; v++) {
    if (m.vertexPart[v] !== p || !takes(v)) continue;
    const off = sub(at(m, v), place), share = fade(len(sub(off, mul(way, dot(off, way)))), radius);
    if (share > 0) { out.positions.set(add(at(m, v), mul(by, share)), 3 * v); moved.add(m.pointId[v]); }
  }
  return { mesh: out, triangles: touching(out, moved) };
}
/** Where the part `on` begins, seen from `from` along `way`, less the part `part` itself: the gap between the two. */
function gap(m: Mesh, part: string, on: string, from: Vec3, way: Vec3): number {
  // From far behind, so that a patch that went through reads as below 0.
  const far = 1e3, start = sub(from, mul(way, far)), own = inPart(m, part);
  let last = -Infinity;
  for (let begin = 0; ;) { const hit = firstHit(m, add(start, mul(way, begin)), way, own); if (!Number.isFinite(hit.mm)) break; last = begin + hit.mm; begin = last + 1e-7; }
  return firstHit(m, start, way, inPart(m, on)).mm - last;
}
const patchMiddle = (m: Mesh, { part, at: place }: Patch, by: Vec3): Vec3 => middleOf(m, triangleAt(m, part, place, by));

/** Lifts a patch of a part, both of its faces, off the part it lies on. */
export function liftPatch(m: Mesh, patch: Patch & { off: string }, by: Vec3): Damaged {
  const { mesh, triangles } = move(m, patch, by, () => true), towards = mul(unit(by), -1);
  return done(mesh, triangles, add(patch.at, by), `gap to '${patch.off}', mm`, gap(m, patch.part, patch.off, patch.at, towards), gap(mesh, patch.part, patch.off, patch.at, towards));
}
/** Pushes a patch of a part, both of its faces, into or through another one. */
export function pushPatch(m: Mesh, patch: Patch & { into: string }, by: Vec3): Damaged {
  const { mesh, triangles } = move(m, patch, by, () => true), way = unit(by);
  return done(mesh, triangles, add(patch.at, by), `gap to '${patch.into}', mm`, gap(m, patch.part, patch.into, patch.at, way), gap(mesh, patch.part, patch.into, patch.at, way));
}

/** Leaves only `share` of the wall in a patch: the face that looks along `out` sinks in. Below 0 it comes out behind. */
export function thinWall(m: Mesh, patch: Patch & { out: Vec3 }, share: number): Damaged {
  const t = triangleAt(m, patch.part, patch.at, patch.out), wall = wallBehind(m, t), { mesh, triangles } = move(m, patch, mul(unit(patch.out), -(1 - share) * wall), (v) => dot(normalAt(m, v), unit(patch.out)) > 0.5);
  // From the sunken face to the other one, against `out`; seen from far outside, so that a face that came out behind counts below 0.
  const way = mul(unit(patch.out), -1), from = sub(patchMiddle(m, patch, patch.out), mul(way, 1e3)), back = (x: Mesh): number => firstHit(x, from, way, (i) => x.trianglePart[i] === x.trianglePart[t] && dot(facing(x, i), way) > 0).mm, front = (x: Mesh): number => firstHit(x, from, way, (i) => x.trianglePart[i] === x.trianglePart[t] && dot(facing(x, i), way) < 0).mm;
  return done(mesh, triangles, patchMiddle(mesh, patch, patch.out), 'wall, mm', back(m) - front(m), back(mesh) - front(mesh));
}

/** A hole straight through a wall, no wider than the triangle it begins in, with walls of its own: the mesh stays closed. */
export function pinhole(m: Mesh, t: number, size: number): Damaged {
  const way = mul(unit(facing(m, t)), -1), from = middleOf(m, t), u = firstHit(m, from, way, (x) => x !== t && m.trianglePart[x] === m.trianglePart[t]).triangle;
  if (u < 0 || dot(facing(m, u), way) <= 0) throw new Error('there is no other face behind that triangle');
  // A small triangle at the middle of the one, and what lies straight behind it on the other.
  const edge = unit(sub(corners(m, t)[0], from)), side = cross(way, edge), ring = [0, 1, 2].map((i) => { const a = (2 * Math.PI * i) / 3; return add(from, mul(add(mul(edge, Math.cos(a)), mul(side, Math.sin(a))), size / 2)); });
  const [a] = corners(m, u), n = facing(m, u), behind = ring.map((p) => add(p, mul(way, dot(sub(a, p), n) / dot(way, n))));
  for (const [x, list] of [[t, ring], [u, behind]] as const) for (const p of list) if (!within(p, corners(m, x), unit(facing(m, x)))) throw new Error(`a hole ${size} mm wide does not fit in one triangle here`);
  const { mesh: more, first } = withVertices(copy(m), [...ring.map((to) => ({ like: m.indices[3 * t], to })), ...behind.map((to) => ({ like: m.indices[3 * u], to }))]);
  const part = m.trianglePart[t], front = [0, 1, 2].map((i) => first + i), back = [3, 4, 5].map((i) => first + i), made: { v: [number, number, number]; part: number }[] = [];
  const collar = (x: number, ringOf: readonly number[]): void => {
    const outer = [0, 1, 2].map((k) => m.indices[3 * x + k]), c = middleOf(m, x), axis = unit(facing(m, x)), e = unit(sub(at(m, outer[0]), c)), f = cross(axis, e), turn = (v: number): number => { const d = sub(at(more, v), c), r = Math.atan2(dot(d, f), dot(d, e)); return r < -1e-9 ? r + 2 * Math.PI : Math.max(0, r); };
    const inner = [...ringOf].sort((p, q) => turn(p) - turn(q)), angle = outer.map(turn), inside = inner.map(turn);
    // Both rings are walked round together, always on with the one that lies behind.
    for (let i = 0, j = 0; i < 3 || j < 3;) {
      const o = (n: number): number => outer[n % 3], r = (n: number): number => inner[n % 3], next = (list: readonly number[], n: number): number => (n < 2 ? list[n + 1] : list[0] + 2 * Math.PI);
      if (j >= 3 || (i < 3 && next(angle, i) <= next(inside, j))) { made.push({ v: [o(i), o(i + 1), r(j)], part }); i++; } else { made.push({ v: [o(i), r(j + 1), r(j)], part }); j++; }
    }
  };
  collar(t, front);
  collar(u, back);
  // The wall of the hole faces its middle.
  for (let i = 0; i < 3; i++) { const j = (i + 1) % 3; made.push({ v: [front[j], front[i], back[i]], part }, { v: [front[j], back[i], back[j]], part }); }
  const { mesh, first: begin } = retile(more, (x) => x !== t && x !== u, made);
  return done(mesh, made.map((_, i) => begin + i), from, 'points less edges plus triangles', euler(m), euler(mesh));
}
const within = (p: Vec3, [a, b, c]: readonly Vec3[], n: Vec3): boolean => [[a, b], [b, c], [c, a]].every(([x, y]) => dot(cross(sub(y, x), sub(p, x)), n) > 1e-9);

/** A slit straight through a wall along a line of points on each face, `width` wide, with walls of its own: the mesh stays closed. */
export function slit(m: Mesh, front: readonly number[], back: readonly number[], width: number): Damaged {
  if (front.length !== back.length) throw new Error('the two lines need the same number of points');
  const place = (x: Mesh, p: number): Vec3 => at(x, x.pointId.indexOf(p)), one = split(m, front), two = split(one.mesh, back), mesh = two.mesh, triangles = [...one.touched, ...two.touched];
  // Each side of the slit gives way by half its width, most in the middle.
  const open = (line: readonly number[], twin: ReadonlyMap<number, number>, side: Vec3): void => line.forEach((p, i) => {
    if (!twin.has(p)) return;
    const by = mul(side, (width / 2) * Math.sin((Math.PI * i) / (line.length - 1)));
    for (let v = 0; v < mesh.pointId.length; v++) { const s = mesh.pointId[v] === p ? -1 : mesh.pointId[v] === twin.get(p) ? 1 : 0; if (s) mesh.positions.set(add(at(mesh, v), mul(by, s)), 3 * v); }
  });
  const along = unit(sub(place(m, front.at(-1)!), place(m, front[0]))), through = unit(sub(place(m, back[0]), place(m, front[0]))), left = unit(cross(along, through)), v = (p: number): number => mesh.pointId.indexOf(p);
  // Seen from outside, what is left of the line lies on this side on the front, and on the other on the back.
  open(front, one.twin, mul(left, 1));
  open(back, two.twin, mul(left, -1));
  const made: { v: [number, number, number]; part: number }[] = [], part = m.trianglePart[one.touched[0]], quad = (a: number, b: number, c: number, d: number): void => { for (const t of [[a, b, c], [a, c, d]]) if (new Set(t).size === 3) made.push({ v: t.map(v) as [number, number, number], part }); };
  for (let i = 0; i + 1 < front.length; i++) {
    const f = [front[i], front[i + 1]], b = [back[i], back[i + 1]], F = f.map((p) => one.twin.get(p) ?? p), B = b.map((p) => two.twin.get(p) ?? p);
    // The untouched side of the front stands across from the new side of the back.
    quad(f[0], f[1], B[1], B[0]);
    quad(F[1], F[0], b[0], b[1]);
  }
  const { mesh: whole, first } = retile(mesh, () => true, made);
  return done(whole, [...triangles, ...made.map((_, i) => first + i)], place(m, front[front.length >> 1]), 'points less edges plus triangles', euler(m), euler(whole));
}
