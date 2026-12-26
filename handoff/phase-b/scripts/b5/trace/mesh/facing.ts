// A coarse mesh of a tightly curled surface can turn single triangles against the surface they
// stand for. Rather than hope a fixed angle limit prevents that, look at the mesh and refine.
import type { Mesh } from '../contract/types.ts';

/** Largest turn between neighbouring mesh lines, however long the edge is. */
export const MAX_TURN = Math.PI / 4;
/** Every triangle must face its vertices' exact normals at least this well (cosine). */
const LEAST_FACING = 0.2;
/** How many turn limits are tried at one edge, each three quarters of the one before. */
const TRIES = 8;
/** How often the edge may be halved. */
const HALVINGS = 4;
/** Triangles that may be built in vain before the shape is given up at this edge, unless its first mesh is large itself. */
const WORK = 250_000;

/** Least cosine between a triangle and the exact normal at any of its corners. */
export function leastFacing(m: Mesh): number {
  const p = m.positions, q = m.surfaceNormals;
  let least = 1;
  for (let t = 0; t < m.indices.length; t += 3) {
    const a = 3 * m.indices[t], b = 3 * m.indices[t + 1], c = 3 * m.indices[t + 2];
    const ux = p[b] - p[a], uy = p[b + 1] - p[a + 1], uz = p[b + 2] - p[a + 2];
    const vx = p[c] - p[a], vy = p[c + 1] - p[a + 1], vz = p[c + 2] - p[a + 2];
    const x = uy * vz - uz * vy, y = uz * vx - ux * vz, z = ux * vy - uy * vx, size = Math.sqrt(x * x + y * y + z * z);
    if (!(size > 0)) return -1;
    for (const i of [a, b, c]) least = Math.min(least, (x * q[i] + y * q[i + 1] + z * q[i + 2]) / size);
  }
  return least;
}

/**
 * Build with the usual turn limit, and where a triangle then faces the wrong way, again with a tighter limit or
 * with half the edge, as long as `mayUse` allows that. A tighter limit helps where the surface curls, half the edge
 * at a shoulder much shorter than the edge, and either can cost many times what the other does. So the next mesh
 * is always the one that should come out smallest. Gives up after WORK triangles. After the first try `careful` asks
 * for more mesh lines where one steps over a crest.
 */
export function buildFacing(edge: number, build: (edge: number, turn: number, careful: boolean) => Mesh, mayUse: (edge: number) => boolean): Mesh | undefined {
  /** Triangles of the meshes built so far, by how often the edge was halved and then by how often the limit was tightened. */
  const built: number[][] = [[]];
  let spent = 0;
  const expected = (h: number): number => {
    const own = built[h], last = own[own.length - 1];
    if (own.length >= TRIES) return Infinity;
    if (!own.length) return h ? 4 * built[h - 1][0] : 0;
    return own.length > 1 ? (last * last) / own[own.length - 2] : 1.5 * last;
  };
  for (;;) {
    let h = 0;
    for (let k = 1; k < built.length; k++) if (expected(k) < expected(h)) h = k;
    if (expected(h) === Infinity || (spent && spent + expected(h) > Math.max(WORK, 4 * built[0][0]))) return undefined;
    const e = edge / 2 ** h, i = built[h].length, mesh = build(e, MAX_TURN * 0.75 ** i, h + i > 0);
    if (leastFacing(mesh) >= LEAST_FACING) return mesh;
    if (!built[h].length && h < HALVINGS && mayUse(e / 2)) built.push([]);
    built[h].push(mesh.indices.length / 3);
    spent += mesh.indices.length / 3;
  }
}
