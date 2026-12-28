// The shortest line from one place to another that passes a list of outlines, each on its side, in order: straight between them
// and along them where it touches, with the same direction where the two meet. No search: each straight stretch is the common
// tangent of two outlines that never turn back, and there is one.
import type { Vec2 } from '../../contract/types.ts';
import { Loop, turnTo } from './loop.ts';

export type Side = 'left' | 'right';
export interface Stop { loop: Loop; side: Side }
/** `length`, and by the share of it: place, way on, and bend, 1/mm, positive to the left. */
export interface Piece { length: number; on?: Stop; /** A free stretch that may hang, so it gets rows for that even while it is straight. */ loose?: true; /** How far it turns, radians, positive to the left. */ turn: number; at(share: number): { p: Vec2; way: Vec2; bend: number } }

/** An end is a stop without any size. */
type Body = Stop | { point: Vec2 };
const middleOf = (b: Body): Vec2 => ('point' in b ? b.point : b.loop.middle);
/** Where a line that runs at an angle touches it, as a place on its outline. A body on the left touches with what lies furthest right. */
const touchOf = (b: Body, angle: number): number => ('point' in b ? 0 : b.loop.furthest(angle + (b.side === 'left' ? -Math.PI / 2 : Math.PI / 2)));
const placeOf = (b: Body, place: number): Vec2 => ('point' in b ? b.point : b.loop.at(place).p);

export interface Straight { angle: number; from: Vec2; to: Vec2; leaves: number; meets: number }
/** The straight line that leaves one body and meets the next. Undefined where there is none. */
export function tangent(a: Body, b: Body): Straight | undefined {
  const [p, q] = [middleOf(a), middleOf(b)], ahead = Math.atan2(q[1] - p[1], q[0] - p[0]);
  // How far the place met lies to the left of the line that leaves.
  const aside = (angle: number): number => { const [x, y] = [placeOf(a, touchOf(a, angle)), placeOf(b, touchOf(b, angle))]; return -(y[0] - x[0]) * Math.sin(angle) + (y[1] - x[1]) * Math.cos(angle); };
  let lo = ahead - Math.PI / 2, hi = ahead + Math.PI / 2;
  if (!(aside(lo) > 0 && aside(hi) < 0)) return undefined;
  for (let i = 0; i < 60; i++) { const m = (lo + hi) / 2; if (aside(m) > 0) lo = m; else hi = m; }
  const angle = (lo + hi) / 2, leaves = touchOf(a, angle), meets = touchOf(b, angle), from = placeOf(a, leaves), to = placeOf(b, meets);
  return (to[0] - from[0]) * Math.cos(angle) + (to[1] - from[1]) * Math.sin(angle) > 0 ? { angle, from, to, leaves, meets } : undefined;
}

/** Room between a straight line and an outline on its side, below 0 where the line would have to go round it. */
export const roomBeside = ({ loop, side }: Stop, { angle, from }: Straight): number => {
  const p = loop.at(touchOf({ loop, side }, angle)).p, left = -(p[0] - from[0]) * Math.sin(angle) + (p[1] - from[1]) * Math.cos(angle);
  return side === 'left' ? left : -left;
};

export type Route = { pieces: Piece[]; /** The free stretches, in order. */ lines: Straight[] } | { blocked: readonly Loop[] } | { missed: Loop; by: number };

const straight = ({ angle, from: a, to: b }: Straight): Piece => ({ length: Math.hypot(b[0] - a[0], b[1] - a[1]), turn: 0, at: (s) => ({ p: [a[0] + s * (b[0] - a[0]), a[1] + s * (b[1] - a[1])], way: [Math.cos(angle), Math.sin(angle)], bend: 0 }) });

/** A line without ends: round the first support, on to the next, and from the last back to the first. */
export function ringOf(stops: readonly Stop[]): Route {
  const n = stops.length, lines: Straight[] = [];
  for (let i = 0; i < n; i++) { const got = tangent(stops[i], stops[(i + 1) % n]); if (!got) return { blocked: [stops[i].loop, stops[(i + 1) % n].loop] }; lines.push(got); }
  if (n > 2) {
    let missed: { missed: Loop; by: number } | undefined;
    for (let i = 0; i < n; i++) { const past = tangent(stops[(i + n - 1) % n], stops[(i + 1) % n]), by = past && roomBeside(stops[i], past); if (by !== undefined && by >= 0 && !(missed && missed.by >= by)) missed = { missed: stops[i].loop, by }; }
    if (missed) return missed;
  }
  return { pieces: stops.flatMap((s, i) => [round(s, lines[(i + n - 1) % n], lines[i]), straight(lines[i])]), lines };
}

export function routeOf(from: Vec2, stops: readonly Stop[], to: Vec2): Route {
  const bodies: Body[] = [{ point: from }, ...stops, { point: to }], loops = (list: readonly Body[]): Loop[] => list.flatMap((b) => ('loop' in b ? [b.loop] : []));
  const lines: Straight[] = [];
  for (let i = 0; i + 1 < bodies.length; i++) { const got = tangent(bodies[i], bodies[i + 1]); if (!got) return { blocked: loops(bodies.slice(i, i + 2)) }; lines.push(got); }
  // Where one is missed its neighbours may be as well, on the way to it: the one that is furthest off is what keeps the band away.
  let missed: { missed: Loop; by: number } | undefined;
  for (const [i, stop] of stops.entries()) {
    // Without it the band would run straight on from the one before to the one after.
    const past = tangent(bodies[i], bodies[i + 2]), by = past && roomBeside(stop, past);
    if (by !== undefined && by >= 0 && !(missed && missed.by >= by)) missed = { missed: stop.loop, by };
  }
  if (missed) return missed;
  return { pieces: lines.flatMap((line, i) => (i ? [round(stops[i - 1], lines[i - 1], line), straight(line)] : [straight(line)])), lines };
}

function round(stop: Stop, before: Straight, after: Straight): Piece {
  const { loop, side } = stop, left = side === 'left', sign = left ? 1 : -1, turned = turnTo(before.angle, after.angle) * sign, turn = turned < 0 ? turned + 2 * Math.PI : turned;
  // The outline runs counterclockwise, as a band does that has it on its left.
  const { length, place } = left ? loop.between(before.meets, after.leaves) : loop.between(after.leaves, before.meets);
  return { length, on: stop, turn: sign * turn, at: (s) => { const { p, way, bend } = loop.at(place(left ? s : 1 - s)); return { p, way: [sign * way[0], sign * way[1]], bend: sign * bend }; } };
}
