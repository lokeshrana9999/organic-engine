// Soft shapes among rigid parts: each is pressed by some and stands on others, gives way to them, bulges where it can and keeps its
// volume. Rigid parts stay as they are. Soft ones that press each other are solved together, and both sides give way.
import type { SweepCarrier } from '../../carriers/sweep.ts';
import type { Carrier, FineZone, Issue, Vec3 } from '../../contract/types.ts';
import { add, cross, dist, dot, len, mad, mul, sub, unit } from '../../math/vec.ts';
import type { Support } from '../strip/obstacle.ts';
import { supportOf, surfaceObstacle } from '../strip/surface.ts';
import { SoftCarrier, yielding, type Rigid } from './carrier.ts';
import { ACTING, ControlGrid } from './grid.ts';
import { apart, pressingAt, settle, Solver, type Inside, type Meeting, type Settled, type Outside, type Wall } from './solve.ts';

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

/** Two soft shapes are looked at where they are closer than this, as a share of a cell. */
const CLOSE_BY = 0.35;
/** What pushes one side may miss what pushes the other by this share of it, and how often smaller last steps are tried for that. */
const BALANCED = 0.01, CLOSER = 3;
/** Two soft shapes may overlap by this much before the last bit is laid, mm. */
const EVENLY = 2e-3;
/** So much of an overlap the grids are left with, mm: laid against each other, the two then touch without gaps. */
const LAPPED = 0.015;
/** Share of the places in contact whose bend says how fine the mesh of two soft shapes has to be there. */
const MOSTLY = 0.82;

