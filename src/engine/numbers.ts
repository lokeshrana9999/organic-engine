// Everything the tools can tell about a built asset in numbers. The checker is not involved: nothing here says "valid".
import { INNER, PatchesCarrier } from '../carriers/index.ts';
import { BufferAttribute, BufferGeometry, Ray, Vector3 } from 'three';
import { MeshBVH } from 'three-mesh-bvh';
import { distancesIn } from '../check/distance.ts';
import { measureMaterial, placesApart } from '../check/index.ts';
import type { Carrier, Issue, MaterialMeasure, Mesh, RuleSide, Vec3 } from '../contract/types.ts';
import { add, cross, dist, dot, len, mad, mul, sub, unit } from '../math/vec.ts';
import type { Built } from '../recipe/index.ts';
import { faced } from '../recipe/faces.ts';

export interface PartNumbers { type: string; on?: string; meshParts: number; vertices: number; triangles: number; areaMm2: number; min: Vec3; max: Vec3 }
export interface Summary {
  vertices: number; triangles: number; edgeMm: number; min: Vec3; max: Vec3;
  parts: Record<string, PartNumbers>;
  /** Closed surfaces: each root part with everything joined to it. Petals count one by one under their flower. */
  volumesMm3: Record<string, number>;
  notes: Issue[];
  /** Distances the recipe asks for, and what they came to. */
  distances?: Built['distances'];
}
/** An address or a reason the question makes no sense. */
export class AskError extends Error {}

const corner = (m: Mesh, v: number): Vec3 => [m.positions[3 * v], m.positions[3 * v + 1], m.positions[3 * v + 2]];
const round = (x: number, n = 4): number => Number(x.toPrecision(n + 2));
const near = (p: Vec3): Vec3 => p.map((x) => round(x)) as unknown as Vec3;

export function summarise({ recipe, mesh: m, owns, edge, vertices, triangles, notes, subject, distances }: Built): Summary {
  const owner = new Map([...owns].flatMap(([name, parts]) => parts.map((p) => [p, name] as const))), byIndex = m.parts.map((p) => p.name);
  const parts: Record<string, PartNumbers> = {}, seen = faced(m), names = seen.parts.map((p) => p.name);
  const wide = (): [number[], number[]] => [[Infinity, Infinity, Infinity], [-Infinity, -Infinity, -Infinity]], boxes = new Map<string, [number[], number[]]>(), all = wide();
  for (const p of recipe.parts) { const name = p.copyOf ?? p.name; if (parts[name]) continue; parts[name] = { type: p.type, ...(p.on ? { on: p.on.part } : {}), meshParts: owns.get(name)!.length, vertices: 0, triangles: 0, areaMm2: 0, min: [0, 0, 0], max: [0, 0, 0] }; boxes.set(name, wide()); }
  // Which closed surface a mesh part belongs to.
  const home = new Map(byIndex.map((n) => [n, n])), find = (n: string): string => { const h = home.get(n)!; return h === n ? n : find(h); };
  for (const j of subject.joins) home.set(find(j.b), find(j.a));
  const volumes: Record<string, number> = {};
  for (const v of seen.vertexPart) parts[owner.get(names[v])!].vertices++;
  for (let t = 0; t < m.trianglePart.length; t++) {
    const name = byIndex[m.trianglePart[t]], own = owner.get(names[seen.trianglePart[t]])!, p = parts[own], box = boxes.get(own)!, [a, b, c] = [0, 1, 2].map((k) => corner(m, m.indices[3 * t + k])), n = cross(sub(b, a), sub(c, a)), root = find(name);
    p.triangles++;
    p.areaMm2 += len(n) / 2;
    volumes[root] = (volumes[root] ?? 0) + dot(a, n) / 6;
    for (const q of [a, b, c]) for (let k = 0; k < 3; k++) for (const [lo, hi] of [box, all]) { lo[k] = Math.min(lo[k], q[k]); hi[k] = Math.max(hi[k], q[k]); }
  }
  for (const [name, [lo, hi]] of boxes) Object.assign(parts[name], { areaMm2: round(parts[name].areaMm2), min: near(lo as unknown as Vec3), max: near(hi as unknown as Vec3) });
  const joinedTo = new Set(subject.joins.map((j) => find(j.a)));
  const grouped: Record<string, number> = {};
  for (const [name, v] of Object.entries(volumes)) { const key = name.includes('/') ? `${name.split('/')[0]} pieces together` : joinedTo.has(name) ? `${name} with all joined to it` : name; grouped[key] = (grouped[key] ?? 0) + v; }
  return { vertices, triangles, edgeMm: round(edge), min: near(all[0] as unknown as Vec3), max: near(all[1] as unknown as Vec3), parts, volumesMm3: Object.fromEntries(Object.entries(grouped).map(([k, v]) => [k, round(v)])), notes, ...(distances.length ? { distances: distances.map((d) => ({ ...d, measured: round(d.measured) })) } : {}) };
}

