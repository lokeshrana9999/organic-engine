// The general parts of a recipe. The named kinds of part are settings that fill these in.
import type { Issue, Vec3 } from '../contract/types.ts';
import { SOFT, makeSheet, makeTube, type Effect, type Made, type Profile, type SheetSpec } from '../carriers/index.ts';
import { DEG, combine, cross, mad, reject, sub, unit } from '../math/vec.ts';
import { effectsOf } from './effects.ts';
import { heading, type Frame } from './place.ts';
import { LENGTH, type Filled } from './types.ts';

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

type Stations = readonly (readonly [number, number])[];
const isList = (x: unknown): x is Stations => Array.isArray(x);

/**
 * Places written as shares of the length that shows, as shares of the whole, for a part whose first `under` mm lie inside its
 * parent. That piece runs straight, so every turn comes out in the part that shows and adds up to what was asked for.
 */
export function shown(length: number, under: number) {
  const whole = length + under, from = under / whole, share = length / whole, at = (x: number): number => (x === 1 ? 1 : from + x * share);
  if (!under) return { rows: (r: Stations): Stations => r, turn: (r: number | Stations): number | Stations => r, level: (r: number | Stations): number | Stations => r, effects: (e: readonly Effect[]): readonly Effect[] => e };
  const rows = (r: Stations): Stations => r.map(([x, y]) => [at(x), y]);
  return {
    rows,
    /** Degrees per length that shows. It sets in over the first tenth of it. */
    turn: (r: number | Stations): number | Stations => {
      if (!isList(r)) { if (!r) return 0; const y = r / (0.95 * share); return [[0, 0], [from, 0], [at(0.1), y], [1, y]]; }
      return [[0, 0], [from * (1 - 1e-3), 0], ...rows(r).map(([x, y]): [number, number] => [x, y / share])];
    },
    /** What holds at a place holds from the start on. */
    level: (r: number | Stations): number | Stations => (isList(r) ? [[0, r[0][1]], ...rows(r)] : r),
    effects: (list: readonly Effect[]): readonly Effect[] => list.map((e) => {
      const [a, b] = e.where?.along ?? [0, 1], asked = e.where?.soft as number | undefined, across = e.do === 'cup' || e.do === 'curl';
      // What holds at a place holds from the start on. A turn along the length sets in where the part comes out, over a short stretch
      // of its own, so that a soft edge has the room it would have on a part that stands alone.
      const start = a > 0 || across ? undefined : Math.min(SOFT, b / 2) * share, end = asked ?? Math.min(SOFT, b);
      const where = { ...e.where, along: [a === 0 && across ? 0 : at(a), at(b)], ...(start !== undefined ? { soft: b < 1 ? [start, end * share] as const : start } : asked === undefined ? {} : { soft: asked * share }) };
      return { ...e, where, ...(e.profile ? { profile: [[0, e.profile[0][1]], ...rows(e.profile)] as Stations } : {}) };
    }),
  };
}

/** Refuses the fades that have no room on the part an agent wrote, in the shares it was written in. */
function fadeIssues(name: string, effects: readonly Effect[]): Issue[] {
  return effects.flatMap(({ name: effect, where }) => {
    const [a, b] = where?.along ?? [0, 1], soft = where?.soft as number | undefined, ends = +(a > 0) + +(b < 1), room = (b - a) / Math.max(1, ends);
    return a < b && ends && soft !== undefined && soft > room * (1 + 1e-12) ? [{ code: 'bad-region', parts: [name], observed: soft, limit: room, unit: 'ratio' as const, message: `Effect '${effect}': its soft edge is wider than its stretch has room for: ${soft} of the length, and at most ${+room.toFixed(4)} fits.`, hint: 'Make the soft edge narrower or the stretch longer.' }] : [];
  });
}
const refused = (issues: Issue[]): Made => ({ status: 'invalid-input', issues });

/** The way a bend above 0 goes for a line that sets off in a direction: towards the way the parent grows, or, straight on along it, away from `out`. */
export function uphill(f: Frame, ahead: Vec3): Vec3 {
  const way = reject(f.along, ahead);
  return Math.hypot(...way) > 0.2 ? unit(way) : unit(reject(combine(-1, f.out, 0, f.along, 0, f.side), ahead));
}

