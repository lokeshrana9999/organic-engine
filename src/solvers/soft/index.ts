// A soft shape among rigid parts: it is pressed by some and stands on others, gives way to them, bulges where it can and keeps its
// volume. All of them stay as they are.
import type { SweepCarrier } from '../../carriers/sweep.ts';
import type { Carrier, FineZone, Issue, Vec3 } from '../../contract/types.ts';
import { cross, dist, dot, len, mul, sub, unit } from '../../math/vec.ts';
import type { Support } from '../strip/obstacle.ts';
import { supportOf } from '../strip/surface.ts';
import { SoftCarrier, yielding, type Rigid } from './carrier.ts';
import { ControlGrid } from './grid.ts';
import { Solver, type Inside, type Outside, type Wall } from './solve.ts';

export { SoftCarrier };

/** Cells of the grid that the box round the shape gets, and the most it may get where something small presses. */
const CELLS = 260, MOST = 2600;
/** Cells across what presses. */
const ACROSS = 4;
/** The surface in contact is kept this far off what it lies on, mm, for the flat triangles of both. */
const OFF = 0.009;
/** Steps in which it is pressed: one for each such share of a cell, at least and at most so many. */
const STEP = 0.2, FEWEST = 2, OFTEN = 24;
/** Steps of Newton's method at each of them and at the end, and how small the last has to get, as a share of a cell. */
const EACH = 3, LAST = 10, ENOUGH = 4e-3;
/** How exactly each of those is solved. */
const ROUGHLY = 0.2, FINELY = 0.05;
/** Rounds in which the volume is made up, how close it has to come, and how far it may be off, as shares. */
const ROUNDS = 4, CLOSE = 5e-4, DRIFT = 4e-3;
/** The grid may leave the surface this far inside a rigid part, as a share of a cell. */
const LEFT = 0.3;

export interface Pressing {
  /** Parts that press it, and parts it stands on. */
  by: readonly Carrier[]; on: readonly Carrier[];
  /** How stiff it is at a place of its surface and all the way in from there. Only the ratios matter. */
  stiffness: (u: number, v: number) => number;
  /** Most that it may be squeezed anywhere, as a share. */
  limit: number;
  /** How deep it overlaps with what it lies against, mm. */
  depth: number;
}
export interface Yielded { carrier: Carrier; notes: Issue[]; touches: { part: string; zone: FineZone }[] }

const centre = (p: ArrayLike<number>): Vec3 => { const s = [0, 0, 0]; for (let i = 0; i < p.length; i++) s[i % 3] += p[i]; return s.map((x) => (3 * x) / p.length) as unknown as Vec3; };
const volumeOf = (at: ArrayLike<number>, triangles: ArrayLike<number>): number => { let six = 0; for (let i = 0; i < triangles.length; i += 3) { const [a, b, c] = [0, 1, 2].map((k): Vec3 => { const v = 3 * triangles[i + k]; return [at[v], at[v + 1], at[v + 2]]; }); six += dot(a, cross(b, c)); } return six / 6; };

/** The shape as nested rings about its middle line: `rings` along it, `round` places on each and `deep` layers. */
function lattice(plain: SweepCarrier, rings: number, round: number, deep: number): { at: (j: number, i: number, k: number) => Vec3; rings: number; round: number; deep: number } {
  const { id } = plain.charts[0], skin = Array.from({ length: rings + 1 }, (_, j) => Array.from({ length: round }, (_, i) => plain.evaluate(id, i / round, j / rings).point)), middle = skin.map((r) => centre(r.flat()));
  return { rings, round, deep, at: (j, i, k) => { const c = middle[j], s = skin[j][i % round], t = k / deep; return [c[0] + t * (s[0] - c[0]), c[1] + t * (s[1] - c[1]), c[2] + t * (s[2] - c[2])]; } };
}
/** The volume between eight corners, by six tetrahedra, and their middle. */
function brick(c: readonly Vec3[]): { volume: number; at: Vec3 } {
  let six = 0;
  for (const [a, b] of [[1, 3], [3, 2], [2, 6], [6, 4], [4, 5], [5, 1]]) six += dot(sub(c[a], c[0]), cross(sub(c[b], c[0]), sub(c[7], c[0])));
  return { volume: Math.abs(six) / 6, at: [0, 1, 2].map((d) => c.reduce((s, p) => s + p[d], 0) / 8) as unknown as Vec3 };
}

