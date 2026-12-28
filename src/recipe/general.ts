// The general parts of a recipe. The named kinds of part are settings that fill these in.
import type { Issue, RestShape, Vec3 } from '../contract/types.ts';
import { IssueError, SOFT, makeBulk, makeHollow, makeSheet, makeTube, SweepCarrier, type BulkSpec, type Effect, type EndKind, type Made, type Profile, type SheetSpec, type TubeSpec } from '../carriers/index.ts';
import { Route } from '../math/curve.ts';
import { monotone, steady } from '../math/interpolate.ts';
import { DEG, add, combine, cross, dist, dot, leastAligned, mad, mul, reject, sub, unit } from '../math/vec.ts';
import { displacesOf, effectsOf, foldsOf, movesOf, reliefsOf, writtenChanges, writtenEffects, writtenReliefs } from './effects.ts';
import { heading, meanRadius, sagOf, type Frame } from './place.ts';
import { wholeNetworks, writtenNetworks } from '../networks/spec.ts';
import { changesInWhole, inWhole, type Kept } from './surface.ts';
import { LENGTH, type Filled, type PartSpec } from './types.ts';

/** A general shape with all its numbers, places in the axes of the world. */
export type General = { type: 'sheet'; spec: SheetSpec } | { type: 'tube'; spec: TubeSpec } | { type: 'solid'; spec: BulkSpec };
/** The shape that fills in a part, with what its joint needs to know. */
export interface Filling { shape: General; /** What is wrong with the part before its shape is tried. */ wrong: Issue[]; /** Rough radius where it leaves its parent, mm. */ root: number; /** Share of its length at the start that old relief leaves bare. */ bare: number; /** Share of its length that its parent hides. */ hidden: number; /** The wall it is made of, when it is hollow. */ hollow?: Walled }
/** Thickness over the whole length, and what each end is like. `cut`: share of a solid's line that is cut away at an open end. */
export interface Walled { /** Left out with an inside of its own. */ wall?: Profile; /** The inside as a tube on the same line, before anything is done to it. */ inside?: TubeSpec; least?: number; start: EndKind; end: EndKind; cut?: number }

/** How far a part on a thin sheet starts behind the surface beyond what its slant takes, as a share of its rough radius: a tube has to be past its round end, and a sheet past its round base. */
export const SUNK = { tube: 0.25, sheet: 1 };
/** How far a part that leads through a wall starts behind it, as a share of its rough radius. */
const PAST = 0.6;
/** Share of a solid's length that lies inside a sheet it stands on, so that it does not touch at one point only. */
const SUNK_SOLID = 0.3;

/**
 * Where a part really starts, inside its parent, and how much of it that hides. Angle and length count from the surface. A sheet is
 * too thin to hide the round start of a part, so there it starts further back by `root` and `sunk`, and what comes out behind is cut away.
 */