// ---------------------------------------------------------------- measuring

function geometryOf({ mesh, owns }: Built, part: string): { bvh: MeshBVH; geometry: BufferGeometry } {
  const m = faced(mesh);
  // One copy of a row counts with all its pieces.
  const names = new Set(owns.get(part) ?? m.parts.map((p) => p.name).filter((p) => p === part || p.startsWith(`${part}/`)));
  if (!names.size) throw new AskError(`There is no part '${part}'. Parts: ${[...owns.keys()].join(', ')}.`);
  const mine = m.parts.map((p) => names.has(p.name)), index: number[] = [];
  for (let t = 0; t < m.trianglePart.length; t++) if (mine[m.trianglePart[t]]) index.push(m.indices[3 * t], m.indices[3 * t + 1], m.indices[3 * t + 2]);
  const geometry = new BufferGeometry();
  geometry.setAttribute('position', new BufferAttribute(m.positions as unknown as Float32Array, 3));
  geometry.setIndex(index);
  const bvh = new MeshBVH(geometry);
  geometry.boundsTree = bvh;
  return { bvh, geometry };
}

/** The mesh parts that a part, or one piece of it, came to. One copy of a row counts with all its pieces. */
function piecesOf(built: Built, part: string): string[] {
  const names = faced(built.mesh).parts.map((p) => p.name), own = (built.owns.get(part) ?? names.filter((p) => p === part || p.startsWith(`${part}/`))).filter((p) => names.includes(p));
  if (!own.length) throw new AskError(`There is no part '${part}'. Parts: ${[...built.owns.keys()].join(', ')}.`);
  return own;
}
/** Whether two mesh parts are one surface where they meet: grown together, or a hole and what it goes through. */
export const oneSurface = ({ subject, recipe }: Built, a: string, b: string): boolean => subject.joins.some((j) => (j.a === a && j.b === b) || (j.a === b && j.b === a)) || recipe.parts.some((p) => p.type === 'hole' && ((p.name === a && p.on!.part === b) || (p.name === b && p.on!.part === a)));

export interface Gap { mm: number; from: Vec3; to: Vec3; joined: boolean }
export function distanceBetween(built: Built, a: string, b: string): Gap {
  const { places = [] } = built.subject, spots = [a, b].map((name) => (built.owns.has(name) ? [] : places.filter((p) => p.id === name || p.id.endsWith(`:${name}`)).map((p) => p.id)));
  if (spots.some((s) => s.length)) {
    if (a === b) throw new AskError(`'${a}' is asked for its distance to itself, which is always 0.`);
    const [one, two] = [a, b].map((name, i): RuleSide => (spots[i].length ? { name, places: spots[i] } : { name, parts: piecesOf(built, name) })), got = placesApart({ mesh: built.mesh, places }, one, two);
    if (!got) throw new AskError(`Between '${a}' and '${b}' there is no room to measure: they run into each other along the surface, or a wall lies between them.`);
    return { mm: round(got.mm, 6), from: near(got.at[0]), to: near(got.at[1]), joined: false };
  }
  const [mine, others] = [piecesOf(built, a), piecesOf(built, b)], shared = mine.filter((p) => others.includes(p));
  if (shared.length) throw new AskError(a === b ? `'${a}' is asked for its distance to itself, which is always 0. For two of its pieces give their names${mine.length > 1 ? `, such as '${mine[0]}' and '${mine[1]}'` : ''}.` : `'${shared[0]}' belongs to both '${a}' and '${b}', so their distance is always 0.`);
  const { mm, at } = distancesIn(faced(built.mesh))(mine, others)!;
  return { mm: round(mm), from: near(at[0]), to: near(at[1]), joined: mine.some((x) => others.some((y) => oneSurface(built, x, y))) };
}