export interface Pressing {
  /** Rigid parts that press it, and rigid parts it stands on. */
  by: readonly Carrier[]; on: readonly Carrier[];
  /** Soft parts that it presses and that press it. They have to be in the same call. */
  mates?: readonly string[];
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

function boxOf(at: ArrayLike<number>): { low: number[]; high: number[]; box: number[]; size: number } {
  const low = [Infinity, Infinity, Infinity], high = [-Infinity, -Infinity, -Infinity];
  for (let i = 0; i < at.length; i++) { low[i % 3] = Math.min(low[i % 3], at[i]); high[i % 3] = Math.max(high[i % 3], at[i]); }
  const box = high.map((h, d) => h - low[d]);
  return { low, high, box, size: Math.max(...box) };
}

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

/** One soft shape with its grid. */
interface Body extends Pressing {
  plain: SweepCarrier; name: string; all: readonly Carrier[]; parts: string[]; known: ReadonlyMap<Carrier, Support>; off: number; size: number;
  /** How far each rigid part that presses has to go back to stand clear, and which way. */
  ways: Back[]; deepest: number;
  grid: ControlGrid; inner: Inside; solver: Solver; fine: { volume: number; at: Vec3 }[]; mean: number;
}
interface Back { far: number; way: Vec3 }
/** Two soft shapes that may meet, and how far `b` has to go back for that. */
interface Couple { a: Body; b: Body; on: { a: Support; b: Support }; off: number; back: Back; /** How much further off each place of a side is held, to make up for what is left over there. */ more: { a: Float64Array; b: Float64Array } }

const fault = (code: string, message: string, hint: string, parts: string[], more: Partial<Issue> = {}): Issue[] => [{ code, message, hint, parts, ...more }];

/** The shortest of a few ways out of a part for places that lie in it. */
function wayOut(mine: readonly Vec3[], support: Support, straight: Vec3, off: number, size: number): Back {
  const clear = (back: Vec3): boolean => mine.every((p) => support.clearance(sub(p, back)) > off);
  let best: Back = { far: 0, way: straight };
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
}
const stuck = (name: string, other: string): Issue[] => fault('soft-not-solved', `'${other}' stands in '${name}' in such a way that it can't be moved out in one straight line.`, 'Let it press from one side.', [name, other]);

/** The grid and what it holds, for a shape among its rigid parts. `met`: where soft ones overlap it as drawn. */
function bodyOf(plain: SweepCarrier, p: Pressing, supports: Map<Carrier, Support>, met: readonly { places: Vec3[] }[]): Body | Issue[] {
  const { by, on, stiffness, depth } = p, name = plain.part, parts = [name, ...by.map((c) => c.part), ...on.map((c) => c.part), ...(p.mates ?? [])], all = [...by, ...on];
  const [round, long] = plain.charts[0].restSize, rough = plain.tessellate(Math.max(round, long) / 40), { low, high, size, box } = boxOf(rough.positions), known = new Map(all.map((c) => { if (!supports.has(c)) supports.set(c, supportOf(c, { close: true })); return [c, supports.get(c)!]; }));
  const mine = sampled(plain, size / 24), off = OFF - depth;
  const ways = by.map((c) => wayOut(mine, known.get(c)!, unit(sub(centre(c.tessellate(Math.max(...c.charts[0].restSize) / 12).positions), centre(rough.positions))), off, size));
  const lost = ways.findIndex((w) => w.far === Infinity);
  if (lost >= 0) return stuck(name, by[lost].part);

  // ---- the grid: finer where something small presses. A ring fills little of its box.
  const room = plain.rest?.round ? Math.abs(volumeOf(rough.positions, rough.indices)) : box[0] * box[1] * box[2];
  let cell = Math.cbrt(room / CELLS);
  for (const inside of [...by.flatMap((c, k) => (ways[k].far > 0 ? [mine.filter((q) => known.get(c)!.clearance(q) < off)] : [])), ...met.map((m) => m.places)]) {
    if (inside.length > 1) { const wide = [0, 1, 2].map((d) => Math.max(...inside.map((q) => q[d])) - Math.min(...inside.map((q) => q[d]))).sort((x, y) => y - x); cell = Math.min(cell, Math.max((wide[1] + size / 24) / ACROSS, Math.cbrt(room / MOST))); }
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
  const outer: Outside = { places: Float64Array.from(skin), areas: Float64Array.from(areas) };
  return { ...p, plain, name, all, parts, known, off, size, ways, deepest: Math.max(0, ...ways.map((w) => w.far)), grid, inner, solver: new Solver(grid, inner, outer), fine, mean };
}

/** Where places of `a` lie near `b`, both as their grids leave them, with `b` moved back by `shift`. */
function meetings(a: Body, b: Body, support: Support, shift: Vec3, off: number, more: Float64Array): Meeting[] {
  const out: Meeting[] = [], reach = CLOSE_BY * Math.min(a.grid.cell, b.grid.cell), x = a.grid.moves, { low, high } = b.grid, room = [0, 1, 2].map((d) => { let most = 0; for (let i = d; i < b.grid.moves.length; i += 3) most = Math.max(most, Math.abs(b.grid.moves[i])); return most + reach; });
  for (let i = 0; i < a.solver.places; i++) {
    const p = sub(a.solver.placeOf(i, x), shift);
    if (p.some((q, d) => q < low[d] - room[d] || q > high[d] + room[d])) continue;
    // The place of `b` at rest that comes to lie there.
    let q = p, found = b.grid.map(q), left = Infinity;
    for (let n = 0; n < BACKWARDS; n++) {
      const miss = sub(p, found.point), far = len(miss);
      if (!(far < left)) break;
      left = far;
      if (far < 1e-7 * b.size) break;
      q = add(q, against(found.by, miss));
      found = b.grid.map(q);
    }
    if (!(left < reach)) continue;
    const foot = support.foot(q);
    if (dist(foot.point, q) > 3 * reach) continue;
    const there = b.grid.map(foot.point), way = unit(outward(there.by, foot.normal)), w = new Float64Array(ACTING), ids = new Int32Array(ACTING);
    if (dot(sub(p, there.point), way) - off - more[i] > reach) continue;
    b.grid.weights(foot.point, ids, w, undefined);
    out.push({ a: a.solver, i, b: b.solver, ids, w, at: add(foot.point, shift), out: way, off: off + more[i] });
  }
  return out;
}
/** Steps to find the place at rest that a moved one comes from. */
const BACKWARDS = 12;
/** The direction that nine numbers carry to `d`. */
function against(m: ArrayLike<number>, d: Vec3): Vec3 {
  const [a, b, c] = [0, 1, 2].map((k): Vec3 => [m[k], m[3 + k], m[6 + k]]), bc = cross(b, c), det = dot(a, bc);
  return Math.abs(det) > 1e-3 ? [dot(d, bc) / det, dot(d, cross(c, a)) / det, dot(d, cross(a, b)) / det] : d;
}
/** Where nine numbers that carry directions along a surface turn its way out. */
const outward = (m: ArrayLike<number>, n: Vec3): Vec3 => { const [a, b, c] = [0, 1, 2].map((k): Vec3 => [m[k], m[3 + k], m[6 + k]]), [x, y, z] = [cross(b, c), cross(c, a), cross(a, b)]; return [n[0] * x[0] + n[1] * y[0] + n[2] * z[0], n[0] * x[1] + n[1] * y[1] + n[2] * z[1], n[0] * x[2] + n[1] * y[2] + n[2] * z[2]]; };

/** How far the places where a mate presses a shape come towards those where everything else holds it, and what is left over of all pushes. */
function sideOf(b: Body, here: readonly { m: Meeting; force: number }[], all: readonly { m: Meeting; force: number }[], drag: Settled['drag']): { gave: number; unbalanced: number } {
  const { solver, grid } = b, walls = solver.pushed(), own = all.filter(({ m }) => m.a === solver || m.b === solver);
  const seen = ({ m, force }: { m: Meeting; force: number }): { force: number; way: Vec3; moved: Vec3 } => {
    if (m.a === solver) return { force, way: m.out, moved: sub(solver.placeOf(m.i, grid.moves), solver.restAt(m.i)) };
    const moved: [number, number, number] = [0, 0, 0];
    for (let n = 0; n < ACTING; n++) for (let d = 0; d < 3; d++) moved[d] += m.w[n] * grid.moves[3 * m.ids[n] + d];
    return { force, way: mul(m.out, -1), moved };
  };
  let sum = walls.sum, amount = walls.amount;
  for (const x of own) { const { force, way } = seen(x); sum = mad(sum, way, force); amount += force; }
  for (const { m, force } of drag) if (m.a === solver) sum = add(sum, force); else if (m.b === solver) sum = sub(sum, force);
  if (!here.length) return { gave: 0, unbalanced: amount > 0 ? (2 * len(sum)) / amount : 0 };
  let push: Vec3 = [0, 0, 0], moved: Vec3 = [0, 0, 0], total = 0, far: Vec3 = [0, 0, 0], held = 0;
  for (const x of here) { const s = seen(x); push = mad(push, s.way, s.force); moved = mad(moved, s.moved, s.force); total += s.force; }
  const into = unit(push), at = new Set(here.map(({ m }) => m)), count = (way: Vec3, by: Vec3, force: number): void => { const w = Math.max(0, -dot(way, into)); far = mad(far, by, w); held += force * w; };
  for (const w of walls.by) if (w.amount > 0) count(mul(w.sum, 1 / w.amount), w.moved, w.amount);
  for (const x of own) if (!at.has(x.m)) { const s = seen(x); count(s.way, mul(s.moved, s.force), s.force); }
  return { gave: dot(sub(mul(moved, 1 / total), held > 0 ? mul(far, 1 / held) : [0, 0, 0]), into), unbalanced: (2 * len(sum)) / amount };
}

/** One soft shape among rigid ones. */
export function soften(plain: SweepCarrier, pressing: Pressing): Yielded | Issue[] { const got = softenAll([{ plain, ...pressing }]); return isIssues(got) ? got : got[0]; }
const isIssues = (x: readonly (Yielded | Issue)[]): x is Issue[] => 'code' in x[0];

/** Soft shapes that press each other, all at once. The answers come in the order they were given in. */
export function softenAll(given: readonly (Pressing & { plain: SweepCarrier })[]): Yielded[] | Issue[] {
  const supports = new Map<Carrier, Support>(), pairs = given.flatMap((a, i) => given.slice(i + 1).filter((b) => a.mates?.includes(b.plain.part) || b.mates?.includes(a.plain.part)).map((b) => ({ a, b })));
  const own = new Map(pairs.length ? given.map((g) => [g.plain, supportOf(g.plain, { close: true })]) : []), drawn = pairs.map(({ a, b }) => {
    const places = [a, b].map(({ plain }) => sampled(plain, boxOf(plain.tessellate(Math.max(...plain.charts[0].restSize) / 40).positions).size / 24)), off = OFF - Math.max(a.depth, b.depth), over = [places[0].filter((p) => own.get(b.plain)!.clearance(p) < off), places[1].filter((p) => own.get(a.plain)!.clearance(p) < off)];
    return { places, off, over };
  });
  const bodies: Body[] = [];
  for (const g of given) {
    const got = bodyOf(g.plain, g, supports, pairs.flatMap((p, k) => (p.a === g ? [{ places: drawn[k].over[0] }] : p.b === g ? [{ places: drawn[k].over[1] }] : [])));
    if (Array.isArray(got)) return got;
    bodies.push(got);
  }
  // Only what stiffness they have beside each other matters.
  if (bodies.length > 1) { const all = bodies.reduce((s, b) => s + b.mean, 0) / bodies.length; for (const b of bodies) for (let i = 0; i < b.inner.stiffness.length; i++) b.inner.stiffness[i] *= b.mean / all; }
  const couples: Couple[] = [];
  for (const [k, { a: one, b: two }] of pairs.entries()) {
    const [a, b] = [bodies[given.indexOf(one)], bodies[given.indexOf(two)]], { places, off } = drawn[k], back = wayOut(places[0], own.get(two.plain)!, unit(sub(centre(places[1].flat()), centre(places[0].flat()))), off, Math.max(a.size, b.size));
    if (back.far === Infinity) return stuck(a.name, b.name);
    couples.push({ a, b, on: { a: own.get(one.plain)!, b: own.get(two.plain)! }, off, back, more: { a: new Float64Array(a.solver.places), b: new Float64Array(b.solver.places) } });
  }
  const deepest = Math.max(...bodies.map((b) => b.deepest), ...couples.map((c) => c.back.far)), least = Math.min(...bodies.map((b) => b.grid.cell)), solvers = bodies.map((b) => b.solver);
  // `back`: the share of its way out that a part still has before it.
  const wallsAt = ({ by, on, known, ways, off }: Body, back: number): Wall[] => [...by.map((c, k): Wall => { const s = known.get(c)!, shift = mul(ways[k].way, back * ways[k].far); return (p) => wallOf(s, sub(p, shift), off); }), ...on.map((c): Wall => (p) => wallOf(known.get(c)!, p, off))];
  const meetAt = ({ a, b, on, off, back: { far, way }, more }: Couple, back: number): Meeting[] => { const shift = mul(way, back * far); return [...meetings(a, b, on.b, shift, off - LAPPED, more.a), ...meetings(b, a, on.a, mul(shift, -1), off - LAPPED, more.b)]; };
  let drag: Settled['drag'] = [];
  const run = (back: number, steps: number, down: number, enough = ENOUGH): void => { ({ drag } = settle(solvers, couples.length ? () => couples.flatMap((c) => meetAt(c, back)) : undefined, steps, enough * least, down)); };

  // ---- pressing, step by step
  const steps = deepest > 0 ? Math.min(OFTEN, Math.max(FEWEST, Math.ceil(deepest / (STEP * least)))) : 1;
  const others = (b: Body): string => bodies.filter((o) => o !== b).map((o) => o.name).join("' and '");
  const tooFar = (b: Body, share: number, fits: number, at: number): Issue[] => fault('pressed-too-far', `'${b.name}' would be squeezed by ${(100 * share).toFixed(0)}% in one place, and ${(100 * b.limit).toFixed(0)}% is the most. ${given.length > 1 ? `With '${others(b)}' it` : b.by.map((c) => `'${c.part}'`).join(' and ')} would press ${deepest.toFixed(2)} mm deep, and ${fits.toFixed(2)} mm fit.`, 'Move what presses back, make what is pressed thicker, or raise soft.limit.', b.parts, { at: [0, 1, 2].map((d) => b.inner.places[3 * at + d]) as unknown as Vec3, observed: deepest, limit: fits, unit: 'mm' });
  let before = { shares: bodies.map(() => 0), back: 1 };
  for (let n = 1; n <= steps; n++) {
    const back = 1 - n / steps;
    for (const b of bodies) b.solver.walls = wallsAt(b, back);
    if (n === steps) run(back, LAST, FINELY); else run(back, EACH, ROUGHLY);
    const now = bodies.map((b) => b.solver.squeezed()), k = now.findIndex(({ share }, i) => share > bodies[i].limit);
    if (k >= 0) { const part = (bodies[k].limit - before.shares[k]) / Math.max(1e-9, now[k].share - before.shares[k]); return tooFar(bodies[k], now[k].share, deepest * (1 - before.back + part * (before.back - back)), now[k].i); }
    before = { shares: now.map((x) => x.share), back };
  }
  // ---- the volume of the finished surface
  const meshes = bodies.map(({ plain, size }) => { const mesh = plain.tessellate(size / 60); return { mesh, was: volumeOf(mesh.positions, mesh.indices), places: Array.from({ length: mesh.uv.length / 2 }, (_, v): Vec3 => [mesh.positions[3 * v], mesh.positions[3 * v + 1], mesh.positions[3 * v + 2]]) }; });
  const rigid = bodies.map((b): Rigid[] => b.all.map((c) => ({ support: b.known.get(c)!, off: b.off })));
  const drift = (k: number): { share: number; now: Vec3[] } => { const { mesh, was, places } = meshes[k], lay = yielding(bodies[k].grid, rigid[k]), now = places.map((p) => lay(p).point); return { share: volumeOf(now.flat(), mesh.indices) / was - 1, now }; };
  let found = bodies.map((_, k) => drift(k));
  const uneven = (): number => { let most = 0; for (const c of couples) for (const m of meetAt(c, 0)) most = Math.max(most, c.off - LAPPED - m.off - apart(m, m.a.grid.moves, m.b.grid.moves)); return most; };
  for (let n = 0; n < ROUNDS && (found.some((f) => Math.abs(f.share) > CLOSE) || (couples.length > 0 && uneven() > EVENLY)); n++) {
    bodies.forEach((b, k) => { b.solver.target -= found[k].share; });
    // What still overlaps between two soft shapes is asked for on top.
    for (const c of couples) for (const m of meetAt(c, 0)) { const more = m.a === c.a.solver ? c.more.a : c.more.b; more[m.i] = Math.max(0, -apart(m, m.a.grid.moves, m.b.grid.moves)); }
    run(0, LAST, FINELY);
    found = bodies.map((_, k) => drift(k));
  }

  const balance = (c: Couple): { force: { m: Meeting; force: number }[]; sides: { gave: number; unbalanced: number }[]; off: number } => {
    const pressing = pressingAt(couples.flatMap((x) => meetAt(x, 0))), force = pressing.filter(({ m }) => [m.a, m.b].every((s) => s === c.a.solver || s === c.b.solver)), sides = [c.a, c.b].map((b) => sideOf(b, force, pressing, drag));
    return { force, sides, off: force.length ? Math.max(...sides.map((s) => s.unbalanced)) : 0 };
  };
  // A light push is small beside what a last step leaves over, so there it takes smaller ones.
  for (let n = 1; n <= CLOSER && couples.some((c) => balance(c).off > BALANCED); n++) { run(0, LAST, FINELY, ENOUGH / 10 ** n); found = bodies.map((_, k) => drift(k)); }

  // ---- what lies on what: the softer one of two is laid against the stiffer
  const order = bodies.map((_, k) => k).sort((i, j) => bodies[j].mean - bodies[i].mean || i - j), carriers = new Map<Body, SoftCarrier>(), laid = new Map<Body, Support>();
  for (const k of order) {
    const b = bodies[k], mates = couples.flatMap((c) => (c.a === b ? [{ other: c.b, off: c.off }] : c.b === b ? [{ other: c.a, off: c.off }] : [])).filter(({ other }) => laid.has(other));
    rigid[k].push(...mates.map(({ other, off }) => ({ support: laid.get(other)!, off })));
    const carrier = new SoftCarrier(b.plain, b.grid, rigid[k], 0.25);
    carriers.set(b, carrier);
    if (mates.length) found[k] = drift(k);
    if (couples.some((c) => (c.a === b && !laid.has(c.b)) || (c.b === b && !laid.has(c.a)))) laid.set(b, surfaceObstacle(carrier, { close: true, rough: true }));
  }

  const out: Yielded[] = [], areas = new Map<string, number>(), key = (a: string, b: string): string => `${a} ${b}`;
  for (const [k, b] of bodies.entries()) {
    const { name, parts, grid, all, size, solver, fine, depth } = b, where = parts.slice(1).map((p) => `'${p}'`).join(', '), { places, mesh } = meshes[k], { cell } = grid, volume = found[k].share;
    if (Math.abs(volume) > DRIFT) return fault('soft-not-solved', `'${name}' has no room to give way between ${where}: its volume would change by ${(100 * volume).toFixed(2)}%, and ${100 * DRIFT}% is the most.`, 'Leave it a side on which it can bulge, or press it less.', parts, { observed: Math.abs(volume), limit: DRIFT, unit: 'ratio' });
    let left = 0, spot: Vec3 = [0, 0, 0];
    for (const p of places) { const q = grid.map(p).point; for (const { support, off } of rigid[k]) { const d = off - support.clearance(q); if (d > left) [left, spot] = [d, q]; } }
    if (left > LEFT * cell) return fault('soft-not-solved', `'${name}' did not get out of the way of ${where}: ${left.toFixed(2)} mm of overlap are left over.`, 'Press it less, or with something larger or rounder.', parts, { at: spot, observed: left, limit: LEFT * cell, unit: 'mm' });
    const over = fine.find(({ at }) => { const { by: m } = grid.map(at); return !(m[0] * (m[4] * m[8] - m[5] * m[7]) + m[1] * (m[5] * m[6] - m[3] * m[8]) + m[2] * (m[3] * m[7] - m[4] * m[6]) > 0); });
    if (over) return fault('soft-not-solved', `The inside of '${name}' would be turned over.`, 'Press it less, or with something larger or rounder.', parts, { at: over.at });
    const { share, i } = solver.squeezed();
    if (share > b.limit) return tooFar(b, share, deepest * (1 - before.back), i);

    // ---- what lies against what, and how fine that has to be
    const touches: Yielded['touches'] = [], said: string[] = [], against = [...all.map((c) => ({ part: c.part, support: b.known.get(c)!, off: b.off, mate: false })), ...couples.flatMap((c) => { const other = c.a === b ? c.b : c.b === b ? c.a : undefined; return other && laid.has(other) && rigid[k].some((r) => r.support === laid.get(other)) ? [{ part: other.name, support: laid.get(other)!, off: c.off, mate: true }] : []; })];
    for (const { part, support, off, mate } of against) {
      const on = found[k].now.filter((p) => support.clearance(p) < 0.02), room = Math.min(0.02 - Math.max(depth, off), Math.max(depth, off)) / 2;
      if (!on.length) { said.push(`does not touch '${part}'`); continue; }
      const at = centre(on.flat()), reach = Math.max(...on.map((p) => dist(p, at))) + size / 60, bends = on.filter((_, n) => n % Math.ceil(on.length / 60) === 0).map((p) => { const c = support.foot(p).curvature; return Math.max(Math.abs(c[0]), Math.abs(c[1])); }).sort((x, y) => x - y);
      // Two soft shapes bend alike where they lie on each other. Only where they part, at the edge of that, does one bend sharply.
      const bend = bends[mate ? Math.floor(MOSTLY * bends.length) : bends.length - 1];
      let area = 0;
      for (let t = 0; t < mesh.indices.length; t += 3) { const [p, q, r] = [0, 1, 2].map((n) => found[k].now[mesh.indices[t + n]]); if ([p, q, r].every((x) => support.clearance(x) < 0.02)) area += len(cross(sub(q, p), sub(r, p))) / 2; }
      said.push(`lies against '${part}' over ${area.toFixed(1)} mm2`);
      areas.set(key(name, part), area);
      const zone: FineZone = { at, reach, edge: Math.max(size / 400, Math.min(size / 20, Math.sqrt((8 * Math.max(room, 1e-3)) / Math.max(bend, 1e-6)))) };
      touches.push({ part: name, zone }, { part, zone });
    }
    out.push({
      carrier: carriers.get(b)!, touches,
      notes: [{ code: 'softened', parts, observed: share, unit: 'ratio', message: `'${name}' ${said.length ? said.join(', ') : `touches ${where}`}. ${given.length > 1 ? `With '${others(b)}' it` : 'It'} is pressed ${deepest.toFixed(2)} mm deep and squeezed by ${(100 * share).toFixed(0)}% where it gives most. Its volume changes by ${(100 * volume).toFixed(2)}%.`, numbers: { pressed: deepest, squeezed: share, volume } }],
    });
  }
  // ---- what each side of a pair does, and whether the two balance
  for (const c of couples) {
    const { force, sides, off } = balance(c);
    const area = areas.get(key(c.a.name, c.b.name)) ?? areas.get(key(c.b.name, c.a.name)) ?? 0, names = [c.a.name, c.b.name];
    if (off > BALANCED) return fault('soft-not-solved', `'${names[0]}' and '${names[1]}' did not come to rest: what pushes one side is ${(100 * off).toFixed(1)}% off what pushes the other, and ${100 * BALANCED}% is the most.`, 'Give each something to lean on, or press them less.', names, { observed: off, limit: BALANCED, unit: 'ratio' });
    out[bodies.indexOf(c.a)].notes.push({ code: 'gave-way', parts: names, observed: sides[0].gave, unit: 'mm', message: force.length ? `'${names[0]}' gives way by ${sides[0].gave.toFixed(2)} mm and '${names[1]}' by ${sides[1].gave.toFixed(2)} mm where they lie against each other, over ${area.toFixed(1)} mm2 to within 0.02 mm. What pushes the two sides differs by ${(100 * off).toFixed(2)}%.` : `'${names[0]}' and '${names[1]}' do not press each other.`, numbers: { first: sides[0].gave, second: sides[1].gave, area, unbalanced: off } });
  }
  return out;
}
const wallOf = (s: Support, p: Vec3, off: number): { over: number; out: Vec3 } => { const over = s.clearance(p) - off; return { over, out: over < 0 ? s.foot(p).normal : [0, 0, 0] }; };
/** Places all over the surface, about this far apart. */
function sampled(plain: SweepCarrier, apart: number): Vec3[] {
  const { positions } = plain.tessellate(apart), out: Vec3[] = [], seen = new Set<string>();
  for (let i = 0; i < positions.length; i += 3) { const p: Vec3 = [positions[i], positions[i + 1], positions[i + 2]], key = p.map((x) => Math.round(x / apart)).join(); if (!seen.has(key)) { seen.add(key); out.push(p); } }
  return out;
}
