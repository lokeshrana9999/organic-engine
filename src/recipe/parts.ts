// One part of a recipe turned into exact shapes. Nothing here makes a mesh.
import type { Carrier, DetailLayer, Issue, Vec3 } from '../contract/types.ts';
import { makeBulk, makeSheet, makeTube, type Made } from '../carriers/index.ts';
import { DEG, add, combine, cross, dot, mad, mul, sub, unit } from '../math/vec.ts';
import { carrierObstacle, makeLeaf } from '../solvers/leaf/index.ts';
import { defaultRequest, makeBud, type BudRequest, type RingRequest } from '../solvers/bud/index.ts';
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
  /** Longest edge the loose parts may get: they lie so close together that longer ones would cut through a neighbour. */
  tight?: number;
  /** Rough radius of the part where it leaves its parent, mm. */
  root: number;
}
export type ShapeResult = { shape: Shape; issues: Issue[] } | { shape?: undefined; issues: Issue[] };

const route = (points: readonly Vec3[], f: Frame): Vec3[] => points.map(([out, side, along]) => add(f.origin, combine(out, f.out, side, f.side, along, f.along)));

export function shapeOf(p: Filled, parent: Carrier | undefined, recipe: FilledRecipe): ShapeResult {
  const frame = p.on && parent ? frameOn(parent, p.on.at, p.on.around) : frameAt(p.base!.position, p.base!.direction);
  const plain = (made: Made, root: number, stalk = 0): ShapeResult => (made.status === 'ok'
    ? { shape: { main: made.carrier, joined: !!parent, loose: [], layers: [], contacts: [], stalk, frame, root: Math.min(root, frame.girth) }, issues: [] }
    : { issues: made.issues });
  switch (p.type) {
    case 'stem': return plain(stem(p, frame, recipe), Array.isArray(p.f.radius) ? p.f.radius[0][1] : p.f.radius);
    case 'body': return plain(body(p, frame), Math.min(p.f.sections[0].width, p.f.sections[0].height) / 2);
    case 'leaf': { const { made, stalk, root } = leaf(p, frame, recipe); return plain(made, root, stalk); }
    case 'resting-leaf': return restingLeaf(p, frame, parent!);
    case 'flower': return flower(p, frame, recipe);
  }
}

/** Angle and visible length count from the parent's surface; this is how much further in the part starts. */
const hidden = (f: Frame, angle: number): number => f.depth / Math.max(0.35, Math.sin(angle * DEG));

function stem({ name, on, f }: Filled, frame: Frame, { seed, look }: FilledRecipe): Made {
  const angle = on ? f.angle : 0, under = hidden(frame, angle), length = f.length + under;
  let points: Vec3[];
  if (f.points) points = route(f.points, frame);
  else {
    const { ahead, above } = heading(frame, angle), side = cross(ahead, above), n = 6, shake = f.wander * 2 * look * length;
    points = [frame.origin];
    for (let i = 0, at = frame.origin; i < n; i++) {
      // The hidden start goes straight, so the way out of the parent is what was asked for.
      const t = Math.max(0, ((i + 0.5) / n) * length - under) / f.length, a = f.bend * DEG * t, b = f.sway * DEG * t;
      at = mad(at, combine(Math.cos(a) * Math.cos(b), ahead, Math.sin(a) * Math.cos(b), above, Math.sin(b), side), length / n);
      const off = i < n - 1 ? shake * Math.min(1, t * 3) : 0, turn = 2 * Math.PI * draw(seed, name, 'way', i);
      points.push(off ? add(at, combine(off * Math.cos(turn) * draw(seed, name, 'far', i), above, off * Math.sin(turn) * draw(seed, name, 'far', i), side, 0, ahead)) : at);
    }
  }
  return makeTube({ part: name, points, radius: f.radius, oval: f.oval, up: Math.abs(dot(frame.out, unit(sub(points[1], points[0])))) < 0.98 ? frame.out : frame.side });
}