/** Pairs listed at most, the closest first. */
const PAIRS = 60;
/** Every two pieces that come closer than `within` mm and are not grown together. A sheet of `packed-rings` or a copy of a row is a piece of its own. */
export function nearPairs(built: Built, within: number): { pairs: ({ a: string; b: string } & Gap)[]; more?: number } {
  const mesh = faced(built.mesh), names = mesh.parts.map((p) => p.name), apart = distancesIn(mesh), pairs: ({ a: string; b: string } & Gap)[] = [];
  for (let i = 0; i < names.length; i++) for (let j = i + 1; j < names.length; j++) {
    if (oneSurface(built, names[i], names[j])) continue;
    const got = apart([names[i]], [names[j]], within);
    if (got) pairs.push({ a: names[i], b: names[j], mm: round(got.mm), from: near(got.at[0]), to: near(got.at[1]), joined: false });
  }
  pairs.sort((x, y) => x.mm - y.mm);
  return { pairs: pairs.slice(0, PAIRS), ...(pairs.length > PAIRS ? { more: pairs.length - PAIRS } : {}) };
}

/** Wall thickness: from points of the surface straight through to the other side of the same part. */
export function thicknessOf(built: Built, part: string): { leastMm: number; at: Vec3; middleMm: number; mostMm: number } {
  const { bvh, geometry } = geometryOf(built, part), index = geometry.getIndex()!, m = built.mesh, found: { mm: number; at: Vec3 }[] = [], step = Math.max(1, Math.floor(index.count / 3 / 1500));
  for (let t = 0; t < index.count / 3; t += step) {
    // The tree sorts the index in place, so triangles are read from the geometry.
    const [a, b, c] = [0, 1, 2].map((k) => corner(m, index.getX(3 * t + k))), n = cross(sub(b, a), sub(c, a));
    if (!(len(n) > 0)) continue;
    const middle = mul(add(add(a, b), c), 1 / 3), way = mul(unit(n), -1), hit = bvh.raycastFirst(new Ray(new Vector3(...mad(middle, way, 1e-6)), new Vector3(...way)), 2);
    if (hit) found.push({ mm: hit.distance, at: middle });
  }
  if (!found.length) throw new AskError(built.recipe.parts.some((p) => p.type === 'hole' && (p.name === part || p.copyOf === part)) ? `'${part}' is a hole. Ask for the thickness of what it goes through.` : `'${part}' has no other side to measure to: joined parts are open where they meet.`);
  found.sort((x, y) => x.mm - y.mm);
  return { leastMm: round(found[0].mm), at: near(found[0].at), middleMm: round(found[found.length >> 1].mm), mostMm: round(found.at(-1)!.mm) };
}

/** How a part differs from its shape at rest, all of it, in a named place or in a box. */
export function materialIn(built: Built, part: string, { place, box }: { place?: string; box?: { from: Vec3; to: Vec3 } }): Omit<MaterialMeasure, 'part'> {
  const { subject } = built, places = place === undefined ? undefined : (subject.places ?? []).filter((p) => p.part === part && (p.id === place || p.id.endsWith(`:${place}`))).map((p) => p.id);
  if (!subject.rest?.some((r) => r.part === part)) throw new AskError(`'${part}' has no \`material\`, so its shape at rest isn't worked out. Set parts.${part}.material, such as { stretch: 0.02 }.`);
  if (places && !places.length) throw new AskError(`'${part}' has no place '${place}'.`);
  const { part: _, ...got } = measureMaterial(subject, part, { ...(places ? { places } : {}), ...(box ? { box } : {}) })!.measure;
  if (!got.known) throw new AskError(`nothing of '${part}' that has a shape at rest lies there.`);
  const two = (x: { rest: number; now: number } | undefined): { rest: number; now: number } | undefined => x && { ...x, rest: round(x.rest), now: round(x.now) };
  return { ...got, area: two(got.area)!, ...(got.length ? { length: two(got.length)! } : {}), ...(got.volume ? { volume: { ...got.volume, ...two(got.volume)! } } : {}) };
}

