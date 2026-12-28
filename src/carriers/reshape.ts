// Changes to a finished exact shape that keep its addresses: a push along its normal, and movements of one end that fade out
// towards a held place. Pushes come first and add up; movements follow, in order of their names.
//
// Points and first derivatives are worked out exactly from those of the shape and of the fields. What needs second derivatives,
// which is curvature and how a normal changes, is taken by differences of the exact first ones over a step far below any feature.
import type { Vec3 } from '../contract/types.ts';
import { fade } from '../fields/regions.ts';
import type { Field, Spot } from '../fields/field.ts';
import type { Stroke } from './strokes.ts';
import type { Jet } from '../math/interpolate.ts';
import { DEG, add, combine, cross, dot, len, mad, mul, sub } from '../math/vec.ts';

/** `amount` mm along the normal where the field is 1. */
export interface Push { name: string; amount: number; field: Field; /** Instead of an amount: how many times longer the edge of a sheet gets over the stretch, on one side or both together. */ longer?: { times: number; along: readonly [number, number]; side?: 'left' | 'right' } }
/** One end moved as one piece. Places are shares of the length: nothing moves up to `held`, everything from `free` on does. */
export interface Move { name: string; /** How much of it is carried out; 1 is all of it. */ amount: number; shift: Vec3; /** Degrees about an axis through the middle of the moved end, as a vector along that axis. */ turn: Vec3; /** Size across the middle line at the moved end, 1 as it was. */ widen: number; held: number; free: number; /** 1 falls evenly; above 1 the movement stays closer to the end, below 1 it reaches further towards the held place. */ fall: number }
export interface Change { pushes: readonly Push[]; moves: readonly Move[]; /** Laid on after the pushes and before the movements. */ strokes?: readonly Stroke[] }

/** A place of a surface with two directions along it: how the point moves with each of two coordinates. */
export interface First { point: Vec3; a: Vec3; b: Vec3; /** The way out before it was pushed, carried along. */ out: Vec3 }
/** A place of the middle line and how it moves with the share of the length. */
export interface Axis { point: Vec3; way: Vec3 }

/** Step of the differences, as a share of the smallest feature. */
export const STEP = 2e-4;
/** Mesh edges across the smallest feature of a push. */
const EDGES = 6;
/** Least share of its area that a patch may keep. */
export const LEAST_LEFT = 0.1;

export const featureOf = ({ pushes, strokes = [] }: Change): number => Math.min(...pushes.map((p) => p.field.feature), ...strokes.map((s) => s.falloff), Infinity);
/** The same with the lines of creases, which are much narrower than the brush. */
export const finestOf = (change: Change): number => Math.min(featureOf(change), ...(change.strokes ?? []).map((s) => s.line?.round ?? Infinity));
/** Longest mesh edge that still shows what a change does. Strokes get a finer mesh where they are, afterwards. */
export const edgeOf = ({ pushes }: Change): number => featureOf({ pushes, moves: [] }) / EDGES;
/** The change without one of its effects. */
export const without = ({ pushes, moves, strokes }: Change, name: string): Change => ({ pushes: pushes.filter((p) => p.name !== name), moves: moves.filter((m) => m.name !== name), ...(strokes ? { strokes: strokes.filter((s) => s.name !== name) } : {}) });
export const namesOf = ({ pushes, moves, strokes = [] }: Change): string[] => [...pushes, ...moves, ...strokes].map((e) => e.name);

/** The change as numbers for the compiled library, or undefined where a field in it has none. `centres`: what its movements turn about. */
export function listOfChange(change: Change, centres: readonly Vec3[]): number[] | undefined {
  const { pushes, moves } = change;
  if (change.strokes?.length || pushes.some((p) => !p.field.list)) return undefined;
  return [featureOf(change), pushes.length].concat(
    ...pushes.map((p) => [p.amount, ...p.field.list!]), [moves.length],
    ...moves.map((m, i) => [m.amount, ...m.shift, ...m.turn, m.widen, m.held, m.free, m.fall, ...centres[i]]),
  );
}

/** Push at a place, mm, and its slope by both coordinates. */
export function pushAt(pushes: readonly Push[], spot: Spot): [number, number, number] {
  let h = 0, a = 0, b = 0;
  for (const { amount, field } of pushes) { if (!amount) continue; const j = field.at(spot); h += amount * j[0]; a += amount * j[1]; b += amount * j[2]; }
  return [h, a, b];
}

/** Share of a movement at a place along, with its slope. */
function weight({ held, free, fall, amount }: Move, t: number): [number, number] {
  const wide = free - held, [f, f1]: Jet = fade((t - held) / wide);
  if (f === 0 || f === 1) return [f * amount, 0];
  if (fall === 1) return [f * amount, (f1 / wide) * amount];
  // Bent towards one end or the other; both ways it stays level at both ends.
  return fall > 1 ? [f ** fall * amount, (fall * f ** (fall - 1) * f1 * amount) / wide] : [(1 - (1 - f) ** (1 / fall)) * amount, ((1 / fall) * (1 - f) ** (1 / fall - 1) * f1 * amount) / wide];
}
export const still = (moves: readonly Move[], t: number): boolean => moves.every((m) => { const [f, f1] = weight(m, t); return f === 0 && f1 === 0; });

/** Turns by a vector: about its direction, by its length in radians. */
function turner(r: Vec3): (p: Vec3) => Vec3 {
  const by = len(r);
  if (by === 0) return (p) => p;
  const k = mul(r, 1 / by), c = Math.cos(by), s = Math.sin(by);
  return (p) => add(combine(c, p, s, cross(k, p), 0, p), mul(k, dot(k, p) * (1 - c)));
}

/** The middles that the ends turn about, one for each movement, where the ones before it have carried them. */
export function pivots(moves: readonly Move[], axis: (t: number) => Axis): Vec3[] {
  const out: Vec3[] = [];
  moves.forEach((m, i) => { const end = m.free > m.held ? 1 : 0, at = axis(end); out.push(moved(moves.slice(0, i), out, end, [0, 0], { point: at.point, a: at.way, b: at.way, out: at.way }, at).point); });
  return out;
}

/** Carries a place along with the moved ends. `t`: how far along it is, and how that changes with both coordinates. */
export function moved(moves: readonly Move[], centres: readonly Vec3[], t: number, [ta, tb]: readonly [number, number], first: First, axis: Axis): First {
  let { point, a, b, out } = first, middle = axis.point, along = axis.way;
  moves.forEach((m, i) => {
    const [f, f1] = weight(m, t);
    if (f === 0 && f1 === 0) return;
    const centre = centres[i], k = 1 + f * (m.widen - 1), k1 = f1 * (m.widen - 1), axisTurn = mul(m.turn, DEG), turn = turner(mul(axisTurn, f));
    const q = sub(point, middle), wide = mad(middle, q, k), side = (d: Vec3, by: number): Vec3 => add(mad(mul(along, by), mad(d, along, -by), k), mul(q, k1 * by));
    const carried = (p: Vec3): Vec3 => mad(add(centre, turn(sub(p, centre))), m.shift, f), slope = (p: Vec3, d: Vec3, by: number): Vec3 => add(turn(d), combine(f1 * by, m.shift, f1 * by, cross(axisTurn, turn(sub(p, centre))), 0, d));
    [point, a, b, out] = [carried(wide), slope(wide, side(a, ta), ta), slope(wide, side(b, tb), tb), turn(out)];
    [middle, along] = [carried(middle), slope(middle, along, 1)];
  });
  return { point, a, b, out };
}
