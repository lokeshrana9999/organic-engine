// The Manifold union of both sides: which triangles of either mesh are left whole outside the other, and
// the loops along which the two meshes cross. Every triangle goes in with its own number as face id and comes
// out with it, so what survives keeps its vertices, bytes and addresses; nothing is read back from the solid.
import Module from 'file:///E:/projects/personal/engine/node_modules/manifold-3d/manifold.js';
import type { Mesh, Vec3 } from 'file:///E:/projects/personal/engine/src/contract/types.ts';
import { cross, len, sub } from 'file:///E:/projects/personal/engine/src/math/vec.ts';

export const solid = await Module();
solid.setup();

export interface Union {
  /** For each side, 1 for every triangle that is outside the other side and not cut by it. */
  whole: [Uint8Array, Uint8Array];
  /** Closed loops where the meshes cross, as they run in the triangles of the first side. */
  loops: Vec3[][];
}

/** Share of a triangle's area that may be missing from rounding while it still counts as whole. */
const WHOLE = 1 - 1e-6;

function toSolid(mesh: Mesh, id: number) {
  const n = mesh.pointId.length, first = new Map<number, number>(), from: number[] = [], to: number[] = [];
  for (let i = 0; i < n; i++) {
    const home = first.get(mesh.pointId[i]);
    if (home === undefined) first.set(mesh.pointId[i], i);
    else {
      from.push(i);
      to.push(home);
    }
  }
  return new solid.Manifold(new solid.Mesh64({
    numProp: 3, vertProperties: mesh.positions.slice(), triVerts: mesh.indices.slice(),
    mergeFromVert: Uint32Array.from(from), mergeToVert: Uint32Array.from(to),
    runIndex: Uint32Array.from([0, mesh.indices.length]), runOriginalID: Uint32Array.from([id]),
    faceID: Uint32Array.from({ length: mesh.indices.length / 3 }, (_, t) => t),
  }));
}

/** Throws when a side is not a closed solid. */
export function unite(a: Mesh, b: Mesh): Union {
  const id = solid.Manifold.reserveIDs(2), held: { delete(): void }[] = [];
  try {
    const sa = toSolid(a, id);
    held.push(sa);
    const sb = toSolid(b, id + 1);
    held.push(sb);
    const both = sa.add(sb);
    held.push(both);
    const out = both.getMesh64(), n = out.vertProperties.length / out.numProp;
    const home = Uint32Array.from({ length: n }, (_, i) => i);
    out.mergeFromVert.forEach((v: number, i: number) => { home[v] = out.mergeToVert[i]; });
    const root = (v: number): number => { while (home[v] !== v) v = home[v]; return v; };
    const at = (v: number): Vec3 => [out.vertProperties[out.numProp * v], out.vertProperties[out.numProp * v + 1], out.vertProperties[out.numProp * v + 2]];

    const area = [new Float64Array(a.indices.length / 3), new Float64Array(b.indices.length / 3)];
    /** Edges of each side by their two points, to find where one side meets the other. */
    const edges = [new Map<string, [number, number]>(), new Set<string>()] as const;
    for (let r = 0; r < out.runOriginalID.length; r++) {
      const side = out.runOriginalID[r] === id ? 0 : 1;
      for (let c = out.runIndex[r]; c < out.runIndex[r + 1]; c += 3) {
        const v = [root(out.triVerts[c]), root(out.triVerts[c + 1]), root(out.triVerts[c + 2])], [p, q, s] = v.map(at);
        area[side][out.faceID[c / 3]] += len(cross(sub(q, p), sub(s, p))) / 2;
        for (let k = 0; k < 3; k++) {
          const x = v[k], y = v[(k + 1) % 3];
          if (side) edges[1].add(`${y},${x}`);
          else edges[0].set(`${x},${y}`, [x, y]);
        }
      }
    }
    const next = new Map<number, number[]>();
    for (const [key, [x, y]] of edges[0]) if (edges[1].has(key)) next.set(x, [...(next.get(x) ?? []), y]);
    const loops: Vec3[][] = [];
    for (const start of next.keys()) {
      const loop: Vec3[] = [];
      for (let x: number | undefined = start; x !== undefined; x = next.get(x)?.pop()) loop.push(at(x));
      if (loop.length > 1) loops.push(loop.slice(0, -1)); // ends where it began
    }

    const whole = [a, b].map((mesh, side) => Uint8Array.from(area[side], (left, t) => {
      const [p, q, s] = [0, 1, 2].map((k): Vec3 => { const i = 3 * mesh.indices[3 * t + k]; return [mesh.positions[i], mesh.positions[i + 1], mesh.positions[i + 2]]; });
      return left > 0 && left >= WHOLE * len(cross(sub(q, p), sub(s, p))) / 2 ? 1 : 0;
    })) as [Uint8Array, Uint8Array];
    return { whole, loops };
  } finally {
    for (const s of held) s.delete();
  }
}
