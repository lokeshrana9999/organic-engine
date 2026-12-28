// Numbers for every vertex of a built asset, to be drawn over it: how near something else is, how thick the wall is, how far
// the material gave. They are measured the way `measure` and the checker measure, and say nothing about validity.
import { BufferAttribute, BufferGeometry, Ray, Vector3 } from 'three';
import { MeshBVH } from 'three-mesh-bvh';
import { MARKS, NO_CHART, type CheckItem, type Issue, type MaterialDeclaration, type Mesh, type Vec3 } from '../contract/types.ts';
import { measureMaterial, regionTriangles } from '../check/index.ts';
import type { Built, Recipe } from '../recipe/index.ts';
import { faced } from '../recipe/faces.ts';
import { AskError, oneSurface } from './numbers.ts';

export const MAPS = ['contact', 'gap', 'thickness', 'strain'] as const;
export type MapKind = (typeof MAPS)[number];
/** Where a vertex lies: its part, its chart and its place there. None on the rounding of a join. */
export interface Address { part: string; chart?: string; u?: number; v?: number }
export interface Extreme { value: number; at: Vec3; vertex: number; address: Address }
export interface ValueMap {
  kind: MapKind; unit: 'mm' | 'ratio';
  /** One for every vertex, NaN where there is nothing to measure. */
  values: Float32Array;
  /** The scale: what its ends stand for, which need not be the extremes. */
  from: number; to: number;
  least?: Extreme; greatest?: Extreme;
  /** Limits that hold for what is shown, by name. */
  limits: { name: string; value: number }[];
}

/** Farther apart than this, mm, is no matter of contact. */
const NEAR = 0.1;
/** The scale of strain runs at least this far to both sides, or rounding would look like a pull. */
const LEAST_STRAIN = 1e-3;
/** Steps off the surface before a ray sets out, mm. */
const OFF = 1e-6;

const placeOf = (m: Mesh, v: number): Vec3 => [m.positions[3 * v], m.positions[3 * v + 1], m.positions[3 * v + 2]];
const round = (x: number): number => Number(x.toPrecision(6));
export function addressOf(m: Mesh, v: number): Address {
  const part = m.parts[m.vertexPart[v]], chart = part.charts[m.vertexChart[v]];
  return { part: part.name, ...(m.vertexChart[v] === NO_CHART || !chart ? {} : { chart: chart.id, u: round(m.uv[2 * v]), v: round(m.uv[2 * v + 1]) }) };
}

/** The same recipe with every part asked for its shape at rest. The limits are out of reach, so none is broken. */
export const restingAll = (recipe: Recipe): Recipe => ({ ...recipe, parts: Object.fromEntries(Object.entries(recipe.parts).map(([name, p]) => [name, ['sheet', 'tube', 'solid', 'patches'].includes(p.type) && !p.material || (p.type === 'band' && p.length !== undefined && !p.material) ? { ...p, material: { stretch: 10 } } : p])) as Recipe['parts'] });

/** Triangles as a tree to ask for the nearest place. */
function treeOf(m: Mesh, triangles: readonly number[]): MeshBVH | undefined {
  if (!triangles.length) return undefined;
  const g = new BufferGeometry();
  g.setAttribute('position', new BufferAttribute(m.positions as unknown as Float32Array, 3));
  g.setIndex(triangles.flatMap((t) => [m.indices[3 * t], m.indices[3 * t + 1], m.indices[3 * t + 2]]));
  return new MeshBVH(g);
}

