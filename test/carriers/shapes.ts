// Shapes and measuring tools shared by the carrier tests.
import assert from 'node:assert/strict';
import type { Carrier, Mesh, Vec3 } from '../../src/contract/types.ts';
import { makeBulk, makeSheet, makeTube, type Made, type SheetSpec, type TubeSpec } from '../../src/carriers/index.ts';
import { winding as around } from '../library/truth.ts';
import { cross, dot, len, sub } from '../support.ts';

export function built(made: Made): Carrier {
  assert.equal(made.status, 'ok', JSON.stringify(made.issues));
  return made.carrier!;
}

export const STEM: TubeSpec = {
  part: 'stem', points: [[0, 0, 0], [4, 1, 40], [-3, 6, 80], [2, 3, 120]], radius: [[0, 4], [0.5, 3], [1, 1.5]],
};
export const LEAF: SheetSpec = {
  part: 'leaf', length: 60, width: [[0.3, 24], [0.5, 26], [0.8, 14]], baseRadius: 1.2, tipRadius: 0.6, thickness: 0.4,
  base: { position: [3, 0, 60], direction: [1, 0.2, 0.6], facing: [-0.4, 0, 1] },
  bend: [[0, -20], [0.5, -70], [1, -150]], twist: 25, sway: 15, cup: [[0, 50], [1, 20]], curl: { left: 60, right: -40 },
};
/** Each carrier once, plus the cases most likely to break it. */
export const SHAPES: Record<string, () => Carrier> = {
  stem: () => built(makeTube(STEM)),
  'straight stem': () => built(makeTube({ part: 'post', points: [[0, 0, 0], [0, 0, 50]], radius: 3 })),
  'oval twisted limb': () => built(makeTube({
    part: 'limb', points: [[0, 0, 0], [30, 5, 5], [55, 30, 0], [60, 60, 25]], radius: [[0, 6], [0.3, 8], [1, 5]],
    oval: [[0, 1], [0.4, 0.5], [1, 1.4]], twist: [[0, 0], [1, 140]], up: [0, 0, 1],
  })),
  'tube widening at both ends': () => built(makeTube({ part: 'spool', points: [[0, 0, 0], [0, 10, 40]], radius: [[0, 6], [0.5, 3], [1, 7]] })),
  leaf: () => built(makeSheet(LEAF)),
  'flat leaf': () => built(makeSheet({
    part: 'flat', length: 50, width: [[0.5, 20]], thickness: 0.5, base: { position: [0, 0, 0], direction: [1, 0, 0], facing: [0, 0, 1] },
  })),
  'rolled petal': () => built(makeSheet({
    part: 'petal', length: 40, width: [[0.2, 10], [0.7, 34]], thickness: 0.6, base: { position: [0, 0, 0], direction: [0, 0, 1], facing: [1, 0, 0] },
    bend: [[0, 30], [0.6, 0], [1, -200]], cup: 90, curl: { left: -120, right: -120 },
  })),
  'needle leaf': () => built(makeSheet({
    part: 'needle', length: 120, width: [[0.2, 7], [0.5, 8], [0.9, 2.5]], baseRadius: 0.3, tipRadius: 0.05, thickness: 0.3,
    base: { position: [0, 0, 0], direction: [0, 1, 1], facing: [0, -1, 1] }, bend: 100, cup: 60,
  })),
  'flower base': () => built(makeBulk({ part: 'base', spine: [[0, 0, 0], [0, 0, 14]], sections: [{ at: 0.6, width: 18, height: 18 }], fullness: { end: 1.4 } })),
  torso: () => built(makeBulk({
    part: 'torso', spine: [[0, 0, 60], [40, 0, 64], [90, 0, 58]], up: [0, 1, 0],
    sections: [{ at: 0.2, width: 34, height: 42 }, { at: 0.55, width: 30, height: 36 }, { at: 0.85, width: 28, height: 30 }],
  })),
};