function body({ name, on, f }: Filled, frame: Frame): Made {
  const { ahead } = heading(frame, on ? f.angle : 0), under = on ? hidden(frame, f.angle) : 0;
  // On a tip the body has to swallow that tip: it starts far enough back to be wider than the tip where the two cross.
  const { at, width, height } = f.sections[0], slim = frame.girth / (Math.min(width, height) / 2), tip = on && !frame.depth;
  const back = tip ? at * f.length * (1 - Math.sqrt(Math.max(0, 1 - Math.min(1, slim) ** 2))) + frame.girth : 0;
  // It sets off the way the parent grows and turns from there, so its rounded end sits square on the tip.
  const place = (d: number): Vec3 => (d < back ? mad(frame.origin, frame.along, d - back) : mad(frame.origin, ahead, d - back));
  const spine = f.points ? route(f.points, frame) : [place(0), ...(tip && back < 0.3 * f.length ? [place(0.5 * (f.length + back))] : [place((f.length + under) / 2)]), place(f.length + under)];
  return makeBulk({ part: name, spine, sections: f.sections, ...(f.up.some((x: number) => x) ? { up: f.up } : {}) });
}

function leaf({ name, f }: Filled, frame: Frame, { look }: FilledRecipe): { made: Made; stalk: number; root: number } {
  const { ahead, above } = heading(frame, f.angle), under = hidden(frame, f.angle), length = f.length + under;
  const side = cross(ahead, above), r = f.roll * DEG, at = (t: number): number => (under + t * f.length) / length;
  const narrow = f.stalkWidth || Math.min(f.width, Math.max(Math.min(0.16 * f.width, 0.8 * frame.girth), 1.5 * f.thickness)), stalk = at(f.stalk);
  // Thinner towards realistic, thicker towards stylised.
  const thickness = f.thickness * (1.4 - 0.8 * look), wide = Math.max(f.widest, f.stalk + 0.15);
  const width: [number, number][] = [[0.5 * at(0.5 * f.stalk), narrow], [stalk, narrow], [at(wide), f.width], [at(1 - 0.45 * (1 - wide)), f.width * (0.62 + 0.2 * f.tip)]];
  return {
    stalk, root: narrow / 3,
    made: makeSheet({
      part: name, length, width, thickness, baseRadius: narrow / 2, tipRadius: Math.max(0.6 * thickness, f.width * (0.02 + 0.3 * f.tip)),
      base: { position: frame.origin, direction: ahead, facing: combine(Math.cos(r), above, Math.sin(r), side, 0, ahead) },
      // The stalk leaves the stem straight; the turn is in the blade.
      bend: [[0, 0], [Math.min(0.9, at(0.5 * f.stalk)), 0], [1, 0]].map(([x], i) => [x, i === 2 ? -1.3 * f.droop : i === 1 ? -0.4 * f.droop : 0]) as [number, number][],
      sway: f.sway, twist: [[0, 0], [stalk, 0], [1, 2 * f.twist]], cup: [[0, 0], [stalk, 0.2 * f.cup], [at(wide), f.cup], [1, f.cup]],
    }),
  };
}

function restingLeaf({ name, f }: Filled, frame: Frame, parent: Carrier): ShapeResult {
  const h = f.heading * DEG, across = combine(Math.cos(h), frame.side, Math.sin(h), frame.along, 0, frame.out);
  // Its root line passes just above the surface, and it bends round from there.
  const top = mad(frame.origin, frame.out, frame.depth + 0.3 + f.thickness / 2), position = mad(top, across, -f.approach);
  const got = makeLeaf({
    part: name, blade: { length: f.length, maxWidth: f.width, thickness: f.thickness, rootWidth: Math.max(1, 0.3 * f.width) }, base: { position, direction: across, facing: frame.out },
    controls: { cup: f.cup, tipBend: f.tipBend, looseTip: Math.min(30, 0.2 * f.length) }, route: { wrap: f.wrap },
  }, carrierObstacle(parent));
  if (got.status !== 'ok' || !got.carrier) return { issues: got.issues };
  return { shape: { main: got.carrier, joined: false, loose: [], layers: [], contacts: [{ a: parent.part, b: name }], stalk: 0.1, frame, root: 0 }, issues: [] };
}