export function rootOf(f: Frame, angle: number, root = 0, sunk = 0): { start: Vec3; under: number } {
  if (f.from) {
    const tilt = angle * DEG, under = ((f.through ? 3 : 1) * f.depth + root * Math.abs(Math.cos(tilt)) + sagOf(f, root)) / Math.max(0.35, Math.sin(tilt)) + (f.through ? PAST : sunk) * root;
    // The way out crosses the surface at the place asked for, whatever its slant.
    const top = mad(f.origin, f.out, f.depth);
    return { start: mad(top, heading(f, angle).ahead, -under), under };
  }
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
function setting({ on, base, f }: Filled, frame: Frame, root = 0, sunk = 0): { position: Vec3; direction: Vec3; facing: Vec3; under: number } {
  const free = on && base, angle = on ? f.angle : 0, { start, under } = free || !on ? { start: frame.origin, under: 0 } : rootOf(frame, angle, root, sunk);
  const position = free ? mad(frame.origin, inFrame(frame, base.position), 1) : start;
  const { ahead, above: uphill } = heading(frame, angle), above = frame.front ?? uphill, direction = free ? inFrame(frame, base.direction) : on || !base ? ahead : base.direction;
  const facing = (base as { facing?: Vec3 } | undefined)?.facing, r = (f.roll ?? 0) * DEG;
  // Without a parent the frame is made from `direction`, but a facing is written in the axes of the world.
  if (given(facing)) return { position, direction, facing: on ? inFrame(frame, facing) : facing, under };
  return { position, direction, facing: combine(Math.cos(r), above, Math.sin(r), cross(ahead, above), 0, ahead), under };
}

/** The wall a part asks for, its stations in shares of the whole length. */
export function walled({ f }: Filled, level: (x: Profile) => Profile = (x) => x, /** Its start leads through the wall it grows on. */ through = false): Walled | undefined {
  if (!f.hollow) return undefined;
  const { wall, open, cut, least } = f.hollow, kind = (end: 'start' | 'end'): EndKind => (open === 'both' || open === end ? 'open' : 'closed');
  return { ...(wall === undefined ? {} : { wall: level(wall) }), ...(least === undefined ? {} : { least }), start: through ? 'joined' : kind('start'), end: kind('end'), ...(cut === undefined ? {} : { cut }) };
}
/** Where a hollow shape stops without a cap, as its spec says it. */
const openings = (type: General['type'], { start, end, cut = 0 }: Walled): object => (type === 'solid'
  ? { open: { ...(start === 'closed' ? {} : { start: cut }), ...(end === 'closed' ? {} : { end: 1 - cut }) } } : { open: { start: start !== 'closed', end: end !== 'closed' } });
/** The finished outside with its wall. */
export function hollowed(made: Made, hollow: Walled | undefined, /** On a face it starts behind: what lies behind that has no hollow, and what comes out has a floor. */ on?: Frame, /** The finished inside, where it has a shape of its own. */ inside?: Made): Made {
  if (!hollow || made.status !== 'ok' || !(made.carrier instanceof SweepCarrier)) return made;
  if (inside && inside.status !== 'ok') return { ...inside, issues: inside.issues.map((i) => ({ ...i, message: `The inside: ${i.message}` })) };
  const { wall = 1, least, start, end } = hollow, rows = isList(wall) ? wall : [[0, wall] as const], floor = (c: SweepCarrier): number | undefined => (start === 'closed' && on?.from === 'face' ? c.clearOf(mad(on.origin, on.out, on.depth), on.out, 0) : undefined);
  const from = floor(made.carrier), own = inside?.carrier instanceof SweepCarrier ? inside.carrier : undefined, deep = own && floor(own);
  // Level at both ends, as an open one needs.
  return makeHollow(made.carrier, { wall: monotone(rows.map((r) => r[0]), rows.map((r) => r[1]), 'zero'), start, end, ...(from === undefined ? {} : { from }), ...(own ? { inside: deep === undefined ? own : own.startingAt(deep) } : {}), ...(least === undefined ? {} : { least }) });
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
      const [a, b] = e.where?.along ?? [0, 1], asked = e.where?.soft, across = e.do === 'cup' || e.do === 'curl';
      const [near, far] = Array.isArray(asked) ? asked as readonly [number, number] : [asked as number | undefined, asked as number | undefined];
      // What holds at a place holds from the start on. A turn along the length sets in where the part comes out, over a short stretch
      // of its own, so that a soft edge has the room it would have on a part that stands alone.
      const start = a > 0 || across ? undefined : Math.min(SOFT, b / 2) * share, end = far ?? Math.min(SOFT, b);
      const soft = start !== undefined ? (b < 1 ? [start, end * share] as const : start) : near === undefined ? undefined : near === far ? near * share : [near * share, far! * share] as const;
      const { soft: _, ...rest } = e.where ?? {}, where = { ...rest, along: [a === 0 && across ? 0 : at(a), at(b)], ...(soft === undefined ? {} : { soft }) };
      return { ...e, where, ...(e.profile ? { profile: [[0, e.profile[0][1]], ...rows(e.profile)] as Stations } : {}) };
    }),
  };
}

