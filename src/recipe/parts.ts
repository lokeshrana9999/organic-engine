// One part of a recipe turned into exact shapes. Nothing here makes a mesh.
import type { Carrier, DetailLayer, FineZone, Issue, Refusal, Vec3 } from '../contract/types.ts';
import { makeBulk, makeSheet, makeTube, type Made } from '../carriers/index.ts';
import { DEG, add, combine, cross, dot, mad, sub, unit } from '../math/vec.ts';
import { numberOf, Shelf } from '../math/remember.ts';
import { carrierObstacle, makeLeaf } from '../solvers/leaf/index.ts';
import { defaultRequest, makeBud, type Bud, type BudPose, type BudRequest, type RingRequest } from '../solvers/bud/index.ts';
import { answered } from './answers.ts';
import { frameAt, frameOn, heading, Placed, type Frame } from './place.ts';
import { draw, veinField } from './relief.ts';
import type { Filled, FilledRecipe } from './types.ts';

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
  /** Share of a leaf's length that is stalk, for its relief. */
  stalk: number;
  frame: Frame;
  /** Longest edge the loose or resting parts may get: they lie so close together that longer ones would cut through a neighbour. */
  tight?: number;
  /** Where a resting part needs a fine mesh on the parent. */
  touch?: FineZone;
  /** Rough radius of the part where it leaves its parent, mm. */
  root: number;
}
export type ShapeResult = { shape: Shape; issues: Issue[] } | { shape?: undefined; issues: Issue[] };

const route = (points: readonly Vec3[], f: Frame): Vec3[] => points.map(([out, side, along]) => add(f.origin, combine(out, f.out, side, f.side, along, f.along)));

/** The shape's own hints name fields that a leaf in a recipe does not have. */
const LEAF_HINTS: Record<string, string> = {
  'outline-pinch': 'Make the stalk shorter or wider, or the leaf narrower.',
  'too-thick-for-bend': 'Make the leaf thinner or wider, or give it less droop, cup and twist.',
};

/** Shapes by all they are made from. The same part on the same parent is the same object, so what was worked out from it still holds. */
const shapes = new Shelf<ShapeResult>(400);
export function shapeOf(p: Filled, parent: Carrier | undefined, recipe: FilledRecipe): ShapeResult {
  // What leaves the shape alone is left out: relief comes later, and the rounding of a join belongs to the join.
  const { colour: _, ...f } = p.f, key = JSON.stringify([p.name, p.type, p.on && { ...p.on, blend: 0 }, p.base, f, recipe.seed, recipe.look, parent && numberOf(parent)]);
  return shapes.get(key, () => makeShape(p, parent, recipe));
}

function makeShape(p: Filled, parent: Carrier | undefined, recipe: FilledRecipe): ShapeResult {
  const frame = p.on && parent ? frameOn(parent, p.on.at, p.on.around, p.on.aside) : frameAt(p.base!.position, p.base!.direction);
  const plain = (made: Made, root: number, stalk = 0): ShapeResult => (made.status === 'ok'
    ? { shape: { main: made.carrier, joined: !!parent, loose: [], layers: [], contacts: [], stalk, frame, root: Math.min(root, frame.girth) }, issues: [] }
    : { issues: made.issues.map((i) => ({ ...i, hint: (p.type === 'leaf' && LEAF_HINTS[i.code]) || i.hint })) });
  switch (p.type) {
    case 'stem': return plain(stem(p, frame, recipe), Array.isArray(p.f.radius) ? p.f.radius[0][1] : p.f.radius);
    case 'body': return plain(body(p, frame), Math.min(p.f.sections[0].width, p.f.sections[0].height) / 2);
    case 'leaf': { const { made, stalk, root } = leaf(p, frame, recipe); return plain(made, root, stalk); }
    case 'resting-leaf': return restingLeaf(p, frame, parent!);
    case 'flower': return flower(p, frame, recipe);
  }
}

/** Where a stem or leaf really starts, inside its parent, and how much of it that hides. Angle and length count from the surface. */
function rootOf(f: Frame, angle: number): { start: Vec3; under: number } {
  if (f.depth) return { start: f.origin, under: f.depth / Math.max(0.35, Math.sin(angle * DEG)) };
  // At a tip it starts further back, where the parent is as thick as it gets, so it comes out of the rounded end.
  return f.girth < Infinity ? { start: mad(f.origin, f.along, -1.5 * f.girth), under: 1.5 * f.girth } : { start: f.origin, under: 0 };
}