/** Rows along the length that `walls` answers with. */
const BANDS = 10;
interface Span { leastMm: number; middleMm: number; mostMm: number }
/**
 * Thickness of a sheet or a hollow part by pairs: a place on one face and the one across from it, which has the same address. Both are
 * read from the mesh, so a wall that is thin there shows even where the exact shape is not.
 */
export function wallsOf(built: Built, part: string): Span & { at: Vec3; station: number; around?: number; across?: number; pairs: number; rows: ({ station: number } & Span)[] } {
  const { mesh: m, carriers, hidden } = built, [name] = piecesOf(built, part), c = carriers.get(name), hollow = !!c?.rest?.open;
  if (!c?.rest || (c.kind !== 'sheet' && !hollow)) throw new AskError(`'${part}' has no two faces across from each other. Ask for the walls of a sheet or of a hollow part.`);
  const rest = c.rest, [one, two] = hollow ? [c.charts[0].id, 'inner'] : ['front', 'back'], [outer, inner] = [one, two].map((id) => c.charts.findIndex((q) => q.id === id)), index = m.parts.findIndex((p) => p.name === name);
  if (outer < 0 || inner < 0) throw new AskError(`'${part}' has no two faces across from each other.`);
  // Triangles of the first face by their addresses.
  const CELLS = 64, cells = new Map<number, number[]>(), cell = (x: number): number => Math.min(CELLS - 1, Math.max(0, Math.floor(x * CELLS)));
  for (let t = 0; t < m.trianglePart.length; t++) {
    const v = [0, 1, 2].map((k) => m.indices[3 * t + k]);
    if (m.trianglePart[t] !== index || v.some((i) => m.vertexChart[i] !== outer)) continue;
    const us = v.map((i) => m.uv[2 * i]), vs = v.map((i) => m.uv[2 * i + 1]);
    for (let a = cell(Math.min(...us)); a <= cell(Math.max(...us)); a++) for (let b = cell(Math.min(...vs)); b <= cell(Math.max(...vs)); b++) { const key = a * CELLS + b; const had = cells.get(key); if (had) had.push(t); else cells.set(key, [t]); }
  }
  const pointAt = (u: number, v: number): Vec3 | undefined => {
    for (const t of cells.get(cell(u) * CELLS + cell(v)) ?? []) {
      const [a, b, q] = [0, 1, 2].map((k) => m.indices[3 * t + k]), at = (i: number): [number, number] => [m.uv[2 * i], m.uv[2 * i + 1]], [p0, p1, p2] = [at(a), at(b), at(q)];
      const all = (p1[0] - p0[0]) * (p2[1] - p0[1]) - (p2[0] - p0[0]) * (p1[1] - p0[1]), x = ((u - p0[0]) * (p2[1] - p0[1]) - (p2[0] - p0[0]) * (v - p0[1])) / all, y = ((p1[0] - p0[0]) * (v - p0[1]) - (u - p0[0]) * (p1[1] - p0[1])) / all;
      if (x >= -1e-6 && y >= -1e-6 && x + y <= 1 + 1e-6) return add(add(mul(corner(m, a), 1 - x - y), mul(corner(m, b), x)), mul(corner(m, q), y));
    }
    return undefined;
  };
  // The inside of a wall with a closed start begins further on, so there the place across is looked for by its share of the length.
  const across = (u: number, v: number): number => { const { along } = rest.at(two, u, v); if (Math.abs(rest.at(one, u, v).along[0] - along[0]) < 1e-9) return v; let lo = 0, hi = 1; for (let i = 0; i < 40; i++) { const k = (lo + hi) / 2; if (rest.at(one, u, k).along[0] < along[0]) lo = k; else hi = k; } return (lo + hi) / 2; };
  const under = hidden.get(name) ?? 0, found: { mm: number; at: Vec3; station: number; u: number; w: number }[] = [];
  for (let i = 0; i < m.pointId.length; i++) {
    if (m.vertexPart[i] !== index || m.vertexChart[i] !== inner) continue;
    const u = m.uv[2 * i], v = m.uv[2 * i + 1], r = rest.at(two, u, v), station = (r.along[0] - under) / (1 - under), other = station < -1e-9 ? undefined : pointAt(u, across(u, v));
    if (other) found.push({ mm: dist(corner(m, i), other), at: other, station, u, w: r.across[0] / rest.wide });
  }
  if (!found.length) throw new AskError(`'${part}' has no pairs of places across from each other that show.`);
  const span = (list: typeof found): Span => { const mm = list.map((x) => x.mm).sort((a, b) => a - b); return { leastMm: round(mm[0]), middleMm: round(mm[mm.length >> 1]), mostMm: round(mm.at(-1)!) }; };
  const least = found.reduce((a, b) => (b.mm < a.mm ? b : a)), rows = Array.from({ length: BANDS }, (_, i) => ({ station: (i + 0.5) / BANDS, list: found.filter((x) => Math.min(BANDS - 1, Math.max(0, Math.floor(x.station * BANDS))) === i) }));
  return { ...span(found), at: near(least.at), station: round(least.station), ...(hollow ? { around: round(360 * least.u) } : { across: round(least.w) }), pairs: found.length, rows: rows.filter((r) => r.list.length).map(({ station, list }) => ({ station, ...span(list) })) };
}