const FLAT = { position: [0, 0, 0], direction: [1, 0, 0], facing: [0, 0, 1] } as const;
/** Shapes made with what the general parts add: effects in places, uneven halves, slanted rows. */
export const GENERAL: Record<string, () => Carrier> = {
  'sheet with its end curled up': () => built(makeSheet({ part: 'tip', length: 60, width: [[0.2, 14], [0.8, 10]], thickness: 0.5, base: FLAT, effects: [{ name: 'tip', do: 'bend', amount: 160, where: { along: [0.6, 1], soft: 0.15 } }] })),
  'sheet with effects that overlap': () => built(makeSheet({
    part: 'mixed', length: 80, width: [[0.2, 16], [0.8, 12]], thickness: 0.5, base: FLAT, bend: 20, effects: [
      { name: 'a', do: 'bend', amount: 60, where: { along: [0.1, 0.6] } }, { name: 'b', do: 'bend', amount: -40, where: { along: [0.4, 0.9] }, profile: [[0, 0], [0.6, 1], [1, 0.3]] },
      { name: 'c', do: 'twist', amount: 70, where: { along: [0.3, 1] } }, { name: 'd', do: 'sway', amount: 30 }, { name: 'e', do: 'cup', amount: 50, where: { along: [0.2, 0.8], soft: 0.2 } },
    ],
  })),
  'fan with uneven halves': () => built(makeSheet({ part: 'fan', length: 60, width: { left: [[0.1, 4], [0.5, 18], [0.9, 32]], right: [[0.1, 4], [0.5, 11], [0.9, 17]] }, thickness: 0.4, base: FLAT, effects: [{ name: 'dish', do: 'cup', amount: 35 }, { name: 'arch', do: 'bend', amount: 40 }] })),
  'edge curled along a stretch': () => built(makeSheet({ part: 'edge', length: 70, width: [[0.2, 20], [0.8, 26]], thickness: 0.5, base: FLAT, effects: [{ name: 'roll', do: 'curl', amount: 120, where: { along: [0.2, 0.9], side: 'left', soft: 0.2 } }] })),
  'fan that is widest close to its end': () => built(makeSheet({ part: 'fan', length: 100, outline: 'smooth', width: { left: [[0.05, 3], [0.3, 8], [0.6, 16], [0.8, 21], [0.92, 24]], right: [[0.05, 3], [0.3, 6], [0.6, 11], [0.8, 14], [0.92, 16]] }, thickness: 0.5, base: FLAT, effects: [{ name: 'dish', do: 'cup', amount: 35 }, { name: 'arch', do: 'bend', amount: 40 }] })),
  'smooth outline with slanted rows': () => built(makeSheet({ part: 'swept', length: 60, outline: 'smooth', width: [[0.1, 20], [0.5, 34], [0.85, 24]], slant: [[0.1, 5], [0.5, 9], [0.85, 2]], thickness: 0.5, base: FLAT, bend: 40, effects: [{ name: 'rise', do: 'cup', amount: 50, where: { side: 'right' } }] })),
  'one side turned up': () => built(makeSheet({ part: 'rise', length: 80, outline: 'smooth', width: { left: [[0.1, 14], [0.9, 16]], right: [[0.1, 8], [0.9, 10]] }, thickness: 0.6, base: FLAT, effects: [{ name: 'rise', do: 'cup', amount: 80, where: { side: 'left', along: [0.2, 1], soft: 0.3 } }, { name: 'arch', do: 'bend', amount: 30 }, { name: 'dish', do: 'cup', amount: 20 }] })),
  'lobes behind the base': () => built(makeSheet({
    part: 'lobes', length: 60, width: { left: [[0.06, 11], [0.15, 23], [0.4, 25], [0.7, 14], [0.9, 5]], right: [[0.06, 9], [0.15, 19], [0.4, 21], [0.7, 13], [0.9, 5]] },
    slant: { left: [[0.06, 8], [0.15, 17], [0.4, 9], [0.7, 0], [0.9, 0]], right: [[0.06, 7], [0.15, 14], [0.4, 7], [0.7, 0], [0.9, 0]] },
    thickness: 0.4, base: FLAT, bend: [[0, 60], [0.5, 20], [1, 90]], effects: [{ name: 'dish', do: 'cup', amount: 25 }, { name: 'rim', do: 'curl', amount: 30 }],
  })),
  'solid bent and twisted by effects': () => built(makeBulk({
    part: 'pod', spine: [[0, 0, 0], [50, 0, 10], [100, 0, 0]], up: [0, 1, 0], facing: [0, 0, 1], sections: [{ at: 0.2, width: 24, height: 16 }, { at: 0.7, width: 18, height: 26 }],
    effects: [{ name: 'arch', do: 'bend', amount: 70, where: { along: [0.2, 0.8] } }, { name: 'aside', do: 'sway', amount: 30 }, { name: 'spin', do: 'twist', amount: 60 }],
  })),
  'sheet that gets thinner': () => built(makeSheet({ part: 'taper', length: 60, outline: 'smooth', width: [[0.1, 20], [0.9, 24]], thickness: [[0, 0.55], [0.8, 0.5], [1, 0.3]], base: FLAT, bend: 60 })),
  'sheet thickest in its middle': () => built(makeSheet({ part: 'belly', length: 60, outline: 'smooth', width: { left: [[0.1, 10], [0.9, 12]], right: [[0.1, 7], [0.9, 9]] }, slant: [[0.1, 3], [0.9, -2]], thickness: 0.7, thicknessAcross: [[1, 0.5], [0.2, 1], [-1, 0.6]], base: FLAT, effects: [{ name: 'arch', do: 'bend', amount: 120 }, { name: 'dish', do: 'cup', amount: 30 }] })),
  'horn': () => built(makeTube({ part: 'horn', line: { position: [0, 0, 0], direction: [0, 0, 1], length: 100 }, facing: [1, 0, 0], radius: [[0, 9], [1, 2]], effects: [{ name: 'hook', do: 'bend', amount: 200, profile: [[0, 0], [1, 1]] }, { name: 'aside', do: 'sway', amount: 40 }] })),
  'route bent further and twisted': () => built(makeTube({
    part: 'mixed', points: [[0, 0, 0], [30, 5, 5], [55, 30, 0], [60, 60, 25]], up: [0, 0, 1], radius: [[0, 5], [1, 4]], oval: [[0, 1], [0.5, 0.5], [1, 1.3]], wander: { by: 1.5, spacing: 30, seed: 4 },
    effects: [{ name: 'knee', do: 'bend', amount: 70, where: { along: [0.4, 0.6] } }, { name: 'spin', do: 'twist', amount: 120, where: { along: [0.2, 0.9] } }],
  })),
  'pipe flattened in its bend': () => built(makeTube({
    part: 'pipe', ends: { from: { position: [0, 0, 0], direction: [0, 0, 1] }, to: { position: [60, 0, 60], direction: [1, 0, 0] }, length: 112 }, facing: [1, 0, 0],
    radius: 6, section: 'rounded', oval: [[0, 1], [0.3, 1], [0.5, 2], [0.7, 1], [1, 1]], keep: 'outline',
  })),
  'square bar, bulged and twisted': () => built(makeTube({
    part: 'bar', points: [[0, 0, 0], [0, 5, 40], [10, 0, 80]], up: [1, 0, 0], radius: [[0, 7], [1, 5]], section: 'rounded', oval: [[0, 1], [1, 1.6]], roundness: [[0, 1], [0.3, 0.25], [1, 0.5]],
    bulge: { front: [[0, 0], [0.5, 0.5], [1, 0]], left: 0.2 }, twist: [[0, 0], [1, 90]], keep: 'area',
  })),
};

