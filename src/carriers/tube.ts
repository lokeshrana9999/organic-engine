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
import { TurnedPath, held, wandering, type Path } from '../math/path.ts';
import { ArcTable, cellOf, gaussLegendre } from '../math/quadrature.ts';
import { DEG, combine, dist, dot, mad, reject, unit } from '../math/vec.ts';
import { attempt, readEffects, turningOf, type Effect, type Share, type Turning } from './effects.ts';
import { Reader, type Hold, type Made, type Profile } from './input.ts';
import { POINTS, controlsOf, crossesItself, crowding, sectionsAlong, sized, type Controls, type Keep } from './section.ts';
import { SweepCarrier, type FreeSection, type Outline, type Section } from './sweep.ts';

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
  /** What stays put at the start. Default: 2% of the length, fading over the next 10%. */
  hold?: Hold;
}

/** A turn of more than this between neighbouring stations is a mistake, not a twist. */
const TWIST_LIMIT = 3600;
const WAYS = ['bend', 'sway', 'twist'] as const;
const SIDES = ['front', 'left', 'back', 'right'] as const;
/** Share of the way between fixed ends over which the line follows an end that says nothing else. */
export const FOLLOW = 0.35;
/** Largest share of the route over which turning fades out at either end. */
const CALM = 0.25;
const RULE = gaussLegendre(8);

/** Rescale a profile written over 0..1 to run over 0..length. */
const stretch = (fn: Fn, length: number, k = 1): Fn => (s) => {
  const [y, y1, y2] = fn(s / length);
  return [y * k, (y1 * k) / length, (y2 * k) / (length * length)];
};
const hold0 = (j: Jet): Jet => [j[0], 0, 0];

/** The running integral of a rate over the whole length, and its two derivatives. The rate has no kinks between its stations. */
function integral(rate: Fn, stations: readonly number[]): Fn {
  const cuts = between([0, ...stations, 1], 8), sums = [0], piece = (a: number, b: number): number => RULE.x.reduce((sum, x, i) => sum + RULE.w[i] * rate(a + (b - a) * x)[0], 0) * (b - a);
  for (let i = 1; i < cuts.length; i++) sums.push(sums[i - 1] + piece(cuts[i - 1], cuts[i]));
  return (t) => { const i = cellOf(cuts, t), [y, y1] = rate(t); return [sums[i] + piece(cuts[i], t), y, y1]; };
}

