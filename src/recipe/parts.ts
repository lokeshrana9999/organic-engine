// One part of a recipe turned into exact shapes. Nothing here makes a mesh.
import type { Carrier, DetailLayer, FineZone, Issue, Refusal, Vec3 } from '../contract/types.ts';
import { IssueError, makeBulk, type Change, type Made } from '../carriers/index.ts';
import { DEG, combine, cross, dot, mad, sub } from '../math/vec.ts';
import { numberOf, Shelf } from '../math/remember.ts';
import { carrierObstacle, makeStrip, type CarrierObstacle } from '../solvers/strip/index.ts';
import { defaultRequest, makePacked, sheetsAtRest, type Packed, type PackedPose, type PackedRequest, type RingRequest } from '../solvers/packed/index.ts';
import { answered } from './answers.ts';
import { stretch } from '../fields/index.ts';
import { displacesOf, movesOf, reliefsOf, withoutRelief } from './effects.ts';
import { frameAt, frameOf, heading, Placed, restScaled, type Frame } from './place.ts';
import { build, fadeIssues, inFrame, inOwnWords, sheet, solid, tube, written, type Filling } from './general.ts';
import { body, leaf, stem } from './presets.ts';
import { veinField } from './relief.ts';
import { changeOf, changesInWhole, layerOfEffects, type Kept } from './surface.ts';
import { GENERAL, RINGS, type Filled, type FilledRecipe, type PartSpec } from './types.ts';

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
  const { colour: _, effects, networks, ...f } = p.f, packed = !plainTypes.includes(p.type), under = p.type === 'resting-leaf' ? raisedMost(on) : 0;
  const key = JSON.stringify([p.name, p.type, p.on && { ...p.on, blend: 0 }, p.base, { ...f, effects: packed ? effects : withoutRelief(effects), ...([...(packed ? reliefsOf(effects) : []), ...displacesOf(effects)].some((e) => e.field.make === 'network') ? { networks } : {}) }, recipe.seed, recipe.look, parent && numberOf(parent), under, hidden]);
  return shapes.get(key, () => makeShape(p, parent, recipe, under, hidden));
}

/** Kinds that touch nothing but what they grow on, so relief on them changes nothing but their surface. */
const plainTypes: readonly string[] = ['sheet', 'tube', 'solid', 'stem', 'body', 'leaf'];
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
    case 'flower': return flower(p, frame, recipe);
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

// ---------------------------------------------------------------- flowers

/** Least gap between a petal's root and the seat, in the bud's own millimetres. */
const SEAT_GAP = 0.1;
/** The seat's outline: height above the bottom of the petals' base as a share of its height, and radius as a share of its radius. */
const SEAT = [[-0.875, 0.83], [-0.15, 1.08], [0.09, 0.9], [0.375, 0.64]];
/** Sizes of the seat tried in turn, where petals hang lower than the brim. */
const BRIMS = [1, 0.9, 0.8];
/** How far above that the seat is tried first, mm of the bud's own. */
const HIGHEST = 0.6;
/** How far neighbours may push a petal as the flower closes, in the bud's own millimetres. The most the solver takes. */
const PUSH = 12;
/** How much wider than drawn the tip of the closed bud may get, tried in this order, in the bud's own millimetres. */
const GIVE = [0, 0.5, 1, 1.5, 2, 3, 4];
/** Openings at which a bud has to work for its petals to have given way enough. Only the last part of closing is tight. */
const CLOSING = [0, 0.1, 0.2];
/** Share of a petal's length at its base without relief from effects; over as much again it fades in. */
const FOOT = 0.1;
/** Least mesh edges along a petal. */
const LOOSE_EDGES = 16;

