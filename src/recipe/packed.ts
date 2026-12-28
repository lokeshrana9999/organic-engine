// Rings of thin sheets that overlap around one axis, on a core that carries them: what a recipe asks for, handed to the solver
// and placed. The solver has its own millimetres, in which the outermost sheets are about as long as in its example.
import { usesCompiled } from '../compiled/index.ts';
import type { Carrier, DetailLayer, Issue, Refusal, Vec3 } from '../contract/types.ts';
import { makeBulk } from '../carriers/index.ts';
import { stretch } from '../fields/index.ts';
import { steady } from '../math/interpolate.ts';
import { numberOf, Shelf } from '../math/remember.ts';
import { cross, mad } from '../math/vec.ts';
import { carrierObstacle } from '../solvers/strip/index.ts';
import { defaultRequest, makePacked, sheetsAtRest, validateRequest, type Packed, type PackedPose, type PackedRequest, type RingRequest } from '../solvers/packed/index.ts';
import { answered } from './answers.ts';
import { reliefsOf } from './effects.ts';
import { fadeIssues } from './general.ts';
import type { ShapeResult } from './parts.ts';
import { heading, Placed, restScaled, type Frame } from './place.ts';
import { layerOfEffects } from './surface.ts';
import type { Filled } from './types.ts';

/** Least gap between a sheet's root and the core, in the solver's own millimetres. */
const CORE_GAP = 0.1;
/** The core's outline: height above the bottom of the sheets' base as a share of its height, and radius as a share of its radius. */
const CORE = [[-0.875, 0.83], [-0.15, 1.08], [0.09, 0.9], [0.375, 0.64]];
/** Sizes of the core tried in turn, where sheets hang lower than the brim. */
const BRIMS = [1, 0.9, 0.8];
/** How far above that the core is tried first, mm of the solver's own. */
const HIGHEST = 0.6;
/** How far neighbours may push a sheet as the rings close, in the solver's own millimetres. The most it takes. */
export const PUSH = 12;
/** How much wider than drawn the tip of the closed rings may get, tried in this order, in the solver's own millimetres. */
export const GIVE = [0, 0.5, 1, 1.5, 2, 3, 4];
/** Openings at which it has to work for the sheets to have given way enough. Only the last part of closing is tight. */
const CLOSING = [0, 0.1, 0.2];
/** Share of a sheet's length at its base without relief from effects; over as much again it fades in. */
const FOOT = 0.1;
/** Least mesh edges along a sheet. */
const LOOSE_EDGES = 16;
/** Length of the outermost sheets in the solver's own millimetres, in which its limits are written. */
const OWN = 42;

/** What a kind of part made of packed rings asks for. */
export interface Packing {
  request: PackedRequest;
  /** Size of one of the solver's millimetres, mm. */
  scale: number;
  /** Length of the sheets that everything goes by, mm. */
  size: number;
  /** How much wider the closed tip may get, tried in turn. */
  give: readonly number[];
  /** Raised lines of a pattern of its own on every sheet, by ring and in the solver's millimetres, and what they depend on. */
  lines?: { layer(part: string, ring: RingRequest, scale: number): DetailLayer; key: unknown };
  hints: Record<string, string>;
  /** What the recipe calls the numbers of a closed ring that the solver may find out of reach. */
  closed?: Record<string, string>;
}

/** What the solver says in its own millimetres, in those of the recipe. */
const enlarged = (issue: Issue, scale: number, closed: Record<string, string>, place: (p: Vec3) => Vec3): Issue => {
  const mm = (x: number): number => Number((x * scale).toPrecision(3));
  return {
    ...issue, ...(issue.at ? { at: place(issue.at) } : {}), ...(issue.unit === 'mm' ? { observed: mm(issue.observed!), limit: mm(issue.limit!) } : {}),
    message: issue.message.replace(/(-?\d+(?:\.\d+)?)(?: to (-?\d+(?:\.\d+)?))?(?= mm)/g, (_, a, b) => (b === undefined ? `${mm(Number(a))}` : `${mm(Number(a))} to ${mm(Number(b))}`)).replace(/a closed (\w+)/, (all, what) => closed[what] ?? all),
  };
};