/**
 * The share of its length that a place lies at as stations and effects count it: without its round ends, and on a parent from where
 * it comes out. "at" counts over the outline with its round ends. Undefined on a shape that does not say.
 */
function stationOf(c: Carrier, hidden: number, at: number): number | undefined {
  if (!c.rest) return undefined;
  const chart = c.charts[0].id;
  return (c.rest.at(chart, c.kind === 'sheet' ? 0.5 : 0, at).along[0] - hidden) / (1 - hidden);
}
/** The place on the outline that a station lies at. */
function atStation(c: Carrier, hidden: number, station: number, part: string): number {
  if (!c.rest) throw new AskError(`'${part}' does not say where its stations lie. Ask with \`at\`.`);
  let lo = 0, hi = 1;
  for (let i = 0; i < 52; i++) { const m = (lo + hi) / 2; if (stationOf(c, hidden, m)! < station) lo = m; else hi = m; }
  return (lo + hi) / 2;
}

export interface Place { at: number; station?: number; middle: Vec3; along: Vec3; surface: Vec3; normal: Vec3; acrossMm: number; lengthMm: number }
/** Length of a part along its middle, and its width and thickness at a place: `at` over its whole outline, or `station` as its stations and effects count. */
export function placeOn({ recipe, carriers, owns, hidden }: Built, part: string, { at: given = 0.5, station, around = 0 }: { at?: number; station?: number; around?: number }): Place {
  const hole = recipe.parts.find((p) => p.type === 'hole' && (p.name === part || p.copyOf === part));
  if (hole) throw new AskError(`'${part}' is a hole and has no places along it. Ask about '${hole.on!.part}', which it goes through.`);
  const c = carriers.get(owns.get(part)?.[0] ?? part);
  if (!c) throw new AskError(`There is no part '${part}'. Parts: ${[...owns.keys()].join(', ')}.`);
  if (c instanceof PatchesCarrier) throw new AskError(`'${part}' is made of patches and has no places along it. Ask for the distance, thickness or a section.`);
  const under = hidden.get(c.part) ?? 0, at = station === undefined ? given : atStation(c, under, station, part), counted = stationOf(c, under, at);
  const id = c.charts[0].id, u = ((around / 360) % 1 + 1) % 1;
  const ring = (v: number): Vec3[] => (c.kind === 'sheet' ? [0, 0.5, 1].map((x) => c.evaluate(id, x, v).point) : [0, 0.25, 0.5, 0.75].map((x) => c.evaluate(id, x, v).point));
  const middle = (v: number): Vec3 => { const r = ring(v); return c.kind === 'sheet' ? r[1] : mul(r.reduce(add), 1 / r.length); };
  let lengthMm = 0;
  for (let i = 0, last = middle(0); i < 200; i++) { const next = middle((i + 1) / 200); lengthMm += dist(last, next); last = next; }
  const v = Math.min(0.99, Math.max(0.01, at)), s = c.evaluate(id, c.kind === 'sheet' ? 0.5 : u, at), r = ring(at);
  return { at: round(at), ...(counted === undefined ? {} : { station: round(counted) }), middle: near(middle(at)), along: near(unit(sub(middle(v + 0.01), middle(v - 0.01)))), surface: near(s.point), normal: near(s.normal), acrossMm: round(c.kind === 'sheet' ? dist(r[0], r[2]) : dist(r[0], r[2])), lengthMm: round(lengthMm) };
}

