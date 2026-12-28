// A finished mesh as a file that other programs open. Written from the mesh the checker judged, by writers of our own.
import type { Mesh } from '../contract/types.ts';
import { shadingNormals } from '../jobs/packet.ts';
import { faced } from '../recipe/faces.ts';

export type Format = 'glb' | 'obj';
export const FORMATS: readonly Format[] = ['glb', 'obj'];

/** What a file says about where it comes from. */
export interface About { asset: string; revision: string; status: 'valid' | 'draft' }

/** What is not in a file, by format. */
export const LOSSES: Record<Format, readonly string[]> = {
  glb: [
    'Lengths are in metres and +Y is up, as the format asks for: a place [x, y, z] in mm is written as [x, z, -y] / 1000.',
    'Numbers have 32 bits, about 7 digits.',
    'Points where the surface is cut open for u and v, and where two parts join, are there twice; joined parts are closed only together.',
    'There is no recipe, no limits, no names of places, no addresses but u and v, and no clips.',
  ],
  obj: [
    'The format names no unit: lengths are in mm and +Z is up.',
    'Places have 9 digits, normals 7.',
    'Colours stand behind the places, which not every program reads.',
    'Points where the surface is cut open for u and v, and where two parts join, are there twice; joined parts are closed only together.',
    'There is no recipe, no limits, no names of places, no addresses but u and v, and no clips.',
  ],
};

interface Node { name: string; /** Vertices of the mesh, in the order they are written. */ vertices: number[]; /** Corners, as numbers into those. */ corners: number[] }

/** One node for each part: its triangles, and every vertex they use. */
function nodesOf(m: Mesh): Node[] {
  const nodes = m.parts.map((p): Node => ({ name: p.name, vertices: [], corners: [] })), at = m.parts.map(() => new Map<number, number>());
  for (let t = 0; t < m.trianglePart.length; t++) {
    const p = m.trianglePart[t], { vertices, corners } = nodes[p];
    for (let k = 0; k < 3; k++) {
      const v = m.indices[3 * t + k];
      let i = at[p].get(v);
      if (i === undefined) { at[p].set(v, (i = vertices.length)); vertices.push(v); }
      corners.push(i);
    }
  }
  return nodes.filter((n) => n.corners.length);
}

/** Colour of each vertex, red, green and blue from 0 to 1 as written in the recipe. */
function coloursIn(m: Mesh, colours: Readonly<Record<string, string>>): Float64Array {
  const told = faced(m, true), by = told.parts.map((p) => { const hex = colours[p.name] ?? '#9aa58f'; return [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255); }), out = new Float64Array(3 * m.pointId.length);
  told.vertexPart.forEach((p, v) => out.set(by[p], 3 * v));
  return out;
}
/** The same as light, which is what glTF stores. */
const linear = (c: number): number => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);

const FLOAT = 5126, UINT = 5125, VERTICES = 34962, CORNERS = 34963, METRE = 1000;