/** From every vertex to the nearest place that is not its own surface: another part it isn't grown together with, or the other of two places that may rest on each other. */
function gaps(built: Built): Float32Array {
  const m = faced(built.mesh), n = m.pointId.length, out = new Float32Array(n).fill(NaN), by: number[][] = m.parts.map(() => []), p = new Vector3(), hit = { point: new Vector3(), distance: 0, faceIndex: 0 };
  m.trianglePart.forEach((q, t) => by[q].push(t));
  const look = (tree: MeshBVH | undefined, vertices: Iterable<number>): void => {
    if (tree) for (const v of vertices) { p.fromArray(m.positions as unknown as number[], 3 * v); const got = tree.closestPointToPoint(p, hit, 0, Number.isNaN(out[v]) ? Infinity : out[v]); if (got && !(got.distance >= out[v])) out[v] = got.distance; }
  };
  const trees = by.map((list) => treeOf(m, list)), own: number[][] = m.parts.map(() => []);
  m.vertexPart.forEach((q, v) => own[q].push(v));
  for (let a = 0; a < m.parts.length; a++) for (let b = 0; b < m.parts.length; b++) if (a !== b && !oneSurface(built, m.parts[a].name, m.parts[b].name)) look(trees[b], own[a]);
  // Two places of one part, or of parts that are one surface.
  for (const { a, b } of built.subject.touches ?? []) {
    const [one, two] = [a, b].map((id) => regionTriangles(built.subject, id)), corners = (list: readonly number[]): Set<number> => new Set(list.flatMap((t) => [m.indices[3 * t], m.indices[3 * t + 1], m.indices[3 * t + 2]]));
    look(treeOf(m, two), corners(one));
    look(treeOf(m, one), corners(two));
  }
  return out;
}

/** From every vertex straight through to the other side of its part. */
function walls({ mesh: m }: Built): Float32Array {
  // From the rim of a sheet the way through runs across its width, which is no thickness.
  const rims = m.parts.map((p) => p.charts.map(({ id }) => /^rim(\.|$)/.test(id)));
  const n = m.pointId.length, out = new Float32Array(n).fill(NaN), by: number[][] = m.parts.map(() => []);
  m.trianglePart.forEach((q, t) => by[q].push(t));
  const trees = by.map((list) => treeOf(m, list)), sum = new Float64Array(3 * n), from = new Vector3(), way = new Vector3(), at = (v: number): Vector3 => new Vector3(...placeOf(m, v));
  // The way in is that of the triangles as they are, so that relief counts.
  for (let t = 0; t < m.trianglePart.length; t++) { const v = [0, 1, 2].map((k) => m.indices[3 * t + k]), [a, b, c] = v.map(at), face = b.sub(a).cross(c.sub(a)); for (const x of v) { sum[3 * x] += face.x; sum[3 * x + 1] += face.y; sum[3 * x + 2] += face.z; } }
  for (let v = 0; v < n; v++) {
    way.set(-sum[3 * v], -sum[3 * v + 1], -sum[3 * v + 2]);
    if (!(way.length() > 0) || m.vertexChart[v] === NO_CHART || rims[m.vertexPart[v]][m.vertexChart[v]]) continue;
    way.normalize();
    from.set(...placeOf(m, v)).addScaledVector(way, OFF);
    const got = trees[m.vertexPart[v]]?.raycastFirst(new Ray(from, way), 2);
    if (got) out[v] = got.distance;
  }
  return out;
}

/** How far each place gave from its shape at rest, as a share of its length: the longer or the shorter way, whichever changed more. */
function strains(built: Built): Float32Array {
  const out = new Float32Array(built.mesh.pointId.length).fill(NaN);
  for (const { part } of built.subject.rest ?? []) {
    const got = measureMaterial(built.subject, part)?.map;
    got?.longest.forEach((x, v) => { const [more, less] = [x - 1, got.shortest[v] - 1]; if (Number.isFinite(more) && Number.isFinite(less)) out[v] = Math.abs(more) >= Math.abs(less) ? more : less; });
  }
  return out;
}

/**
 * `built` for a map of strain has to come from `restingAll`; `asked` holds the limits that the recipe itself gives. With `only`
 * the numbers and the scale are those of these parts, each still measured to everything.
 */