// ---------------------------------------------------------------- flowers

/** Least gap between a petal's root and the seat, in the bud's own millimetres. */
const SEAT_GAP = 0.1;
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
  const bud = makeBud(request, inner);
  if (bud.status !== 'ok') return say(bud.issues);
  const pose = bud.pose(f.opening);
  if (pose.status !== 'ok') return say(pose.issues);

  const raised = (c: Carrier, chart: string, u: number, v: number): number => inner.find((l) => l.part === c.part)?.height(chart, u, v).h ?? 0;
  const seat = seatFor(request, pose.carriers, raised, [Math.sin(f.angle * DEG), 0, -Math.cos(f.angle * DEG)]);
  if (!seat) return say([{ code: 'no-seat', message: 'The petals leave no room for the part of the flower that carries them.', parts: [], hint: 'Use fewer petals or another opening.' }]);
  const { ahead, above } = heading(frame, f.angle), under = frame.depth;
  const at = { origin: mad(frame.origin, ahead, under), x: above, y: cross(ahead, above), z: ahead, scale };
  const main = new Placed(name, seat.carrier, at), loose = pose.carriers.map((c) => new Placed(`${name}/${c.part}`, c, at));
  return { shape: { main, joined: true, loose, layers, contacts: loose.map((c) => ({ a: name, b: c.part })), stalk: 0, frame, root: frame.girth, tight: f.size / LOOSE_EDGES }, issues: [] };
}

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
  return { ...base, rings, opening: f.opening };
}

/**
 * The rounded seat under the petals: as large as fits below their roots without touching. The bud solver
 * lets petals reach into its own seat, which the checker rightly calls a penetration.
 */
function seatFor(request: BudRequest, petals: readonly Carrier[], raised: (c: Carrier, chart: string, u: number, v: number) => number, down: Vec3): { carrier: Carrier; low: number } | undefined {
  const { radiusX, height } = request.base, places: Vec3[] = [];
  for (const c of petals) for (const { id } of c.charts) for (let i = 0; i <= 24; i++) for (let j = 0; j <= 32; j++) {
    const u = i / 24, v = (j / 32) ** 2, s = c.evaluate(id, u, v), p = mad(s.point, s.normal, raised(c, id, u, v));
    if (Math.hypot(p[0], p[1]) < 1.6 * radiusX && p[2] < 2 * height) places.push(p);
  }
  const low = 1.5 * height;
  const make = (lower: number): Carrier | undefined => {
    const top = height - lower, r = radiusX - lower;
    if (!(top > 0.2 && r > 1)) return undefined;
    const made = makeBulk({ part: 'seat', spine: [mul(down, low), [0, 0, 0], [0, 0, top]], sections: [{ at: 0.5, width: 2 * r, height: 2 * r }], up: [1, 0, 0] });
    return made.status === 'ok' ? made.carrier : undefined;
  };
  const clear = (c: Carrier): boolean => { const o = carrierObstacle(c); return places.every((p) => o.clearance(p) >= SEAT_GAP); };
  let carrier: Carrier | undefined, bad = 0, good = 0;
  for (let down = 0.25; down < height; down += 0.25) {
    const c = make(down);
    if (c && clear(c)) { carrier = c; good = down; break; }
    bad = down;
  }
  if (!carrier) return undefined;
  for (let i = 0; i < 5; i++) {
    const mid = (bad + good) / 2, c = make(mid);
    if (c && clear(c)) { carrier = c; good = mid; } else bad = mid;
  }
  return { carrier, low };
}