/** Refuses the fades that have no room on the part an agent wrote, in the shares it was written in. */
export function fadeIssues(name: string, effects: readonly { name: string; where?: Pick<NonNullable<Effect['where']>, 'along' | 'soft'> }[]): Issue[] {
  return effects.flatMap(({ name: effect, where }) => {
    const [a, b] = where?.along ?? [0, 1], asked = where?.soft, first = a > 0, last = b < 1;
    const [near, far] = Array.isArray(asked) ? asked as readonly [number, number] : [asked as number | undefined, asked as number | undefined];
    if (!(a < b) || near === undefined || far === undefined || !(first || last)) return [];
    const taken = (first ? near : 0) + (last ? far : 0);
    if (taken <= (b - a) * (1 + 1e-12)) return [];
    const both = first && last, limit = both && near === far ? (b - a) / 2 : b - a, observed = both && near === far ? near : taken;
    return [{ code: 'bad-region', parts: [name], observed, limit, unit: 'ratio' as const, message: `Effect '${effect}': its soft ${both && near !== far ? 'edges are' : 'edge is'} wider than its stretch has room for: ${+observed.toFixed(4)} of the length, and at most ${+limit.toFixed(4)} fits.`, hint: 'Make the soft edge narrower or the stretch longer.' }];
  });
}

export function build({ shape, wrong, hollow }: Filling): Made {
  if (wrong.length) return { status: 'invalid-input', issues: wrong };
  if (shape.type === 'sheet') return makeSheet(shape.spec);
  const open = hollow ? openings(shape.type, hollow) : {};
  return shape.type === 'tube' ? makeTube({ ...shape.spec, ...open }) : makeBulk({ ...shape.spec, ...open });
}
/** Refusals in the words of a recipe: the shapes themselves call the way place 0 faces `up`, and the line of a solid its spine. */
export const inOwnWords = (type: string, issues: readonly Issue[]): Issue[] => issues.map((i) => {
  const own = type === 'tube' || type === 'solid' ? i.message.replace(/^up /, 'seam ') : i.message;
  return { ...i, message: own.replace(/\bspine\[(\d+)\]/g, 'points[$1]') };
});

/** The way a bend above 0 goes for a line that sets off in a direction: towards the way the parent grows, or, straight on along it, away from `out`. */
export function uphill(f: Frame, ahead: Vec3): Vec3 {
  const way = reject(f.along, ahead);
  return Math.hypot(...way) > 0.2 ? unit(way) : unit(reject(combine(-1, f.out, 0, f.along, 0, f.side), ahead));
}

/** What the front of a line through points faces: what it was told to, or uphill and then rolled. */
function frontOf({ on, base, f }: Filled, frame: Frame, points: readonly Vec3[]): Vec3 {
  const facing = (base as { facing?: Vec3 } | undefined)?.facing, way = sub(points[1], points[0]);
  if (given(facing)) return on ? inFrame(frame, facing) : facing;
  if (!(Math.hypot(...way) > 0)) return frame.out;
  const ahead = unit(way), above = uphill(frame, ahead), r = (f.roll ?? 0) * DEG;
  return combine(Math.cos(r), above, Math.sin(r), cross(ahead, above), 0, ahead);
}
const both = (name: string, a: string, b: string, hint: string): Issue => ({ code: 'two-routes', parts: [name], message: `'${name}' has both ${a} and ${b}, and each says where it goes.`, hint });
const TOO_LONG = 'Leave out length: the points decide how long it gets.';

/** Points taken from a loop that a section has to follow. */
const LOOP_POINTS = 32;
/** So many points round a closed line, evenly spaced. */
function evenly(ring: readonly Vec3[], many: number): Vec3[] {
  const far = [0]; ring.forEach((p, i) => { far.push(far[i] + dist(p, ring[(i + 1) % ring.length])); });
  let i = 0;
  return Array.from({ length: many }, (_, k) => { const s = (k / many) * far.at(-1)!; while (far[i + 1] <= s) i++; return mad(ring[i], sub(ring[(i + 1) % ring.length], ring[i]), (s - far[i]) / (far[i + 1] - far[i])); });
}

