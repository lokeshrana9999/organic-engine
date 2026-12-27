// One part of a recipe turned into exact shapes. Nothing here makes a mesh.
import type { Carrier, DetailLayer, FineZone, Issue, Vec3 } from '../contract/types.ts';
import { IssueError, type Change, type Made } from '../carriers/index.ts';
import { DEG, combine, dot, mad, sub } from '../math/vec.ts';
import { numberOf, Shelf } from '../math/remember.ts';
import { carrierObstacle, makeStrip, type CarrierObstacle } from '../solvers/strip/index.ts';
import { displacesOf, movesOf, reliefsOf, withoutRelief } from './effects.ts';
import { frameAt, frameOf, type Frame } from './place.ts';
import { build, inFrame, inOwnWords, sheet, solid, tube, written, type Filling } from './general.ts';
import { packedRings, packingOf } from './packed.ts';
import { body, flower, leaf, stem } from './presets.ts';
import { changeOf, changesInWhole, type Kept } from './surface.ts';
import { GENERAL, PACKED, type Filled, type FilledRecipe, type PartSpec } from './types.ts';

/** What one named part of the recipe comes to. */
export interface Shape {
  /** The part others can grow on and that is joined to its parent. Absent for a leaf that only rests. */
  main: Carrier;
  /** Joined to the parent, or only resting against it. */
  joined: boolean;
  /** Further carriers that touch `main` without growing into it, such as petals. */
  loose: Carrier[];
  layers: DetailLayer[];
  /** Pairs that may touch. */
  contacts: { a: string; b: string }[];
  /** Share of its length that the older relief leaves bare, such as a leaf's stalk. */
  stalk: number;
  /** Share of its length that its parent hides. */
  hidden: number;
  frame: Frame;
  /** Longest edge the loose or resting parts may get: they lie so close together that longer ones would cut through a neighbour. */
  tight?: number;
  /** Where a resting part needs a fine mesh on the parent. */
  touch?: FineZone;
  /** Rough radius of the part where it leaves its parent, mm. */
  root: number;
  /** A preset written as the general part it comes to. Absent for what is no preset of one. The part is passed in, as shapes are kept without its colour, relief and blend. */
  general?(now: Filled): PartSpec;
}
export type ShapeResult = { shape: Shape; issues: Issue[] } | { shape?: undefined; issues: Issue[] };

/** The shape's own hints name fields that a leaf in a recipe does not have. */
const LEAF_HINTS: Record<string, string> = {
  'outline-pinch': 'Make the stalk shorter or wider, or the leaf narrower.',
  'too-thick-for-bend': 'Make the leaf thinner or wider, or give it less droop, cup and twist.',
};

/** Shapes by all they are made from. The same part on the same parent is the same object, so what was worked out from it still holds. */
const shapes = new Shelf<ShapeResult>(400);
export function shapeOf(p: Filled, parent: Carrier | undefined, recipe: FilledRecipe, on?: Filled, /** Share of the parent that its own parent hides. */ hidden = 0): ShapeResult {
  // What leaves the shape alone is left out: relief comes later, and the rounding of a join belongs to the join.
  // What lies against other parts has to know the relief on both beforehand.
  const { colour: _, effects, networks, ...f } = p.f, packed = PACKED.includes(p.type), under = p.type === 'resting-leaf' ? raisedMost(on) : 0;
  const key = JSON.stringify([p.name, p.type, p.on && { ...p.on, blend: 0 }, p.base, { ...f, effects: packed ? effects : withoutRelief(effects), ...([...(packed ? reliefsOf(effects) : []), ...displacesOf(effects)].some((e) => e.field.make === 'network') ? { networks } : {}) }, recipe.seed, recipe.look, parent && numberOf(parent), under, hidden]);
  return shapes.get(key, () => makeShape(p, parent, recipe, under, hidden));
}