function stem({ name, on, f }: Filled, frame: Frame, { seed, look }: FilledRecipe): Made {
  const angle = on ? f.angle : 0, { start, under } = rootOf(frame, angle), length = f.length + under;
  let points: Vec3[];
  if (f.points) points = route(f.points, frame);
  else {
    const { ahead, above } = heading(frame, angle), side = cross(ahead, above), joints = (f.joints ?? []) as { at: number; bend: number; sway: number; soft: number }[];
    const n = joints.length ? Math.min(60, Math.ceil(6 / Math.min(...joints.map((j) => j.soft)) + 6)) : 6, shake = (f.wander * 2 * look * length * 6) / n;
    const turned = (t: number, way: 'bend' | 'sway'): number => joints.reduce((sum, j) => { const x = Math.min(1, Math.max(0, (t - j.at) / j.soft + 0.5)); return sum + j[way] * x * x * (3 - 2 * x); }, f[way] * t) * DEG;
    points = [start];
    for (let i = 0, at = start; i < n; i++) {
      // The hidden start goes straight, so the way out of the parent is what was asked for.
      const t = Math.max(0, ((i + 0.5) / n) * length - under) / f.length, a = turned(t, 'bend'), b = turned(t, 'sway');
      at = mad(at, combine(Math.cos(a) * Math.cos(b), ahead, Math.sin(a) * Math.cos(b), above, Math.sin(b), side), length / n);
      const off = i < n - 1 ? shake * Math.min(1, t * 3) : 0, turn = 2 * Math.PI * draw(seed, name, 'way', i);
      points.push(off ? add(at, combine(off * Math.cos(turn) * draw(seed, name, 'far', i), above, off * Math.sin(turn) * draw(seed, name, 'far', i), side, 0, ahead)) : at);
    }
  }
  return makeTube({ part: name, points, radius: f.radius, oval: f.oval, up: Math.abs(dot(frame.out, unit(sub(points[1], points[0])))) < 0.98 ? frame.out : frame.side });
}

function body({ name, on, f }: Filled, frame: Frame): Made {
  const { ahead } = heading(frame, on ? f.angle : 0), under = on && frame.depth ? rootOf(frame, f.angle).under : 0;
  // On a tip the body has to swallow that tip: it starts far enough back to be wider than the tip where the two cross.
  const { at, width, height } = f.sections[0], slim = frame.girth / (Math.min(width, height) / 2), tip = on && !frame.depth;
  const back = tip ? at * f.length * (1 - Math.sqrt(Math.max(0, 1 - Math.min(1, slim) ** 2))) + frame.girth : 0;
  // It sets off the way the parent grows and turns from there, so its rounded end sits square on the tip.
  const place = (d: number): Vec3 => (d < back ? mad(frame.origin, frame.along, d - back) : mad(frame.origin, ahead, d - back));
  const spine = f.points ? route(f.points, frame) : [place(0), ...(tip && back < 0.3 * f.length ? [place(0.5 * (f.length + back))] : [place((f.length + under) / 2)]), place(f.length + under)];
  return makeBulk({ part: name, spine, sections: f.sections, ...(f.up.some((x: number) => x) ? { up: f.up } : {}) });
}

