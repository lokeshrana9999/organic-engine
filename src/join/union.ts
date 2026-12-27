// The Manifold union of both sides: which triangles of either mesh are left whole outside the other, and
// the loops along which the two meshes cross. Every triangle goes in with its own number as face id and comes
// out with it, so what survives keeps its vertices, bytes and addresses; nothing is read back from the solid.
import Module from 'manifold-3d';
import type { Mesh, Vec3 } from '../contract/types.ts';
import { add, cross, len, mul, sub } from '../math/vec.ts';

export const solid = await Module();
solid.setup();

export interface Union {
  /** For each side, 1 for every triangle that is outside the other side and not cut by it. */
  whole: [Uint8Array, Uint8Array];
  /** Closed loops where the meshes cross, as they run in the triangles of the first side. */
  loops: Vec3[][];
  /** For each loop, the triangles of either side that it runs along. */
  beside: [number[], number[]][];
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
    const edges = [new Map<string, [number, number, number]>(), new Map<string, number>()] as const;
    for (let r = 0; r < out.runOriginalID.length; r++) {
      const side = out.runOriginalID[r] === id ? 0 : 1;
      for (let c = out.runIndex[r]; c < out.runIndex[r + 1]; c += 3) {
        const v = [root(out.triVerts[c]), root(out.triVerts[c + 1]), root(out.triVerts[c + 2])], [p, q, s] = v.map(at);
        area[side][out.faceID[c / 3]] += len(cross(sub(q, p), sub(s, p))) / 2;
        for (let k = 0; k < 3; k++) {
          const x = v[k], y = v[(k + 1) % 3];
          if (side) edges[1].set(`${y},${x}`, out.faceID[c / 3]);
          else edges[0].set(`${x},${y}`, [x, y, out.faceID[c / 3]]);
        }
      }
    }
    const next = new Map<number, number[]>();
    for (const [key, [x, y]] of edges[0]) if (edges[1].has(key)) next.set(x, [...(next.get(x) ?? []), y]);
    const loops: Vec3[][] = [], beside: [number[], number[]][] = [];
    for (const start of next.keys()) {
      const loop: Vec3[] = [], along: [number[], number[]] = [[], []];
      for (let x: number | undefined = start, y: number | undefined; x !== undefined; x = y) {
        loop.push(at(x));
        y = next.get(x)?.pop();
        if (y !== undefined) { along[0].push(edges[0].get(`${x},${y}`)![2]); along[1].push(edges[1].get(`${x},${y}`)!); }
      }
      if (loop.length > 1) { loops.push(loop.slice(0, -1)); beside.push(along); } // ends where it began
    }

    const whole = [a, b].map((mesh, side) => Uint8Array.from(area[side], (left, t) => {
      const [p, q, s] = [0, 1, 2].map((k): Vec3 => { const i = 3 * mesh.indices[3 * t + k]; return [mesh.positions[i], mesh.positions[i + 1], mesh.positions[i + 2]]; });
      return left > 0 && left >= WHOLE * len(cross(sub(q, p), sub(s, p))) / 2 ? 1 : 0;
    })) as [Uint8Array, Uint8Array];
    return { whole, loops, beside };
  } finally {
    for (const s of held) s.delete();
  }
}

/**
 * Only the crossing nearest to a place counts: what the second side does beyond it, such as coming out behind a thin first side,
 * is cut away, and the first side stays whole there.
 */
export function onlyAt(union: Union, [a, b]: readonly [Mesh, Mesh], place: Vec3): Union {
  if (union.loops.length < 2) return union;
  const away = (loop: readonly Vec3[]): number => Math.min(...loop.map((p) => len(sub(p, place))));
  const middle = (loop: readonly Vec3[]): number => len(sub(mul(loop.reduce(add), 1 / loop.length), place));
  // A loop around the place is nearest by its middle; of two that lie over each other the points decide.
  const best = union.loops.reduce((x, loop, i) => (middle(loop) + away(loop) < middle(union.loops[x]) + away(union.loops[x]) ? i : x), 0), [cutA, cutB] = union.beside[best];
  const whole = [new Uint8Array(union.whole[0].length).fill(1), new Uint8Array(union.whole[1].length)] as [Uint8Array, Uint8Array];
  for (const t of spread(a, cutA, (t) => !union.whole[0][t])) whole[0][t] = 0;
  // The second side goes on from the crossing to its far end.
  const beyond = neighbours(b), starts = [...new Set(cutB.flatMap((t) => beyond(t)))].filter((t) => union.whole[1][t]), seen = new Set<number>();
  let far = -Infinity, kept: number[] = [];
  for (const t of starts) {
    if (seen.has(t)) continue;
    const piece = [...spread(b, [t], (x) => !!union.whole[1][x], beyond)], reach = Math.max(...piece.map((x) => { const v = b.indices[3 * x]; return b.vertexChart[v] < 2 ? b.uv[2 * v + 1] : 0; }));
    for (const x of piece) seen.add(x);
    if (reach > far) { far = reach; kept = piece; }
  }
  for (const t of kept) whole[1][t] = 1;
  return { whole, loops: [union.loops[best]], beside: [union.beside[best]] };
}

function neighbours({ indices, pointId }: Mesh): (t: number) => number[] {
  const at = new Map<string, number>(), id = (i: number): number => pointId[indices[i]], after = (i: number): number => (i % 3 === 2 ? i - 2 : i + 1);
  for (let i = 0; i < indices.length; i++) at.set(`${id(i)},${id(after(i))}`, Math.floor(i / 3));
  return (t) => [0, 1, 2].flatMap((k) => { const u = at.get(`${id(after(3 * t + k))},${id(3 * t + k)}`); return u === undefined ? [] : [u]; });
}

/** All triangles that hang together with the first ones and pass. */
function spread(mesh: Mesh, from: readonly number[], pass: (t: number) => boolean, beyond = neighbours(mesh)): Set<number> {
  const out = new Set(from), open = [...out];
  for (let t = open.pop(); t !== undefined; t = open.pop()) for (const u of beyond(t)) if (!out.has(u) && pass(u)) { out.add(u); open.push(u); }
  return out;
}
