// Tube: a closed section carried along a route.
//
// The route goes through points, or straight on for a length, or from one fixed end to another. It may wander, and effects turn it
// further on its way without changing its length. The route carries the tube's body. Each end is closed by a rounded cap that reaches past the
// route's end point: part of a sphere (stretched to the oval) that meets the taper without a crease.
import { compiledTube } from '../compiled/index.ts';
import type { Vec3 } from '../contract/types.ts';
import { fade } from '../fields/index.ts';
import { Route } from '../math/curve.ts';
import { between, monotone, type Fn, type Jet } from '../math/interpolate.ts';
import { held, wandering, type Path } from '../math/path.ts';
import { ArcTable } from '../math/quadrature.ts';
import { DEG, combine, dist, dot, mad, reject, sub, unit } from '../math/vec.ts';
import { readEffects, type Effect } from './effects.ts';
import { Reader, type Hold, type Made, type Profile } from './input.ts';
import { MISS, OUTLINE_POINTS, POINTS, controlsOf, controlsThrough, crossesItself, crowding, curveAt, sectionsAlong, sized, type Controls, type Keep } from './section.ts';
import { SweepCarrier, type FreeSection, type Outline, type Section } from './sweep.ts';
import { LINE_WAYS, stretch, turnedBy } from './turned.ts';

/** An end whose place and direction are fixed. */
export interface End {
  position: Vec3;
  /** Which way the middle line runs there. */
  direction: Vec3;
  /** How far it follows that direction, as a share of the straight way between both ends. Default 0.35. */
  follow?: number;
}
export type Sides = Partial<Record<'front' | 'left' | 'back' | 'right', Profile>>;

export interface TubeSpec {
  part: string;
  /** Centreline through these points, mm. */
  points?: readonly Vec3[];
  /** The line through the points runs on from the last into the first: a ring without ends. */
  closed?: boolean;
  /** Instead: from one fixed end to another. With `length` it is exactly that long. */
  ends?: { from: End; to: End; length?: number };
  /** Instead: straight on for a length, for effects to turn. */
  line?: { position: Vec3; direction: Vec3; length: number };
  /** Irregularity of the route: about how far it strays, mm, and from one bend to the next, mm (default a third of its length). A line keeps its length. */
  wander?: { by: number; spacing?: number; seed: number; name?: string };
  /** What the front faces at the start: the way a bend above 0 goes. A sway above 0 goes to the left, which is tangent x front. Default: `up`. */
  facing?: Vec3;
  effects?: readonly Effect[];
  /** Radius in mm, across the frame's side direction. */
  radius: Profile;
  /** Radius along the frame's other direction, as a multiple of `radius`. Default 1 (round). */
  oval?: Profile;
  /** Turn of the oval about the centreline, degrees. Default 0. */
  twist?: Profile;
  /** Direction that u = 0 faces at the start. Default: a world axis well away from the centreline. */
  up?: Vec3;
  /** Family of the section: today's oval, or a rectangle with rounded corners. Default 'oval'. */
  section?: 'oval' | 'rounded';
  /** For a rounded section: 1 gives its short sides half circles, towards 0 it is a rectangle. Default 1. */
  roundness?: Profile;
  /** For a rounded section: how far each side is pushed out, a share of the radius. Front is the side of u = 0. Default 0. */
  bulge?: Sides;
  /** For a rounded section: size it so that its outline length or its area is that of a circle of the radius. */
  keep?: Keep;
  /** A closed flat outline that the far end runs into: its section turns into it over the last `over` of the length and passes through its points. `mark`: the point that the front leads to. */
  meet?: { points: readonly Vec3[]; over: number; mark?: number; /** The section is that outline all the way. */ whole?: boolean };
  /** A closed outline that the section starts with: it keeps that shape for the first `hold` of the length, and turns into its own over the next `over`, or never. Its points are seen along the way the line sets off. */
  from?: { points: readonly Vec3[]; hold: number; over?: number };
  /** Ends that stop square at the end of the route instead of closing in a cap. The surface is then open there, for a wall to be made of it. */
  open?: { start?: boolean; end?: boolean };
  /** The start closes flat and square to the route instead of in a cap: with this radius between floor and side, where the section is narrowest, mm. As wide as that, the end is round. The deepest place then lies this far before the start of the route. */
  floor?: number;
  /** Without `floor`: the stretch of the line at the start, mm, that closes what this shape takes away, such as a cone. */
  tip?: number;
  /** Radii at both ends that the line is laid out for, when it has to be the line of another tube. Default: its own. */
  lead?: readonly [number, number];
  /** How far the section lies beside the line, mm along the length: towards its front, and to its left. */
  shift?: { front: Profile; left: Profile };
  /** What stays put at the start. Default: 2% of the length, fading over the next 10%. */
  hold?: Hold;
}