/** Middle of a flat outline by its area, and the way through it, away from a place. */
function flatOf(points: readonly Vec3[], from: Vec3): { middle: Vec3; through: Vec3 } {
  const [first] = points, twice = points.map((p, i) => cross(sub(p, first), sub(points[(i + 1) % points.length], first))), whole = twice.reduce(add), size = Math.hypot(...whole);
  if (!(size > 0)) return { middle: first, through: unit(reject(leastAligned(sub(points[1], first)), sub(points[1], first))) };
  const n = mul(whole, 1 / size), middle = points.reduce<Vec3>((sum, p, i) => mad(sum, add(sub(p, first), sub(points[(i + 1) % points.length], first)), dot(twice[i], n) / (3 * size)), first);
  return { middle, through: dot(sub(middle, from), n) < 0 ? mul(n, -1) : n };
}

export function tube(p: Filled, frame: Frame, seed: number): Filling {
  const { name, on } = p, loop = frame.line?.closed ? frame.line.points : undefined, wide = loop && meanRadius(loop);
  // Out of a loop it goes with the shape of that all the way, unless it is to turn into a section of its own.
  const f = wide === undefined || on!.over !== undefined ? p.f : { ...p.f, radius: wide, oval: 1, turn: 0, section: 'oval', roundness: 1, bulge: undefined, keep: 'none' };
  const { position, direction, facing, under } = setting(p, frame, wide ?? (isList(f.radius) ? f.radius[0][1] : f.radius), SUNK.tube);
  // Places are written in the frame of the place it grows from, or without a parent in the axes of the world.
  const place = (v: Vec3): Vec3 => (on ? mad(frame.origin, inFrame(frame, v), 1) : v), way = (v: Vec3): Vec3 => (on ? inFrame(frame, v) : v);
  const round = !!f.closed;
  const points = f.points?.map(place) as Vec3[] | undefined, straight = !points && !f.to, by = shown(f.length ?? LENGTH, straight ? under : 0), level = by.level as (x: Profile) => Profile;
  const front = points ? frontOf(p, frame, points) : facing;
  const wrong = fadeIssues(name, effectsOf(f.effects)), wander = f.wander?.by > 0;
  if (points && f.to) wrong.push(both(name, 'points', 'to', 'Leave out one. The last of the points is where a tube through points ends.'));
  if (points && f.length !== undefined) wrong.push(both(name, 'points', 'length', TOO_LONG));
  const outline = f.to?.outline, around = outline?.points.map(place) as Vec3[] | undefined, end = around && flatOf(around, position);
  for (const field of ['position', 'direction'] as const) if (f.to && !outline && !f.to[field]) wrong.push({ code: 'missing', parts: [name], message: `'${name}': to.${field} is missing. Without an outline a fixed end needs both a position and a direction.` });
  if (round) {
    const no = (code: string, message: string, hint: string): void => { wrong.push({ code, parts: [name], message, hint }); };
    if (!points) no('missing', `'${name}' is closed and has no \`points\` for its line to go round through.`, 'Give at least three.');
    if (on) no('no-ends', `'${name}' is a ring and has no start to grow with.`, 'Let it stand by itself, with its points in the axes of the world, and let other parts grow on it.');
    if (f.hollow) no('no-ends', `'${name}' is a ring, and \`hollow\` needs a tube with ends.`, 'Leave out one of the two.');
    for (const e of movesOf(f.effects)) no('no-ends', `Effect '${e.name}' moves one end of a part, and '${name}' is a ring.`, 'Move its points, or push its surface with `displace`.');
  }
  const route = points ? { points, ...(round ? { closed: true } : {}) }
    : f.to ? { ends: { from: { position, direction, follow: f.follow }, to: { position: f.to.position ? place(f.to.position) : end?.middle ?? position, direction: f.to.direction ? way(f.to.direction) : end?.through ?? direction, follow: f.to.follow }, ...(f.length === undefined ? {} : { length: f.length }) } }
      : { line: { position, direction, length: (f.length ?? LENGTH) + under } };
  const spec: TubeSpec = {
    part: name, ...route, ...(wander ? { wander: { by: f.wander.by, ...(f.wander.spacing === undefined ? {} : { spacing: f.wander.spacing }), seed } } : {}),
    facing: front, up: given(f.seam) ? way(f.seam) : front, effects: by.effects(effectsOf(f.effects)), ...sectionOf(f, level),
    ...(around && !points ? { meet: { points: around, over: outline.over, ...(outline.mark === undefined ? {} : { mark: outline.mark }) } } : {}),
  };
  if (loop) {
    const no = (code: string, message: string, hint: string): void => { wrong.push({ code, parts: [name], message, hint }); };
    if (!straight || p.base) no('loop-needs-a-line', `'${name}' grows out of a loop and sets off along its own line.`, 'Leave out points, to and base, and turn it with angle and with effects.');
    if (f.hollow?.inside) no('loop-and-inside', `'${name}' grows out of a loop, and an inside with a section of its own would not follow it.`, 'Give hollow a wall instead.');
    const hold = under / ((f.length ?? LENGTH) + under), after = on!.over === 1 ? 1 : hold + (on!.over ?? 0) * (1 - hold);
    if (on!.over !== undefined) {
      const own: Stations = isList(spec.radius) ? spec.radius : [[0, spec.radius as number]], at = monotone(own.map((r) => r[0]), own.map((r) => r[1]), 'free');
      spec.radius = [[0, wide!], [hold, wide!], [after, at(after)[0]], ...(after < 1 ? [...own.filter(([t]) => t > after && t < 1), [1, at(1)[0]] as const] : [])];
    }
    Object.assign(spec, { from: { points: evenly(loop, LOOP_POINTS), hold, ...(on!.over === undefined ? {} : { over: after - hold }) } });
  }
  const hollow = walled(p, level, frame.through), { shift, ...own } = Object.fromEntries(Object.entries(f.hollow?.inside ?? {}).filter(([, v]) => v !== undefined)) as Record<string, any>, ends = (r: Profile): readonly [number, number] => (isList(r) ? [r[0][1], r.at(-1)![1]] : [r as number, r as number]);
  if (hollow && f.hollow.inside) {
    // What only a rounded section has isn't taken over by an oval one.
    const { meet: _, roundness: __, bulge: ___, keep: ____, ...line } = spec, like = own.section === 'oval' ? { ...f, roundness: 1, bulge: undefined, keep: 'none' } : f;
    hollow.inside = { ...line, ...sectionOf({ ...like, ...own }, level), lead: ends(spec.radius), ...(shift ? { shift: { front: level(shift.front), left: level(shift.left) } } : {}) };
  }
  return {
    wrong, bare: 0, hollow, hidden: straight ? under / ((f.length ?? LENGTH) + under) : 0, root: wide ?? (isList(f.radius) ? f.radius[0][1] : f.radius),
    shape: { type: 'tube', spec },
  };
}