/** Rings of overlapping sheets on a core, packed without crossing at any opening. */
export function packedRings({ name, f }: Filled, frame: Frame, joined: boolean, seed: number, { request, scale, size, give, lines, hints, closed = {} }: Packing): ShapeResult {
  const layers: DetailLayer[] = [], inner: DetailLayer[] = [];
  if (lines) for (const ring of request.rings) for (let i = 0; i < ring.count; i++) {
    const part = `${ring.id}P${i}`;
    inner.push(lines.layer(part, ring, 1));
    layers.push(lines.layer(`${name}/${part}`, ring, scale));
  }
  const raise = reliefsOf(f.effects), unfit = fadeIssues(name, raise);
  if (unfit.length) return { issues: unfit };
  if (raise.length) for (const flat of sheetsAtRest(request)) {
    // Described on the sheet as large as it gets, so that mm in the recipe are mm. Its foot is held fast between its neighbours and stays bare.
    const rest = restScaled(flat, `${name}/${flat.part}`, scale), layer = layerOfEffects(rest, raise, { seed, networks: f.networks, off: [stretch(rest, [FOOT, 1], FOOT)] })!;
    inner.push({ ...layer, id: `${flat.part}:effects`, part: flat.part, wavelength: layer.wavelength / scale, bound: (r) => layer.bound(r) / scale, height: (chart, u, v) => { const { h, slope } = layer.height(chart, u, v); return { h: h / scale, slope: [slope[0] / scale, slope[1] / scale] }; } });
    layers.push(layer);
  }
  const { ahead, above } = heading(frame, joined ? f.angle : 0), under = frame.depth;
  const at = { origin: mad(frame.origin, ahead, under), x: above, y: cross(ahead, above), z: ahead, scale };
  const place = ([x, y, z]: Vec3): Vec3 => mad(mad(mad(at.origin, at.x, x * scale), at.y, y * scale), at.z, z * scale);
  const say = (issues: Issue[]): ShapeResult => ({ issues: issues.map((i) => enlarged(i, scale, closed, place)).map((i) => ({ ...i, parts: [name, ...i.parts.map((q) => `${name}/${q}`)] })) });
  const set = triesOf(request, inner, raise.length ? [lines?.key, raise, f.networks, name, seed, scale] : lines?.key, give), pose = closing(set, f.opening, hints);
  if (!pose.carriers) return say(pose.issues);

  const raised = (c: Carrier, chart: string, u: number, v: number): number => inner.reduce((sum, l) => (l.part === c.part ? sum + l.height(chart, u, v).h : sum), 0);
  // One core for every opening, or it would change its shape while the rings open.
  const core = (set.cores[pose.give] ??= { found: coreFor(request, `${set.key} ${pose.give}`, () => [...pose.pack.pose(0).carriers, ...pose.pack.pose(0.5).carriers, ...pose.pack.pose(1).carriers], raised) }).found;
  if (!core) return say([{ code: 'no-core', message: 'The sheets leave no room for the core that carries them.', parts: [], hint: hints['no-core'] }]);
  const main = new Placed(name, core.carrier, at), loose = pose.carriers.map((c) => new Placed(`${name}/${c.part}`, c, at));
  return { shape: { main, joined, loose, layers, contacts: loose.map((c) => ({ a: name, b: c.part })), stalk: 0, hidden: 0, frame, root: frame.girth, tight: size / LOOSE_EDGES, asides: () => curlsLeft(name, request, pose.pack, inner, pose.give, give, f.opening) }, issues: [] };
}

/** Share of the curl asked for that has to come out before nothing is said. */
const CURLED = 0.8;
/**
 * Curls that come out as less than was asked for, mostly because the other sheets leave no room. How far each tip turns is measured against the same rings without any curl, so
 * the bend that a sheet has anyway doesn't count.
 */