/** A turn of more than this between neighbouring stations is a mistake, not a twist. */
const TWIST_LIMIT = 3600;
const SIDES = ['front', 'left', 'back', 'right'] as const;
/** Share of the way between fixed ends over which the line follows an end that says nothing else. */
export const FOLLOW = 0.35;
/** An oval as a free section. */
const ovalControls = (k: number): Float64Array => controlsThrough(Array.from({ length: 48 }, (_, i) => { const e = (i * Math.PI) / 24; return [Math.cos(e), k * Math.sin(e)] as const; }), 0).controls;
const hold0 = (j: Jet): Jet => [j[0], 0, 0];

/** The middle line before effects turn it, or undefined with the refusal among the issues. */
function routeOf(read: Reader, spec: TubeSpec, lead: readonly [number, number], up: Vec3 | undefined): Path | undefined {
  const { points, closed, ends, line, wander } = spec, cusp = (route: Route): Route | undefined => {
    if (route.slowest > 0.02) return route;
    read.refuse('centreline-cusp', `The centreline of '${read.part}' almost stops and turns back on itself, so it has no usable direction there.`,
      { observed: route.slowest, limit: 0.02, unit: 'ratio', hint: ends ? 'Turn an end direction, lower its follow, or move the ends apart.' : 'Space the points more evenly, or move the one that doubles back.' });
    return undefined;
  };
  const stray = (path: Route): Route => (wander?.by ? wandering(path, { by: wander.by, spacing: wander.spacing ?? path.length / 3, seed: wander.seed, name: wander.name ?? read.part }, lead, up) : path);
  if (points) return cusp(closed ? new Route(points, up, undefined, true) : stray(new Route(points, up)));
  if (line) {
    const way = unit(line.direction), straight = (length: number): Route => new Route([line.position, mad(line.position, way, length)], up);
    if (!wander?.by) return straight(line.length);
    // Drawn, then resized as a whole about its start, so that its length is the one asked for.
    const drawn = stray(straight(line.length)), k = line.length / drawn.length;
    return cusp(drawn.resized(k, up));
  }
  const [from, to] = [ends!.from, ends!.to].map((e) => ({ ...e, follow: e.follow ?? FOLLOW })), got = held(from, to, lead, up, ends!.length, stray);
  if (got.route) return cusp(got.route);
  read.refuse('too-short', `'${read.part}' cannot get from one end to the other in ${ends!.length} mm: ${got.least.toFixed(3)} mm is the shortest it can be while it follows these directions for ${from.follow} and ${to.follow} of the straight way between them.`,
    { observed: ends!.length, limit: got.least, unit: 'mm', hint: `Give it more length, or let its ends follow their directions for less.${wander?.by ? ' Its wander takes length too: lower wander.by or widen wander.spacing.' : ''}` });
  return undefined;
}

