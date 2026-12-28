// One part of a recipe turned into exact shapes. Nothing here makes a mesh.
import type { Carrier, DetailLayer, FineZone, Issue, Vec3 } from '../contract/types.ts';
import { IssueError, type Change, type Made } from '../carriers/index.ts';
import { usesCompiled } from '../compiled/index.ts';
import { DEG, dot, mad, sub } from '../math/vec.ts';
import { monotone } from '../math/interpolate.ts';
import { numberOf, Shelf } from '../math/remember.ts';
import { makeStrip, supportOf, type Support } from '../solvers/strip/index.ts';
import { displacesOf, movesOf, raisedMost, reliefsOf, withoutRelief } from './effects.ts';
import { frameAt, frameOf, type Frame } from './place.ts';
import { build, hollowed, inFrame, inOwnWords, sheet, solid, tube, written, type Filling } from './general.ts';
import { hole } from './hole.ts';
import type { Pocket } from './pocket.ts';
import type { SweepCarrier } from '../carriers/sweep.ts';
import { press } from '../solvers/press/index.ts';
import { soften, softenAll } from '../solvers/soft/index.ts';
import { pressingOf, yieldsTo } from './soft.ts';
import { drawn, fitting, strokeKey, strokesOf } from './strokes.ts';
import { bandOff, makeBand, makeFreeBand } from '../solvers/band/index.ts';
import { packedRings, packingOf } from './packed.ts';
import { patches } from './patches.ts';
import { body, flower, leaf, stem } from './presets.ts';
import { comingIn, roomFor, strip } from './strip.ts';
import { changeOf, changesInWhole, type Kept } from './surface.ts';
import { GENERAL, PACKED, type Filled, type FilledRecipe, type PartSpec } from './types.ts';

/** What one named part of the recipe comes to. */
export interface Shape {
  /** The part others can grow on and that is joined to its parent. Absent for a leaf that only rests. */
  main: Carrier;
  /** Joined to the parent, or only resting against it. */
  joined: boolean;
  /** A rule lets it rest on its parent, away from where it is joined. */
  rests?: boolean;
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
  /** The same on other parts, by their names. */
  touches?: { part: string; zone: FineZone }[];
  /** Things worth knowing about it that are not faults. */
  notes?: Issue[];
  /** The same where it takes work to find out: asked for once, with the finished mesh. */
  asides?(): Issue[];
  /** Rough radius of the part where it leaves its parent, mm. */
  root: number;
  /** A hole through the parent, or a hollow part whose inside leads through the wall it grows on. */
  opening?: 'hole' | 'through';
  /** A hole that stops inside its parent. */
  pocket?: Pocket;
  /** Radius asked for where the rounding of an opening is tightest, mm. */
  round?: number;
  /** A preset written as the general part it comes to. Absent for what is no preset of one. The part is passed in, as shapes are kept without its colour, relief and blend. */
  general?(now: Filled): PartSpec;
}
export type ShapeResult = { shape: Shape; issues: Issue[] } | { shape?: undefined; issues: Issue[] };

/** The shape's own hints name fields that a leaf in a recipe does not have. */
const LEAF_HINTS: Record<string, string> = {
  'outline-pinch': 'Make the stalk shorter or wider, or the leaf narrower.',
  'too-thick-for-bend': 'Make the leaf thinner or wider, or give it less droop, cup and twist.',
};

