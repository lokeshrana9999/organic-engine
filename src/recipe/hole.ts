// A hole through a sheet, through the wall of a hollow part, or right through a solid one: the shape that is taken away, whose
// side becomes the wall of the hole.
import { makeTube } from '../carriers/index.ts';
import { turnedCarrier } from '../join/turned.ts';
import { DEG, combine, cross, mad } from '../math/vec.ts';
import { heading, sagOf, type Frame } from './place.ts';
import type { ShapeResult } from './parts.ts';
import type { Filled } from './types.ts';

/** How far what is taken away reaches past the faces it goes through, as a share of the hole's radius. */
const PAST = 0.5;

export function hole({ name, f }: Filled, frame: Frame): ShapeResult {
  const pairs = f.outline as [number, number][] | undefined, radius = pairs ? Math.max(...pairs.map((p) => Math.hypot(...p))) : f.radius * Math.max(1, f.oval), { ahead, above } = heading(frame, f.angle);
  const r = f.roll * DEG, front = combine(Math.cos(r), above, Math.sin(r), cross(ahead, above), 0, ahead), left = cross(ahead, front), slant = Math.max(0.35, Math.sin(f.angle * DEG));
  // Through a solid it starts from the middle line, and has to come out on both sides.
  const half = ((frame.from ? frame.depth + sagOf(frame, radius) : Math.max(frame.depth, frame.girth)) + radius * Math.abs(Math.cos(f.angle * DEG))) / slant + PAST * radius;
  const start = mad(frame.origin, ahead, -half), end = mad(frame.origin, ahead, half);
  const made = makeTube({
    part: name, line: { position: start, direction: ahead, length: 2 * half }, facing: front, up: front, radius: pairs ? radius : f.radius, oval: pairs ? 1 : f.oval, section: pairs ? 'oval' : f.section,
    ...(f.section === 'rounded' && !pairs ? { roundness: f.roundness } : {}),
    // Seen from outside, to the left and the way the parent runs.
    ...(pairs ? { meet: { points: pairs.map(([x, y]) => mad(mad(end, front, y), left, x)), over: 1, whole: true } } : {}),
  });
  if (made.status !== 'ok') return { issues: made.issues };
  return { shape: { main: turnedCarrier(made.carrier), joined: true, loose: [], layers: [], contacts: [], stalk: 0, hidden: 0, frame, root: Math.min(pairs ? radius : f.radius * Math.min(1, f.oval), frame.girth), opening: 'hole', ...(f.round === undefined ? {} : { round: f.round }) }, issues: [] };
}