export const corner = (m: Mesh, i: number): Vec3 => [m.positions[3 * i], m.positions[3 * i + 1], m.positions[3 * i + 2]];
export const normalAt = (m: Mesh, i: number): Vec3 => [m.surfaceNormals[3 * i], m.surfaceNormals[3 * i + 1], m.surfaceNormals[3 * i + 2]];

export interface MeshFacts {
  triangles: number;
  /** Directed edges without exactly one partner running the other way, by surface point. */
  openEdges: number;
  /** Vertices - edges + faces; 2 for one closed shell without holes. */
  euler: number;
  volume: number;
  /** Least height of a triangle over its longest edge: 0 means degenerate. */
  thinnest: number;
  /** Least cosine between a triangle and the exact normal at any of its corners. */
  leastFacing: number;
  /** Largest distance between vertices that share a point id. */
  weldGap: number;
  longestEdge: number;
}

export function measure(m: Mesh): MeshFacts {
  const edges = new Map<string, number>(), home = new Map<number, number>();
  let volume = 0, thinnest = Infinity, leastFacing = 1, weldGap = 0, longestEdge = 0;
  for (let i = 0; i < m.pointId.length; i++) {
    const first = home.get(m.pointId[i]);
    if (first === undefined) home.set(m.pointId[i], i);
    else weldGap = Math.max(weldGap, len(sub(corner(m, i), corner(m, first))));
  }
  for (let t = 0; t < m.indices.length; t += 3) {
    const ids = [m.indices[t], m.indices[t + 1], m.indices[t + 2]], [a, b, c] = ids.map((i) => corner(m, i));
    for (let k = 0; k < 3; k++) {
      const key = `${m.pointId[ids[k]]}>${m.pointId[ids[(k + 1) % 3]]}`;
      edges.set(key, (edges.get(key) ?? 0) + 1);
    }
    const area = cross(sub(b, a), sub(c, a)), twice = len(area), longest = Math.max(len(sub(b, a)), len(sub(c, b)), len(sub(a, c)));
    volume += dot(a, cross(b, c)) / 6;
    longestEdge = Math.max(longestEdge, longest);
    thinnest = Math.min(thinnest, twice / (longest * longest));
    for (const i of ids) leastFacing = Math.min(leastFacing, dot(area, normalAt(m, i)) / twice);
  }
  let openEdges = 0;
  for (const [key, n] of edges) {
    const [a, b] = key.split('>');
    if (n !== 1 || edges.get(`${b}>${a}`) !== 1 || a === b) openEdges++;
  }
  const triangles = m.indices.length / 3;
  return { triangles, openEdges, euler: home.size - edges.size / 2 + triangles, volume, thinnest, leastFacing, weldGap, longestEdge };
}