function flower({ name, f }: Filled, frame: Frame, { look, seed }: FilledRecipe): ShapeResult {
  const request = budRequest(f), scale = f.size / request.rings[0].petal.length, height = f.veins * 2 * look / scale;
  const on = (chart: string): boolean => chart === f.veinFace || (f.veinFace === 'both' && chart !== 'rim'), veined = height && [height, f.veinCount, f.veinFace];
  const layers: DetailLayer[] = [], inner: DetailLayer[] = [];
  if (height) for (const ring of request.rings) for (let i = 0; i < ring.count; i++) {
    const veins = veinField(f.veinCount, 0.25), part = `${ring.id}P${i}`;
    const layer = (as: string, h: number): DetailLayer => ({
      id: `${as}:veins`, part: as, wavelength: ring.petal.length / f.veinCount, bound: ({ chart }) => (on(chart) ? h : 0),
      height: (chart, u, v) => ({ h: on(chart) ? h * veins(2 * u - 1, v) : 0, slope: [0, 0] }),
    });
    inner.push(layer(part, height));
    layers.push(layer(`${name}/${part}`, height * scale));
  }
  const raise = reliefsOf(f.effects), unfit = fadeIssues(name, raise);
  if (unfit.length) return { issues: unfit };
  if (raise.length) for (const flat of sheetsAtRest(request)) {
    // Described on the petal as large as it gets, so that mm in the recipe are mm. Its foot is held fast between its neighbours and stays bare.
    const rest = restScaled(flat, `${name}/${flat.part}`, scale), layer = layerOfEffects(rest, raise, { seed, networks: f.networks, off: [stretch(rest, [FOOT, 1], FOOT)] })!;
    inner.push({ ...layer, id: `${flat.part}:effects`, part: flat.part, wavelength: layer.wavelength / scale, bound: (r) => layer.bound(r) / scale, height: (chart, u, v) => { const { h, slope } = layer.height(chart, u, v); return { h: h / scale, slope: [slope[0] / scale, slope[1] / scale] }; } });
    layers.push(layer);
  }
  const say = (issues: Issue[]): ShapeResult => ({ issues: issues.map((i) => ({ ...i, parts: [name, ...i.parts.map((q) => `${name}/${q}`)] })) });
  const buds = budsOf(request, inner, raise.length ? [veined, raise, f.networks, name, seed, scale] : veined), pose = closing(buds, f.opening);
  if (!pose.carriers) return say(pose.issues);

  const raised = (c: Carrier, chart: string, u: number, v: number): number => inner.reduce((sum, l) => (l.part === c.part ? sum + l.height(chart, u, v).h : sum), 0);
  // One seat for every opening, or it would change its shape while the flower opens.
  const seat = (buds.seats[pose.give] ??= { found: seatFor(request, `${buds.key} ${pose.give}`, () => [...pose.bud.pose(0).carriers, ...pose.bud.pose(0.5).carriers, ...pose.bud.pose(1).carriers], raised) }).found;
  if (!seat) return say([{ code: 'no-seat', message: 'The petals leave no room for the part of the flower that carries them.', parts: [], hint: 'Use fewer petals or another opening.' }]);
  const { ahead, above } = heading(frame, f.angle), under = frame.depth;
  const at = { origin: mad(frame.origin, ahead, under), x: above, y: cross(ahead, above), z: ahead, scale };
  const main = new Placed(name, seat.carrier, at), loose = pose.carriers.map((c) => new Placed(`${name}/${c.part}`, c, at));
  return { shape: { main, joined: true, loose, layers, contacts: loose.map((c) => ({ a: name, b: c.part })), stalk: 0, hidden: 0, frame, root: frame.girth, tight: f.size / LOOSE_EDGES }, issues: [] };
}

/**
 * The bud at one opening, with petals that give way to each other. The solver bends and slides them apart;
 * where one would have to curl tighter than its thickness allows, the closed bud gets a wider tip, by the
 * least that lets it close. That amount belongs to the flower and not to the opening, or petals would jump
 * while it opens. A flower that cannot close even so is still built at the openings that work.
 */
function closing(buds: Buds, opening: number): { carriers: Carrier[]; bud: Packed; give: number; issues: Issue[] } | { carriers?: undefined; issues: Issue[] } {
  if (buds.closes === undefined) {
    const isPlace = (x: unknown): x is number => Number.isInteger(x) && (x as number) >= 0 && (x as number) <= GIVE.length;
    buds.closes = answered(['closing', buds.key], isPlace, () => leastGive(buds));
  }
  let issues: Issue[] | undefined;
  for (const [give, make] of buds.tries.entries()) {
    if (buds.closes < GIVE.length && give !== buds.closes) continue;
    const bud = make();
    if (bud.status !== 'ok') { issues ??= bud.issues; continue; }
    const pose = poseOf(buds, bud, opening);
    if (pose.status === 'ok') return { carriers: pose.carriers, bud, give, issues: [] };
    issues ??= pose.issues;
  }
  return { issues: issues!.map((i) => ({ ...i, hint: FLOWER_HINTS[i.code] ?? i.hint })) };
}

const poseOf = (buds: Buds, bud: Packed, opening: number): PackedPose => buds.poses.get(`${numberOf(bud)} ${opening}`, () => bud.pose(opening));

/**
 * Place in GIVE of the least that lets the flower close, or its length when nothing does. More room helps, so what fails at one
 * amount need not be tried at a lower one: first none at all, then the middle of what is left each time.
 */
function leastGive(buds: Buds): number {
  const works = (i: number, x: number): boolean => { const bud = buds.tries[i](); return bud.status === 'ok' && poseOf(buds, bud, x).status === 'ok'; };
  let least = 0;
  if (!works(0, CLOSING[0])) {
    let bad = 0;
    for (least = GIVE.length; least - bad > 1;) { const mid = Math.floor((bad + least) / 2); if (works(mid, CLOSING[0])) least = mid; else bad = mid; }
  }
  while (least < GIVE.length && !CLOSING.every((x) => works(least, x))) least++;
  return least;
}