function curlsLeft(name: string, request: PackedRequest, pack: Packed, layers: readonly DetailLayer[], tried: number, give: readonly number[], opening: number): Issue[] {
  const asked = Object.entries(request.petals).filter(([, p]) => p.tipCurl);
  if (!asked.length) return [];
  const flat = makePacked({ ...request, opening: 0, petals: Object.fromEntries(Object.entries(request.petals).map(([id, p]) => [id, { ...p, tipCurl: 0 }])), rings: request.rings.map((r) => ({ ...r, closed: { ...r.closed, tipRadius: r.closed.tipRadius + give[tried] } })) }, layers);
  if (flat.status !== 'ok') return [];
  const [now, plain] = [pack.pose(opening), flat.pose(opening)];
  if (now.status !== 'ok' || plain.status !== 'ok') return [];
  /** Lean of the middle line of a sheet at its tip against where its curl begins, towards the axis, degrees. */
  const turn = (carriers: readonly Carrier[], id: string): number => {
    const c = carriers.find((x) => x.part === id)!, chart = c.charts[0].id, [x, y] = c.evaluate(chart, 0.5, 0.2).point, out = Math.hypot(x, y) || 1, lean = (v: number): number => { const { dv } = c.evaluate(chart, 0.5, v); return Math.atan2(-(x * dv[0] + y * dv[1]) / out, dv[2]); };
    let sum = 0;
    for (let i = 0, last = lean(CURL_FROM); i < 40; i++) { const next = lean(CURL_FROM + ((0.98 - CURL_FROM) * (i + 1)) / 40), d = next - last; sum += d - 2 * Math.PI * Math.round(d / (2 * Math.PI)); last = next; }
    return (sum * 180) / Math.PI;
  };
  return asked.flatMap(([id, { tipCurl }]): Issue[] => {
    const want = tipCurl!, got = turn(now.carriers, id) - turn(plain.carriers, id);
    if (got / want >= CURLED) return [];
    return [{ code: 'curl-held-back', parts: [name, `${name}/${id}`], observed: Number(got.toFixed(1)), limit: want, unit: 'deg', message: `The tip of '${name}/${id}' was asked to curl by ${want} degrees and turns about ${got.toFixed(0)} further than it would without.`, hint: `Closed sheets leave each other little room: make closed.tip wider, raise single.${id}.hold so that the others give way, or open the rings further. An open one can be asked for more.` }];
  });
}
/** Share of a sheet's length from which its tip curls. */
const CURL_FROM = 0.5;

/**
 * The pack at one opening, with sheets that give way to each other. The solver bends and slides them apart;
 * where one would have to curl tighter than its thickness allows, the closed pack gets a wider tip, by the
 * least that lets it close. That amount belongs to the ring set and not to the opening, or sheets would jump
 * while it opens. A ring set that cannot close even so is still built at the openings that work.
 */
function closing(set: Tries, opening: number, hints: Record<string, string>): { carriers: Carrier[]; pack: Packed; give: number; issues: Issue[] } | { carriers?: undefined; issues: Issue[] } {
  if (set.closes === undefined) {
    const isPlace = (x: unknown): x is number => Number.isInteger(x) && (x as number) >= 0 && (x as number) <= set.tries.length;
    set.closes = answered(['closing', set.key], isPlace, () => leastGive(set));
  }
  let issues: Issue[] | undefined;
  for (const [give, make] of set.tries.entries()) {
    if (set.closes < set.tries.length && give !== set.closes) continue;
    const pack = make();
    if (pack.status !== 'ok') { issues ??= pack.issues; continue; }
    const pose = poseOf(set, pack, opening);
    if (pose.status === 'ok') return { carriers: pose.carriers, pack, give, issues: [] };
    issues ??= pose.issues;
  }
  return { issues: issues!.map((i) => ({ ...i, hint: hints[i.code] ?? i.hint })) };
}

const poseOf = (set: Tries, pack: Packed, opening: number): PackedPose => set.poses.get(`${numberOf(pack)} ${opening}`, () => pack.pose(opening));

/**
 * Place in the list of amounts of the least that lets the ring set close, or its length when nothing does. More room helps, so what fails at one
 * amount need not be tried at a lower one: first none at all, then the middle of what is left each time.
 */
function leastGive(set: Tries): number {
  const works = (i: number, x: number): boolean => { const pack = set.tries[i](); return pack.status === 'ok' && poseOf(set, pack, x).status === 'ok'; };
  let least = 0;
  if (!works(0, CLOSING[0])) {
    let bad = 0;
    for (least = set.tries.length; least - bad > 1;) { const mid = Math.floor((bad + least) / 2); if (works(mid, CLOSING[0])) least = mid; else bad = mid; }
  }
  while (least < set.tries.length && !CLOSING.every((x) => works(least, x))) least++;
  return least;
}

