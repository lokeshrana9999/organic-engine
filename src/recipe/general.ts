// The general parts of a recipe. The named kinds of part are settings that fill these in.
import type { Vec3 } from '../contract/types.ts';
import { makeSheet, type Made } from '../carriers/index.ts';
import { DEG, combine, cross, mad } from '../math/vec.ts';
import { effectsOf } from './effects.ts';
import { heading, type Frame } from './place.ts';
import type { Filled } from './types.ts';

/** A shape that fills in a part, with what its joint needs to know. */
export interface Filling { made: Made; /** Rough radius where it leaves its parent, mm. */ root: number; /** Share of its length at the start that old relief leaves bare. */ bare: number }

/** Where a part really starts, inside its parent, and how much of it that hides. Angle and length count from the surface. */
export function rootOf(f: Frame, angle: number): { start: Vec3; under: number } {
  if (f.depth) return { start: f.origin, under: f.depth / Math.max(0.35, Math.sin(angle * DEG)) };
  // At a tip it starts further back, where the parent is as thick as it gets, so it comes out of the rounded end.
  return f.girth < Infinity ? { start: mad(f.origin, f.along, -1.5 * f.girth), under: 1.5 * f.girth } : { start: f.origin, under: 0 };
}

/** A direction or a shift written as [out, sideways, along the parent]. */
export const inFrame = (f: Frame, [out, side, along]: Vec3): Vec3 => combine(out, f.out, side, f.side, along, f.along);
/** The same the other way round. */
export const fromFrame = (f: Frame, v: Vec3): Vec3 => [f.out, f.side, f.along].map((a) => a[0] * v[0] + a[1] * v[1] + a[2] * v[2]) as unknown as Vec3;

const given = (v: Vec3 | undefined): v is Vec3 => !!v && v.some((x) => x !== 0);

/** Where a general part starts, which way it sets off and what its front faces; and how much of its length its parent hides. */
function setting({ on, base, f }: Filled, frame: Frame): { position: Vec3; direction: Vec3; facing: Vec3; under: number } {
  const free = on && base, angle = on ? f.angle : 0, { start, under } = free || !on ? { start: frame.origin, under: 0 } : rootOf(frame, angle);
  const position = free ? mad(frame.origin, inFrame(frame, base.position), 1) : start;
  const { ahead, above } = heading(frame, angle), direction = free ? inFrame(frame, base.direction) : ahead;
  const facing = (base as { facing?: Vec3 } | undefined)?.facing, r = (f.roll ?? 0) * DEG;
  // Without a parent the frame is made from `direction`, but a facing is written in the axes of the world.
  if (given(facing)) return { position, direction, facing: on ? inFrame(frame, facing) : facing, under };
  return { position, direction, facing: combine(Math.cos(r), above, Math.sin(r), cross(ahead, above), 0, ahead), under };
}

export function sheet(p: Filled, frame: Frame): Filling {
  const { name, f } = p, { position, direction, facing, under } = setting(p, frame), length = f.length + under;
  const first = (rows: readonly (readonly [number, number])[], full: number): number => rows[0][1] / full / Math.sqrt(4 * rows[0][0] * (1 - rows[0][0]));
  const end = Array.isArray(f.width) ? first(f.width, 2) : (first(f.width.left, 1) + first(f.width.right, 1)) / 2;
  return {
    bare: f.bare, root: ((f.baseRadius || (2 * end * end) / length) * 2) / 3,
    made: makeSheet({
      part: name, length, width: f.width, thickness: f.thickness, ...(f.slant ? { slant: f.slant } : {}), ...(f.baseRadius ? { baseRadius: f.baseRadius } : {}), ...(f.tipRadius ? { tipRadius: f.tipRadius } : {}),
      base: { position, direction, facing }, bend: f.bend, sway: f.sway, twist: f.twist, cup: f.cup, effects: effectsOf(f.effects),
    }),
  };
}
