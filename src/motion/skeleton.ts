// Bones and weights worked out from the parts themselves (plan step 13). Every joined part gets a chain of bones along its
// middle line. A bone's motion is that of the exact shape at its place, so a pose is solved first and the bones follow.
//
// Where a part grows out of another the weights run over smoothly from one chain to the other: they start sharp and are
// spread along the surface like heat, over a distance that belongs to the join.
import type { Carrier, Mesh, Vec3 } from '../contract/types.ts';
import { NO_CHART } from '../contract/types.ts';
import { cross, dist, dot, leastAligned, len, mad, mul, reject, sub, unit } from '../math/vec.ts';

/** Most bones one vertex may follow (D15). */
export const INFLUENCES = 8;
/** How far the weights spread at a join, in shares of its radius, and where the spreading ends, in shares of that. */
const SPREAD = 0.45, ENDS = 3.5;
const SAMPLES = 64;

/** A place and three directions. */
export interface Pose { at: Vec3; x: Vec3; y: Vec3; z: Vec3 }
export interface Bone { name: string; part: string; parent: number; station: number; rest: Pose }
export interface Skeleton {
  bones: Bone[];
  /** For each vertex up to INFLUENCES bones and their shares, which add up to 1. Unused places hold 0. */
  joints: Uint16Array;
  weights: Float32Array;
  /** Vertices whose surface belongs to a joint: exact motion is not defined there. */
  soft: Uint8Array;
}

/** The middle of a part at a station and the way it faces there. Works for every kind of shape. */
export function poseOf(c: Carrier, station: number): Pose {
  const id = c.charts[0].id, sheet = c.kind === 'sheet';
  const middle = (v: number): Vec3 => (sheet ? c.evaluate(id, 0.5, v).point : mul([0, 0.25, 0.5, 0.75].map((u) => c.evaluate(id, u, v).point).reduce((a, b) => [a[0] + b[0], a[1] + b[1], a[2] + b[2]]), 0.25));
  const v = Math.min(0.97, Math.max(0.03, station)), z = unit(sub(middle(v + 0.01), middle(v - 0.01))), here = middle(v);
  const spoke = sheet ? c.evaluate(id, 0.75, v).point : c.evaluate(id, 0, v).point;
  let x = reject(sub(spoke, here), z);
  if (!(len(x) > 1e-9)) x = reject(leastAligned(z), z);
  x = unit(x);
  return { at: middle(station), x, y: cross(z, x), z };
}

/** Quadratic B-spline: over three bones, without a kink where one takes over from another. */
const bump = (x: number): number => { const a = Math.abs(x); return a < 0.5 ? 0.75 - a * a : a < 1.5 ? 0.5 * (1.5 - a) ** 2 : 0; };

/** Stations of the bones of a chain. One bone sits at the root, where the part turns from. */
export const stationsOf = (count: number): number[] => (count === 1 ? [0.5] : Array.from({ length: count }, (_, i) => 0.04 + (0.92 * i) / (count - 1)));

function chain(stations: readonly number[], v: number): number[] {
  if (stations.length === 1) return [1];
  const h = stations[1] - stations[0], x = Math.min(stations.at(-1)!, Math.max(stations[0], v)), w = stations.map((s) => bump((x - s) / h)), sum = w.reduce((a, b) => a + b);
  return w.map((q) => q / sum);
}

/** Where along a part a point lies, by the nearest place of its middle line. */
function finder(c: Carrier): (p: Vec3) => number {
  const line = Array.from({ length: SAMPLES + 1 }, (_, i) => poseOf(c, i / SAMPLES).at);
  return (p) => {
    let best = Infinity, at = 0;
    for (let i = 0; i < SAMPLES; i++) {
      const d = sub(line[i + 1], line[i]), q = dot(d, d), t = q > 0 ? Math.min(1, Math.max(0, dot(sub(p, line[i]), d) / q)) : 0, far = dist(p, mad(line[i], d, t));
      if (far < best) { best = far; at = (i + t) / SAMPLES; }
    }
    return at;
  };
}

/** Faces whose second coordinate runs along the part. Rims and the walls of holes do not. */
const RUNS: ReadonlySet<string | undefined> = new Set(['side', 'inner', 'front', 'back']);

export interface Growth { part: string; on: string; radius: number }