// ---------------------------------------------------------------- cutting

export interface Cut { part: string; /** On a hollow part: the face it runs along. */ face?: 'outer' | 'inner'; closed: boolean; perimeterMm: number; areaMm2: number; points: Vec3[] }

/** The lines a plane cuts out of the mesh. A closed line that lies inside another one of the same body is a hole. */
export function sectionOf({ mesh, owns }: Built, point: Vec3, normal: Vec3): Cut[] {
  const m = faced(mesh);
  const n = unit(normal), owner = new Map([...owns].flatMap(([name, parts]) => parts.map((p) => [p, name] as const)));
  // No point may lie exactly on the plane, or a line could run through a corner; the shift is far below any measured digit.
  const side = Float64Array.from({ length: m.pointId.length }, (_, v) => dot(sub(corner(m, v), point), n) || 1e-12), where = new Map<number, number>();
  m.pointId.forEach((id, v) => { if (!where.has(id)) where.set(id, side[v]); });
  const height = (v: number): number => where.get(m.pointId[v])!;
  const points = new Map<string, Vec3>(), next = new Map<string, { to: string; part: number; inner: number }>();
  const inner = m.parts.map((p) => p.charts.findIndex((c) => c.id === INNER)), hollow = new Set(m.parts.filter((_, i) => inner[i] >= 0).map((p) => owner.get(p.name)));
  const cross1 = (a: number, b: number): string => {
    const [p, q] = m.pointId[a] < m.pointId[b] ? [a, b] : [b, a], key = `${m.pointId[p]}:${m.pointId[q]}`;
    if (!points.has(key)) { const x = height(p), y = height(q); points.set(key, mad(corner(m, p), sub(corner(m, q), corner(m, p)), x / (x - y))); }
    return key;
  };
  for (let t = 0; t < m.trianglePart.length; t++) {
    const v = [m.indices[3 * t], m.indices[3 * t + 1], m.indices[3 * t + 2]];
    let from = '', to = '';
    for (let k = 0; k < 3; k++) { const a = v[k], b = v[(k + 1) % 3], x = height(a) > 0, y = height(b) > 0; if (x && !y) from = cross1(a, b); if (!x && y) to = cross1(a, b); }
    if (from) next.set(from, { to, part: m.trianglePart[t], inner: +(v.every((x) => m.vertexChart[x] === inner[m.trianglePart[t]])) });
  }
  const out: Cut[] = [], ends = new Set([...next.values()].map((x) => x.to)), starts = [...[...next.keys()].filter((k) => !ends.has(k)), ...next.keys()];
  for (const start of starts) {
    if (!next.has(start)) continue;
    const line: Vec3[] = [], share = new Map<number, number>();
    let at = start, within = 0;
    for (let step = next.get(at); step; step = next.get(at)) { line.push(points.get(at)!); within += step.inner; share.set(step.part, (share.get(step.part) ?? 0) + 1); next.delete(at); at = step.to; }
    const closed = at === start;
    if (!closed) line.push(points.get(at)!);
    let around = 0, area: Vec3 = [0, 0, 0];
    line.forEach((p, i) => { if (i || closed) { const q = line[(i || line.length) - 1]; around += dist(p, q); area = add(area, cross(sub(q, point), sub(p, point))); } });
    const names = [...new Set([...share].sort((a, b) => b[1] - a[1]).map(([i]) => owner.get(m.parts[i].name)!))];
    out.push({ part: names.join(' + '), ...(hollow.has(names[0]) ? { face: within > line.length / 2 ? 'inner' as const : 'outer' as const } : {}), closed, perimeterMm: round(around), areaMm2: closed ? round(Math.abs(dot(area, n)) / 2) : 0, points: line.map(near) });
  }
  return out.sort((a, b) => b.areaMm2 - a.areaMm2);
}