export function tube(p: Filled, frame: Frame, seed: number): Filling {
  const { name, on, base, f } = p, { position, direction, facing, under } = setting(p, frame);
  // Places are written in the frame of the place it grows from, or without a parent in the axes of the world.
  const place = (v: Vec3): Vec3 => (on ? mad(frame.origin, inFrame(frame, v), 1) : v), way = (v: Vec3): Vec3 => (on ? inFrame(frame, v) : v);
  const points = f.points?.map(place) as Vec3[] | undefined, straight = !points && !f.to, by = shown(f.length ?? LENGTH, straight ? under : 0), level = by.level as (x: Profile) => Profile;
  let front: Vec3 = facing;
  if (points && !given((base as { facing?: Vec3 } | undefined)?.facing) && Math.hypot(...sub(points[1], points[0])) > 0) {
    const ahead = unit(sub(points[1], points[0])), above = uphill(frame, ahead);
    front = combine(Math.cos(f.roll * DEG), above, Math.sin(f.roll * DEG), cross(ahead, above), 0, ahead);
  }
  const wrong = fadeIssues(name, effectsOf(f.effects)), wander = f.wander?.by > 0, two = (a: string, b: string, hint: string): void => { wrong.push({ code: 'two-routes', parts: [name], message: `'${name}' has both ${a} and ${b}, and each says where it goes.`, hint }); };
  if (points && f.to) two('points', 'to', 'Leave out one. The last of the points is where a tube through points ends.');
  if (points && f.length !== undefined) two('points', 'length', 'Leave out length: the points decide how long it gets.');
  if (wrong.length) return { bare: 0, root: 0, made: refused(wrong) };
  const route = points ? { points }
    : f.to ? { ends: { from: { position, direction, follow: f.follow }, to: { position: place(f.to.position), direction: way(f.to.direction), follow: f.to.follow }, ...(f.length === undefined ? {} : { length: f.length }) } }
      : { line: { position, direction, length: (f.length ?? LENGTH) + under } };
  const rounded = f.section === 'rounded', bulge = rounded || Object.values(f.bulge ?? {}).some((b) => b !== 0) ? f.bulge : undefined;
  // The shape calls the way its place 0 faces `up`.
  const own = (made: Made): Made => (made.status === 'ok' ? made : { ...made, issues: made.issues.map((i) => ({ ...i, message: i.message.replace(/^up /, 'seam ') })) });
  return {
    bare: 0, root: isList(f.radius) ? f.radius[0][1] : f.radius,
    made: own(makeTube({
      part: name, ...route, ...(wander ? { wander: { by: f.wander.by, ...(f.wander.spacing === undefined ? {} : { spacing: f.wander.spacing }), seed } } : {}),
      facing: front, up: given(f.seam) ? way(f.seam) : front, radius: level(f.radius), oval: level(f.oval), twist: level(f.turn), effects: by.effects(effectsOf(f.effects)), section: f.section,
      // Left at what they are by default, these ask for nothing, so they are in nobody's way on an oval.
      ...(rounded || f.roundness !== 1 ? { roundness: level(f.roundness) } : {}), ...(bulge ? { bulge: Object.fromEntries(Object.entries(bulge).map(([k, v]) => [k, level(v as Profile)])) } : {}), ...(f.keep === 'none' ? {} : { keep: f.keep }),
    })),
  };
}

export function sheet(p: Filled, frame: Frame): Filling {
  const { name, f } = p, { position, direction, facing, under } = setting(p, frame), length = f.length + under, by = shown(f.length, under);
  const both = (w: any): SheetSpec['width'] => (isList(w) ? by.rows(w) : { left: by.rows(w.left), right: by.rows(w.right) }), width = both(f.width), even = isList(width);
  const first = (rows: readonly (readonly [number, number])[], full: number): number => rows[0][1] / full / Math.sqrt(4 * rows[0][0] * (1 - rows[0][0]));
  /** Radius of the outline at an end that names none: as round as the nearest width gives. */
  const round = (rows: (w: Stations) => Stations): number => (2 * (even ? first(rows(width), 2) : Math.min(first(rows(width.left), 1), first(rows(width.right), 1))) ** 2) / length;
  const natural = [round((w) => w), round((w) => w.slice(-1))], known = even && !f.slant;
  const baseRadius = f.baseRadius || (known ? natural[0] : undefined), tipRadius = f.tipRadius || (known ? natural[1] : undefined);
  const wrong = fadeIssues(name, effectsOf(f.effects));
  if (wrong.length) return { bare: 0, root: 0, made: refused(wrong) };
  return {
    bare: f.bare && (under + f.bare * f.length) / length, root: ((f.baseRadius || natural[0]) * 2) / 3,
    made: makeSheet({
      part: name, length, width, thickness: f.thickness, ...(f.slant ? { slant: both(f.slant) } : {}), ...(baseRadius ? { baseRadius } : {}), ...(tipRadius ? { tipRadius } : {}),
      base: { position, direction, facing }, bend: by.turn(f.bend), sway: by.turn(f.sway), twist: by.turn(f.twist), cup: by.level(f.cup), effects: by.effects(effectsOf(f.effects)),
    }),
  };
}
