// Small closed shapes whose motion has an answer known by construction.
import type { CheckSubject, ContactDeclaration, Mesh, Vec3 } from '../../src/contract/types.ts';

export interface Shape { name: string; positions: number[]; indices: number[]; pointId?: number[]; closed?: boolean }
export type Move = (p: Vec3) => Vec3;

/** Closed box with n x n x m cells. Outward winding. */
export function box(name: string, lo: Vec3, hi: Vec3, cells: readonly [number, number, number] = [1, 1, 1]): Shape {
  const ids = new Map<string, number>(), positions: number[] = [], indices: number[] = [];
  const at = (g: number[]) => {
    const key = g.join();
    let id = ids.get(key);
    if (id === undefined) {
      id = positions.length / 3;
      ids.set(key, id);
      for (let k = 0; k < 3; k++) positions.push(lo[k] + ((hi[k] - lo[k]) * g[k]) / cells[k]);
    }
    return id;
  };
  for (let k = 0; k < 3; k++) {
    const u = (k + 1) % 3, v = (k + 2) % 3;
    for (const end of [0, cells[k]]) for (let i = 0; i < cells[u]; i++) for (let j = 0; j < cells[v]; j++) {
      const g = (a: number, b: number) => { const x = [0, 0, 0]; x[k] = end; x[u] = i + a; x[v] = j + b; return at(x); };
      const q = [g(0, 0), g(1, 0), g(1, 1), g(0, 1)];
      if (end === 0) q.reverse();
      indices.push(q[0], q[1], q[2], q[0], q[2], q[3]);
    }
  }
  return { name, positions, indices };
}

/** The same shape facing inwards, as the wall of a cavity. */
export const insideOut = (s: Shape): Shape => ({ ...s, indices: s.indices.map((_, i) => s.indices[i - (i % 3) + [0, 2, 1][i % 3]]) });

export function subject(shapes: Shape[], contacts: ContactDeclaration[] = [], move: Record<string, Move> = {}): CheckSubject {
  const names = [...new Set(shapes.map((s) => s.name))];
  const positions: number[] = [], indices: number[] = [], part: number[] = [], vertexPart: number[] = [], pointId: number[] = [];
  for (const s of shapes) {
    const base = positions.length / 3, p = names.indexOf(s.name), f = move[s.name];
    for (let i = 0; i < s.positions.length; i += 3) {
      const x: Vec3 = [s.positions[i], s.positions[i + 1], s.positions[i + 2]];
      positions.push(...(f ? f(x) : x));
      vertexPart.push(p);
      pointId.push(base + (s.pointId ? s.pointId[i / 3] : i / 3));
    }
    for (const i of s.indices) indices.push(base + i);
    for (let t = 0; t < s.indices.length / 3; t++) part.push(p);
  }
  const nv = positions.length / 3;
  const mesh: Mesh = {
    units: 'mm',
    parts: names.map((name) => ({ name, kind: 'bulk', charts: [], closed: shapes.find((s) => s.name === name)!.closed ?? true })),
    positions: Float64Array.from(positions), indices: Uint32Array.from(indices),
    trianglePart: Uint16Array.from(part), vertexPart: Uint16Array.from(vertexPart), vertexChart: new Uint16Array(nv).fill(0xffff),
    uv: new Float64Array(2 * nv), pointId: Uint32Array.from(pointId),
    surfaceNormals: new Float64Array(3 * nv), relief: new Float64Array(nv), bend: new Float64Array(nv),
  };
  return { mesh, contacts, joins: [] };
}

export const shift = (d: Vec3): Move => (p) => [p[0] + d[0], p[1] + d[1], p[2] + d[2]];
export const turnZ = (angle: number, centre: Vec3 = [0, 0, 0]): Move => (p) => {
  const x = p[0] - centre[0], y = p[1] - centre[1], c = Math.cos(angle), s = Math.sin(angle);
  return [centre[0] + c * x - s * y, centre[1] + s * x + c * y, p[2]];
};
