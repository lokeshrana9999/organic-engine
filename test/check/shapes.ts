// Small hand-made meshes for the checker's unit tests. Every shape here has an answer known by
// construction. Shares no code with src/check or the solvers.
import { NO_CHART } from '../../src/contract/types.ts';
import type { CheckItem, CheckReport, CheckSubject, Mesh, Vec3 } from '../../src/contract/types.ts';
import { cross, sub } from '../support.ts';

export interface Piece {
  name: string;
  points: Vec3[];
  triangles: [number, number, number][];
  closed?: boolean;
  /** Points without an address. */
  blend?: (p: Vec3) => boolean;
}

/**
 * One vertex per point, welded by place inside a piece, and across pieces listed together in `fused`.
 * Surface normals are area-weighted averages of the triangles, so they fit any clean shape.
 */
export function subject(pieces: Piece[], more: Partial<CheckSubject> & { fused?: string[][] } = {}): CheckSubject {
  const { fused = [], ...rest } = more;
  const at: Vec3[] = [];
  const vertexPart: number[] = [], indices: number[] = [], trianglePart: number[] = [], chart: number[] = [];
  const known = new Map<string, number>();
  pieces.forEach((piece, part) => {
    const group = fused.findIndex((g) => g.includes(piece.name));
    const own = piece.points.map((p) => {
      const key = `${group >= 0 ? `g${group}` : `p${part}`}/${p.map((x) => Math.round(x * 1e7)).join()}`;
      let v = known.get(key);
      if (v === undefined) {
        v = at.length;
        known.set(key, v);
        at.push(p);
        vertexPart.push(part);
        chart.push(piece.blend?.(p) ? NO_CHART : 0);
      }
      return v;
    });
    for (const [a, b, c] of piece.triangles) {
      // Two corners at one place: the shape was pinched there on purpose, as at the edge of a wedge.
      if (own[a] === own[b] || own[b] === own[c] || own[c] === own[a]) continue;
      indices.push(own[a], own[b], own[c]);
      trianglePart.push(part);
    }
  });
  const normals = new Float64Array(3 * at.length);
  for (let i = 0; i < indices.length; i += 3) {
    const [a, b, c] = [at[indices[i]], at[indices[i + 1]], at[indices[i + 2]]];
    const n = cross(sub(b, a), sub(c, a));
    for (let k = 0; k < 3; k++) for (let j = 0; j < 3; j++) normals[3 * indices[i + k] + j] += n[j];
  }
  for (let v = 0; v < at.length; v++) {
    const l = Math.hypot(normals[3 * v], normals[3 * v + 1], normals[3 * v + 2]);
    for (let j = 0; j < 3; j++) normals[3 * v + j] = l > 1e-12 ? normals[3 * v + j] / l : j === 2 ? 1 : 0;
  }
  const mesh: Mesh = {
    units: 'mm',
    parts: pieces.map((p) => ({ name: p.name, kind: 'bulk', closed: p.closed ?? true, charts: [{ id: 'skin', periodic: [false, false], restSize: [1, 1] }] })),
    positions: Float64Array.from(at.flat()),
    indices: Uint32Array.from(indices),
    trianglePart: Uint16Array.from(trianglePart),
    vertexPart: Uint16Array.from(vertexPart),
    vertexChart: Uint16Array.from(chart),
    uv: new Float64Array(2 * at.length).fill(0.5),
    pointId: Uint32Array.from(at, (_, i) => i),
    surfaceNormals: normals,
    relief: new Float64Array(at.length),
    bend: new Float64Array(at.length),
  };
  return { mesh, contacts: [], joins: [], ...rest };
}

/** Box from corner lo to corner hi, 12 triangles, facing out. */
export function box(name: string, lo: Vec3, hi: Vec3): Piece {
  const points: Vec3[] = [];
  for (let i = 0; i < 8; i++) points.push([i & 1 ? hi[0] : lo[0], i & 2 ? hi[1] : lo[1], i & 4 ? hi[2] : lo[2]]);
  const quads = [[0, 2, 3, 1], [4, 5, 7, 6], [0, 1, 5, 4], [2, 6, 7, 3], [0, 4, 6, 2], [1, 3, 7, 5]];
  return { name, points, triangles: quads.flatMap(([a, b, c, d]): [number, number, number][] => [[a, b, c], [a, c, d]]) };
}

export const map = (piece: Piece, f: (p: Vec3) => Vec3): Piece => ({ ...piece, points: piece.points.map(f) });
export const rename = (piece: Piece, name: string): Piece => ({ ...piece, name });

/** Several shells as one part. */
export function merge(name: string, pieces: Piece[]): Piece {
  const out: Piece = { name, points: [], triangles: [] };
  for (const p of pieces) {
    const o = out.points.length;
    out.points.push(...p.points);
    out.triangles.push(...p.triangles.map(([a, b, c]): [number, number, number] => [a + o, b + o, c + o]));
  }
  return out;
}
export const reversed = (p: Piece): Piece => ({ ...p, triangles: p.triangles.map(([a, b, c]) => [a, c, b]) });

/** Grid of points f(i, j), i across and j along, facing d/di x d/dj. */
export function grid(name: string, ni: number, nj: number, f: (i: number, j: number) => Vec3): Piece {
  const points: Vec3[] = [], triangles: [number, number, number][] = [];
  for (let j = 0; j <= nj; j++) for (let i = 0; i <= ni; i++) points.push(f(i, j));
  for (let j = 0; j < nj; j++) for (let i = 0; i < ni; i++) {
    const a = j * (ni + 1) + i;
    triangles.push([a, a + 1, a + ni + 2], [a, a + ni + 2, a + ni + 1]);
  }
  return { name, points, triangles, closed: false };
}

/**
 * Body of revolution about z through the profile points (radius, height), bottom to top.
 * `capA`, `capB` close the ends with a fan.
 */
export function turned(name: string, profile: [number, number][], sides: number, capA: boolean, capB: boolean): Piece {
  const ring = (r: number, z: number, i: number): Vec3 => {
    const a = (2 * Math.PI * (i % sides)) / sides;
    return [r * Math.cos(a), r * Math.sin(a), z];
  };
  const p = grid(name, sides, profile.length - 1, (i, j) => ring(profile[j][0], profile[j][1], i));
  p.closed = true;
  const cap = (j: number, up: boolean): void => {
    const o = p.points.length;
    p.points.push([0, 0, profile[j][1]]);
    for (let i = 0; i < sides; i++) {
      const a = j * (sides + 1) + i;
      p.triangles.push(up ? [a, a + 1, o] : [a + 1, a, o]);
    }
  };
  if (capA) cap(0, false);
  if (capB) cap(profile.length - 1, true);
  return p;
}

export const item = (r: CheckReport, name: string): CheckItem => {
  const found = r.items.find((i) => i.name === name);
  if (!found) throw new Error(`no item ${name}`);
  return found;
};
export const codes = (r: CheckReport, name: string): string[] => item(r, name).issues.map((i) => i.code);
export const contact = (a: string, b: string): Partial<CheckSubject> => ({ contacts: [{ a, b }] });
