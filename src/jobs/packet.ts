// A mesh as one block of bytes for the viewer: a JSON head, then plain arrays. Single precision is enough to look at.
import type { Mesh } from '../contract/types.ts';
import { faced, insideOf } from '../recipe/faces.ts';
import { along } from '../motion/curve.ts';
import type { Film } from '../motion/film.ts';
import type { ValueMap } from '../engine/maps.ts';

export interface PacketHead { vertices: number; indices: number; triangles: number; parts: { name: string; owner: string }[]; min: number[]; max: number[] }

/** Normals of the mesh as it is, relief included, averaged by area over every triangle at a point. */
export function shadingNormals(m: Mesh): Float32Array {
  const { positions: p, indices, pointId } = m, sum = new Float64Array(3 * pointId.length), out = new Float32Array(sum.length);
  for (let i = 0; i < indices.length; i += 3) {
    const a = 3 * indices[i], b = 3 * indices[i + 1], c = 3 * indices[i + 2];
    const ux = p[b] - p[a], uy = p[b + 1] - p[a + 1], uz = p[b + 2] - p[a + 2], wx = p[c] - p[a], wy = p[c + 1] - p[a + 1], wz = p[c + 2] - p[a + 2];
    const n = [uy * wz - uz * wy, uz * wx - ux * wz, ux * wy - uy * wx];
    for (let k = 0; k < 3; k++) for (let j = 0; j < 3; j++) sum[3 * pointId[indices[i + k]] + j] += n[j];
  }
  for (let v = 0; v < pointId.length; v++) {
    const at = 3 * pointId[v], long = Math.hypot(sum[at], sum[at + 1], sum[at + 2]) || 1;
    for (let j = 0; j < 3; j++) out[3 * v + j] = sum[at + j] / long;
  }
  return out;
}

/** Layout after the head: positions f32x3, normals f32x3, indices u32, part of each vertex u16, part of each triangle u16. */
export function packMesh(mesh: Mesh, owns: ReadonlyMap<string, readonly string[]>): Uint8Array {
  const m = faced(mesh, true), owner = new Map([...owns].flatMap(([name, parts]) => parts.flatMap((p) => [[p, name], [insideOf(p), name]] as const))), min = [Infinity, Infinity, Infinity], max = [-Infinity, -Infinity, -Infinity];
  for (let i = 0; i < m.positions.length; i++) { min[i % 3] = Math.min(min[i % 3], m.positions[i]); max[i % 3] = Math.max(max[i % 3], m.positions[i]); }
  const head: PacketHead = { vertices: m.pointId.length, indices: m.indices.length, triangles: m.trianglePart.length, parts: m.parts.map((p) => ({ name: p.name, owner: owner.get(p.name) ?? p.name })), min, max };
  return Buffer.concat([...headed(head), raw(new Float32Array(m.positions)), raw(shadingNormals(m)), raw(m.indices), raw(m.vertexPart), raw(m.trianglePart)]);
}

/** Numbers for every vertex and places at rest, for the viewer: after the head the values f32, then the places f32x3, NaN where there are none. */
export function packOverlay({ map, rest }: { map?: ValueMap; rest?: Float32Array }): Uint8Array {
  const { values, ...about } = map ?? { values: new Float32Array() };
  return Buffer.concat([...headed({ ...(map ? { map: about } : {}), values: values.length, rest: rest?.length ?? 0 }), raw(values), raw(rest ?? new Float32Array())]);
}

export interface FilmHead {
  clip: string; seconds: number; loop: boolean; curve?: true; times: number[]; vertices: number; moving: number; min: number[]; max: number[];
  bones: { name: string; part: string; parent: number; at: readonly number[]; x: readonly number[]; y: readonly number[]; z: readonly number[] }[];
}

/**
 * The frames of a clip, only for the vertices that ever move. After the head: which vertices u32; per frame their positions f32x3;
 * then per frame the motion of every bone from its rest as 3 rows of 4 f32, and for every vertex of the mesh its bones' shares
 * f32x8; per frame the normals i16x3 as shares of 32767; for every vertex its bones u16x8. Without bones those blocks are empty.
 * When vertices follow a curve, the head says so and right after the positions come, for each step between frames, their second
 * and then their third control points f32x3.
 */