/** The middle line before effects turn it, or undefined with the refusal among the issues. */
function routeOf(read: Reader, spec: TubeSpec, lead: readonly [number, number], up: Vec3 | undefined): Path | undefined {
  const { points, ends, line, wander } = spec, cusp = (route: Route): Route | undefined => {
    if (route.slowest > 0.02) return route;
    read.refuse('centreline-cusp', `The centreline of '${read.part}' almost stops and turns back on itself, so it has no usable direction there.`,
      { observed: route.slowest, limit: 0.02, unit: 'ratio', hint: ends ? 'Turn an end direction, lower its follow, or move the ends apart.' : 'Space the points more evenly, or move the one that doubles back.' });
    return undefined;
  };
  const stray = (path: Route): Route => (wander?.by ? wandering(path, { by: wander.by, spacing: wander.spacing ?? path.length / 3, seed: wander.seed, name: wander.name ?? read.part }, lead, up) : path);
  if (points) return cusp(stray(new Route(points, up)));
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

export function makeTube(spec: TubeSpec): Made {
  const read = new Reader(spec?.part);
  if (!read.fields(spec, ['part', 'points', 'ends', 'line', 'wander', 'facing', 'effects', 'radius', 'oval', 'twist', 'up', 'section', 'roundness', 'bulge', 'keep', 'hold'])) return read.failed();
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
  const effects = readEffects(read, spec.effects, WAYS, {}).filter((e) => e.amount !== 0);
  const free = spec.section === 'rounded';
  if (spec.section !== undefined && !free && spec.section !== 'oval') read.refuse('unknown-section', `section must be oval or rounded, got ${JSON.stringify(spec.section)}.`);
  const roundness = read.profile('roundness', spec.roundness ?? 1, { min: 0.05, max: 1, unit: 'ratio' });
  if (spec.bulge !== undefined) read.fields(spec.bulge, SIDES, 'bulge');
  const bulge = SIDES.map((side) => read.profile(`bulge.${side}`, spec.bulge?.[side] ?? 0, { min: -0.9, max: 3, unit: 'ratio' }));
  if (spec.keep !== undefined && spec.keep !== 'outline' && spec.keep !== 'area') read.refuse('unknown-choice', `keep must be outline or area, got ${JSON.stringify(spec.keep)}.`);
  if (!free) for (const name of ['roundness', 'bulge', 'keep'] as const) if (spec[name] !== undefined) read.refuse('wrong-section', `${name} is for a rounded section, and that of '${read.part}' is an oval.`, { hint: "Set section to 'rounded'." });
  if (spec.ends) for (const e of effects) if (e.do !== 'twist') read.refuse('fixed-ends', `Effect '${e.name}' would ${e.do} '${read.part}', but both its ends are fixed.`, { hint: "Take the effect away, or leave out the far end. The ends' directions and follow shape the way between them." });
  const up = spec.up === undefined ? undefined : read.direction('up', spec.up), facing = spec.facing === undefined ? undefined : read.direction('facing', spec.facing);
  const givenHold = spec.hold === undefined ? undefined : read.hold(spec.hold, { length: 0, fade: 1 });
  if (read.issues.length) return read.failed();
  first ??= new Route(spec.points!).at(0).tangent;
  if (facing) read.notParallel('the start of the centreline', first, 'facing', facing);
  if (up && !read.issues.length) read.notParallel('the start of the centreline', first, 'up', up);
  if (read.issues.length) return read.failed();

  const lead = [radius.y[0], radius.y[radius.y.length - 1]] as const, base = routeOf(read, spec, lead, up ?? facing);
  if (!base) return read.failed('infeasible');
  const L = base.length, calm = lead.map((r) => Math.min(r / L, CALM));
  /** Turning by effects, by place, in degrees per whole length. The caps go on straight, so it fades out over about a radius at either end. */
  const ends = { at: (t: number): Jet => { const a = fade(t / calm[0]), b = fade((1 - t) / calm[1]); return [a[0] * b[0], (a[1] * b[0]) / calm[0] - (a[0] * b[1]) / calm[1], (a[2] * b[0]) / calm[0] ** 2 - (2 * a[1] * b[1]) / (calm[0] * calm[1]) + (a[0] * b[2]) / calm[1] ** 2]; }, stations: [calm[0], 1 - calm[1]] };
  const turnings = attempt(read, () => WAYS.map((way) => turningOf(read.part, way, { x: [0], y: [0] }, effects, undefined, ends)));
  if (!turnings) return read.failed();
  const [bend, sway, spin] = turnings as Turning[], spun = spin.parts.length ? integral(spin.at, spin.stations) : undefined;

  // Oval and twist are level at both ends, so the caps can continue them without a crease.
  const r = stretch(monotone(radius.x, radius.y, 'free'), L);
  const o = stretch(monotone(oval.x, oval.y, 'zero'), L);
  const turned = stretch(monotone(twist.x, twist.y, 'zero'), L, DEG), added = spun && stretch(spun, L, DEG);
  /** How far effects have turned the front: bends go with it. The section may be turned on top of that. */
  const carried: Fn = added ?? ((): Jet => [0, 0, 0]);
  const roll: Fn = added ? (s) => { const a = turned(s), b = added(s); return [a[0] + b[0], a[1] + b[1], a[2] + b[2]]; } : turned;
  const bent = bend.parts.length + sway.parts.length > 0, start0 = base.at(0), front = unit(reject(facing ?? up ?? start0.side, start0.tangent));
  const route: Path = bent ? new TurnedPath(base, front, { bend: stretch(bend.at, L, DEG / L), sway: stretch(sway.at, L, DEG / L), roll: carried, stations: [...bend.stations, ...sway.stations, ...spin.stations].map((t) => t * L) }) : base;

  // A free section is known at every place where one of its settings has a station.
  const places = [...new Set([oval, roundness, ...bulge].flatMap((p) => p.x))].sort((a, b) => a - b), at = places.length === 1 ? [0] : places;
  const settings = free ? [oval, roundness, ...bulge].map((p) => monotone(p.x, p.y, 'zero')) : [];
  const keys = free ? at.map((t) => { const [k, q, ...b] = settings.map((f) => f(t)[0]); return controlsOf({ oval: k, roundness: q, bulge: b as [number, number, number, number] }); }) : [];
  const sections = free ? sectionsAlong(at, keys, spec.keep) : undefined, free0 = sections && sized(sections, r, L);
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
  const start = cap(0, -r(0)[1]), end = cap(L, r(L)[1]);
  const total = start.reach + flank.total + end.reach;

  /** How much of a free section is left on a cap, by v. */
  const portion = (t: number, k: number): Jet => { const [y, y1, y2] = fade(t); return [y, y1 * k, y2 * k * k]; };
  const outline = (v: number): Outline => {
    const d = v * total;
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

  const round = !!spec.points && !spec.wander?.by && !effects.length && !free && oval.y.every((k) => k === 1) && twist.y.every((t) => t === 0);
  /** What bends the middle line at a station, seen along a direction. The route's own turning goes by the name ''. */
  const shares = (s: number, towards: Vec3): Share[] => {
    const t = Math.min(1, Math.max(0, s / L)), p = route.at(s), a = (bent ? (route as TurnedPath).start : 0) + carried(t * L)[0], N = combine(Math.cos(a), p.side, Math.sin(a), p.other, 0, p.tangent), left = combine(-Math.sin(a), p.side, Math.cos(a), p.other, 0, p.tangent);
    const mine = [...bend.parts.map((q) => ({ name: q.name, size: (q.at(t)[0] * DEG * dot(N, towards)) / L })), ...sway.parts.map((q) => ({ name: q.name, size: (q.at(t)[0] * DEG * dot(left, towards)) / L }))];
    return [{ name: '', size: dot(p.bend, towards) - mine.reduce((sum, q) => sum + q.size, 0) }, ...mine];
  };
  const carrier = new SweepCarrier({
    part: read.part, kind: 'tube', route, section, outline, compiled: round ? compiledTube({ points: spec.points!, up: up ?? route.at(0).side, radius }) : undefined,
    breaks: [0, start.reach / total, 1 - end.reach / total, 1],
    stations: [...route.stations, ...[radius, oval, twist, ...(free ? [roundness, ...bulge] : []), ...(spin.parts.length ? [{ x: spin.stations }] : [])].flatMap((p) => between(p.x, 16).map((t) => t * L))]
      .map((s) => Math.min(1, (start.reach + flank.upTo(Math.min(s, L))) / total)),
    ...(effects.length ? { shares } : {}), ...(free ? { crowding: Math.max(...keys.map(crowding)) } : {}),
    hold: givenHold ?? { length: 0.02 * L, fade: 0.1 * L },
  });
  const faults = carrier.faults().map((i) => (i.hint?.startsWith('Lower the amount') || !(spec.wander?.by || spec.ends) ? i : { ...i, hint: `${i.hint} ${spec.wander?.by ? 'Lower wander.by or widen wander.spacing.' : 'Or let an end follow its direction for more or less.'}` }));
  return faults.length ? { status: 'infeasible', issues: faults } : { status: 'ok', carrier, issues: [] };
}