/** The controls, in mm, of the outline that the far end has to meet, or undefined with the refusal among the issues. */
function meeting(read: Reader, { points, mark }: { points: readonly Vec3[]; mark?: number }, route: Path, roll: number, start = false): Float64Array | undefined {
  const end = route.at(start ? 0 : route.length), c = Math.cos(roll), n = Math.sin(roll), front = combine(c, end.side, n, end.other, 0, end.tangent), left = combine(-n, end.side, c, end.other, 0, end.tangent);
  const flat = points.map((p) => sub(p, end.point)), off = flat.reduce((m, p) => (Math.abs(dot(p, end.tangent)) > Math.abs(m) ? dot(p, end.tangent) : m), 0);
  if (!start && Math.abs(off) > MISS) {
    read.refuse('outline-off-plane', `The outline that '${read.part}' has to meet is not flat across its end: a point of it lies ${Math.abs(off).toFixed(3)} mm ${off > 0 ? 'beyond' : 'short of'} the end.`, { at: end.point, observed: Math.abs(off), limit: MISS, unit: 'mm', hint: 'Its points have to lie in one plane, square to the direction of the end.' });
    return undefined;
  }
  const own = flat.map((p): [number, number] => [dot(p, front), dot(p, left)]), area = own.reduce((s, p, i) => { const q = own[(i + 1) % own.length]; return s + p[0] * q[1] - p[1] * q[0]; }, 0), back = area < 0;
  const { controls, miss } = controlsThrough(back ? own.toReversed() : own, mark === undefined ? undefined : back ? own.length - 1 - mark : mark);
  if (miss <= MISS && !crossesItself(controls)) return controls;
  if (start) read.refuse('loop-not-followed', miss <= MISS ? `Seen along the way '${read.part}' sets off, the loop it grows out of crosses itself.` : `No smooth section follows the loop that '${read.part}' grows out of.`, { at: end.point, hint: 'Turn it with on.angle, or round the corners of the loop.' });
  else read.refuse('outline-not-met', miss <= MISS ? `The outline that '${read.part}' has to meet crosses itself.` : `No smooth section passes through all points of the outline that '${read.part}' has to meet.`, { at: end.point, hint: 'List the points in order around it, spaced more evenly, and round its corners.' });
  return undefined;
}