export function soften(plain: SweepCarrier, { by, on, stiffness, limit, depth }: Pressing): Yielded | Issue[] {
  const name = plain.part, parts = [name, ...by.map((c) => c.part), ...on.map((c) => c.part)], all = [...by, ...on];
  const fault = (code: string, message: string, hint: string, more: Partial<Issue> = {}): Issue[] => [{ code, message, hint, parts, ...more }];
  const [round, long] = plain.charts[0].restSize, rough = plain.tessellate(Math.max(round, long) / 40), low = [Infinity, Infinity, Infinity], high = [-Infinity, -Infinity, -Infinity];
  rough.positions.forEach((x, i) => { low[i % 3] = Math.min(low[i % 3], x); high[i % 3] = Math.max(high[i % 3], x); });
  const box = high.map((h, d) => h - low[d]), size = Math.max(...box), known = new Map(all.map((c) => [c, supportOf(c, { close: true })]));
  const mine = sampled(plain, size / 24), off = OFF - depth;

  // How far each part that presses has to go back to stand clear, and which way: the shortest of a few.
  const ways = by.map((c) => {
    const support = known.get(c)!, clear = (back: Vec3): boolean => mine.every((p) => support.clearance(sub(p, back)) > off), straight = unit(sub(centre(c.tessellate(Math.max(...c.charts[0].restSize) / 12).positions), centre(rough.positions)));
    let best = { far: 0, way: straight };
    if (clear([0, 0, 0])) return best;
    best = { far: Infinity, way: straight };
    for (const way of [straight, [0, 0, 1], [0, 0, -1], [1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, -1, 0]] as Vec3[]) {
      if (!way.every(Number.isFinite) || (best.far < Infinity && !clear(mul(way, best.far * 0.98)))) continue;
      let lo = 0, hi = Math.min(best.far, 4 * size);
      if (!clear(mul(way, hi))) continue;
      while (hi - lo > 1e-4 * size) { const m = (lo + hi) / 2; if (clear(mul(way, m))) hi = m; else lo = m; }
      best = { far: hi, way };
    }
    return best;
  });
  const lost = ways.findIndex((w) => w.far === Infinity);
  if (lost >= 0) return fault('soft-not-solved', `'${by[lost].part}' stands in '${name}' in such a way that it can't be moved out in one straight line.`, 'Let it press from one side.', { parts: [name, by[lost].part] });
  const deepest = Math.max(0, ...ways.map((w) => w.far));

  // ---- the grid: finer where something small presses
  let cell = Math.cbrt((box[0] * box[1] * box[2]) / CELLS);
  for (const [k, c] of by.entries()) if (ways[k].far > 0) {
    const inside = mine.filter((p) => known.get(c)!.clearance(p) < off);
    if (inside.length > 1) { const wide = [0, 1, 2].map((d) => Math.max(...inside.map((p) => p[d])) - Math.min(...inside.map((p) => p[d]))).sort((x, y) => y - x); cell = Math.min(cell, Math.max((wide[1] + size / 24) / ACROSS, Math.cbrt((box[0] * box[1] * box[2]) / MOST))); }
  }
  const grid = new ControlGrid(low.map((x) => x - 1e-3 * size) as unknown as Vec3, high.map((x) => x + 1e-3 * size) as unknown as Vec3, cell), { id } = plain.charts[0];
  const count = (x: number, least: number): number => Math.max(least, Math.ceil(x / (cell / 2))), net = lattice(plain, count(long, 8), count(round, 12), count(Math.min(...box) / 2, 3));
  const bins = new Map<string, { volume: number; at: number[]; stiff: number }>(), skin: number[] = [], areas: number[] = [], fine: { volume: number; at: Vec3 }[] = [];
  for (let j = 0; j < net.rings; j++) for (let i = 0; i < net.round; i++) {
    const how = stiffness((i + 0.5) / net.round, (j + 0.5) / net.rings);
    for (let k = 0; k < net.deep; k++) {
      const b = brick([0, 1, 2, 3, 4, 5, 6, 7].map((n) => net.at(j + (n & 1), i + ((n >> 1) & 1), k + (n >> 2))));
      if (!(b.volume > 0)) continue;
      fine.push(b);
      const key = b.at.map((x, d) => Math.floor((x - low[d]) / (cell / 2))).join(), bin = bins.get(key) ?? { volume: 0, at: [0, 0, 0], stiff: 0 };
      bin.volume += b.volume; bin.stiff += b.volume * how; b.at.forEach((x, d) => { bin.at[d] += b.volume * x; });
      bins.set(key, bin);
    }
    const [a, b, c, d] = [net.at(j, i, net.deep), net.at(j, i + 1, net.deep), net.at(j + 1, i + 1, net.deep), net.at(j + 1, i, net.deep)], area = len(cross(sub(c, a), sub(d, b))) / 2;
    if (area > 0) { skin.push(...plain.evaluate(id, (i + 0.5) / net.round, (j + 0.5) / net.rings).point); areas.push(area); }
  }
  const list = [...bins.values()], mean = list.reduce((s, b) => s + b.stiff, 0) / list.reduce((s, b) => s + b.volume, 0);
  const inner: Inside = { places: Float64Array.from(list.flatMap((b) => b.at.map((x) => x / b.volume))), volumes: Float64Array.from(list, (b) => b.volume), stiffness: Float64Array.from(list, (b) => b.stiff / b.volume / mean) };
  const outer: Outside = { places: Float64Array.from(skin), areas: Float64Array.from(areas) }, solver = new Solver(grid, inner, outer);
  // `back`: the share of its way out that a part still has before it.
  const wallsAt = (back: number): Wall[] => [...by.map((c, k): Wall => { const s = known.get(c)!, shift = mul(ways[k].way, back * ways[k].far); return (p) => wallOf(s, sub(p, shift), off); }), ...on.map((c): Wall => (p) => wallOf(known.get(c)!, p, off))];
  const rigid: Rigid[] = all.map((c) => ({ support: known.get(c)!, off })), lay = yielding(grid, rigid);

  // ---- pressing, step by step
  const steps = deepest > 0 ? Math.min(OFTEN, Math.max(FEWEST, Math.ceil(deepest / (STEP * cell)))) : 1;
  const tooFar = (share: number, fits: number, at: number): Issue[] => fault('pressed-too-far', `'${name}' would be squeezed by ${(100 * share).toFixed(0)}% in one place, and ${(100 * limit).toFixed(0)}% is the most. ${by.map((c) => `'${c.part}'`).join(' and ')} would press ${deepest.toFixed(2)} mm deep, and ${fits.toFixed(2)} mm fit.`, 'Move what presses back, make what is pressed thicker, or raise soft.limit.', { at: [0, 1, 2].map((d) => inner.places[3 * at + d]) as unknown as Vec3, observed: deepest, limit: fits, unit: 'mm' });
  let before = { share: 0, back: 1 };
  for (let n = 1; n <= steps; n++) {
    const back = 1 - n / steps;
    solver.walls = wallsAt(back);
    if (n === steps) solver.run(LAST, ENOUGH * cell, FINELY); else solver.run(EACH, ENOUGH * cell, ROUGHLY);
    const { share, i } = solver.squeezed();
    if (share > limit) { const part = (limit - before.share) / Math.max(1e-9, share - before.share); return tooFar(share, deepest * (1 - before.back + part * (before.back - back)), i); }
    before = { share, back };
  }
  // ---- the volume of the finished surface
  const mesh = plain.tessellate(size / 60), was = volumeOf(mesh.positions, mesh.indices), places = Array.from({ length: mesh.uv.length / 2 }, (_, v): Vec3 => [mesh.positions[3 * v], mesh.positions[3 * v + 1], mesh.positions[3 * v + 2]]);
  const drift = (): { share: number; now: Vec3[] } => { const now = places.map((p) => lay(p).point); return { share: volumeOf(now.flat(), mesh.indices) / was - 1, now }; };
  let found = drift();
  for (let n = 0; n < ROUNDS && Math.abs(found.share) > CLOSE; n++) { solver.target -= found.share; solver.run(LAST, ENOUGH * cell, FINELY); found = drift(); }

  const where = parts.slice(1).map((p) => `'${p}'`).join(', ');
  if (Math.abs(found.share) > DRIFT) return fault('soft-not-solved', `'${name}' has no room to give way between ${where}: its volume would change by ${(100 * found.share).toFixed(2)}%, and ${100 * DRIFT}% is the most.`, 'Leave it a side on which it can bulge, or press it less.', { observed: Math.abs(found.share), limit: DRIFT, unit: 'ratio' });
  let left = 0, spot: Vec3 = [0, 0, 0];
  for (const p of places) { const q = grid.map(p).point; for (const { support } of rigid) { const d = off - support.clearance(q); if (d > left) [left, spot] = [d, q]; } }
  if (left > LEFT * cell) return fault('soft-not-solved', `'${name}' did not get out of the way of ${where}: ${left.toFixed(2)} mm of overlap are left over.`, 'Press it less, or with something larger or rounder.', { at: spot, observed: left, limit: LEFT * cell, unit: 'mm' });
  const over = fine.find(({ at }) => { const { by: m } = grid.map(at); return !(m[0] * (m[4] * m[8] - m[5] * m[7]) + m[1] * (m[5] * m[6] - m[3] * m[8]) + m[2] * (m[3] * m[7] - m[4] * m[6]) > 0); });
  if (over) return fault('soft-not-solved', `The inside of '${name}' would be turned over.`, 'Press it less, or with something larger or rounder.', { at: over.at });
  const { share, i } = solver.squeezed();
  if (share > limit) return tooFar(share, deepest * (1 - before.back), i);

  // ---- what lies against what, and how fine that has to be
  const touches: Yielded['touches'] = [], said: string[] = [], room = Math.min(0.02 - Math.max(depth, off), Math.max(depth, off)) / 2;
  for (const c of all) {
    const support = known.get(c)!, on = found.now.filter((p) => support.clearance(p) < 0.02);
    if (!on.length) { said.push(`does not touch '${c.part}'`); continue; }
    const at = centre(on.flat()), reach = Math.max(...on.map((p) => dist(p, at))) + size / 60, bend = Math.max(...on.filter((_, k) => k % Math.ceil(on.length / 60) === 0).map((p) => { const k = support.foot(p).curvature; return Math.max(Math.abs(k[0]), Math.abs(k[1])); }));
    let area = 0;
    for (let t = 0; t < mesh.indices.length; t += 3) { const [p, q, r] = [0, 1, 2].map((k) => found.now[mesh.indices[t + k]]); if ([p, q, r].every((x) => support.clearance(x) < 0.02)) area += len(cross(sub(q, p), sub(r, p))) / 2; }
    said.push(`lies against '${c.part}' over ${area.toFixed(1)} mm2`);
    const zone: FineZone = { at, reach, edge: Math.max(size / 400, Math.min(size / 20, Math.sqrt((8 * Math.max(room, 1e-3)) / Math.max(bend, 1e-6)))) };
    touches.push({ part: name, zone }, { part: c.part, zone });
  }
  return {
    carrier: new SoftCarrier(plain, grid, rigid, 0.25), touches,
    notes: [{ code: 'softened', parts, observed: share, unit: 'ratio', message: `'${name}' ${said.join(', ')}. It is pressed ${deepest.toFixed(2)} mm deep and squeezed by ${(100 * share).toFixed(0)}% where it gives most. Its volume changes by ${(100 * found.share).toFixed(2)}%.`, numbers: { pressed: deepest, squeezed: share, volume: found.share } }],
  };
}
const wallOf = (s: Support, p: Vec3, off: number): { over: number; out: Vec3 } => { const over = s.clearance(p) - off; return { over, out: over < 0 ? s.foot(p).normal : [0, 0, 0] }; };
/** Places all over the surface, about this far apart. */
function sampled(plain: SweepCarrier, apart: number): Vec3[] {
  const { positions } = plain.tessellate(apart), out: Vec3[] = [], seen = new Set<string>();
  for (let i = 0; i < positions.length; i += 3) { const p: Vec3 = [positions[i], positions[i + 1], positions[i + 2]], key = p.map((x) => Math.round(x / apart)).join(); if (!seen.has(key)) { seen.add(key); out.push(p); } }
  return out;
}
