// A finished mesh with its faces told apart for whoever looks at it: the wall and rims of a hole under the name of the hole, and
// the inside of a hollow part. For the checker they stay faces of one part.
import { NO_CHART } from '../contract/types.ts';
import type { Mesh } from '../contract/types.ts';
import { holeOf } from '../join/fuse.ts';

/** What the inside of a hollow part is called next to the part. No part of a recipe can have such a name. */
export const insideOf = (part: string): string => `${part}:inner`;

/** `inside`: whether the inside of a hollow part is told apart too. Rims go with the outside. */
export function faced(mesh: Mesh, inside = false): Mesh {
  if (!mesh.parts.some((p) => p.charts.some((c) => holeOf(c.id) || (inside && c.id === 'inner')))) return mesh;
  const parts = mesh.parts.slice(), find = new Map(parts.map((p, i) => [p.name, i])), to = (name: string, from: number): number => {
    if (!find.has(name)) { find.set(name, parts.length); parts.push({ ...mesh.parts[from], name }); }
    return find.get(name)!;
  };
  const faces = mesh.parts.map((p, i) => p.charts.map((c) => { const hole = holeOf(c.id); return hole ? to(hole, i) : inside && c.id === 'inner' ? to(insideOf(p.name), i) : i; }));
  const count = mesh.vertexPart.length, vertexPart = Uint16Array.from(mesh.vertexPart, (p, v) => (mesh.vertexChart[v] === NO_CHART ? p : faces[p][mesh.vertexChart[v]])), known = Uint8Array.from(mesh.vertexChart, (c) => (c === NO_CHART ? 0 : 1));
  // What belongs to no face, as on the rounding of a join, goes with the nearest place of its part that does.
  const next: number[][] = Array.from({ length: count }, () => []), twins = new Map<number, number[]>(), { indices, trianglePart, pointId } = mesh;
  for (let v = 0; v < count; v++) { const list = twins.get(pointId[v]); if (list) list.push(v); else twins.set(pointId[v], [v]); }
  for (let i = 0; i < indices.length; i++) { const a = indices[i], b = indices[i % 3 === 2 ? i - 2 : i + 1]; next[a].push(b); next[b].push(a); }
  let edge = Array.from(known.keys()).filter((v) => known[v]);
  while (edge.length) {
    const more: number[] = [];
    for (const v of edge) for (const q of [...next[v], ...twins.get(pointId[v])!]) if (!known[q] && mesh.vertexPart[q] === mesh.vertexPart[v]) { known[q] = 1; vertexPart[q] = vertexPart[v]; more.push(q); }
    edge = more;
  }
  // A triangle at the edge of a hole or of the inside goes with it: the face it leads into.
  const triangles = Uint16Array.from(trianglePart, (p, t) => [0, 1, 2].map((k) => indices[3 * t + k]).filter((v) => mesh.vertexPart[v] === p).map((v) => vertexPart[v]).find((q) => q !== p) ?? p);
  return { ...mesh, parts, vertexPart, trianglePart: triangles };
}