export function packFilm(still: Mesh, { clip, times, frames, controls, skeleton, bones }: Film): Uint8Array {
  const n = still.pointId.length, base = shadingNormals(still), normals = frames.map((m) => (m === still ? base : shadingNormals(m))), moving: number[] = [], min = [Infinity, Infinity, Infinity], max = [-Infinity, -Infinity, -Infinity];
  for (let v = 0; v < n; v++) if (frames.some((m, f) => m !== still && [0, 1, 2].some((k) => m.positions[3 * v + k] !== still.positions[3 * v + k] || normals[f][3 * v + k] !== base[3 * v + k]))) moving.push(v);
  const places = new Float32Array(3 * moving.length * frames.length), facing = new Int16Array(places.length);
  frames.forEach((m, f) => {
    moving.forEach((v, i) => { for (let k = 0; k < 3; k++) { const at = 3 * (f * moving.length + i) + k; places[at] = m.positions[3 * v + k]; facing[at] = Math.round(32767 * normals[f][3 * v + k]); } });
    for (let i = 0; i < m.positions.length; i++) { min[i % 3] = Math.min(min[i % 3], m.positions[i]); max[i % 3] = Math.max(max[i % 3], m.positions[i]); }
  });
  const inner = new Float32Array(controls ? 6 * moving.length * (times.length - 1) : 0);
  controls?.forEach(({ second, third }, f) => [second, third].forEach((c, x) => {
    moving.forEach((v, i) => { for (let k = 0; k < 3; k++) inner[3 * ((2 * f + x) * moving.length + i) + k] = c[3 * v + k]; });
    c.forEach((q, i) => { min[i % 3] = Math.min(min[i % 3], q); max[i % 3] = Math.max(max[i % 3], q); });
  }));
  const head: FilmHead = { clip: clip.id, seconds: clip.seconds, loop: clip.loop, ...(controls ? { curve: true as const } : {}), times, vertices: n, moving: moving.length, min, max, bones: (skeleton?.bones ?? []).map(({ name, part, parent, rest }) => ({ name, part, parent, ...rest })) };
  const motion = new Float32Array(skeleton ? 12 * skeleton.bones.length * frames.length : 0);
  if (skeleton) bones.forEach((b, f) => motion.set(b, 12 * skeleton.bones.length * f));
  return Buffer.concat([...headed(head), raw(Uint32Array.from(moving)), raw(places), raw(inner), raw(motion), raw(skeleton?.weights ?? new Float32Array()), raw(facing), raw(skeleton?.joints ?? new Uint16Array())]);
}

/** The still mesh with its vertices where a packed clip has them at a moment. They are the very places the viewer shows, in single precision. */
export function meshAt(still: Mesh, film: Uint8Array, t: number): Mesh {
  const long = new DataView(film.buffer, film.byteOffset).getUint32(0, true), head = JSON.parse(Buffer.from(film.buffer, film.byteOffset + 4, long).toString()) as FilmHead, n = head.moving, body = new Uint8Array(film.subarray(4 + long));
  if (head.vertices !== still.pointId.length) throw new Error('This clip was worked out on another mesh.');
  const moving = new Uint32Array(body.buffer, 0, n), places = new Float32Array(body.buffer, 4 * n, 3 * n * head.times.length), { times } = head;
  const k = Math.max(0, Math.min(times.length - 2, times.findLastIndex((a) => a <= t))), s = (t - times[k]) / (times[k + 1] - times[k]), positions = still.positions.slice();
  const inner = new Float32Array(body.buffer, 4 * n + places.byteLength, head.curve ? 6 * n * (times.length - 1) : 0);
  for (let i = 0; i < n; i++) for (let j = 0; j < 3; j++) { const a = 3 * (n * k + i) + j, c = a + 3 * n * k; positions[3 * moving[i] + j] = head.curve ? along(places[a], inner[c], inner[c + 3 * n], places[a + 3 * n], s) : places[a] + s * (places[a + 3 * n] - places[a]); }
  return { ...still, positions };
}

const raw = (a: Float32Array | Uint32Array | Uint16Array | Int16Array): Buffer => Buffer.from(a.buffer, a.byteOffset, a.byteLength);
function headed(head: object): Buffer[] {
  let text = JSON.stringify(head);
  text += ' '.repeat((4 - (Buffer.byteLength(text) % 4)) % 4);
  const words = Buffer.from(text), length = Buffer.alloc(4);
  length.writeUInt32LE(words.length);
  return [length, words];
}