/** A part that another one names, with how far relief stands out on it and the share of its length that its own parent hides. */
export interface Leant { shape: Carrier; raised: number; hidden: number }
/** Shapes by all they are made from. The same part on the same parent is the same object, so what was worked out from it still holds. */
const shapes = new Shelf<ShapeResult>(400);
export function shapeOf(p: Filled, parent: Carrier | undefined, recipe: FilledRecipe, on?: Filled, /** Share of the parent that its own parent hides. */ hidden = 0, /** The parts it names besides that, see `leansOn`, with how far relief stands out on them. */ by: readonly Leant[] = []): ShapeResult {
  if (on?.type === 'hole') return { issues: [{ code: 'cannot-rest-here', message: `'${p.name}' cannot stand on '${on.name}', which is a hole.`, parts: [p.name, on.name], hint: 'Let it grow on the part the hole goes through.' }] };
  const ring = p.type === 'strip' || p.type === 'resting-leaf' ? (parent?.rest?.round ? parent : undefined) : p.type === 'band' ? by.find((b) => b.shape.rest?.round)?.shape : undefined;
  if (ring) return { issues: [{ code: 'cannot-rest-here', message: `'${p.name}' cannot lie on '${ring.part}': nothing is laid over a ring yet.`, parts: [p.name, ring.part], hint: 'Lay it on a tube with ends of the same shape, or let a part grow on the ring.' }] };
  if (p.type === 'strip' && on?.type === 'strip') return { issues: [{ code: 'cannot-rest-here', message: `'${p.name}' cannot rest on '${on.name}': a strip lies on any kind of part but another strip.`, parts: [p.name, on.name], hint: 'Rest it on the part below, or use a general sheet.' }] };
  // What leaves the shape alone is left out: relief comes later, and the rounding of a join belongs to the join.
  // What lies against other parts has to know the relief on both beforehand.
  const { colour: _, effects, networks, strokes: _s, layers: _l, ...f } = p.f, packed = PACKED.includes(p.type), under = p.type === 'resting-leaf' || p.type === 'strip' ? raisedMost(on) : 0;
  const key = JSON.stringify([p.name, p.type, p.on && { ...p.on, blend: 0 }, p.base, { ...f, ...strokeKey(p.f), effects: packed ? effects : withoutRelief(effects), ...([...(packed ? reliefsOf(effects) : []), ...displacesOf(effects)].some((e) => e.field.make === 'network') ? { networks } : {}) }, recipe.seed, recipe.look, parent && numberOf(parent), under, hidden, usesCompiled(), ...by.map((b) => [numberOf(b.shape), b.raised, b.hidden])]);
  return shapes.get(key, () => (p.type === 'band' ? band(p, by) : p.f.soft ? yielded(p, shapeOf(unpressed(p), parent, recipe), by.map((b) => b.shape)) : by.length ? between(p, shapeOf(unpressed(p), parent, recipe), by[0].shape, by[1].shape) : makeShape(p, parent, recipe, under, hidden)));
}

/** A band over the parts it names. */
function band({ name, type, f }: Filled, by: readonly Leant[]): ShapeResult {
  const holds = by.slice(f.over.length), [from, to] = [f.from, f.to].map((end): Vec3 => {
    if (!end || Array.isArray(end)) return end ?? [0, 0, 0];
    const { shape, raised, hidden } = holds.shift()!, { origin, out, depth } = frameOf(shape, end, hidden, { part: name, type });
    return mad(origin, out, depth + raised + (end.off ?? bandOff(f.thickness)));
  });
  if (f.free) {
    const got = makeFreeBand({
      part: name, from, to, across: f.across, width: f.width, thickness: f.thickness, over: f.over.map((o: { side: 'left' | 'right'; around?: number; past?: Vec3 }, i: number) => ({ ...by[i], side: o.side, ...(o.around === undefined ? {} : { around: o.around }), ...(o.past === undefined ? {} : { past: o.past }) })),
      ...(f.length === undefined ? {} : { material: { length: f.length, stretch: f.material?.stretch ?? 0 } }), ...(f.material?.stretch === undefined ? {} : { most: f.material.stretch }),
    });
    if (Array.isArray(got)) return { issues: got };
    return { shape: { main: got.carrier, joined: false, loose: [], layers: [], contacts: [...new Set(by.map((b) => b.shape.part))].map((a) => ({ a, b: name })), stalk: 0, hidden: 0, frame: frameAt(from, f.across), root: 0, touches: got.touches, notes: got.notes }, issues: [] };
  }
  const got = makeBand({
    part: name, from, to, across: f.across, width: f.width, thickness: f.thickness, over: f.over.map((o: { side: 'left' | 'right' }, i: number) => ({ ...by[i], side: o.side })),
    ...(f.length === undefined ? {} : { material: { length: f.length, stretch: f.material?.stretch ?? 0, slack: f.slack } }), ...(f.closed ? { closed: f.through ?? 'first' } : {}),
  });
  if (Array.isArray(got)) return { issues: got };
  return { shape: { main: got.carrier, joined: false, loose: [], layers: [], contacts: [...new Set(by.map((b) => b.shape.part))].map((a) => ({ a, b: name })), stalk: 0, hidden: 0, frame: frameAt(got.carrier.pieces[0].on ? got.carrier.evaluate('front', 0.5, 0).point : from, f.across), root: 0, touches: got.touches, notes: got.notes }, issues: [] };
}