/** `counts`: how many bones each part gets. Parts left out get none and must not be joined to one that has some. */
export function makeSkeleton(mesh: Mesh, shapes: ReadonlyMap<string, Carrier>, growth: readonly Growth[], counts: ReadonlyMap<string, number>): Skeleton {
  const bones: Bone[] = [], first = new Map<string, number>(), find = new Map<string, (p: Vec3) => number>();
  for (const [part, count] of counts) {
    const c = shapes.get(part)!, on = growth.find((g) => g.part === part)?.on;
    find.set(part, finder(c));
    first.set(part, bones.length);
    stationsOf(count).forEach((station, i) => {
      const rest = poseOf(c, station), chainOf = on === undefined ? undefined : bones.map((b, k) => ({ b, k })).filter(({ b }) => b.part === on);
      const parent = i ? bones.length - 1 : chainOf?.length ? chainOf.reduce((a, b) => (dist(b.b.rest.at, rest.at) < dist(a.b.rest.at, rest.at) ? b : a)).k : -1;
      bones.push({ name: `${part}.${i}`, part, parent, station, rest });
    });
  }

  // Points of the surface, and what each follows as long as its own part is all there is.
  const n = mesh.pointId.length, nb = bones.length, points = Math.max(-1, ...mesh.pointId) + 1, place: Vec3[] = new Array(points), owner = new Int32Array(points).fill(-1), blend = new Uint8Array(points);
  const names = mesh.parts.map((p) => p.name), W: (Map<number, number> | undefined)[] = new Array(points);
  for (let v = 0; v < n; v++) {
    const id = mesh.pointId[v], part = names[mesh.vertexPart[v]];
    if (mesh.vertexChart[v] === NO_CHART) blend[id] = 1;
    if (W[id] || !counts.has(part)) continue;
    const p: Vec3 = [mesh.positions[3 * v], mesh.positions[3 * v + 1], mesh.positions[3 * v + 2]], c = shapes.get(part)!, chart = mesh.vertexChart[v];
    // Charts that run along the part know the station themselves.
    const along = chart !== NO_CHART && RUNS.has(c.charts[chart]?.id) ? mesh.uv[2 * v + 1] : find.get(part)!(p), stations = stationsOf(counts.get(part)!), from = first.get(part)!;
    place[id] = p;
    owner[id] = mesh.vertexPart[v];
    W[id] = new Map(chain(stations, along).flatMap((w, i) => (w > 1e-9 ? [[from + i, w] as const] : [])));
  }

  const near: Map<number, number>[] = Array.from({ length: points }, () => new Map());
  for (let i = 0; i < mesh.indices.length; i += 3) for (let k = 0; k < 3; k++) {
    // Cotangent weights, which do not depend on how the surface is cut into triangles; never below 0.
    const [a, b, c] = [0, 1, 2].map((q) => mesh.pointId[mesh.indices[i + ((k + q) % 3)]]);
    if (!W[a] || !W[b] || !W[c]) continue;
    const u = sub(place[a], place[c]), w = sub(place[b], place[c]), half = Math.max(1e-3, dot(u, w) / Math.max(1e-12, len(cross(u, w)))) / 2;
    near[a].set(b, (near[a].get(b) ?? 0) + half);
    near[b].set(a, (near[b].get(a) ?? 0) + half);
  }
  const area = new Float64Array(points);
  for (let i = 0; i < mesh.indices.length; i += 3) {
    const [a, b, c] = [0, 1, 2].map((k) => mesh.pointId[mesh.indices[i + k]]);
    if (!W[a] || !W[b] || !W[c]) continue;
    const s = len(cross(sub(place[b], place[a]), sub(place[c], place[a]))) / 6;
    area[a] += s; area[b] += s; area[c] += s;
  }

  const soft = new Uint8Array(points);
  for (const g of growth) {
    if (!counts.has(g.part)) continue;
    const reach = SPREAD * g.radius, mine = names.indexOf(g.part), other = names.indexOf(g.on);
    // The zone: along the surface from where the two parts meet.
    const far = new Map<number, number>(), open: [number, number][] = [];
    for (let id = 0; id < points; id++) if (W[id] && (owner[id] === mine || owner[id] === other)) for (const q of near[id].keys()) if (owner[q] !== owner[id] && (owner[q] === mine || owner[q] === other)) { far.set(id, 0); open.push([0, id]); break; }
    for (let at = open.shift(); at; at = open.shift()) {
      if (at[0] > far.get(at[1])!) continue;
      for (const q of near[at[1]].keys()) {
        const d = at[0] + dist(place[q], place[at[1]]);
        if (d > ENDS * reach || d >= (far.get(q) ?? Infinity)) continue;
        far.set(q, d);
        let i = open.length;
        while (i > 0 && open[i - 1][0] > d) i--;
        open.splice(i, 0, [d, q]);
      }
    }
    const zone = [...far.keys()], index = new Map(zone.map((id, i) => [id, i])), used = [...new Set(zone.flatMap((id) => [...near[id].keys(), id].flatMap((q) => [...W[q]!.keys()])))];
    for (const id of zone) soft[id] = 1;
    const t = (reach * reach) / 4, out = zone.map(() => new Map<number, number>());
    for (const bone of used) {
      let x = Float64Array.from(zone, (id) => W[id]!.get(bone) ?? 0);
      for (let round = 0; round < 2; round++) x = spreadOnce(zone, index, near, area, t, x, (id) => W[id]!.get(bone) ?? 0);
      x.forEach((w, i) => { if (w > 1e-4) out[i].set(bone, w); });
    }
    zone.forEach((id, i) => { W[id] = out[i]; });
  }

  const joints = new Uint16Array(n * INFLUENCES), weights = new Float32Array(n * INFLUENCES), pick = W.map((w) => {
    if (!w) return [];
    const top = [...w].sort((a, b) => b[1] - a[1] || a[0] - b[0]).slice(0, INFLUENCES), sum = top.reduce((s, q) => s + q[1], 0);
    return top.map(([b, q]) => [b, q / sum] as const);
  });
  for (let v = 0; v < n; v++) pick[mesh.pointId[v]]?.forEach(([b, w], k) => { joints[v * INFLUENCES + k] = b; weights[v * INFLUENCES + k] = w; });
  if (nb > 0xffff) throw new Error('too many bones');
  return { bones, joints, weights, soft: Uint8Array.from(mesh.pointId, (id) => soft[id] | blend[id]) };
}

