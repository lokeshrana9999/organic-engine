// Solids whose free space is known by construction: everything is a set of cells between planes, or turned about an axis.
import type { SealDeclaration, Vec3 } from '../../src/contract/types.ts';
import { turned, type Piece } from './shapes.ts';

/** The solid made of the cells between the planes xs, ys and zs for which `solid` says yes at the middle of the cell. */
export function cells(name: string, xs: number[], ys: number[], zs: number[], solid: (p: Vec3) => boolean): Piece {
  const planes = [xs, ys, zs].map((l) => [...new Set(l)].sort((a, b) => a - b)), n = planes.map((l) => l.length), points: Vec3[] = [], triangles: [number, number, number][] = [];
  for (let k = 0; k < n[2]; k++) for (let j = 0; j < n[1]; j++) for (let i = 0; i < n[0]; i++) points.push([planes[0][i], planes[1][j], planes[2][k]]);
  const id = (c: number[]): number => c[0] + n[0] * (c[1] + n[1] * c[2]);
  const is = (c: number[]): boolean => c.every((x, a) => x >= 0 && x < n[a] - 1) && solid(c.map((x, a) => (planes[a][x] + planes[a][x + 1]) / 2) as unknown as Vec3);
  for (let k = 0; k < n[2] - 1; k++) for (let j = 0; j < n[1] - 1; j++) for (let i = 0; i < n[0] - 1; i++) {
    const c = [i, j, k];
    if (!is(c)) continue;
    for (let a = 0; a < 3; a++) for (const up of [0, 1]) {
      const beside = [...c]; beside[a] += up ? 1 : -1;
      if (is(beside)) continue;
      const b = (a + 1) % 3, d = (a + 2) % 3, at = (x: number, y: number): number => { const p = [...c]; p[a] += up; p[b] += x; p[d] += y; return id(p); };
      const quad = up ? [at(0, 0), at(1, 0), at(1, 1), at(0, 1)] : [at(0, 0), at(0, 1), at(1, 1), at(1, 0)];
      triangles.push([quad[0], quad[1], quad[2]], [quad[0], quad[2], quad[3]]);
    }
  }
  const used = new Map<number, number>(), keep: Vec3[] = [];
  const kept = triangles.map((t) => t.map((v) => { let u = used.get(v); if (u === undefined) { used.set(v, (u = keep.length)); keep.push(points[v]); } return u; }) as [number, number, number]);
  return { name, points: keep, triangles: kept };
}

const inside = ([x, y, z]: Vec3, lo: Vec3, hi: Vec3): boolean => x > lo[0] && x < hi[0] && y > lo[1] && y < hi[1] && z > lo[2] && z < hi[2];

/**
 * A box of 40 x 20 x 12 with a room of 36 x 16 x 8 in it, and a slot of 30 x 2 through its top. A strip of 32 x 6 lies on the slot
 * and closes it along two straight seams and two short ends. `from` and `to` shorten the strip, `lift` holds it off, `notch` is a
 * groove of that width under one side, `rest` gives the strip feet so that only its middle touches.
 */
export function slotted({ from = -16, to = 16, lift = 0, notch = 0, middleOnly = false }: { from?: number; to?: number; lift?: number; notch?: number; middleOnly?: boolean } = {}): Piece[] {
  const box = cells('box', [-20, -18, -15, 15, 18, 20], [-10, -8, -1, 1, 8, 10], [0, 2, 10, 12], (p) => !inside(p, [-18, -8, 2], [18, 8, 10]) && !inside(p, [-15, -1, 9], [15, 1, 13]));
  const z = 12 + lift, n = notch / 2, away = 0.4;
  const strip = cells('strip', [from, to, 3 - n, 3 + n, -5, 5], [-3, 0, 3], [z, z + away, z + 2], (p) => {
    if (p[0] < from || p[0] > to) return false;
    if (middleOnly && Math.abs(p[0]) > 5 && p[2] < z + away) return false;
    return !(notch && p[1] > 0 && Math.abs(p[0] - 3) < n && p[2] < z + away);
  });
  return [box, strip];
}

/** A cup with a rim between the radii 10 and 12, and a plate of radius 14 on it. */
export function lidded({ sides = 96, lift = 0, sector = 0 }: { sides?: number; lift?: number; sector?: number } = {}): Piece[] {
  const cup = turned('cup', [[0, 0], [12, 0], [12, 10], [10, 10], [10, 2], [0, 2]].slice(1, 5) as [number, number][], sides, true, true);
  if (sector) {
    // The rim is lower over some of its sides.
    const low = (p: Vec3): boolean => p[2] === 10 && Math.atan2(p[1], p[0]) > 0.3 && Math.atan2(p[1], p[0]) < 0.3 + sector;
    cup.points = cup.points.map((p) => (low(p) ? [p[0], p[1], 9] : p));
  }
  return [cup, turned('plate', [[14, 10 + lift], [14, 12 + lift]], sides, true, true)];
}

export const slotSeal: SealDeclaration = { name: 'shut', rule: 'on', from: [0, 0, 6], to: [0, 0, 30] };
export const rimSeal: SealDeclaration = { name: 'shut', rule: 'on', from: [0.3, 0.2, 6], to: [1, 2, 30] };