export function mapOf(built: Built, kind: MapKind, asked: readonly Pick<MaterialDeclaration, 'stretch' | 'squeeze'>[] = [], only?: readonly string[]): ValueMap {
  const m = built.mesh, values = kind === 'thickness' ? walls(built) : kind === 'strain' ? strains(built) : gaps(built);
  if (kind === 'contact') values.forEach((x, v) => { if (!(x <= NEAR)) values[v] = NaN; });
  if (only?.length) { const own = new Set(only.flatMap((name) => [name, ...(built.owns.get(name) ?? [])])), mine = m.parts.map((p) => own.has(p.name)); values.forEach((_, v) => { if (!mine[m.vertexPart[v]]) values[v] = NaN; }); }
  let least = -1, greatest = -1;
  values.forEach((x, v) => { if (Number.isNaN(x)) return; if (least < 0 || x < values[least]) least = v; if (greatest < 0 || x > values[greatest]) greatest = v; });
  if (least < 0) {
    const why: Record<MapKind, string> = { contact: `Nothing comes within ${NEAR} mm of anything else.`, gap: 'There is nothing else to measure to: a gap needs two parts that are not grown together, or two places in `touches`.', thickness: 'No part has another side to measure to.', strain: 'No part has a shape at rest to compare with: sheets, tubes, solids and patches do.' };
    throw new AskError(why[kind]);
  }
  const extreme = (v: number): Extreme => ({ value: round(values[v]), at: placeOf(m, v).map(round) as unknown as Vec3, vertex: v, address: addressOf(m, v) }), [lo, hi] = [values[least], values[greatest]];
  // Strain has a middle that means no change, so its scale is as long to both sides.
  const far = Math.max(Math.abs(lo), Math.abs(hi), LEAST_STRAIN), [from, to] = kind === 'contact' ? [0, NEAR] : kind === 'strain' ? [-far, far] : [lo, hi > lo ? hi : lo + 1e-6];
  const material = (key: 'stretch' | 'squeeze'): number[] => asked.flatMap((a) => a[key] ?? []), tight = (name: string, list: number[], sign: 1 | -1): { name: string; value: number }[] => (list.length ? [{ name, value: sign * Math.min(...list) }] : []);
  const limits = kind === 'contact' ? [{ name: 'counts as touching', value: MARKS.restingDepth }] : kind === 'strain' ? [...tight('stretch', material('stretch'), 1), ...tight('squeeze', material('squeeze'), -1)] : [];
  return { kind, unit: kind === 'strain' ? 'ratio' : 'mm', values, from, to, least: extreme(least), greatest: extreme(greatest), limits };
}

/** One finding of the checker with where it is on the mesh, by the number under which tools and viewer know it. */
export interface Fault {
  fault: number; check: string; outcome: string; code: string; message: string; parts: string[]; at?: Vec3; observed?: number; limit?: number; unit?: string;
  /** The first of its triangles: its number, its middle and its address. */ first?: { triangle: number; at: Vec3 } & Address;
  /** Corners of the triangles that show it. */ triangles?: [Vec3, Vec3, Vec3][];
}

/** Every finding, in the order of the report. Numbers start at 1. */
export function faultsOf(items: readonly CheckItem[], mesh?: Mesh): Fault[] {
  const out: Fault[] = [];
  for (const i of items) if (i.outcome === 'fail' || i.outcome === 'unresolved') for (const issue of i.issues) out.push(faultOf(out.length + 1, i, issue, mesh));
  return out;
}

function faultOf(fault: number, { name, outcome }: CheckItem, { witnesses = [], code, message, parts, at, observed, limit, unit }: Issue, mesh?: Mesh): Fault {
  const said = { fault, check: name, outcome, code, message, parts, ...(at ? { at } : {}), ...(observed === undefined ? {} : { observed }), ...(limit === undefined ? {} : { limit }), ...(unit ? { unit } : {}) }, list = witnesses.filter((t) => mesh && t >= 0 && t < mesh.trianglePart.length);
  if (!mesh || !list.length) return said;
  const corners = (t: number): number[] => [0, 1, 2].map((k) => mesh.indices[3 * t + k]), triangles = list.map((t) => corners(t).map((v) => placeOf(mesh, v)) as [Vec3, Vec3, Vec3]), [t] = list, vs = corners(t), p = mesh.parts[mesh.trianglePart[t]], chart = mesh.vertexChart[vs[0]];
  const middle = (three: readonly (readonly number[])[]): number[] => three[0].map((_, k) => round((three[0][k] + three[1][k] + three[2][k]) / 3)), one = chart !== NO_CHART && vs.every((v) => mesh.vertexChart[v] === chart && mesh.vertexPart[v] === mesh.trianglePart[t]);
  const uv = one ? middle(vs.map((v) => [mesh.uv[2 * v], mesh.uv[2 * v + 1]])) : [];
  return { ...said, first: { triangle: t, at: middle(triangles[0]) as unknown as Vec3, part: p.name, ...(one ? { chart: p.charts[chart].id, u: uv[0], v: uv[1] } : {}) }, triangles };
}