/** One step of heat, solved for its end so that it is stable: (area + t K) x = area x0, by conjugate gradients. Outside the zone nothing changes. */
function spreadOnce(zone: readonly number[], index: ReadonlyMap<number, number>, near: readonly Map<number, number>[], area: Float64Array, t: number, x0: Float64Array, outside: (id: number) => number): Float64Array<ArrayBuffer> {
  const n = zone.length, b = Float64Array.from(zone, (id, i) => { let s = area[id] * x0[i]; for (const [q, k] of near[id]) if (!index.has(q)) s += t * k * outside(q); return s; });
  const row = zone.map((id) => [...near[id]].map(([q, k]) => [index.get(q) ?? -1, k] as const)), diagonal = zone.map((id, i) => area[id] + t * row[i].reduce((s, [, k]) => s + k, 0));
  const times = (x: Float64Array): Float64Array => Float64Array.from(x, (v, i) => { let s = diagonal[i] * v; for (const [q, k] of row[i]) if (q >= 0) s -= t * k * x[q]; return s; });
  const x = Float64Array.from(x0), r = times(x).map((v, i) => b[i] - v), z = r.map((v, i) => v / diagonal[i]), p = z.slice();
  let rz = r.reduce((s, v, i) => s + v * z[i], 0);
  for (let k = 0; k < 4 * n && rz > 1e-18; k++) {
    const Ap = times(p), a = rz / p.reduce((s, v, i) => s + v * Ap[i], 0);
    for (let i = 0; i < n; i++) { x[i] += a * p[i]; r[i] -= a * Ap[i]; z[i] = r[i] / diagonal[i]; }
    const next = r.reduce((s, v, i) => s + v * z[i], 0), c = next / rz;
    for (let i = 0; i < n; i++) p[i] = z[i] + c * p[i];
    rz = next;
  }
  return x;
}

/** Rotation and shift that take each bone from its rest to a pose, as 3 rows of 4. */
export function moves(skeleton: Skeleton, posed: readonly Pose[]): Float64Array {
  const out = new Float64Array(12 * posed.length);
  skeleton.bones.forEach(({ rest: a }, i) => {
    const b = posed[i];
    for (let r = 0; r < 3; r++) {
      const row = [0, 1, 2].map((c) => b.x[r] * a.x[c] + b.y[r] * a.y[c] + b.z[r] * a.z[c]);
      out.set(row, 12 * i + 4 * r);
      out[12 * i + 4 * r + 3] = b.at[r] - row[0] * a.at[0] - row[1] * a.at[1] - row[2] * a.at[2];
    }
  });
  return out;
}

/** Moves the vertices that follow bones. The others are left as they are. */
export function skin(mesh: Mesh, { joints, weights }: Skeleton, move: Float64Array, positions: Float64Array, normals: Float64Array): void {
  for (let v = 0; v < mesh.pointId.length; v++) {
    const at = v * INFLUENCES;
    if (!weights[at]) continue;
    const m = new Float64Array(12);
    for (let k = 0; k < INFLUENCES && weights[at + k] > 0; k++) for (let i = 0; i < 12; i++) m[i] += weights[at + k] * move[12 * joints[at + k] + i];
    const p = [0, 1, 2].map((d) => mesh.positions[3 * v + d]), q = [0, 1, 2].map((d) => mesh.surfaceNormals[3 * v + d]);
    let long = 0;
    for (let r = 0; r < 3; r++) {
      positions[3 * v + r] = m[4 * r] * p[0] + m[4 * r + 1] * p[1] + m[4 * r + 2] * p[2] + m[4 * r + 3];
      normals[3 * v + r] = m[4 * r] * q[0] + m[4 * r + 1] * q[1] + m[4 * r + 2] * q[2];
      long += normals[3 * v + r] ** 2;
    }
    for (let r = 0; r < 3; r++) normals[3 * v + r] /= Math.sqrt(long);
  }
}