export function makeTube(spec: TubeSpec): Made {
  const read = new Reader(spec?.part);
  if (!read.fields(spec, ['part', 'points', 'closed', 'ends', 'line', 'wander', 'facing', 'effects', 'radius', 'oval', 'twist', 'up', 'section', 'roundness', 'bulge', 'keep', 'meet', 'from', 'open', 'floor', 'tip', 'lead', 'shift', 'hold'])) return read.failed();
  const ways = [spec.points, spec.ends, spec.line].filter((x) => x !== undefined).length;
  if (ways > 1) read.refuse('two-routes', `'${read.part}' takes one of points, ends and line, and got ${ways}.`);
  let first: Vec3 | undefined;
  if (spec.ends !== undefined) {
    for (const [name, e] of [['from', spec.ends.from], ['to', spec.ends.to]] as const) {
      if (!read.fields(e, ['position', 'direction', 'follow'], `ends.${name}`)) continue;
      read.vector(`ends.${name}.position`, e.position);
      read.direction(`ends.${name}.direction`, e.direction);
      if (e.follow !== undefined) read.number(`ends.${name}.follow`, e.follow, { min: 0.01, max: 3, unit: 'ratio' });
    }
    if (spec.ends.length !== undefined) read.number('ends.length', spec.ends.length, { above: 0, unit: 'mm' });
    if (!read.issues.length && !(dist(spec.ends.from.position, spec.ends.to.position) > 1e-6)) read.refuse('same-place', `Both ends of '${read.part}' are at the same place.`);
    first = spec.ends.from?.direction;
  } else if (spec.line !== undefined) {
    if (read.fields(spec.line, ['position', 'direction', 'length'], 'line')) {
      read.vector('line.position', spec.line.position);
      first = read.direction('line.direction', spec.line.direction);
      read.number('line.length', spec.line.length, { above: 0, unit: 'mm' });
    }
  } else read.points('points', spec.points);
  if (spec.wander !== undefined && read.fields(spec.wander, ['by', 'spacing', 'seed', 'name'], 'wander')) {
    read.number('wander.by', spec.wander.by, { min: 0, unit: 'mm' });
    read.number('wander.seed', spec.wander.seed);
    if (spec.wander.spacing !== undefined) read.number('wander.spacing', spec.wander.spacing, { above: 0, unit: 'mm' });
  }
  const radius = read.profile('radius', spec.radius, { above: 0, unit: 'mm' });
  const oval = read.profile('oval', spec.oval ?? 1, { min: 0.1, max: 10, unit: 'ratio' });
  const twist = read.profile('twist', spec.twist ?? 0, { min: -TWIST_LIMIT, max: TWIST_LIMIT, unit: 'deg' });
  const effects = readEffects(read, spec.effects, LINE_WAYS, {}).filter((e) => e.amount !== 0);
  const rounded = spec.section === 'rounded', free = rounded || !!spec.meet || !!spec.from || !!spec.shift;
  if (spec.section !== undefined && !rounded && spec.section !== 'oval') read.refuse('unknown-section', `section must be oval or rounded, got ${JSON.stringify(spec.section)}.`);
  const roundness = read.profile('roundness', spec.roundness ?? 1, { min: 0.05, max: 1, unit: 'ratio' });
  if (spec.bulge !== undefined) read.fields(spec.bulge, SIDES, 'bulge');
  const bulge = SIDES.map((side) => read.profile(`bulge.${side}`, spec.bulge?.[side] ?? 0, { min: -0.9, max: 3, unit: 'ratio' }));
  const aside = (['front', 'left'] as const).map((side) => read.profile(`shift.${side}`, spec.shift?.[side] ?? 0, { unit: 'mm' }));
  if (spec.keep !== undefined && spec.keep !== 'outline' && spec.keep !== 'area') read.refuse('unknown-choice', `keep must be outline or area, got ${JSON.stringify(spec.keep)}.`);
  if (!rounded) for (const name of ['roundness', 'bulge', 'keep'] as const) if (spec[name] !== undefined) read.refuse('wrong-section', `${name} is for a rounded section, and that of '${read.part}' is an oval.`, { hint: "Set section to 'rounded'." });
  if (spec.meet && spec.keep) read.refuse('two-sizes', `keep would resize the outline that '${read.part}' has to meet at its end.`, { hint: 'Leave out one of the two.' });
  if (spec.from && spec.keep) read.refuse('two-sizes', `keep would resize the loop that '${read.part}' grows out of.`, { hint: 'Leave out keep.' });
  if (spec.from && spec.meet && spec.meet.over + (spec.from.over === undefined ? 1 : spec.from.hold + spec.from.over) > 1) read.refuse('no-room-between', `The section of '${read.part}' cannot follow the loop at its start and turn into the outline at its end on the same stretch.`, { hint: 'Give on.over and to.outline.over that leave room for both.' });
  if (spec.closed) {
    const many = Array.isArray(spec.points) ? spec.points.length : 0, first = spec.points?.[0], last = spec.points?.[many - 1];
    if (many < 3) read.refuse('ring-too-short', `The ring '${read.part}' goes through ${many} points and needs three or more.`, { observed: many, limit: 3, unit: 'count', hint: 'About seven evenly placed points make a good circle.' });
    else if (!read.issues.length && !(dist(first!, last!) > 1e-6)) read.refuse('same-place', `The last of the points of the ring '${read.part}' is its first again.`, { hint: 'Leave the last one out: the line closes by itself.' });
    for (const [what, used] of [['wander', !!spec.wander?.by], ['meet', !!spec.meet], ['open', !!spec.open], ['floor', spec.floor !== undefined]] as const) if (used) read.refuse('no-ends', `'${read.part}' is a ring, and ${what} is for a tube with ends.`);
    for (const e of effects) read.refuse('no-ends', `Effect '${e.name}' would ${e.do} the ring '${read.part}', whose end would then miss its start.`, { hint: 'Move its points instead. `turn` twists its section, by a multiple of 360 degrees over the whole length.' });
    const rows: [string, { y: readonly number[] }][] = [['radius', radius], ['oval', oval], ['roundness', roundness], ...bulge.map((b, i): [string, { y: readonly number[] }] => [`bulge.${SIDES[i]}`, b])];
    for (const [what, { y }] of rows) if (y[0] !== y[y.length - 1]) read.refuse('ring-does-not-close', `${what} of the ring '${read.part}' is ${y[0]} at its start and ${y[y.length - 1]} at its end, which are one place.`, { observed: y[y.length - 1], limit: y[0], hint: 'End with the value it starts with.' });
    const total = twist.y[twist.y.length - 1] - twist.y[0];
    if (Math.abs(total / 360 - Math.round(total / 360)) > 1e-9) read.refuse('ring-does-not-close', `The section of the ring '${read.part}' is turned by ${+total.toFixed(3)} degrees from its start to its end, which are one place.`, { observed: total, unit: 'deg', hint: 'Let `turn` end a multiple of 360 degrees from where it starts.' });
  }
  if (spec.ends) for (const e of effects) if (e.do !== 'twist') read.refuse('fixed-ends', `Effect '${e.name}' would ${e.do} '${read.part}', but both its ends are fixed.`, { hint: "Take the effect away, or leave out the far end. The ends' directions and follow shape the way between them." });
  if (spec.meet !== undefined && read.fields(spec.meet, ['points', 'over', 'mark', 'whole'], 'meet')) {
    const [least, most] = OUTLINE_POINTS, { points: around, mark } = spec.meet, many = Array.isArray(around) ? around.length : 0;
    if (many < least || many > most) read.refuse('outline-points', `An outline to meet takes ${least} to ${most} points, got ${many}.`, { observed: many, limit: many < least ? least : most, unit: 'count' });
    else around.forEach((p, i) => { read.vector(`meet.points[${i}]`, p); });
    if (!read.issues.length) around.forEach((p, i) => { if (!(dist(p, around[(i + 1) % many]) > 1e-6)) read.refuse('same-place', `Points ${i} and ${(i + 1) % many} of the outline that '${read.part}' has to meet are at the same place.`); });
    read.number('meet.over', spec.meet.over, { min: 0.02, max: 1, unit: 'ratio' });
    if (mark !== undefined && !(Number.isInteger(mark) && mark >= 0 && mark < many)) read.refuse('no-such-point', `mark must be the number of one of the ${many} points, counted from 0, got ${mark}.`);
  }
  const up = spec.up === undefined ? undefined : read.direction('up', spec.up), facing = spec.facing === undefined ? undefined : read.direction('facing', spec.facing);
  const givenHold = spec.hold === undefined ? undefined : read.hold(spec.hold, { length: 0, fade: 1 });
  if (read.issues.length) return read.failed();
  first ??= new Route(spec.points!, undefined, undefined, spec.closed).at(0).tangent;
  if (facing) read.notParallel('the start of the centreline', first, 'facing', facing);
  if (up && !read.issues.length) read.notParallel('the start of the centreline', first, 'up', up);
  if (read.issues.length) return read.failed();

  const lead = spec.lead ?? [radius.y[0], radius.y[radius.y.length - 1]] as const, base = routeOf(read, spec, lead, up ?? facing);
  if (!base) return read.failed('infeasible');
  const L = base.length, bent = turnedBy(read, base, effects, lead, () => { const { side, tangent } = base.at(0); return unit(reject(facing ?? up ?? side, tangent)); });
  if (!bent) return read.failed();
  const { route, spin: added, shares } = bent;

  // Oval and twist are level at both ends, so the caps can continue them without a crease.
  const r = stretch(monotone(radius.x, radius.y, spec.closed ? 'zero' : 'free'), L);
  const o = stretch(monotone(oval.x, oval.y, 'zero'), L);
  const turned = stretch(monotone(twist.x, twist.y, 'zero'), L, DEG);
  // The frame of a ring comes back turned. The section is turned back by that much, evenly over the whole length.
  const back = spec.closed ? -(base as Route).turned / L : 0;
  const roll: Fn = back ? (s) => { const a = turned(s); return [a[0] + back * s, a[1] + back, a[2]]; } : added ? (s) => { const a = turned(s), b = added(s); return [a[0] + b[0], a[1] + b[1], a[2] + b[2]]; } : turned;

  // A free section is known at every place where one of its settings has a station.
  const after = spec.from ? (spec.from.over === undefined ? 1 : spec.from.hold + spec.from.over) : 0;
  const before = spec.meet ? 1 - spec.meet.over : 1, places = [...new Set([...[oval, roundness, ...bulge].flatMap((p) => p.x).filter((t) => (t < before || !spec.meet) && (t > after || !spec.from)), ...(spec.meet ? [spec.from ? after : 0, before] : []), ...(spec.from ? [after] : [])])].sort((a, b) => a - b), at = places.length === 1 && !spec.from ? [0] : places;
  const settings = free ? [oval, roundness, ...bulge].map((p) => monotone(p.x, p.y, 'zero')) : [];
  const keys = free ? at.map((t) => { const [k, q, ...b] = settings.map((f) => f(t)[0]); return rounded ? controlsOf({ oval: k, roundness: q, bulge: b as [number, number, number, number] }) : ovalControls(k); }) : [];
  if (spec.meet) {
    const met = meeting(read, spec.meet, route, roll(L)[0]);
    if (!met) return read.failed('infeasible');
    if (spec.meet.whole) { at.length = keys.length = 0; at.push(0); } else at.push(1);
    keys.push(met.map((x) => x / r(L)[0]));
  }
  if (spec.from) {
    const met = meeting(read, spec.from, route, roll(0)[0], true);
    if (!met) return read.failed('infeasible');
    const own = met.map((x) => x / r(0)[0]);
    if (spec.from.over === undefined) { at.length = keys.length = 0; at.push(0); keys.push(own); } else { at.unshift(0, spec.from.hold); keys.unshift(own, own); }
  }
  const sections = free ? sectionsAlong(at, keys, spec.keep) : undefined, mm = sections && sized(sections, r, L), off = aside.map((p) => stretch(monotone(p.x, p.y, 'zero'), L));
  const free0 = mm && (spec.shift ? (s: number): Controls => { const c = mm(s), [x, y] = off.map((f) => f(s)); return c.map((q, d) => q.map((k, j) => k + (j % 2 ? y[d] : x[d]))) as unknown as Controls; } : mm);
  if (sections) for (const t of between([0, ...at, 1], 4)) if (crossesItself(sections(t)[0])) {
    read.refuse('section-folds', `The section of '${read.part}' runs through itself at ${t.toFixed(2)} of its length.`, { at: base.at(t * L).point, hint: 'Push its sides in or out by less there.' });
    return read.failed('infeasible');
  }
  const capped0 = new Map<number, Controls>();
  const section = (s: number, capped: boolean): Section | FreeSection => {
    const inside = Math.min(Math.max(s, 0), L), t = roll(inside);
    if (free0) {
      if (!capped) return { controls: free0(inside), roll: t };
      let c = capped0.get(inside);
      if (!c) capped0.set(inside, (c = [free0(inside)[0], new Float64Array(2 * POINTS), new Float64Array(2 * POINTS)]));
      return { controls: c, roll: hold0(t) };
    }
    const a = r(inside), k = o(inside);
    // At s = 0 and s = L themselves the body still tapers; only a cap holds the end's section.
    if (capped) return { a: hold0(a), b: [a[0] * k[0], 0, 0], roll: hold0(t) };
    return { a, b: [a[0] * k[0], a[1] * k[0] + a[0] * k[1], a[2] * k[0] + 2 * a[1] * k[1] + a[0] * k[2]], roll: t };
  };

  // The body is measured along its flank, not its axis, so v runs at one speed across the caps too.
  const stops = new Set<number>([0, 1]);
  for (const t of radius.x) stops.add(t);
  for (let i = 1; i < 64; i++) stops.add(i / 64);
  const flank = new ArcTable([...stops].sort((p, q) => p - q).map((t) => t * L), (s) => Math.hypot(1, r(s)[1]));

  const cap = (s: number, slopeOut: number) => {
    const ring = r(s)[0], sphere = ring * Math.hypot(1, slopeOut);
    return { ring, sphere, reach: Math.atan2(1, -slopeOut) * sphere, shift: ring * slopeOut };
  };
  // slopeOut: how fast the radius grows towards the outside of that end.
  // A flat floor shrinks the section to a point in its plane, and the rounding beside it is a quarter of a circle where the section is narrowest.
  const corner = spec.floor, first0 = section(0, true), narrow = corner === undefined ? 0 : 'a' in first0 ? Math.min(first0.a[0], first0.b[0]) : Math.min(...Array.from({ length: 4 * POINTS }, (_, i) => Math.hypot(...curveAt(first0.controls[0], i / (4 * POINTS))[0])));
  if (corner !== undefined && !(corner > 0 && corner <= narrow * (1 + 1e-9))) {
    read.refuse('floor-too-round', `The rounding of the floor of '${read.part}' has to be above 0 and at most as wide as the least half width, ${narrow.toFixed(3)} mm, got ${corner}.`, { observed: corner, limit: narrow, unit: 'mm', hint: 'At that radius the end is round. Ask for less, or make the section wider.' });
    return read.failed('infeasible');
  }
  const uncapped = { ring: 1, sphere: 1, reach: 0, shift: 0 }, level = corner === undefined ? 0 : Math.max(0, narrow - corner), start = spec.open?.start || spec.closed ? uncapped : corner === undefined ? cap(0, -r(0)[1]) : { ...uncapped, reach: level + (Math.PI / 2) * corner }, end = spec.open?.end || spec.closed ? uncapped : cap(L, r(L)[1]);
  const total = start.reach + flank.total + end.reach;

  /** How much of a free section is left on a cap, by v. */
  const portion = (t: number, k: number): Jet => { const [y, y1, y2] = fade(t); return [y, y1 * k, y2 * k * k]; };
  const outline = (v: number): Outline => {
    const d = v * total;
    if (corner !== undefined && d < start.reach) {
      const round = !level, share = free && round ? { share: portion(d / start.reach, total / start.reach) } : {};
      if (d < level) return { s: [-corner, 0, 0], f: [d / narrow, total / narrow, 0], ratio: 0, capped: true };
      const g = (d - level) / corner, c = Math.cos(g), n = Math.sin(g), f = (level + corner * n) / narrow;
      return { s: [-corner * c, n * total, (c / corner) * total * total], f: [f, (c / narrow) * total, (-n / (corner * narrow)) * total * total], ratio: round ? (narrow / corner) * total : (n * total) / f, capped: true, ...share };
    }
    if (d < start.reach) {
      const g = d / start.sphere, c = Math.cos(g), n = Math.sin(g), R = start.sphere;
      return {
        s: [-start.shift - R * c, n * total, (c / R) * total * total],
        f: [(R * n) / start.ring, (c / start.ring) * total, (-n / (R * start.ring)) * total * total],
        ratio: (start.ring / R) * total, capped: true, ...(free ? { share: portion(d / start.reach, total / start.reach) } : {}),
      };
    }
    const left = total - d;
    if (left < end.reach) {
      const g = left / end.sphere, c = Math.cos(g), n = Math.sin(g), R = end.sphere;
      return {
        s: [L + end.shift + R * c, n * total, (-c / R) * total * total],
        f: [(R * n) / end.ring, (-c / end.ring) * total, (-n / (R * end.ring)) * total * total],
        ratio: (end.ring / R) * total, capped: true, ...(free ? { share: portion(left / end.reach, -total / end.reach) } : {}),
      };
    }
    const s = flank.invert(Math.min(d - start.reach, flank.total)), [, r1, r2] = r(s), e = 1 / Math.hypot(1, r1);
    return { s: [s, e * total, -r1 * r2 * e ** 4 * total * total], f: [1, 0, 0], ratio: e * total };
  };

  const newer = !spec.points || !!spec.closed || !!spec.wander?.by || effects.length > 0 || free || !!spec.open?.start || !!spec.open?.end || corner !== undefined;
  const round = !newer && oval.y.every((k) => k === 1) && twist.y.every((t) => t === 0);
  const carrier = new SweepCarrier({
    part: read.part, kind: 'tube', route, section, roll: (s) => roll(Math.min(Math.max(s, 0), L)), outline, compiled: round ? compiledTube({ points: spec.points!, up: up ?? route.at(0).side, radius }) : undefined, tables: newer,
    places: [...radius.x, ...oval.x, ...twist.x, ...(spec.shift ? aside.flatMap((p) => p.x) : []), ...at, ...(added ? bent.stations : [])].map((t) => t * L),
    ...(corner === undefined ? spec.tip === undefined ? {} : { floor: (start.reach + flank.upTo(Math.min(spec.tip, L))) / total } : { floor: start.reach / total }),
    breaks: [...new Set([0, ...(level ? [level / total] : []), start.reach / total, 1 - end.reach / total, 1])],
    stations: [...route.stations, ...[radius, oval, twist, ...(free ? [roundness, ...bulge] : []), ...(spec.meet ? [{ x: [0, before, 1] }] : []), ...(spec.shift ? aside : []), ...(added ? [{ x: bent.stations }] : [])].flatMap((p) => between(p.x, 16).map((t) => t * L))]
      .map((s) => Math.min(1, (start.reach + flank.upTo(Math.min(s, L))) / total)).concat(corner === undefined ? [] : between([level, start.reach], 16).map((d) => d / total)),
    ...(shares ? { shares } : {}), ...(free ? { crowding: Math.max(...keys.map(crowding)) } : {}),
    ...(spec.closed ? { round: true } : { hold: givenHold ?? { length: 0.02 * L, fade: 0.1 * L } }),
  });
  const faults = carrier.faults().map((i) => (i.hint?.startsWith('Lower the amount') || !(spec.wander?.by || spec.ends) ? i : { ...i, hint: `${i.hint} ${spec.wander?.by ? 'Lower wander.by or widen wander.spacing.' : 'Or let an end follow its direction for more or less.'}` }));
  return faults.length ? { status: 'infeasible', issues: faults } : { status: 'ok', carrier, issues: [] };
}