/** The last few flowers without their opening: a clip or a slider asks for the same one many times. */
interface Buds { key: string; tries: (() => Packed | Refusal)[]; poses: Shelf<PackedPose>; closes?: number; /** By place in GIVE. */ seats: { found: ReturnType<typeof seatFor> }[] }
const budCache = new Map<string, Buds>(), BUDS = 8;
function budsOf({ opening: _, ...request }: PackedRequest, layers: readonly DetailLayer[], relief: unknown): Buds {
  const key = JSON.stringify([request, relief]), known = budCache.get(key);
  if (known) return known;
  const made: Buds = { key, seats: [], poses: new Shelf(6), tries: GIVE.map((give) => { let bud: Packed | Refusal | undefined; return () => (bud ??= makePacked({ ...request, opening: 0, rings: request.rings.map((r) => ({ ...r, closed: { ...r.closed, tipRadius: r.closed.tipRadius + give } })) }, layers)); }) };
  budCache.set(key, made);
  if (budCache.size > BUDS) budCache.delete(budCache.keys().next().value!);
  return made;
}

/** The solver's own hints name settings that a flower in a recipe does not have. */
const CROWDED = 'Use fewer or narrower petals in the ring named, make inner rings shorter, or open the flower more.';
const FLOWER_HINTS: Record<string, string> = { 'too-thick-for-bend': CROWDED, 'tip-trapped': CROWDED, 'no-room': CROWDED, 'fit-not-converged': CROWDED, crossing: CROWDED, 'gap-too-small': 'Lower veins or the amounts of the relief effects, or use fewer petals.', 'relief-at-root': 'Lower veins or the amounts of the relief effects.' };

function budRequest(f: Record<string, any>): PackedRequest {
  const base = defaultRequest(), given = f.rings as Record<string, number>[] | undefined;
  const outer = base.rings[0].petal.length, wanted = given ?? RINGS;
  const rings = wanted.map((w, i): RingRequest => {
    const from = base.rings[i], length = outer * w.length;
    // The strip each petal stands on must leave room for its neighbours round the ring.
    const room = (1.1 * 2 * Math.PI * from.radius) / w.count;
    return {
      ...from, id: `R${i}`, count: w.count, petal: { ...from.petal, thickness: 0.42, length, width: outer * w.width, baseWidth: Math.min(from.petal.baseWidth, room, outer * w.width) },
      open: { ...from.open, angle: w.spread, recurve: w.recurve, cup: w.cup },
    };
  });
  return { ...base, rings, opening: f.opening, fit: { ...base.fit, maxOffset: PUSH } };
}

/**
 * The rounded seat under the petals: as large as fits below their roots without touching. The bud solver
 * lets petals reach into its own seat, which the checker rightly calls a penetration.
 */
function seatFor(request: PackedRequest, key: string, petals: () => readonly Carrier[], raised: (c: Carrier, chart: string, u: number, v: number) => number): { carrier: Carrier; low: number } | undefined {
  const { radiusX, height } = request.base;
  // It follows the undersides of the roots: a brim just below the outer ring, then in and up towards the inner ones.
  const low = 1.5 * height, up = 0.7 * height;
  const make = (lower: number, wide: number): Carrier | undefined => {
    const raise = HIGHEST - lower, long = low + up;
    const sections = SEAT.map(([z, r]) => ({ at: (z * height + low) / long, width: 2 * r * wide * radiusX, height: 2 * r * wide * radiusX }));
    // Straight whatever the tilt: it is too wide to bend, and the stem may come in from the side.
    const made = makeBulk({ part: 'seat', spine: [[0, 0, raise - low], [0, 0, raise], [0, 0, raise + up]], sections, up: [1, 0, 0] });
    return made.status === 'ok' ? made.carrier : undefined;
  };
  const isSeat = (x: unknown): x is [number, number] | null => x === null || (Array.isArray(x) && x.length === 2 && x.every(Number.isFinite));
  const found = answered(['seat', key], isSeat, () => {
    const places: Vec3[] = [];
    for (const c of petals()) for (const { id } of c.charts) for (let i = 0; i <= 24; i++) for (let j = 0; j <= 32; j++) {
      const u = i / 24, v = (j / 32) ** 2, s = c.evaluate(id, u, v), p = mad(s.point, s.normal, raised(c, id, u, v));
      if (Math.hypot(p[0], p[1]) < 1.6 * radiusX && p[2] < 2 * height) places.push(p);
    }
    const clear = (c: Carrier): boolean => { const o = carrierObstacle(c); return places.every((p) => o.clearance(p) >= SEAT_GAP); };
    const fits = (down: number, wide: number): boolean => { const c = make(down, wide); return !!c && clear(c); };
    for (const wide of BRIMS) {
      let bad = 0, good = 0;
      for (let down = 0.2; down < height; down += 0.2) { if (fits(down, wide)) { good = down; break; } bad = down; }
      for (let i = 0; good && i < 5; i++) { const mid = (bad + good) / 2; if (fits(mid, wide)) good = mid; else bad = mid; }
      if (good) return [good, wide];
    }
    return null;
  }), carrier = found && make(found[0], found[1]);
  return carrier ? { carrier, low } : undefined;
}