/** How much higher than one line a place gets where a few of them cross. */
const CROSSED = 1.25;
/** The highest that the relief effects of a part can stand out, mm. */
const raisedMost = (p?: Filled): number => reliefsOf(p?.f.effects).reduce((h, e) => h + (e.amount > 0 || e.field.make === 'waves' || e.field.make === 'noise' ? Math.abs(e.amount) * (e.field.make === 'network' ? CROSSED : 1) : 0), 0);

/** How far around its start a part that rests is looked at, in rough radii of it there. */
const NEAR_ROOT = 3;
/** Least height of a shape over a plane, close to a place of it, mm. */
function lowestOf(c: Carrier, at: Vec3, out: Vec3, reach: number): number {
  let low = Infinity;
  for (const { id } of c.charts) for (let i = 0; i < 48; i++) for (let j = 0; j <= 96; j++) {
    // Closer together towards the start, where the ends are round.
    const d = sub(c.evaluate(id, i / 48, (j / 96) ** 2).point, at), h = dot(d, out);
    if (h < low && Math.hypot(...mad(d, out, -h)) <= reach) low = h;
  }
  return low;
}

/** Sine of the flattest angle at which a part can leave a sheet: below it the seam gets longer than any rounding can follow. */
const FLATTEST = 0.35;
/** Gap between a part and the one it only rests on, mm. */
const REST_GAP = 0.01;

function makeShape(p: Filled, parent: Carrier | undefined, recipe: FilledRecipe, under: number, hidden: number): ShapeResult {
  const frame = p.on && parent ? frameOf(parent, p.on, hidden) : frameAt(p.base!.position, p.base!.direction), rests = !!parent && p.on?.join === false;
  if (frame.from && !rests && !p.base && !p.f.points && Math.sin(p.f.angle * DEG) < FLATTEST) return { issues: [{ code: 'too-shallow', message: `At an angle of ${p.f.angle} degrees '${p.name}' would run along the surface of '${parent!.part}' instead of out of it.`, parts: [p.name, parent!.part], observed: p.f.angle, limit: 21, unit: 'deg', hint: '90 stands square to the surface. Bend the part to lay it over, or let it rest there with on.join false.' }] };
  const at = (fill: (frame: Frame) => Filling, frame: Frame): ShapeResult => {
    const filling = fill(frame), kept = keptOf(p, filling), made = changed(p, build(filling), kept, frame, recipe.seed);
    return made.status === 'ok'
      ? { shape: { main: made.carrier, joined: !!parent && !rests, loose: [], layers: [], contacts: rests ? [{ a: parent.part, b: p.name }] : [], stalk: filling.bare, hidden: filling.hidden, frame, root: Math.min(filling.root, frame.girth), ...(GENERAL.includes(p.type) ? {} : { general: (now: Filled) => written(now, frame, filling, made.carrier.rest!, kept) }) }, issues: [] }
      : { issues: inOwnWords(p.type, made.issues).map((i) => ({ ...i, hint: (p.type === 'leaf' && !i.hint?.startsWith('Lower the amount') && LEAF_HINTS[i.code]) || i.hint })) };
  };
  const plain = (fill: (frame: Frame) => Filling): ShapeResult => {
    if (!rests) return at(fill, frame);
    // It starts on the surface, and is lifted until the lowest of it near there just clears the plane the surface lies in.
    const top = mad(frame.origin, frame.out, frame.depth), on: Frame = { ...frame, origin: top, depth: 0, girth: Infinity, from: undefined }, first = at(fill, on);
    if (!first.shape) return first;
    const { root } = first.shape, lowest = lowestOf(first.shape.main, top, frame.out, NEAR_ROOT * root), got = at(fill, { ...on, origin: mad(top, frame.out, REST_GAP - lowest) });
    return got.shape ? { shape: { ...got.shape, touch: { at: top, reach: NEAR_ROOT * root, edge: root / 2 } }, issues: [] } : got;
  };
  switch (p.type) {
    case 'sheet': return plain((at) => sheet(p, at));
    case 'tube': return plain((at) => tube(p, at, recipe.seed));
    case 'solid': return plain((at) => solid(p, at));
    case 'stem': return plain((at) => stem(p, at, recipe));
    case 'body': return plain((at) => body(p, at));
    case 'leaf': return plain((at) => leaf(p, at, recipe));
    case 'resting-leaf': return restingLeaf(p, frame, parent!, under);
    case 'flower': return packedRings(p, frame, true, recipe.seed, flower(p, recipe.look));
    case 'packed-rings': { const got = packingOf(p); return got.ok ? packedRings(p, frame, !!parent, recipe.seed, got.ok) : { issues: got.issues }; }
  }
}