function glb(m: Mesh, colours: Readonly<Record<string, string>>, about: About): Uint8Array {
  const normals = shadingNormals(m), ink = coloursIn(m, colours), blocks: Uint8Array[] = [], views: object[] = [], accessors: object[] = [];
  let bytes = 0;
  const put = (data: Float32Array | Uint32Array, wide: 1 | 2 | 3, target: number, more: object = {}): number => {
    views.push({ buffer: 0, byteOffset: bytes, byteLength: data.byteLength, target });
    blocks.push(new Uint8Array(data.buffer, data.byteOffset, data.byteLength));
    bytes += data.byteLength;
    return accessors.push({ bufferView: views.length - 1, componentType: data instanceof Uint32Array ? UINT : FLOAT, count: data.length / wide, type: wide === 1 ? 'SCALAR' : `VEC${wide}`, ...more }) - 1;
  };
  // +Z up becomes +Y up by a quarter turn about X.
  const turned = (list: ArrayLike<number>, vertices: readonly number[], by: number): Float32Array => Float32Array.from({ length: 3 * vertices.length }, (_, i) => { const v = 3 * vertices[(i / 3) | 0]; return (i % 3 === 0 ? list[v] : i % 3 === 1 ? list[v + 2] : -list[v + 1]) / by; });
  const nodes = nodesOf(m), meshes = nodes.map(({ name, vertices, corners }) => {
    const places = turned(m.positions, vertices, METRE), min = [Infinity, Infinity, Infinity], max = [-Infinity, -Infinity, -Infinity];
    places.forEach((x, i) => { min[i % 3] = Math.min(min[i % 3], x); max[i % 3] = Math.max(max[i % 3], x); });
    return { name, primitives: [{ mode: 4, material: 0, attributes: {
      POSITION: put(places, 3, VERTICES, { min, max }), NORMAL: put(turned(normals, vertices, 1), 3, VERTICES),
      TEXCOORD_0: put(Float32Array.from({ length: 2 * vertices.length }, (_, i) => m.uv[2 * vertices[i >> 1] + (i & 1)]), 2, VERTICES),
      COLOR_0: put(Float32Array.from({ length: 3 * vertices.length }, (_, i) => linear(ink[3 * vertices[(i / 3) | 0] + (i % 3)])), 3, VERTICES),
    }, indices: put(Uint32Array.from(corners), 1, CORNERS) }] };
  });
  const head = new TextEncoder().encode(JSON.stringify({
    asset: { version: '2.0', generator: 'organic-engine', extras: about }, scene: 0, scenes: [{ name: about.status === 'draft' ? `${about.asset} (draft, not valid)` : about.asset, nodes: nodes.map((_, i) => i) }],
    nodes: nodes.map(({ name }, i) => ({ name, mesh: i })), meshes, materials: [{ name: 'painted', pbrMetallicRoughness: { baseColorFactor: [1, 1, 1, 1], metallicFactor: 0, roughnessFactor: 0.7 } }],
    accessors, bufferViews: views, buffers: [{ byteLength: bytes }],
  })), padded = Math.ceil(head.length / 4) * 4, out = new Uint8Array(12 + 8 + padded + 8 + bytes), say = new DataView(out.buffer);
  [0x46546c67, 2, out.length, padded, 0x4e4f534a].forEach((x, i) => say.setUint32(4 * i, x, true));
  out.fill(0x20, 20, 20 + padded);
  out.set(head, 20);
  say.setUint32(20 + padded, bytes, true);
  say.setUint32(24 + padded, 0x004e4942, true);
  let at = 28 + padded;
  for (const b of blocks) { out.set(b, at); at += b.length; }
  return out;
}

function obj(m: Mesh, colours: Readonly<Record<string, string>>, about: About): Uint8Array {
  const normals = shadingNormals(m), ink = coloursIn(m, colours), lines = ['# organic-engine', `# asset ${about.asset}, revision ${about.revision}, ${about.status === 'draft' ? 'DRAFT: this shape is not valid' : 'valid'}`, '# millimetres, right-handed, +Z up'], n = (x: number, digits: number): string => String(+x.toPrecision(digits));
  let before = 1;
  for (const { name, vertices, corners } of nodesOf(m)) {
    lines.push(`o ${name}`);
    const three = (list: ArrayLike<number>, v: number, digits: number): string => [0, 1, 2].map((k) => n(list[3 * v + k], digits)).join(' ');
    for (const v of vertices) lines.push(`v ${three(m.positions, v, 9)} ${three(ink, v, 4)}`);
    for (const v of vertices) lines.push(`vt ${n(m.uv[2 * v], 9)} ${n(m.uv[2 * v + 1], 9)}`);
    for (const v of vertices) lines.push(`vn ${three(normals, v, 7)}`);
    for (let i = 0; i < corners.length; i += 3) lines.push(`f ${[0, 1, 2].map((k) => { const v = corners[i + k] + before; return `${v}/${v}/${v}`; }).join(' ')}`);
    before += vertices.length;
  }
  return new TextEncoder().encode(`${lines.join('\n')}\n`);
}

/** The file, whole and in memory: nothing is written here. */
export const exported = (m: Mesh, format: Format, colours: Readonly<Record<string, string>>, about: About): Uint8Array => (format === 'glb' ? glb : obj)(m, colours, about);