/** The last few ring sets without their opening: a clip or a slider asks for the same one many times. */
interface Tries { key: string; tries: (() => Packed | Refusal)[]; poses: Shelf<PackedPose>; closes?: number; /** By place in `tries`. */ cores: { found: ReturnType<typeof coreFor> }[] }
const known = new Map<string, Tries>(), KEPT = 8;
function triesOf({ opening: _, ...request }: PackedRequest, layers: readonly DetailLayer[], relief: unknown, gives: readonly number[]): Tries {
  const key = JSON.stringify([request, relief, gives, usesCompiled()]), had = known.get(key);
  if (had) return had;
  const made: Tries = { key, cores: [], poses: new Shelf(6), tries: gives.map((give) => { let pack: Packed | Refusal | undefined; return () => (pack ??= makePacked({ ...request, opening: 0, rings: request.rings.map((r) => ({ ...r, closed: { ...r.closed, tipRadius: r.closed.tipRadius + give } })) }, layers)); }) };
  known.set(key, made);
  if (known.size > KEPT) known.delete(known.keys().next().value!);
  return made;
}


/**
 * The rounded core under the sheets: as large as fits below their roots without touching. The solver lets sheets
 * reach into its own base, which the checker rightly calls a penetration.
 */
function coreFor(request: PackedRequest, key: string, sheets: () => readonly Carrier[], raised: (c: Carrier, chart: string, u: number, v: number) => number): { carrier: Carrier; low: number } | undefined {
  const { radiusX, radiusY, height } = request.base;
  // It follows the undersides of the roots: a brim just below the outer ring, then in and up towards the inner ones.
  const low = 1.5 * height, up = 0.7 * height;
  const make = (lower: number, wide: number): Carrier | undefined => {
    const raise = HIGHEST - lower, long = low + up;
    const sections = CORE.map(([z, r]) => ({ at: (z * height + low) / long, width: 2 * r * wide * radiusX, height: 2 * r * wide * radiusY }));
    // Straight whatever the tilt: it is too wide to bend, and what it grows on may come in from the side.
    const made = makeBulk({ part: 'core', spine: [[0, 0, raise - low], [0, 0, raise], [0, 0, raise + up]], sections, up: [1, 0, 0] });
    return made.status === 'ok' ? made.carrier : undefined;
  };
  const isCore = (x: unknown): x is [number, number] | null => x === null || (Array.isArray(x) && x.length === 2 && x.every(Number.isFinite));
  const found = answered(['core', key], isCore, () => {
    const places: Vec3[] = [];
    for (const c of sheets()) for (const { id } of c.charts) for (let i = 0; i <= 24; i++) for (let j = 0; j <= 32; j++) {
      const u = i / 24, v = (j / 32) ** 2, s = c.evaluate(id, u, v), p = mad(s.point, s.normal, raised(c, id, u, v));
      if (Math.hypot(p[0], p[1]) < 1.6 * Math.max(radiusX, radiusY) && p[2] < 2 * height) places.push(p);
    }
    const clear = (c: Carrier): boolean => { const o = carrierObstacle(c); return places.every((p) => o.clearance(p) >= CORE_GAP); };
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

// ---------------------------------------------------------------- the general part

const CROWDED = 'Use fewer or narrower sheets in the ring named, make inner rings shorter or closed.belly wider, or open it more.';
const HINTS: Record<string, string> = { 'too-thick-for-bend': 'Make the sheets thinner or closed.tip wider, or curl them less.', 'tip-trapped': CROWDED, 'no-room': CROWDED, 'fit-not-converged': CROWDED, crossing: CROWDED, 'gap-too-small': 'Lower the amounts of the relief effects, or use fewer sheets.', 'relief-at-root': 'Lower the amounts of the relief effects.', 'no-core': 'Use fewer sheets, a wider radius of the rings, or another opening.' };

/**
 * What a ring gets that a part does not say about it, in the solver's millimetres. Up to three rings it is the solver's own
 * example. For more, the numbers run evenly from its first ring to the tightest that the solver takes.
 */
export function ringOf(i: number, n: number): RingRequest {
  const { rings } = defaultRequest();
  if (n <= rings.length) return rings[i];
  const [first] = rings, last = rings.at(-1)!, t = i / (n - 1), go = (a: number, b: number): number => (1 - t) * a + t * b, near = rings[Math.min(i, rings.length - 1)];
  return {
    ...near, id: `R${i}`, radius: go(first.radius, 1), attachAngle: go(first.attachAngle, last.attachAngle), angularOffset: 26 * i,
    petal: { ...near.petal, baseWidth: go(first.petal.baseWidth, 0.8) },
    closed: { ...near.closed, bellyRadius: go(first.closed.bellyRadius, 1.5), tipRadius: go(first.closed.tipRadius, 0.2) },
    schedule: { ...first.schedule, start: go(0, 0.25) },
  };
}

const OVER = { next: 1, previous: -1, none: 0 } as const;
/** Steps in which the solver gets an outline. */
const STEPS = 512;
/** The outline through the widths of a recipe: straight on before the first and after the last. */
export function outlineOf(width: readonly (readonly [number, number])[]): { widest: number; widths: number[] } {
  const x = width.map((w) => w[0]), y = width.map((w) => w[1]), through = steady(x, y);
  const at = Array.from({ length: STEPS + 1 }, (_, i) => through(Math.min(x.at(-1)!, Math.max(x[0], i / STEPS)))[0]), widest = Math.max(...at);
  return { widest, widths: at.map((w) => w / widest) };
}

/** Fields of a ring, of one sheet and of the core by what the solver calls them, whether they are lengths, and how many of its units make one of the recipe's. */
const CALLED: [RegExp, (ring: string, sheet: string) => string, boolean, number?][] = [
  [/petal\.length$/, (r) => `${r}.length`, true], [/petal\.width$/, (r) => `${r}.width`, true], [/petal\.baseWidth$/, (r) => `${r}.width at the base`, true], [/petal\.thickness$/, (r) => `${r}.thickness`, true], [/petal\.attachLength$/, (r) => `${r}.foot`, true],
  [/\]\.radius$/, (r) => `${r}.radius`, true], [/attachAngle$/, (r) => `${r}.lean`, false], [/closed\.bellyRadius$/, (r) => `${r}.closed.belly`, true], [/closed\.bellyPosition$/, (r) => `${r}.closed.at`, false], [/closed\.tipRadius$/, (r) => `${r}.closed.tip`, true],
  [/schedule$/, (r) => `${r}: start and duration`, false], [/petals\..*\.thickness$/, (_, s) => `single.${s}.thickness`, true], [/petals\./, (_, s) => `single.${s}`, false],
  [/^base\.radiusX$/, () => 'core.width', true, 2], [/^base\.radiusY$/, () => 'core.depth', true, 2], [/^base\.height$/, () => 'core.height', true], [/clearance$/, () => 'gap', true], [/^apexLean\.amount$/, () => 'lean.by', true], [/^orderExceptions/, () => 'order', false],
];

/** The general part in the words of the solver, or what of it the solver does not take, in the words and millimetres of the recipe. */
export function packingOf({ name, f }: Filled): { ok: Packing } | { ok?: undefined; issues: Issue[] } {
  const rings = f.rings as Record<string, any>[], longest = Math.max(...rings.map((r) => r.length)), scale = longest / OWN, mm = (x: number | undefined, other: number): number => (x === undefined ? other : x / scale), base = defaultRequest();
  const request: PackedRequest = {
    ...base, name, opening: f.opening, clearance: mm(f.gap, base.clearance), fit: { ...base.fit, maxOffset: PUSH },
    base: { radiusX: mm(f.core?.width, 2 * base.base.radiusX) / 2, radiusY: mm(f.core?.depth ?? f.core?.width, 2 * base.base.radiusY) / 2, height: mm(f.core?.height, base.base.height) },
    apexLean: { amount: mm(f.lean?.by, base.apexLean.amount), direction: f.lean?.towards ?? 0 },
    rings: rings.map((r, i): RingRequest => {
      const from = ringOf(i, rings.length), { widest, widths } = outlineOf(r.width), length = r.length / scale;
      return {
        id: `R${i}`, count: r.count, radius: mm(r.radius, from.radius), angularOffset: r.turn ?? from.angularOffset, attachAngle: r.lean ?? from.attachAngle, overlapDirection: OVER[r.over as keyof typeof OVER],
        petal: { length, width: widest / scale, thickness: mm(r.thickness, 0.42), baseWidth: (widths[0] * widest) / scale, attachLength: mm(r.foot, Math.min(from.petal.attachLength, 0.25 * length)), taper: 1, widths },
        closed: { bellyRadius: mm(r.closed?.belly, from.closed.bellyRadius), bellyPosition: r.closed?.at ?? from.closed.bellyPosition, tipRadius: mm(r.closed?.tip, from.closed.tipRadius), cup: r.closed?.cup ?? 0, edgeRoll: r.closed?.roll ?? 0 },
        open: { angle: r.open?.angle ?? 70, recurve: r.open?.curve ?? 40, recurveStart: r.open?.from ?? 0.45, cup: r.open?.cup ?? 20, edgeRoll: r.open?.roll ?? 0 },
        schedule: { start: r.start ?? from.schedule.start, duration: r.duration ?? Math.min(from.schedule.duration, 1 - (r.start ?? from.schedule.start)), easing: r.pace },
      };
    }),
    petals: Object.fromEntries(Object.entries(f.single as Record<string, any>).map(([id, s]) => [id, Object.fromEntries(Object.entries({
      lengthScale: s.length, widthScale: s.width, thickness: s.thickness === undefined ? undefined : s.thickness / scale, sideBias: s.bias, cup: s.cup, edgeRoll: s.roll, tipCurl: s.curl, hold: s.hold, azimuthShift: s.turn,
    }).filter(([, x]) => x !== undefined))])),
    orderExceptions: (f.order ?? []).map((o: any) => ({ above: o.above, below: o.below, sMin: o.from, sMax: o.to })),
  };
  const read = validateRequest(request);
  if (!read.ok) return { issues: read.errors.map((e): Issue => {
    const [, called, length, times = 1] = CALLED.find(([at]) => at.test(e.path)) ?? [, () => e.path, false], where = called(/^rings\[\d+\]/.exec(e.path)?.[0] ?? '', e.path.split('.')[1]), size = times * scale;
    if (length && Array.isArray(e.expected) && typeof e.observed === 'number') {
      const [lo, hi] = (e.expected as number[]).map((x) => Number((x * size).toPrecision(3))), now = Number((e.observed * size).toPrecision(4));
      return { code: 'out-of-range', message: `'${name}': ${where} can be ${lo} to ${hi} mm where the longest sheet is ${longest} mm, got ${now}.`, parts: [name], observed: now, limit: now < lo ? lo : hi, unit: 'mm' };
    }
    const names = `The sheets are ${rings.map((r, i) => `R${i}P0 to R${i}P${r.count - 1}`).join(', ')}.`;
    if (e.code === 'UNKNOWN_PETAL') return { code: 'no-such-sheet', message: `'${name}': ${where} names a sheet that is not there.`, parts: [name], hint: names };
    if (length && typeof e.expected === 'number') return { code: 'out-of-range', message: `'${name}': ${where} can be at most ${Number((e.expected * size).toPrecision(3))} mm here, got ${Number(((e.observed as number) * size).toPrecision(4))}.`, parts: [name], ...(where.endsWith('.radius') ? { hint: 'The rings sit on the core: give core.width a larger value.' } : {}) };
    if (e.code === 'SCHEDULE_OVERRUN') return { code: 'schedule-overrun', message: `'${name}': ${where} together can be at most 1, got ${Number((e.observed as number).toPrecision(3))}.`, parts: [name] };
    if (e.code === 'SAME_SHEET') return { code: 'same-sheet', message: `'${name}': in ${where}, a sheet cannot lie over itself.`, parts: [name] };
    if (e.code === 'EMPTY_INTERVAL') return { code: 'empty-interval', message: `'${name}': in ${where}, from must be below to.`, parts: [name] };
    return { code: e.code.toLowerCase().replaceAll('_', '-'), message: `'${name}': ${where} ${e.text.slice(e.path.length + 2)}.`, parts: [name] };
  }) };
  // A closed tip that the part sets is kept. Otherwise it gets as wide as the sheets need to close.
  return { ok: { request, scale, size: longest, give: rings.some((r) => r.closed?.tip !== undefined) ? [0] : GIVE, hints: HINTS, closed: { bellyRadius: 'closed.belly', tipRadius: 'closed.tip' } } };
}