/** The section of a tube as its fields say it. */
function sectionOf(f: Record<string, any>, level: (x: Profile) => Profile): Pick<TubeSpec, 'radius' | 'oval' | 'twist' | 'section' | 'roundness' | 'bulge' | 'keep'> {
  const rounded = f.section === 'rounded', bulge = rounded || Object.values(f.bulge ?? {}).some((b) => b !== 0) ? f.bulge : undefined;
  return {
    radius: level(f.radius), oval: level(f.oval), twist: level(f.turn), section: f.section,
    // Left at what they are by default, these ask for nothing, so they are in nobody's way on an oval.
    ...(rounded || f.roundness !== 1 ? { roundness: level(f.roundness) } : {}), ...(bulge ? { bulge: Object.fromEntries(Object.entries(bulge).map(([k, v]) => [k, level(v as Profile)])) } : {}), ...(f.keep === 'none' ? {} : { keep: f.keep }),
  };
}

/** Most that the line a sheet grows along may leave the plane of its root, as a share of its thickness there. */
const OFF_PLANE = 0.25;
/** Radius of the corners of such a root behind the surface, as a share of the thickness, and shares of the hidden stretch where it is as wide as the line already. */
const ROOT_ROUND = 3, AS_WIDE = [0.4, 0.6, 0.8];
/** The sheet with the width of the line it grows along, up to the last place where that line comes out of the surface. */
function alongLine(p: Filled, frame: Frame, wrong: Issue[]): Filled {
  const { points } = frame.line!, { name, f } = p, { ahead, above } = heading(frame, f.angle), top = mad(frame.origin, frame.out, frame.depth), at = points.map((q) => sub(q, top));
  const no = (code: string, message: string, hint: string, more: Partial<Issue> = {}): void => { wrong.push({ code, parts: [name, p.on!.part], message, hint, ...more }); };
  const thick = isList(f.thickness) ? f.thickness[0][1] : f.thickness, off = at.map((q) => Math.abs(dot(q, above))), worst = off.indexOf(Math.max(...off)), side = at.map((q) => dot(q, frame.side)), turns = side.findIndex((x, i) => i > 0 && x <= side[i - 1]);
  if (off[worst] > OFF_PLANE * thick) no('curve-off-plane', `The line it grows along runs off the plane that '${name}' sets off in by ${off[worst].toFixed(2)} mm.`, 'Turn the sheet with angle, make it thicker, or follow a line that keeps to one plane.', { at: points[worst], observed: off[worst], limit: OFF_PLANE * thick, unit: 'mm' });
  if (turns > 0) no('curve-turns-back', `Seen from the front of '${name}', the line it grows along turns back on itself.`, 'Follow a shorter piece of it, or turn the sheet with angle.', { at: points[turns] });
  if (!isList(f.width)) no('unused-field', `'${name}' grows along a line, which gives both sides their width.`, 'Give width as one list.');
  if (wrong.length || !isList(f.width)) return p;
  // Its round rim stands out by half the thickness on both sides.
  const wide = side.at(-1)! - side[0] - thick, up = Math.max(0, ...at.map((q) => dot(q, ahead))), from = up / f.length;
  if (!(wide > thick)) { no('too-narrow', `The line it grows along is ${(wide + thick).toFixed(2)} mm wide, and '${name}' is ${thick} mm thick.`, 'Make it thinner, or follow a longer line.', { observed: wide + thick, limit: 2 * thick, unit: 'mm' }); return p; }
  if (from >= 0.9) { no('too-short', `The line it grows along rises ${up.toFixed(1)} mm from its middle, and '${name}' has to be longer than that.`, 'Make it longer.', { observed: f.length, limit: up / 0.9, unit: 'mm' }); return p; }
  return { ...p, f: { ...f, width: [[0, wide], ...(from > 1e-6 ? [[from, wide]] : []), ...f.width.filter(([t]) => t > from + 1e-6)], baseRadius: f.baseRadius || Math.min(wide / 2, ROOT_ROUND * thick) } };
}