const unpressed = (p: Filled): Filled => { const { press: _, soft: _s, ...f } = p.f; return { ...p, f }; };
/** A soft shape among the rigid parts it names. */
function yielded(p: Filled, plain: ShapeResult, rigid: readonly Carrier[]): ShapeResult {
  if (!plain.shape) return plain;
  const main = plain.shape.main as SweepCarrier, got = soften(main, pressingOf(p, main, new Map(yieldsTo(p).map((name, i) => [name, rigid[i]]))));
  if (Array.isArray(got)) return { issues: got };
  return { shape: { ...plain.shape, main: got.carrier, touches: got.touches, notes: [...(plain.shape.notes ?? []), ...got.notes], contacts: rigid.map((c) => ({ a: c.part, b: p.name })) }, issues: [] };
}
const together = new Shelf<ShapeResult[]>(40);
/** Soft shapes that press each other. `rigid` holds the other parts they name. What is wrong is said with the first. */
export function softTogether(group: readonly Filled[], recipe: FilledRecipe, rigid: ReadonlyMap<string, Carrier>): ShapeResult[] {
  const key = JSON.stringify([group.map(({ name, type, base, f: { colour: _, material: _m, ...f } }) => [name, type, base, f]), recipe.seed, recipe.look, usesCompiled(), ...[...rigid].map(([name, c]) => [name, numberOf(c)])]);
  return together.get(key, () => {
    const plain = group.map((p) => shapeOf(unpressed(p), undefined, recipe)), wrong = plain.flatMap((s) => (s.shape ? [] : s.issues)), failed = (issues: Issue[]): ShapeResult[] => group.map((_, i) => ({ issues: i ? [] : issues }));
    if (wrong.length) return failed(wrong);
    const mains = plain.map((s) => s.shape!.main as SweepCarrier), got = softenAll(group.map((p, i) => ({ plain: mains[i], ...pressingOf(p, mains[i], rigid) })));
    if (isIssues(got)) return failed(got);
    return got.map(({ carrier, touches, notes }, i) => ({ shape: { ...plain[i].shape!, main: carrier, touches, notes: [...(plain[i].shape!.notes ?? []), ...notes], contacts: yieldsTo(group[i]).filter((a, n, all) => all.indexOf(a) === n && !(group.slice(0, i).some((q) => q.name === a && yieldsTo(q).includes(group[i].name)))).map((a) => ({ a, b: group[i].name })) }, issues: [] }));
  });
}
const isIssues = (x: readonly (object | Issue)[]): x is Issue[] => 'code' in x[0];
/** A shape pressed between two sheets. The same shape at rest serves for every place they stand at. */
function between(p: Filled, plain: ShapeResult, plate: Carrier, base: Carrier): ShapeResult {
  if (!plain.shape) return plain;
  const got = press(plain.shape.main as SweepCarrier, plate, base);
  if (Array.isArray(got)) return { issues: got };
  return { shape: { ...plain.shape, main: got.carrier, notes: [...(plain.shape.notes ?? []), ...got.notes], contacts: [plate, base].map((c) => ({ a: c.part, b: p.name })) }, issues: [] };
}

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
  const frame = p.on && parent ? frameOf(parent, p.on, hidden, { part: p.name, type: p.type }) : frameAt(p.base!.position, p.base!.direction), rests = !!parent && p.on?.join === false;
  if (frame.from && !rests && !p.base && !p.f.points && Math.sin(p.f.angle * DEG) < FLATTEST) return { issues: [{ code: 'too-shallow', message: `At an angle of ${p.f.angle} degrees '${p.name}' would run along the surface of '${parent!.part}' instead of out of it.`, parts: [p.name, parent!.part], observed: p.f.angle, limit: 21, unit: 'deg', hint: '90 stands square to the surface. Bend the part to lay it over, or let it rest there with on.join false.' }] };
  const leads = !!p.on && !!p.f.hollow && p.f.hollow.open !== 'end' && !rests;
  if (leads) {
    const why = frame.from !== 'face' ? `opens into '${parent!.part}', which is ${frame.from ? 'met at its edge' : 'full there'}: only the faces of a sheet and the wall of a part with \`hollow\` can be led through` : p.type === 'solid' || p.type === 'body' ? 'is a solid, and only a tube can lead through a wall with its start' : undefined;
    if (why) return { issues: [{ code: 'opens-into-nothing', message: `The open start of '${p.name}' ${why}.`, parts: [p.name, parent!.part], hint: frame.from === 'face' ? "Set hollow.open to 'end', or use a tube." : "Set hollow.open to 'end', or make the other part hollow." }] };
    frame.through = true;
  }
  const at = (fill: (frame: Frame) => Filling, frame: Frame): ShapeResult => {
    const filling = fill(frame), kept = keptOf(p, filling), { hollow } = filling;
    // What pushes the surface out or in is for the outside; what moves the part as a whole takes its inside along.
    const strokes = strokesOf(p.f), make = (list: readonly (typeof strokes)[number][]): Made => {
      const inside = hollow?.inside && changed(p, build({ ...filling, shape: { type: 'tube', spec: hollow.inside } }), kept, frame, recipe.seed, false, list);
      return gentle(p, hollowed(changed(p, build(filling), kept, frame, recipe.seed, true, list), hollow, rests ? undefined : frame, inside), filling.hidden);
    }, made = fitting(make(strokes), strokes, make);
    return made.status === 'ok'
      ? { shape: { main: made.carrier, joined: !!parent && !rests, loose: [], layers: [], contacts: rests ? [{ a: parent.part, b: p.name }] : [], stalk: filling.bare, hidden: filling.hidden / (filling.hollow?.end === 'open' ? 1 - (filling.hollow.cut ?? 0) : 1), frame, root: Math.min(filling.root, frame.girth), ...(leads ? { opening: 'through' as const, ...(p.on!.passage === undefined ? {} : { round: p.on!.passage }) } : {}), ...(GENERAL.includes(p.type) ? {} : { general: (now: Filled) => written(now, frame, filling, made.carrier.rest!, kept) }) }, issues: [] }
      : { issues: inOwnWords(p.type, made.issues).map((i) => ({ ...i, hint: (p.type === 'leaf' && !i.hint?.startsWith('Lower the amount') && LEAF_HINTS[i.code]) || i.hint })) };
  };
  const plain = (fill: (frame: Frame) => Filling): ShapeResult => {
    if (!rests) return at(fill, frame);
    // It starts on the surface, and is lifted until the lowest of it near there just clears the plane the surface lies in.
    const top = mad(frame.origin, frame.out, frame.depth), on: Frame = { ...frame, origin: top, depth: 0, girth: Infinity, from: undefined }, first = at(fill, on);
    if (!first.shape) return first;
    // How far off it was told to stand stays, on top of that. Into the other part it cannot go: it only rests there.
    const asked = p.base?.position[0] ?? 0;
    if (asked < 0) return { issues: [{ code: 'rests-inside', message: `'${p.name}' only rests on '${parent!.part}', and base.position puts it ${-asked} mm into it.`, parts: [p.name, parent!.part], observed: asked, limit: 0, unit: 'mm', hint: 'The first number of base.position is the way out: make it 0 to lie on it, more to stand off it, or set on.join to true to grow into it.' }] };
    const { root } = first.shape, lowest = lowestOf(first.shape.main, top, frame.out, NEAR_ROOT * root), got = at(fill, { ...on, origin: mad(top, frame.out, REST_GAP + asked - lowest) });
    return got.shape ? { shape: { ...got.shape, touch: { at: top, reach: NEAR_ROOT * root, edge: root / 2 } }, issues: [] } : got;
  };
  switch (p.type) {
    case 'sheet': return plain((at) => sheet(p, at));
    case 'tube': return plain((at) => tube(p, at, recipe.seed));
    case 'solid': return plain((at) => solid(p, at));
    case 'hole': return hole(p, frame);
    // Made in `band`: it stands nowhere by itself.
    case 'band': return { issues: [] };
    case 'patches': { const { carrier, issues } = patches(p, recipe.seed); return carrier ? { shape: { main: carrier, joined: false, loose: [], layers: [], contacts: [], stalk: 0, hidden: 0, frame, root: 0 }, issues: [] } : { issues }; }
    case 'stem': return plain((at) => stem(p, at, recipe));
    case 'body': return plain((at) => body(p, at));
    case 'leaf': return plain((at) => leaf(p, at, recipe));
    case 'resting-leaf': return restingLeaf(p, frame, parent!, under);
    case 'strip': return strip(p, frame, parent!, under);
    case 'flower': return packedRings(p, frame, true, recipe.seed, flower(p, recipe.look));
    case 'packed-rings': { const got = packingOf(p); return got.ok ? packedRings(p, frame, !!parent, recipe.seed, got.ok) : { issues: got.issues }; }
  }
}