function leaf({ name, f }: Filled, frame: Frame, { look }: FilledRecipe): { made: Made; stalk: number; root: number } {
  const { ahead, above } = heading(frame, f.angle), { start, under } = rootOf(frame, f.angle), length = f.length + under;
  const side = cross(ahead, above), r = f.roll * DEG, at = (t: number): number => (under + t * f.length) / length;
  const narrow = f.stalkWidth || Math.min(f.width, Math.max(Math.min(0.16 * f.width, 0.8 * frame.girth), 1.5 * f.thickness)), stalk = at(f.stalk);
  // Thinner towards realistic, thicker towards stylised.
  const thickness = f.thickness * (1.4 - 0.8 * look), wide = Math.max(f.widest, f.stalk + 0.2);
  // The outline: an even stalk, a smooth widening, and a taper that ends as round as the last width asks for.
  const taper = 1.6 + 1.8 * f.tip, last = 0.88, fall = (x: number): number => f.width * (1 - x ** taper);
  const rise = (x: number): number => narrow + (f.width - narrow) * x * x * (3 - 2 * x);
  // The closer to the rounded end, the closer together, or the curve through these widths swings in between.
  const even: number[] = [];
  for (let x = narrow / length; x < 0.75 * stalk; x *= 1.7) even.push(x);
  const width: [number, number][] = [
    ...even.map((x): [number, number] => [x, narrow]), [stalk, narrow],
    ...[0.2, 0.4, 0.6, 0.8, 1].map((x): [number, number] => [at(f.stalk + x * (wide - f.stalk)), rise(x)]),
    ...[0.3, 0.55, 0.75, last].map((x): [number, number] => [at(wide + x * (1 - wide)), fall(x)]),
  ];
  const tipRadius = Math.max(0.6 * thickness, (0.8 * fall(last) ** 2) / (8 * (1 - last) * (1 - wide) * f.length));
  // The stalk leaves the stem straight; every turn is in the blade, and adds up to what was asked for.
  const inBlade = (total: number): [number, number][] => { const from = 0.6 * stalk, full = Math.min(0.9, from + 0.15), y = total / (1 - (from + full) / 2); return [[0, 0], [from, 0], [full, y], [1, y]]; };
  return {
    stalk, root: narrow / 3,
    made: makeSheet({
      part: name, length, width, thickness, baseRadius: narrow / 2, tipRadius,
      base: { position: start, direction: ahead, facing: combine(Math.cos(r), above, Math.sin(r), side, 0, ahead) },
      bend: inBlade(-f.droop), sway: inBlade(f.sway), twist: inBlade(f.twist), cup: [[0, 0], [stalk, 0.2 * f.cup], [at(wide), f.cup], [1, f.cup]],
    }),
  };
}

function restingLeaf({ name, f }: Filled, frame: Frame, parent: Carrier): ShapeResult {
  const h = f.heading * DEG, across = combine(Math.cos(h), frame.side, Math.sin(h), frame.along, 0, frame.out);
  // Its root line passes just above the surface, and it bends round from there.
  const top = mad(frame.origin, frame.out, frame.depth + 0.3 + f.thickness / 2), position = mad(top, across, -f.approach);
  const tight = Math.min(f.width / 8, frame.girth / 4);
  const got = makeLeaf({
    part: name, blade: { length: f.length, maxWidth: f.width, thickness: f.thickness, rootWidth: Math.max(1, 0.3 * f.width) }, base: { position, direction: across, facing: frame.out },
    controls: { cup: f.cup, tipBend: f.tipBend, looseTip: Math.min(30, 0.2 * f.length) }, route: { wrap: f.wrap },
  }, carrierObstacle(parent, { edge: tight }));
  if (got.status !== 'ok' || !got.carrier) return { issues: got.issues };
  return { shape: { main: got.carrier, joined: false, loose: [], layers: [], contacts: [{ a: parent.part, b: name }], stalk: 0.1, frame, root: 0, tight, touch: { at: top, reach: 2 * frame.girth + f.width, edge: tight } }, issues: [] };
}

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
/** Least mesh edges along a petal. */
const LOOSE_EDGES = 16;