/** How many times the mesh wraps around a point: 1 inside, 0 outside. */
export function winding(m: Mesh, p: Vec3): number {
  const triangle = (t: number) => [0, 1, 2].map((k) => corner(m, m.indices[3 * t + k])) as [Vec3, Vec3, Vec3];
  return around(p, Array.from({ length: m.indices.length / 3 }, (_, t) => triangle(t)));
}

/** Pairs of triangles without a common point where an edge of one runs through the other. */
export function crossings(m: Mesh): number {
  const n = m.indices.length / 3, box = new Float64Array(6 * n), order = Array.from({ length: n }, (_, i) => i);
  const tri = (t: number) => [0, 1, 2].map((k) => corner(m, m.indices[3 * t + k]));
  for (let t = 0; t < n; t++) {
    const p = tri(t);
    for (let d = 0; d < 3; d++) {
      box[6 * t + d] = Math.min(p[0][d], p[1][d], p[2][d]);
      box[6 * t + 3 + d] = Math.max(p[0][d], p[1][d], p[2][d]);
    }
  }
  const pierces = (p: Vec3, q: Vec3, [a, b, c]: Vec3[]): boolean => {
    const side = (x: Vec3, y: Vec3, z: Vec3, w: Vec3) => Math.sign(dot(cross(sub(y, x), sub(z, x)), sub(w, x)));
    if (side(a, b, c, p) * side(a, b, c, q) >= 0) return false;
    const s = side(p, q, a, b), t = side(p, q, b, c), r = side(p, q, c, a);
    return s === t && t === r && s !== 0;
  };
  order.sort((a, b) => box[6 * a] - box[6 * b]);
  let found = 0;
  for (let i = 0; i < n; i++) {
    const s = order[i];
    for (let j = i + 1; j < n && box[6 * order[j]] <= box[6 * s + 3]; j++) {
      const t = order[j];
      if (box[6 * t + 1] > box[6 * s + 4] || box[6 * s + 1] > box[6 * t + 4] || box[6 * t + 2] > box[6 * s + 5] || box[6 * s + 2] > box[6 * t + 5]) continue;
      const ids = [0, 1, 2].map((k) => m.pointId[m.indices[3 * s + k]]);
      if ([0, 1, 2].some((k) => ids.includes(m.pointId[m.indices[3 * t + k]]))) continue;
      const a = tri(s), b = tri(t);
      if ([0, 1, 2].some((k) => pierces(a[k], a[(k + 1) % 3], b) || pierces(b[k], b[(k + 1) % 3], a))) found++;
    }
  }
  return found;
}