export function sheet(given: Filled, frame: Frame): Filling {
  const off: Issue[] = [], p = frame.line ? alongLine(given, frame, off) : given, { name, f } = p, half = (isList(f.width) ? f.width[0][1] : f.width.left[0][1] + f.width.right[0][1]) / 2;
  const { position, direction, facing, under } = setting(p, frame, Math.min(f.baseRadius || half, half), SUNK.sheet), length = f.length + under, by = shown(f.length, under);
  const sides = (w: any): SheetSpec['width'] => (isList(w) ? by.rows(w) : { left: by.rows(w.left), right: by.rows(w.right) }), asked = sides(f.width), width: SheetSpec['width'] = frame.line && isList(asked) ? [...AS_WIDE.map((x): [number, number] => [(x * under) / length, asked[0][1]]), ...asked] : asked, even = isList(width);
  const first = (rows: readonly (readonly [number, number])[], full: number): number => rows[0][1] / full / Math.sqrt(4 * rows[0][0] * (1 - rows[0][0]));
  /** Radius of the outline at an end that names none: as round as the nearest width gives. */
  const round = (rows: (w: Stations) => Stations): number => (2 * (even ? first(rows(width), 2) : Math.min(first(rows(width.left), 1), first(rows(width.right), 1))) ** 2) / length;
  const natural = [round((w) => w), round((w) => w.slice(-1))], known = even && !f.slant;
  // Folds are placed by the length that shows, like all effects. Where the sheet grows on something, its first stretch belongs to the join.
  const thick = isList(f.thickness) ? steady(f.thickness.map((r) => r[0]), f.thickness.map((r) => r[1])) : (): readonly number[] => [f.thickness], most = f.thicknessAcross ? Math.max(...f.thicknessAcross.map((r: readonly [number, number]) => r[1])) : 1, root = ((f.baseRadius || natural[0]) * 2) / 3;
  let folds: Effect[] = [];
  const wrong = [...off, ...fadeIssues(name, effectsOf(f.effects))];
  try { folds = foldsOf(name, f.effects, f.length, (t) => thick(t)[0] * most, p.on && p.on.join !== false ? Math.min(0.2, root / length) : 0); } catch (error) { if (!(error instanceof IssueError)) throw error; wrong.push(error.issue); }
  const baseRadius = f.baseRadius || (known ? natural[0] : undefined), tipRadius = f.tipRadius || (known ? natural[1] : undefined);
  return {
    wrong, bare: f.bare && (under + f.bare * f.length) / length, hidden: under / length, root,
    shape: { type: 'sheet', spec: {
      part: name, length, width, thickness: by.level(f.thickness), ...(f.thicknessAcross ? { thicknessAcross: f.thicknessAcross } : {}), outline: f.outline, ...(f.slant ? { slant: sides(f.slant) } : {}), ...(baseRadius ? { baseRadius } : {}), ...(tipRadius ? { tipRadius } : {}),
      base: { position, direction, facing }, bend: by.turn(f.bend), sway: by.turn(f.sway), twist: by.turn(f.twist), cup: by.level(f.cup), effects: [...by.effects(effectsOf(f.effects)), ...by.effects(folds)],
    } },
  };
}