/** What of a part stays where it is when its surface is moved: around the place it grows from, and a far end that is fixed. */
function keptOf(p: Filled, { shape: { type, spec }, hidden, root }: Filling): Kept {
  const length = type === 'solid' ? undefined : type === 'sheet' ? spec.length : spec.line?.length ?? spec.ends?.length, share = Math.min(0.2, root / (length ?? 10 * root));
  return { hidden, start: p.on ? Math.min(0.5, hidden + share) : 0, end: p.f.to ? share : 0 };
}

/** Refuses a sheet that curves more tightly somewhere than its `leastRadius` allows. */
function gentle({ name, f }: Filled, made: Made, hidden: number): Made {
  if (f.leastRadius === undefined || made.status !== 'ok') return made;
  const least = f.leastRadius as number | [number, number][], at = typeof least === 'number' ? (): number => least : (() => { const run = monotone(least.map((r) => r[0]), least.map((r) => r[1]), 'free'); return (t: number): number => run(Math.min(1, Math.max(0, t)))[0]; })();
  const issue = (made.carrier as Carrier & { tooTight?(least: (t: number) => number): Issue | undefined }).tooTight?.((t) => at((t - hidden) / (1 - hidden)));
  return issue ? { status: 'infeasible', issues: [{ ...issue, parts: [name] }] } : made;
}

