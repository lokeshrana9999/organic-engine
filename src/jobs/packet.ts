// A mesh as one block of bytes for the viewer: a JSON head, then plain arrays. Single precision is enough to look at.
import type { Mesh } from '../contract/types.ts';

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
export function packMesh(m: Mesh, owns: ReadonlyMap<string, readonly string[]>): Uint8Array {
  const owner = new Map([...owns].flatMap(([name, parts]) => parts.map((p) => [p, name] as const))), min = [Infinity, Infinity, Infinity], max = [-Infinity, -Infinity, -Infinity];
  for (let i = 0; i < m.positions.length; i++) { min[i % 3] = Math.min(min[i % 3], m.positions[i]); max[i % 3] = Math.max(max[i % 3], m.positions[i]); }
  const head: PacketHead = { vertices: m.pointId.length, indices: m.indices.length, triangles: m.trianglePart.length, parts: m.parts.map((p) => ({ name: p.name, owner: owner.get(p.name) ?? p.name })), min, max };
  let text = JSON.stringify(head);
  text += ' '.repeat((4 - (Buffer.byteLength(text) % 4)) % 4);
  const words = Buffer.from(text), length = Buffer.alloc(4);
  length.writeUInt32LE(words.length);
  const bytes = (a: Float32Array | Uint32Array | Uint16Array): Buffer => Buffer.from(a.buffer, a.byteOffset, a.byteLength);
  return Buffer.concat([length, words, bytes(new Float32Array(m.positions)), bytes(shadingNormals(m)), bytes(m.indices), bytes(m.vertexPart), bytes(m.trianglePart)]);
}