export function solid(p: Filled, frame: Frame): Filling {
  const filling = solidOf(p, frame, given(p.f.seam) ? (p.on ? inFrame(frame, p.f.seam) : p.f.seam) : undefined);
  if (p.f.points && p.f.length !== undefined) filling.wrong.push(both(p.name, 'points', 'length', TOO_LONG));
  return filling;
}

/** `up`: the way the width of its sections runs, in the axes of the world. */
export function solidOf(p: Filled, frame: Frame, up: Vec3 | undefined): Filling {
  const { name, on, base, f } = p, length = f.length ?? LENGTH, effects = effectsOf(f.effects), { width, height, at } = f.sections[0] ?? { at: 0.5, width: 1, height: 1 };
  let spine: Vec3[], front: Vec3, hidden = 0;
  if (f.points) {
    // The points of a preset go from the place it stands at; those of a general part are in the axes of the world.
    spine = f.points.map((q: Vec3) => (on || p.type !== 'solid' ? mad(frame.origin, inFrame(frame, q), 1) : q));
    front = frontOf(p, frame, spine);
  } else {
    const { position, direction, facing } = setting(p, frame), own = base && p.type === 'solid', { ahead } = heading(frame, on ? f.angle : 0);
    front = facing;
    // Sections are placed from the start, but effects like those of any part: from where it comes out.
    if (own) { const way = unit(direction); spine = [0, 0.5, 1].map((t) => mad(position, way, t * length)); }
    else {
      const under = on && frame.depth ? rootOf(frame, f.angle).under + (frame.from ? SUNK_SOLID * length : 0) : 0;
      // On a tip it has to swallow that tip: it starts far enough back to be wider than the tip where the two cross.
      const slim = frame.girth / (Math.min(width, height) / 2), tip = on && !frame.depth && frame.girth < Infinity;
      const back = tip ? at * length * (1 - Math.sqrt(Math.max(0, 1 - Math.min(1, slim) ** 2))) + frame.girth : 0;
      // It sets off the way the parent grows and turns from there, so its rounded end sits square on the tip.
      hidden = under || back;
      const from = under && frame.from ? mad(frame.origin, ahead, frame.depth / Math.max(0.35, Math.sin(f.angle * DEG)) - under) : frame.origin, place = (d: number): Vec3 => (d < back ? mad(frame.origin, frame.along, d - back) : mad(from, ahead, d - back));
      spine = [place(0), ...(tip && back < 0.3 * length ? [place(0.5 * (length + back))] : [place((length + under) / 2)]), place(length + under)];
    }
  }
  return {
    wrong: fadeIssues(name, effects), bare: 0, hollow: walled(p), hidden: hidden / (length + (on && frame.depth ? hidden : 0)), root: Math.min(width, height) / 2,
    shape: { type: 'solid', spec: { part: name, spine, sections: f.sections, ...(effects.length ? { effects: hidden ? shown(length + (on && frame.depth ? 0 : -hidden), hidden).effects(effects) : effects, facing: front } : {}), ...(up ? { up } : {}) } },
  };
}