const widest = (wall: number | [number, number][] = 0): number => (typeof wall === 'number' ? wall : Math.max(...wall.map((w) => w[1])));
/** The shape with what its effects do to it as a whole. */
function changed(p: Filled, made: Made, kept: Kept, frame: Frame, seed: number, pushes = true, strokes: readonly ReturnType<typeof strokesOf>[number][] = strokesOf(p.f)): Made {
  const displaces = pushes ? displacesOf(p.f.effects) : [], moves = movesOf(p.f.effects);
  if (made.status !== 'ok' || !(displaces.length || moves.length || strokes.length)) return made;
  try {
    // A stroke takes the whole wall along, so it is on the inside as well.
    const turned = (v: Vec3): Vec3 => (p.on ? inFrame(frame, v) : v), effects = changeOf(made.carrier, changesInWhole(displaces, moves, made.carrier.rest!, kept), { seed, networks: p.f.networks, hidden: kept.hidden, turned }), wall = p.f.hollow?.inside ? 0 : widest(p.f.hollow?.wall);
    return (made.carrier as Carrier & { changedBy(change: Change): Made }).changedBy(strokes.length ? { ...effects, strokes: drawn(made.carrier, strokes, kept, turned, wall) } : effects);
  } catch (error) {
    if (!(error instanceof IssueError)) throw error;
    return { status: 'invalid-input', issues: [error.issue] };
  }
}

function restingLeaf(p: Filled, frame: Frame, parent: Carrier, under: number): ShapeResult {
  // It lies on its back, so relief there and on the parent keeps the two that much further apart. Its root line passes just above
  // the surface, and it bends round from there.
  const { name, f } = p, room = roomFor(p, under, 'back'), { across, top } = comingIn(frame, f.heading, [0.3, f.thickness / 2, room]), tight = Math.min(f.width / 8, frame.girth / 4), on = supportOf(parent, { edge: tight });
  const got = makeStrip({
    part: name, blade: { length: f.length, maxWidth: f.width, thickness: f.thickness, rootWidth: Math.max(1, 0.3 * f.width) }, base: { position: mad(top, across, -f.approach), direction: across, facing: frame.out },
    controls: { cup: f.cup, tipBend: f.tipBend, looseTip: Math.min(30, 0.2 * f.length) }, route: { wrap: f.wrap },
  }, room ? Object.assign(Object.create(on) as Support, { facetError: on.facetError + room }) : on);
  if (got.status !== 'ok' || !got.carrier) return { issues: got.issues };
  return { shape: { main: got.carrier, joined: false, loose: [], layers: [], contacts: [{ a: parent.part, b: name }], stalk: 0.1, hidden: 0, frame, root: 0, tight, touch: { at: top, reach: 2 * frame.girth + f.width, edge: tight } }, issues: [] };
}