/** What of a part stays where it is when its surface is moved: around the place it grows from, and a far end that is fixed. */
function keptOf(p: Filled, { shape: { type, spec }, hidden, root }: Filling): Kept {
  const length = type === 'solid' ? undefined : type === 'sheet' ? spec.length : spec.line?.length ?? spec.ends?.length, share = Math.min(0.2, root / (length ?? 10 * root));
  return { hidden, start: p.on ? Math.min(0.5, hidden + share) : 0, end: p.f.to ? share : 0 };
}

/** The shape with what its effects do to it as a whole. */
function changed(p: Filled, made: Made, kept: Kept, frame: Frame, seed: number): Made {
  const displaces = displacesOf(p.f.effects), moves = movesOf(p.f.effects);
  if (made.status !== 'ok' || !(displaces.length || moves.length)) return made;
  try {
    const change = changeOf(made.carrier, changesInWhole(displaces, moves, made.carrier.rest!, kept), { seed, networks: p.f.networks, hidden: kept.hidden, turned: (v) => (p.on ? inFrame(frame, v) : v) });
    return (made.carrier as Carrier & { changedBy(change: Change): Made }).changedBy(change);
  } catch (error) {
    if (!(error instanceof IssueError)) throw error;
    return { status: 'invalid-input', issues: [error.issue] };
  }
}

function restingLeaf(p: Filled, frame: Frame, parent: Carrier, under: number): ShapeResult {
  // It lies on its back, so relief there and on the parent keeps the two that much further apart.
  const { name, f } = p, room = under + raisedMost({ ...p, f: { effects: Object.fromEntries(Object.entries(f.effects as Record<string, any>).filter(([, e]) => e.where?.face !== 'front')) } });
  const h = f.heading * DEG, across = combine(Math.cos(h), frame.side, Math.sin(h), frame.along, 0, frame.out);
  // Its root line passes just above the surface, and it bends round from there.
  const top = mad(frame.origin, frame.out, frame.depth + 0.3 + f.thickness / 2 + room), position = mad(top, across, -f.approach);
  const tight = Math.min(f.width / 8, frame.girth / 4);
  const got = makeStrip({
    part: name, blade: { length: f.length, maxWidth: f.width, thickness: f.thickness, rootWidth: Math.max(1, 0.3 * f.width) }, base: { position, direction: across, facing: frame.out },
    controls: { cup: f.cup, tipBend: f.tipBend, looseTip: Math.min(30, 0.2 * f.length) }, route: { wrap: f.wrap },
  }, room ? withRoom(carrierObstacle(parent, { edge: tight }), room) : carrierObstacle(parent, { edge: tight }));
  if (got.status !== 'ok' || !got.carrier) return { issues: got.issues };
  return { shape: { main: got.carrier, joined: false, loose: [], layers: [], contacts: [{ a: parent.part, b: name }], stalk: 0.1, hidden: 0, frame, root: 0, tight, touch: { at: top, reach: 2 * frame.girth + f.width, edge: tight } }, issues: [] };
}

/** The same obstacle for something that has to stay this much further away from it, mm. */
const withRoom = (o: CarrierObstacle, room: number): CarrierObstacle => Object.assign(Object.create(o) as CarrierObstacle, { facetError: o.facetError + room });
