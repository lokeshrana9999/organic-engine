// A hole through a sheet, through the wall of a hollow part, or right through a solid one, or a pocket that stops inside: the
// shape that is taken away, whose side becomes the wall of the hole and whose end the floor of a pocket.
import { makeTube } from '../carriers/index.ts';
import { turnedCarrier } from '../join/turned.ts';
import { DEG, combine, cross, mad, mul } from '../math/vec.ts';
import { heading, sagOf, type Frame } from './place.ts';
import type { ShapeResult } from './parts.ts';
import type { Pocket } from './pocket.ts';
import type { Filled } from './types.ts';

/** How far what is taken away reaches past the faces it goes through, as a share of the hole's radius. */
const PAST = 0.5;
/** The rounding of the floor of a pocket that says nothing about it: a share of its least half width, or of its depth if that is less. */
const FLOOR = 0.25, OF_DEPTH = 0.5;

/** Distance of a line between two places from the middle, [0, 0]. */
function fromMiddle([ax, ay]: readonly [number, number], [bx, by]: readonly [number, number]): number {
  const x = bx - ax, y = by - ay, t = Math.min(1, Math.max(0, -(ax * x + ay * y) / (x * x + y * y || 1)));
  return Math.hypot(ax + t * x, ay + t * y);
}

export function hole(p: Filled, frame: Frame): ShapeResult {
  const { name, f } = p;
  const pairs = f.outline as [number, number][] | undefined, radius = pairs ? Math.max(...pairs.map((p) => Math.hypot(...p))) : f.radius * Math.max(1, f.oval), { ahead, above } = heading(frame, f.angle);
  const r = f.roll * DEG, front = combine(Math.cos(r), above, Math.sin(r), cross(ahead, above), 0, ahead), left = cross(ahead, front), slant = Math.max(0.35, Math.sin(f.angle * DEG));
  // Through a solid it starts from the middle line, and has to come out on both sides.
  const half = ((frame.from ? frame.depth + sagOf(frame, radius) : Math.max(frame.depth, frame.girth)) + radius * Math.abs(Math.cos(f.angle * DEG))) / slant + PAST * radius;
  // A pocket is measured from where its axis meets the surface, which is the place it was given.
  const mouth = mad(frame.origin, frame.out, frame.depth), depth: number | undefined = f.depth, narrow = pairs ? Math.min(...pairs.map((p, i) => fromMiddle(p, pairs[(i + 1) % pairs.length]))) : f.radius * Math.min(1, f.oval);
  const floor = (d: number): number => f.floor ?? Math.min(FLOOR * narrow, OF_DEPTH * d), corner = depth === undefined ? undefined : floor(depth);
  const up = depth === undefined ? 0 : (sagOf(frame, radius) + radius * Math.abs(Math.cos(f.angle * DEG))) / slant + PAST * radius;
  const start = mad(frame.origin, ahead, -half), end = depth === undefined ? mad(frame.origin, ahead, half) : mad(mouth, ahead, up);
  const made = makeTube({
    part: name, line: corner === undefined ? { position: start, direction: ahead, length: 2 * half } : { position: mad(mouth, ahead, corner - depth!), direction: ahead, length: Math.max(0, depth! - corner) + up }, ...(corner === undefined ? {} : { floor: corner }), facing: front, up: front, radius: pairs ? radius : f.radius, oval: pairs ? 1 : f.oval, section: pairs ? 'oval' : f.section,
    ...(f.section === 'rounded' && !pairs ? { roundness: f.roundness } : {}),
    // Seen from outside, to the left and the way the parent runs.
    ...(pairs ? { meet: { points: pairs.map(([x, y]) => mad(mad(end, front, y), left, x)), over: 1, whole: true } } : {}),
  });
  if (made.status !== 'ok') return { issues: made.issues };
  const main = turnedCarrier(made.carrier);
  const pocket: Pocket | undefined = depth === undefined ? undefined : { at: mouth, way: mul(ahead, -1), depth, narrow, floor, made: (d) => (d === depth ? main : hole({ ...p, f: { ...f, depth: d } }, frame).shape?.main) };
  return { shape: { main, joined: true, loose: [], layers: [], contacts: [], stalk: 0, hidden: 0, frame, root: Math.min(pairs ? radius : f.radius * Math.min(1, f.oval), frame.girth), opening: 'hole', ...(pocket ? { pocket } : {}), ...(f.round === undefined ? {} : { round: f.round }) }, issues: [] };
}