function flower({ name, f }: Filled, frame: Frame, { look }: FilledRecipe): ShapeResult {
  const request = budRequest(f), scale = f.size / request.rings[0].petal.length, height = f.veins * 2 * look / scale;
  const layers: DetailLayer[] = [], inner: DetailLayer[] = [];
  if (height) for (const ring of request.rings) for (let i = 0; i < ring.count; i++) {
    const veins = veinField(6, 0.25), part = `${ring.id}P${i}`;
    const layer = (as: string, h: number): DetailLayer => ({
      id: `${as}:veins`, part: as, wavelength: ring.petal.length / 6, bound: ({ chart }) => (chart === 'back' ? h : 0),
      height: (chart, u, v) => ({ h: chart === 'back' ? h * veins(2 * u - 1, v) : 0, slope: [0, 0] }),
    });
    inner.push(layer(part, height));
    layers.push(layer(`${name}/${part}`, height * scale));
  }
  const say = (issues: Issue[]): ShapeResult => ({ issues: issues.map((i) => ({ ...i, parts: [name, ...i.parts.map((q) => `${name}/${q}`)] })) });
  const buds = budsOf(request, inner, height), pose = closing(buds, f.opening);
  if (!pose.carriers) return say(pose.issues);

  const raised = (c: Carrier, chart: string, u: number, v: number): number => inner.find((l) => l.part === c.part)?.height(chart, u, v).h ?? 0;
  // One seat for every opening, or it would change its shape while the flower opens.
  const seat = (buds.seats[pose.give] ??= { found: seatFor(request, `${buds.key} ${pose.give}`, () => [...pose.bud.pose(0).carriers, ...pose.bud.pose(0.5).carriers, ...pose.bud.pose(1).carriers], raised) }).found;
  if (!seat) return say([{ code: 'no-seat', message: 'The petals leave no room for the part of the flower that carries them.', parts: [], hint: 'Use fewer petals or another opening.' }]);
  const { ahead, above } = heading(frame, f.angle), under = frame.depth;
  const at = { origin: mad(frame.origin, ahead, under), x: above, y: cross(ahead, above), z: ahead, scale };
  const main = new Placed(name, seat.carrier, at), loose = pose.carriers.map((c) => new Placed(`${name}/${c.part}`, c, at));
  return { shape: { main, joined: true, loose, layers, contacts: loose.map((c) => ({ a: name, b: c.part })), stalk: 0, frame, root: frame.girth, tight: f.size / LOOSE_EDGES }, issues: [] };
}

/**
 * The bud at one opening, with petals that give way to each other. The solver bends and slides them apart;
 * where one would have to curl tighter than its thickness allows, the closed bud gets a wider tip, by the
 * least that lets it close. That amount belongs to the flower and not to the opening, or petals would jump
 * while it opens. A flower that cannot close even so is still built at the openings that work.
 */
function closing(buds: Buds, opening: number): { carriers: Carrier[]; bud: Bud; give: number; issues: Issue[] } | { carriers?: undefined; issues: Issue[] } {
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

const poseOf = (buds: Buds, bud: Bud, opening: number): BudPose => buds.poses.get(`${numberOf(bud)} ${opening}`, () => bud.pose(opening));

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
interface Buds { key: string; tries: (() => Bud | Refusal)[]; poses: Shelf<BudPose>; closes?: number; /** By place in GIVE. */ seats: { found: ReturnType<typeof seatFor> }[] }
const budCache = new Map<string, Buds>(), BUDS = 8;
function budsOf({ opening: _, ...request }: BudRequest, layers: readonly DetailLayer[], height: number): Buds {
  const key = JSON.stringify([request, height]), known = budCache.get(key);
  if (known) return known;
  const made: Buds = { key, seats: [], poses: new Shelf(6), tries: GIVE.map((give) => { let bud: Bud | Refusal | undefined; return () => (bud ??= makeBud({ ...request, opening: 0, rings: request.rings.map((r) => ({ ...r, closed: { ...r.closed, tipRadius: r.closed.tipRadius + give } })) }, layers)); }) };
  budCache.set(key, made);
  if (budCache.size > BUDS) budCache.delete(budCache.keys().next().value!);
  return made;
}

/** The solver's own hints name settings that a flower in a recipe does not have. */
const CROWDED = 'Use fewer or narrower petals in the ring named, make inner rings shorter, or open the flower more.';
const FLOWER_HINTS: Record<string, string> = { 'too-thick-for-bend': CROWDED, 'tip-trapped': CROWDED, 'no-room': CROWDED, 'fit-not-converged': CROWDED, crossing: CROWDED, 'gap-too-small': 'Lower veins, or use fewer petals.', 'relief-at-root': 'Lower veins.' };

function budRequest(f: Record<string, any>): BudRequest {
  const base = defaultRequest(), given = f.rings as Record<string, number>[] | undefined;
  const outer = base.rings[0].petal.length, wanted = given ?? [{ count: 5, length: 1, width: 0.5, spread: 74, recurve: 42, cup: 20 }, { count: 7, length: 0.69, width: 0.39, spread: 50, recurve: 38, cup: 20 }];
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
function seatFor(request: BudRequest, key: string, petals: () => readonly Carrier[], raised: (c: Carrier, chart: string, u: number, v: number) => number): { carrier: Carrier; low: number } | undefined {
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
