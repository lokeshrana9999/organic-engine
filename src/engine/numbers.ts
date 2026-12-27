// Everything the tools can tell about a built asset in numbers. The checker is not involved: nothing here says "valid".
import { BufferAttribute, BufferGeometry, Matrix4, Ray, Vector3 } from 'three';
import { MeshBVH } from 'three-mesh-bvh';
import type { Issue, Mesh, Vec3 } from '../contract/types.ts';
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

/** Points of the exact shapes, the same places for every revision, so a part that has not moved gives the same numbers. */
export function fingerprint({ carriers }: Pick<Built, 'carriers'>): Record<string, number[]> {
  const out: Record<string, number[]> = {};
  for (const [name, c] of carriers) out[name] = c.charts.flatMap((chart) => [0.1, 0.35, 0.6, 0.85].flatMap((u) => [0, 0.2, 0.4, 0.6, 0.8, 1].flatMap((v) => [...c.evaluate(chart.id, u, v).point])));
  return out;
}

/** How far each part has moved at most, mm. Parts that exist only once are left out. */
export function movement(before: Record<string, number[]>, after: Record<string, number[]>): Record<string, number> {
  const out: Record<string, number> = {};
  for (const [name, now] of Object.entries(after)) {
    const was = before[name], owner = name.split('/')[0];
    if (!was || was.length !== now.length) continue;
    let far = 0;
    for (let i = 0; i < now.length; i += 3) far = Math.max(far, Math.hypot(now[i] - was[i], now[i + 1] - was[i + 1], now[i + 2] - was[i + 2]));
    out[owner] = Math.max(out[owner] ?? 0, far);
  }
  return out;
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

export function distanceBetween(built: Built, a: string, b: string): { mm: number; from: Vec3; to: Vec3; joined: boolean } {
  const x = geometryOf(built, a), y = geometryOf(built, b), p = { point: new Vector3(), distance: 0, faceIndex: 0 }, q = { point: new Vector3(), distance: 0, faceIndex: 0 };
  x.bvh.closestPointToGeometry(y.geometry, new Matrix4(), p, q);
  const mine = new Set(built.owns.get(a) ?? [a]), others = new Set(built.owns.get(b) ?? [b]);
  return { mm: round(p.distance), from: near(p.point.toArray()), to: near(q.point.toArray()), joined: built.subject.joins.some((j) => (mine.has(j.a) && others.has(j.b)) || (mine.has(j.b) && others.has(j.a))) };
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

/** Length of a part along its middle, and its width and thickness at a place. */
export function placeOn({ recipe, carriers, owns }: Built, part: string, at: number, around = 0): { middle: Vec3; along: Vec3; surface: Vec3; normal: Vec3; acrossMm: number; lengthMm: number } {
  const hole = recipe.parts.find((p) => p.type === 'hole' && (p.name === part || p.copyOf === part));
  if (hole) throw new AskError(`'${part}' is a hole and has no places along it. Ask about '${hole.on!.part}', which it goes through.`);
  const c = carriers.get(owns.get(part)?.[0] ?? part);
  if (!c) throw new AskError(`There is no part '${part}'. Parts: ${[...owns.keys()].join(', ')}.`);
  const id = c.charts[0].id, u = ((around / 360) % 1 + 1) % 1;
  const ring = (v: number): Vec3[] => (c.kind === 'sheet' ? [0, 0.5, 1].map((x) => c.evaluate(id, x, v).point) : [0, 0.25, 0.5, 0.75].map((x) => c.evaluate(id, x, v).point));
  const middle = (v: number): Vec3 => { const r = ring(v); return c.kind === 'sheet' ? r[1] : mul(r.reduce(add), 1 / r.length); };
  let lengthMm = 0;
  for (let i = 0, last = middle(0); i < 200; i++) { const next = middle((i + 1) / 200); lengthMm += dist(last, next); last = next; }
  const v = Math.min(0.99, Math.max(0.01, at)), s = c.evaluate(id, c.kind === 'sheet' ? 0.5 : u, at), r = ring(at);
  return { middle: near(middle(at)), along: near(unit(sub(middle(v + 0.01), middle(v - 0.01)))), surface: near(s.point), normal: near(s.normal), acrossMm: round(c.kind === 'sheet' ? dist(r[0], r[2]) : dist(r[0], r[2])), lengthMm: round(lengthMm) };
}

// ---------------------------------------------------------------- cutting

export interface Cut { part: string; closed: boolean; perimeterMm: number; areaMm2: number; points: Vec3[] }

/** The lines a plane cuts out of the mesh. A closed line that lies inside another one of the same body is a hole. */
export function sectionOf({ mesh, owns }: Built, point: Vec3, normal: Vec3): Cut[] {
  const m = faced(mesh);
  const n = unit(normal), owner = new Map([...owns].flatMap(([name, parts]) => parts.map((p) => [p, name] as const)));
  // No point may lie exactly on the plane, or a line could run through a corner; the shift is far below any measured digit.
  const side = Float64Array.from({ length: m.pointId.length }, (_, v) => dot(sub(corner(m, v), point), n) || 1e-12), where = new Map<number, number>();
  m.pointId.forEach((id, v) => { if (!where.has(id)) where.set(id, side[v]); });
  const height = (v: number): number => where.get(m.pointId[v])!;
  const points = new Map<string, Vec3>(), next = new Map<string, { to: string; part: number }>();
  const cross1 = (a: number, b: number): string => {
    const [p, q] = m.pointId[a] < m.pointId[b] ? [a, b] : [b, a], key = `${m.pointId[p]}:${m.pointId[q]}`;
    if (!points.has(key)) { const x = height(p), y = height(q); points.set(key, mad(corner(m, p), sub(corner(m, q), corner(m, p)), x / (x - y))); }
    return key;
  };
  for (let t = 0; t < m.trianglePart.length; t++) {
    const v = [m.indices[3 * t], m.indices[3 * t + 1], m.indices[3 * t + 2]];
    let from = '', to = '';
    for (let k = 0; k < 3; k++) { const a = v[k], b = v[(k + 1) % 3], x = height(a) > 0, y = height(b) > 0; if (x && !y) from = cross1(a, b); if (!x && y) to = cross1(a, b); }
    if (from) next.set(from, { to, part: m.trianglePart[t] });
  }
  const out: Cut[] = [], ends = new Set([...next.values()].map((x) => x.to)), starts = [...[...next.keys()].filter((k) => !ends.has(k)), ...next.keys()];
  for (const start of starts) {
    if (!next.has(start)) continue;
    const line: Vec3[] = [], share = new Map<number, number>();
    let at = start;
    for (let step = next.get(at); step; step = next.get(at)) { line.push(points.get(at)!); share.set(step.part, (share.get(step.part) ?? 0) + 1); next.delete(at); at = step.to; }
    const closed = at === start;
    if (!closed) line.push(points.get(at)!);
    let around = 0, area: Vec3 = [0, 0, 0];
    line.forEach((p, i) => { if (i || closed) { const q = line[(i || line.length) - 1]; around += dist(p, q); area = add(area, cross(sub(q, point), sub(p, point))); } });
    const names = [...new Set([...share].sort((a, b) => b[1] - a[1]).map(([i]) => owner.get(m.parts[i].name)!))];
    out.push({ part: names.join(' + '), closed, perimeterMm: round(around), areaMm2: closed ? round(Math.abs(dot(area, n)) / 2) : 0, points: line.map(near) });
  }
  return out.sort((a, b) => b.areaMm2 - a.areaMm2);
}