/**
 * A preset written as the general part it comes to: the numbers its shape gets, in the frame of the place it grows from, or in the
 * axes of the world where it stands alone. What came from the parent, `look` and the seed is worked out in it.
 */
export function written(p: Filled, frame: Frame, { shape: { type, spec }, bare, hidden, hollow }: Filling, rest: RestShape, kept: Kept): PartSpec {
  const way = (v: Vec3): Vec3 => (p.on ? fromFrame(frame, v) : v), place = (v: Vec3): Vec3 => (p.on ? fromFrame(frame, sub(v, frame.origin)) : v);
  const { displaces, moves } = changesInWhole(displacesOf(p.f.effects), movesOf(p.f.effects), rest, kept);
  const all = { ...writtenEffects(spec.effects ?? []), ...writtenReliefs(reliefsOf(p.f.effects).map((e) => inWhole(e, rest, hidden))), ...writtenChanges(displaces, moves) }, nets = writtenNetworks(wholeNetworks(p.f.networks, hidden)), effects = { ...(Object.keys(all).length ? { effects: all } : {}), ...(Object.keys(nets).length ? { networks: nets } : {}) }, line = (points: readonly Vec3[], up?: Vec3, facing?: Vec3) => ({
    points: points.map(place), seam: way(up ?? leastAligned(new Route(points).at(0).tangent)), ...(facing ? { base: { facing: way(facing) } } : {}),
  });
  const own = type === 'sheet' ? {
    base: { position: place(spec.base.position), direction: way(spec.base.direction), facing: way(spec.base.facing) }, length: spec.length, width: spec.width, ...(spec.slant ? { slant: spec.slant } : {}),
    outline: spec.outline ?? 'loose', baseRadius: spec.baseRadius ?? 0, tipRadius: spec.tipRadius ?? 0, thickness: spec.thickness, ...(spec.thicknessAcross ? { thicknessAcross: spec.thicknessAcross } : {}), bend: spec.bend ?? 0, sway: spec.sway ?? 0, twist: spec.twist ?? 0, cup: spec.cup ?? 0, bare,
  } : type === 'tube' ? { ...line(spec.points!, spec.up, spec.facing), radius: spec.radius, oval: spec.oval ?? 1 } : { ...line(spec.spine, spec.up, spec.facing), sections: spec.sections };
  return { type, ...(p.on ? { on: { ...p.on } } : {}), ...own, ...effects, ...(hollow ? { hollow: { ...p.f.hollow, wall: hollow.wall } } : {}), ...(p.relief ? { relief: p.relief } : {}), colour: p.f.colour };
}
