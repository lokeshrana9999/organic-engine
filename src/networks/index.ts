// Networks: sets of lines and stamps on the surface of a part, as a field from 0 to 1 and as a wish for a finer mesh.
//
// A sheet is its flat pattern, so distances there are measured flat, on each face by itself. On a closed shape they are measured
// straight through space from the surface point to the line, which lies on the surface: beside a line, where it matters, that is
// the way along the surface as well. Neither knows of a mesh.
//
// Lines after vendor/study/botanical/core/veins.js and curves.js, stamps after vendor/study/clay/core/profiles.js and support.js.
import type { Carrier, RestShape, Vec3 } from '../contract/types.ts';
import { signedUnit } from '../../vendor/study/botanical/core/hash.js';
import { fade } from '../fields/regions.ts';
import { refuse, type Field, type Spot } from '../fields/field.ts';
import { steady } from '../math/interpolate.ts';
import { DEG, dot, len, unit } from '../math/vec.ts';
import { curveOf, curveThrough, Finder, inner, minus, mixed, size, type Curve, type Near, type Point } from './curve.ts';
import { DEFAULT_COUNT, type Branches, type Change, type Line, type Lines, type NetworkSpec, type Path, type Stamps } from './spec.ts';

export * from './spec.ts';
export { curveThrough, nearOn, type Curve } from './curve.ts';

/** Heights of lines that meet are put together by this power, which rounds the corner between them. */
const MEET = 6;
/** Side lines start on the crest of the main one a little low and wide, in widths of the main line. */
const ROOT = 0.72, RISE = 1, FLARE = 0.6, FLARED = 1.6;
/** Share of its length over which a side line fades out at its free end, and a line that is drawn at each end. */
const TAIL = 0.3, SOFT_END = 0.12;
/** How far lines on the left stand before their places and those on the right behind, in spacings. */
const STAGGER = 0.13;
/** Stretch of the main line that side lines leave from. */
const STARTS = [0.02, 0.82] as const;
/** Steps of the way of a side line, from the main line to the far edge. */
const STEPS = 48;
/** How much longer mesh edges may get for every mm further away from a line. */
const WIDEN = 0.7;

type Side = 'front' | 'back';
/** One line or stamp. */
export interface Strand {
  name: string;
  curve: Curve;
  /** On a sheet: the face it lies on, or both of them and the rim. */
  face?: Side;
  /** Width and height by the way along, each with its slope. */
  width(s: number): [number, number];
  height(s: number): [number, number];
  /** The two again as numbers for the compiled library, with how far along its line the curve begins. */
  numbers: readonly [width: readonly number[], height: readonly number[], before: number];
  widest: number;
  /** A stamp instead of a line. */
  stamp?: { shape: 'dot' | 'ring'; band: number };
}
export interface Network { name: string; edges: number; strands: Strand[]; field: Field; /** For the compiled library. */ list: readonly number[]; /** Edge length wanted at a place, or Infinity. */ edgeAt(spot: Spot): number; narrowest: { name: string; width: number } | undefined }

// ---------------------------------------------------------------- the ground lines are drawn on

interface Ground {
  on: RestShape;
  /** A place by its shares: on a sheet mm on the flat pattern, else a point of the surface and which way that faces. */
  place(along: number, across: number): { at: Point; out?: Point };
  carrier?: Carrier;
}

function groundOf(on: RestShape, carrier: Carrier | undefined): Ground {
  if (on.sheet) return { on, place: (along, across) => ({ at: [along * on.length, across * on.wide] }) };
  if (!carrier) throw new Error('Lines on a closed shape need the shape itself.');
  const chart = carrier.charts[0].id;
  return { on, carrier, place: (along, around) => { const { point, normal } = carrier.evaluate(chart, turnOf(around / 360), stationOf(on, chart, along)); return { at: point, out: normal }; } };
}
const turnOf = (x: number): number => { const t = x - Math.floor(x); return t === 1 ? 0 : t; };

/** Address along a closed shape of a share of its length. */
function stationOf(on: RestShape, chart: string, along: number): number {
  let a = 0, b = 1;
  for (let i = 0; i < 52; i++) { const m = (a + b) / 2; if (on.at(chart, 0, m).along[0] < along) a = m; else b = m; }
  return (a + b) / 2;
}

/** A smooth path through places written as shares, on the ground. */
function pathOn(ground: Ground, points: Path, step: number, closed: boolean, name: string): Curve {
  const { on } = ground, k = on.sheet ? on.wide : on.wide / 360;
  for (const [x, y] of points) if (!(x >= 0 && x <= 1) || (on.sheet && !(Math.abs(y) <= 1))) refuse(on, 'bad-place', `${name}: [${x}, ${y}] lies off '${on.part}'. Places along go from 0 to 1${on.sheet ? ', and across from -1 to 1' : ''}.`);
  let ends = points.map(([x, y]) => [x * on.length, y * k]);
  // Round a closed shape the way on is the shorter one.
  if (closed) { const last = [...ends[0]]; if (!on.sheet) { const turns = (ends.at(-1)![1] - last[1]) / on.wide; last[1] += Math.sign(turns) * Math.round(Math.abs(turns)) * on.wide; } ends = [...ends, last]; }
  const flat = curveThrough(ends, step, closed);
  if (on.sheet) return flat;
  // Points of the rounded middle can stray a hair past the ends.
  const all = flat.at.map(([x, y]) => ground.place(Math.min(1, Math.max(0, x / on.length)), y / k));
  return curveOf(all.map((p) => p.at), closed, all.map((p) => p.out!));
}

type Along = { at: (s: number) => [number, number]; numbers: readonly number[] };
const steadyWidth = (width: number, taper: number, length: number, flare = 0, over = 0): Along => {
  const slope = length > 0 ? (-width * taper) / length : 0;
  return { numbers: [width, slope, flare, over], at: (s) => {
    const w = width + slope * s;
    if (!(flare && s < over)) return [w, slope];
    const [f, f1] = fade(s / over);
    return [w * (1 + flare * (1 - f)), slope * (1 + flare * (1 - f)) - (w * flare * f1) / over];
  } };
};
/** Height by the way along: `rise` mm to get up from the crest it starts on, and a soft end over `before` and `after` mm. */
const steadyHeight = (height: number, length: number, { rise = 0, before = 0, after = 0 }: { rise?: number; before?: number; after?: number }): Along => ({ numbers: [height, length, ROOT, rise, before, after], at: (s) => {
  let h = height, h1 = 0;
  const by = ([f, f1]: readonly number[], k: number): void => { h1 = h1 * f + h * f1 * k; h *= f; };
  if (rise && s < rise) { const [f, f1] = fade(s / rise); by([ROOT + (1 - ROOT) * f, (1 - ROOT) * f1], 1 / rise); }
  if (before && s < before) by(fade(s / before), 1 / before);
  if (after && length - s < after) by(fade((length - s) / after), -1 / after);
  return [h, h1];
} });
/** Width and height of a strand whose curve begins `before` mm along its line. */
const sized = (width: Along, height: Along, before = 0): Pick<Strand, 'width' | 'height' | 'numbers'> => ({ width: (s) => width.at(before + s), height: (s) => height.at(before + s), numbers: [width.numbers, height.numbers, before] });

// ---------------------------------------------------------------- the three kinds

const pick = (changes: Readonly<Record<string, Change>> | undefined, known: readonly string[], on: RestShape, network: string): ((name: string) => Change) => {
  for (const name of Object.keys(changes ?? {})) if (!known.includes(name)) refuse(on, 'no-such-line', `Network '${network}' has no line '${name}' to change.`, { hint: known.length ? `It has ${known.length > 12 ? `${known.slice(0, 4).join(', ')} to ${known.at(-1)}` : known.join(', ')}.` : 'It has none.' });
  return (name) => changes?.[name] ?? {};
};
const numbered = (side: string, i: number): string => `${side}${String(i + 1).padStart(2, '0')}`;

function branches(ground: Ground, net: Branches, network: string, seed: number): Strand[] {
  const { on, carrier } = ground, [from, to] = net.along ?? [0, 1], sides = (['left', 'right'] as const).filter((s) => net.sides === 'both' || net.sides === s);
  const [first, last] = net.starts ?? STARTS, room = (last - first) * (to - from) * on.length, count = net.spacing ? Math.max(1, Math.floor(room / net.spacing + 1e-9)) : (net.count ?? DEFAULT_COUNT), gap = net.spacing ?? room / Math.max(1, count);
  const mains = (net.mainWidth ?? 1.6 * net.width) > 0 ? ['main'] : [], names = sides.flatMap((s) => Array.from({ length: count }, (_, i) => numbered(s === 'left' ? 'L' : 'R', i)));
  const changed = pick(net.change, [...mains, ...names], on, network), out: Strand[] = [];
  const main = changed('main'), wide = main.width ?? net.mainWidth ?? 1.6 * net.width, shown = mains.length && !main.hide, step = Math.min(on.length / 200, 2 * net.width);
  if (shown) {
    const end = from + (to - from) * (main.reach ?? 1), curve = pathOn(ground, [[from, on.sheet ? 0 : net.around], [end, on.sheet ? 0 : net.around]], step, false, `Network '${network}'`);
    out.push({ name: 'main', curve, widest: wide, ...sized(steadyWidth(wide, net.taper, curve.length), steadyHeight(main.height ?? net.mainHeight, curve.length, { before: from > 0 ? SOFT_END * curve.length : 0, after: SOFT_END * curve.length })) });
  }
  const angles = typeof net.angle === 'number' ? undefined : net.angle, spread = angles && steady(angles.map((r) => r[0]), angles.map((r) => r[1]));
  for (const side of sides) for (let i = 0; i < count; i++) {
    const name = numbered(side === 'left' ? 'L' : 'R', i), own = changed(name), key = `${on.part}/${network}/${name}`, stray = (what: string): number => net.vary * signedUnit(seed, key, what);
    if (own.hide) continue;
    const at = from + (first * (to - from)) + ((i + 0.5 + (sides.length > 1 ? (side === 'left' ? -STAGGER : STAGGER) : 0) + 0.4 * stray('place')) * gap + (own.shift ?? 0)) / on.length;
    if (!(at > 0 && at < 1)) refuse(on, 'bad-place', `Line '${name}' of network '${network}' would start at ${at.toFixed(3)} of the length, off '${on.part}'.`, { hint: 'Shift it less, or move `starts`.' });
    const angle = own.angle ?? Math.min(179, Math.max(1, (spread ? spread(count > 1 ? i / (count - 1) : 0)[0] : (net.angle as number)) + 8 * stray('angle'))), turn = own.curve ?? Math.min(1, Math.max(-1, net.curve * (1 + 0.6 * stray('curve'))));
    const curve = on.sheet ? marchFlat(on, side, at, angle, turn, own.reach ?? net.reach) : marchRound(on, carrier!, side, at, net.around, angle, turn, own.reach ?? net.reach);
    if (curve.length < 1e-6) refuse(on, 'bad-place', `Line '${name}' of network '${network}' has no room on '${on.part}'.`, { hint: 'Hide it, or move `starts`.' });
    const width = own.width ?? net.width, start = shown ? wide * (1 - net.taper * Math.min(1, (at - from) / (to - from))) : 0, edge = (own.reach ?? net.reach) >= 1;
    out.push({
      name, curve, widest: width * (shown ? 1 + FLARE : 1), ...sized(
        steadyWidth(width, net.taper, curve.length, shown ? FLARE : 0, FLARED * start),
        steadyHeight(own.height ?? net.height, curve.length, { rise: RISE * start, before: shown ? 0 : SOFT_END * curve.length, after: edge ? 0 : TAIL * curve.length }),
      ),
    });
  }
  return out;
}

/** The way of a side line over the flat pattern of a sheet, until it has gone `reach` of the way from the middle line to the outline. */
function marchFlat(on: RestShape, side: 'left' | 'right', at: number, angle: number, turn: number, reach: number): Curve {
  const sign = side === 'left' ? 1 : -1, look = (u: number, v: number) => on.at('front', u, v);
  let [u, v] = [0.5, stationOf({ ...on, at: (c, _, w) => on.at(c, 0.5, w) }, 'front', at)];
  // The distance from the outline is at most half the row, so this runs from 0 on the middle line to 1 on the outline.
  const share = (p: ReturnType<typeof look>): number => { const a = Math.abs(p.across[0]); return a / (a + Math.max(0, p.edge[0]) || 1); };
  const row = look(u, v).edge[0] * 2, step = Math.max(row, 1e-3) / STEPS, points: Point[] = [];
  const slope = (x: number, y: number): [number, number] => {
    const p = look(x, y), q = Math.min(1, share(p)), a = angle * DEG * (1 - turn * q * q), dx = Math.cos(a), dy = sign * Math.sin(a), L = on.length;
    const [xu, xv, yu, yv] = [p.along[1] * L, p.along[2] * L, p.across[1], p.across[2]], j = xu * yv - xv * yu;
    return [(yv * dx - xv * dy) / j, (xu * dy - yu * dx) / j];
  };
  const inside = (x: number): number => Math.min(1 - 1e-4, Math.max(1e-4, x)), spot = (x: number, y: number): Point => { const p = look(x, y); return [p.along[0] * on.length, p.across[0]]; };
  points.push(spot(u, v));
  for (let i = 0; i < 40 * STEPS; i++) {
    const [a, b] = slope(u, v), [c, d] = slope(inside(u + 0.5 * step * a), inside(v + 0.5 * step * b));
    if (![a, b, c, d].every(Number.isFinite)) break;
    const go = (t: number): [number, number] => [inside(u + t * step * c), inside(v + t * step * d)], next = go(1);
    if (share(look(...next)) >= reach) {
      let lo = 0, hi = 1;
      for (let k = 0; k < 40; k++) { const m = (lo + hi) / 2; if (share(look(...go(m))) >= reach) hi = m; else lo = m; }
      points.push(spot(...go(lo)));
      break;
    }
    const before = points.at(-1)!;
    [u, v] = next;
    points.push(spot(u, v));
    if (size(minus(points.at(-1)!, before)) < 0.05 * step) break;
  }
  return curveOf(points);
}

/** The same around a closed shape, until it has gone `reach` of the way to the far side. */
function marchRound(on: RestShape, carrier: Carrier, side: 'left' | 'right', at: number, around: number, angle: number, turn: number, reach: number): Curve {
  const chart = carrier.charts[0].id, sign = side === 'left' ? 1 : -1, half = reach / 2;
  let u = around / 360, v = stationOf(on, chart, at);
  const start = u, end = stationOf(on, chart, 1), look = (x: number, y: number) => carrier.evaluate(chart, turnOf(x), Math.min(1, Math.max(0, y)));
  const step = Math.max(1e-3, (len(look(u, v).du) * 0.5) / STEPS), first = look(u, v), points: Point[] = [first.point], out: Point[] = [first.normal];
  const slope = (x: number, y: number): [number, number] => {
    const { du, dv } = look(x, y), q = Math.min(1, Math.abs(x - start) * 2), a = angle * DEG * (1 - turn * q * q), ahead = unit(dv);
    // The way around, square to the way along.
    const flat = du.map((d, i) => d - dot(du, ahead) * ahead[i]) as unknown as Vec3, wide = len(flat), w = Math.sin(a) * sign / wide;
    return [w, (Math.cos(a) - w * dot(du, ahead)) / len(dv)];
  };
  for (let i = 0; i < 40 * STEPS; i++) {
    const [a, b] = slope(u, v), [c, d] = slope(u + 0.5 * step * a, v + 0.5 * step * b);
    if (![a, b, c, d].every(Number.isFinite)) break;
    const t = Math.min(1, (half - Math.abs(u - start)) / Math.max(1e-300, Math.abs(step * c)), step * d > 0 ? (end - v) / (step * d) : d < 0 ? v / (-step * d) : 1);
    u += t * step * c; v += t * step * d;
    if (t > 1e-6) { const p = look(u, v); points.push(p.point); out.push(p.normal); }
    if (t < 1) break;
  }
  return curveOf(points, false, out);
}

function lines(ground: Ground, net: Lines, network: string): Strand[] {
  return Object.entries(net.lines).filter(([, l]) => !l.hide).flatMap(([name, l]): Strand[] => {
    const width = l.width ?? net.width, step = Math.min(ground.on.length / 100, 2 * width), called = `Line '${name}' of network '${network}'`;
    const parts = l.onward ? over(ground, l, step, called) : [{ curve: pathOn(ground, l.points, step, l.closed, called), face: undefined, before: 0, whole: 0 }];
    return parts.map(({ curve, face, before, whole }) => {
      const long = whole || curve.length, end = l.closed || l.ends === 'full' ? 0 : SOFT_END * long;
      // Where a line starts or stops at an end of the shape itself it doesn't fade: there is no more surface to fade on.
      const free = (p: readonly [number, number] | undefined): boolean => !!p && p[0] > 0 && p[0] < 1;
      const w = steadyWidth(width, l.taper, long), h = steadyHeight(l.height, long, { before: free(l.points[0]) ? end : 0, after: free((l.onward ?? l.points).at(-1)) ? end : 0 });
      return { name, curve, ...(face ? { face } : {}), widest: width, ...sized(w, h, before) };
    });
  });
}

/** A line that goes from the front over the rim to the back: one curve on each face, which cross the outline in the same place. */
function over(ground: Ground, l: Line, step: number, name: string): { curve: Curve; face: Side; before: number; whole: number }[] {
  const { on } = ground;
  if (on.sharp) refuse(on, 'no-faces', `${name}: '${on.part}' has a sharp edge, which no line runs over.`);
  const mm = (p: Path): Point[] => p.map(([x, y]) => [x * on.length, y * on.wide]), front = mm(l.points), back = mm(l.onward!);
  pathOn(ground, [...l.points, ...l.onward!], step, false, name);
  // The nearest place of the outline: the way there from the front, and on from there on the back, is as short as it gets.
  const rim = (u: number): Point => { const p = on.at('rim', turnOf(u), 0.5); return [p.along[0] * on.length, p.across[0]]; }, way = (u: number): number => { const p = rim(u); return size(minus(p, front.at(-1)!)) + size(minus(p, back[0])); };
  let best = 0;
  for (let i = 1; i < 512; i++) if (way(i / 512) < way(best)) best = i / 512;
  let lo = best - 1 / 512, hi = best + 1 / 512;
  for (let i = 0; i < 60; i++) { const a = lo + (hi - lo) * 0.382, b = lo + (hi - lo) * 0.618; if (way(a) <= way(b)) hi = b; else lo = a; }
  const cross = rim((lo + hi) / 2), before = curveThrough([...front, cross], step), after = curveThrough([cross, ...back], step), whole = before.length + after.length;
  // Each runs on straight past the outline, so that its end does not show there.
  const spare = 2 * (l.width ?? 1) + step, past = (p: Point, way: Point, k: number): Point => p.map((x, i) => x + k * way[i]);
  const long = curveOf([...before.at, past(cross, before.way.at(-1)!, spare)]), early = curveOf([past(cross, after.way[0], -spare), ...after.at]);
  return [{ curve: long, face: 'front', before: 0, whole }, { curve: early, face: 'back', before: before.length - early.s[1], whole }];
}

function stamps(ground: Ground, net: Stamps, network: string): Strand[] {
  const { on } = ground, called = `Network '${network}'`, path = pathOn(ground, net.points, Math.min(on.length / 100, net.width / 2), net.closed, called), { length } = path;
  const alone = net.points.length === 1 || (net.count === undefined && net.spacing === undefined);
  const places = net.points.length === 1 ? [0] : alone ? undefined : net.spacing ? Array.from({ length: Math.floor(length / net.spacing + 1e-9) + (net.closed ? 0 : 1) }, (_, i) => i * net.spacing!) : Array.from({ length: net.count! }, (_, i) => (length * i) / Math.max(1, net.closed ? net.count! : net.count! - 1));
  const at = places ?? net.points.map((p) => pathOn(ground, [p], 1, false, called)), changed = pick(net.change, at.map((_, i) => numbered('S', i)), on, network);
  return at.flatMap((place, i): Strand[] => {
    const name = numbered('S', i), own = changed(name), width = own.width ?? net.width, s = typeof place === 'number' ? place + (own.shift ?? 0) : 0;
    if (own.hide) return [];
    if (s < 0 || s > length + 1e-9) refuse(on, 'bad-place', `Stamp '${name}' of network '${network}' would lie past the end of its path.`, { hint: 'Shift it less.' });
    const found = path.s.findIndex((x) => x >= s), k = found < 0 ? path.at.length - 1 : found, t = k ? (s - path.s[k - 1]) / (path.s[k] - path.s[k - 1]) : 0, onPath = (list: readonly Point[]): Point => (k ? mixed(list[k - 1], list[k], t) : list[0]);
    const curve = typeof place === 'number' ? curveOf([onPath(path.at)], false, path.out && [onPath(path.out)]) : place;
    return [{ name, curve, widest: width, ...sized(steadyWidth(width, 0, 0), steadyHeight(own.height ?? 1, 0, {})), stamp: { shape: net.shape, band: net.band } }];
  });
}

/** Refuses what would not show at all because it lies beside the outline of a sheet. A line may well run on past the edge. */
function onSheet(on: RestShape, strands: readonly Strand[], network: string): void {
  const n = 128, round: [number, number][] = [0, 1, 2, 3].flatMap((side) => Array.from({ length: n }, (_, i): [number, number] => { const t = i / n, [u, v] = [[0, t], [t, 1], [1, 1 - t], [1 - t, 0]][side], p = on.at('front', u, v); return [p.along[0] * on.length, p.across[0]]; }));
  const inside = ([x, y]: Point): boolean => round.reduce((odd, [ax, ay], i) => { const [bx, by] = round[(i + 1) % round.length]; return (ay > y) !== (by > y) && x < ax + ((y - ay) / (by - ay)) * (bx - ax) ? !odd : odd; }, false);
  const near = ([x, y]: Point, d: number): boolean => round.some(([a, b]) => Math.hypot(a - x, b - y) < d);
  for (const s of strands) if (!s.curve.at.some((p) => inside(p) || near(p, s.widest / 4))) {
    const [x, y] = s.curve.at[0], there = Math.max(0, ...round.filter(([a, b]) => Math.abs(a - x) < on.length / n && b * y >= 0).map(([, b]) => Math.abs(b))) / on.wide;
    refuse(on, 'bad-place', `${s.stamp ? 'Stamp' : 'Line'} '${s.name}' of network '${network}' lies beside the outline of '${on.part}'. At ${(x / on.length).toFixed(2)} of the length the edge is at about ${(Math.sign(y) * there).toFixed(2)} across.`, { hint: 'Across is a share of the widest half width, not of the width at that place.' });
  }
}

// ---------------------------------------------------------------- the field

/** Height of one strand where a point lies `near` it, as a share, with its slope in space. */
function rise(strand: Strand, near: Near): { h: number; slope: number[] } | undefined {
  const [w, w1] = strand.width(near.s), [top, top1] = strand.height(near.s), half = w / 2;
  if (strand.stamp?.shape === 'ring') {
    const band = strand.stamp.band * half, away = near.d - (half - band / 2), r = (2 * away) / band, k = 1 - r * r;
    return k > 0 ? { h: top * k * k, slope: near.off.map((x) => (-8 * top * k * r * x) / band) } : undefined;
  }
  const r = near.d / half, k = 1 - r * r;
  if (!(k > 0)) return undefined;
  if (strand.stamp) return { h: top * k * k * k, slope: near.off.map((x) => (-6 * top * k * k * r * x) / half) };
  const across = (-4 * top * k * r) / half, along = top1 * k * k + (2 * top * k * r * r * w1) / half;
  return { h: top * k * k, slope: near.off.map((x, i) => across * x + along * near.on[i]) };
}

const NONE = [0, 0, 0, NaN, NaN, NaN] as const;

/** A network on a part at rest. A closed shape has to be given itself. */
export function makeNetwork(on: RestShape, name: string, net: NetworkSpec, seed: number, carrier?: Carrier): Network {
  const ground = groundOf(on, carrier), strands = net.make === 'branches' ? branches(ground, net, name, seed) : net.make === 'lines' ? lines(ground, net, name) : stamps(ground, net, name);
  if (on.sheet && net.make !== 'branches') onSheet(on, strands, name);
  // Near enough to a line, a longer edge than wanted could still jump over it.
  const reach = strands.map((s) => 1.5 * s.widest), finder = strands.length ? new Finder(strands.map((s) => s.curve), reach) : undefined;
  const point = (spot: Spot): Point => (on.sheet ? [spot.rest.along[0] * on.length, spot.rest.across[0]] : spot.surface.point);
  /** How much of a strand counts at a place: on a sheet the lines of one face go over to those of the other around the rim. */
  const share = (s: Strand, { chart, v }: Spot): [number, number] => {
    if (!s.face) return [1, 0];
    if (chart === 'front' || chart === 'back') return [chart === s.face ? 1 : 0, 0];
    const [f, f1] = fade(v);
    return s.face === 'back' ? [f, f1] : [1 - f, -f1];
  };
  /** A line shows only on the side of a thin shape that it lies on. */
  const sameSide = (s: Strand, near: Near, spot: Spot): number => {
    const { out } = s.curve;
    if (!out) return 1;
    const n = mixed(out[near.piece], out[Math.min(near.piece + 1, out.length - 1)], near.t);
    return fade(2 * dot(n as unknown as Vec3, spot.surface.normal))[0];
  };
  const at = (spot: Spot): readonly [number, number, number] => {
    const found = finder?.near(point(spot));
    if (!found?.size) return [0, 0, 0];
    // The two faces of one line that goes over the rim are one height; different lines meet by the power.
    const heights = new Map<string, [number, number, number]>();
    for (const [i, near] of [...found].sort((a, b) => a[0] - b[0])) {
      const s = strands[i], got = rise(s, near), [k, kv] = share(s, spot), same = got ? sameSide(s, near, spot) : 0;
      if (!got || !(k * same)) continue;
      const slope = on.sheet
        ? [1, 2].map((d) => got.slope[0] * spot.rest.along[d] * on.length + got.slope[1] * spot.rest.across[d])
        : [inner(got.slope, spot.surface.du), inner(got.slope, spot.surface.dv)];
      const [h, hu, hv] = heights.get(s.name) ?? [0, 0, 0];
      heights.set(s.name, [h + k * same * got.h, hu + k * same * slope[0], hv + k * same * slope[1] + kv * got.h]);
    }
    const all = [...heights.values()].filter(([h]) => h > 0);
    if (all.length < 2) return all[0] ?? [0, 0, 0];
    const top = Math.max(...all.map(([h]) => h)), sum = all.reduce((t, [h]) => t + (h / top) ** MEET, 0), h = top * sum ** (1 / MEET);
    const by = (d: 1 | 2): number => all.reduce((t, x) => t + (x[0] / h) ** (MEET - 1) * x[d], 0);
    return [h, by(1), by(2)];
  };
  const tallest = Math.max(0, ...strands.map((s) => heightOf(s))), slim = strands.reduce<Strand | undefined>((a, b) => (a && narrow(a) <= narrow(b) ? a : b), undefined);
  const list = [+on.sheet, on.length, net.edges, strands.length], names = [...new Set(strands.map((s) => s.name))], flat = (points: readonly Point[] = []): number[] => [points.length, ...points.flatMap((p) => [p[0], p[1], p[2] ?? 0])];
  strands.forEach(({ name: line, curve: { at: places, way, s, out }, face, stamp, numbers: [width, height, before] }, i) => {
    list.push(names.indexOf(line), ...flat(places), ...flat(way), s.length, ...s, ...flat(out), face === 'front' ? 0 : face === 'back' ? 1 : 2, stamp ? (stamp.shape === 'ring' ? 2 : 1) : 0, stamp?.band ?? 0, before, ...width, ...height, reach[i]);
  });
  return {
    name, edges: net.edges, strands, list, narrowest: slim && { name: slim.name, width: narrow(slim) },
    field: { list: [16, ...list], bound: tallest * Math.max(1, strands.length) ** (1 / MEET), feature: slim ? narrow(slim) : Infinity, smooth: false, at: (spot) => { const [h, hu, hv] = at(spot); return [h, hu, hv, NONE[3], NONE[4], NONE[5]]; } },
    edgeAt: (spot) => {
      if (!net.edges || !finder) return Infinity;
      let least = Infinity;
      for (const [i, near] of finder.near(point(spot))) {
        const s = strands[i], w = s.width(near.s)[0];
        if (!(share(s, spot)[0] > 0) || near.d > reach[i]) continue;
        least = Math.min(least, narrowAt(s, w) / net.edges + WIDEN * Math.max(0, near.d - w / 2));
      }
      return least;
    },
  };
}
const narrowAt = (s: Strand, w: number): number => (s.stamp?.shape === 'ring' ? (w * s.stamp.band) / 2 : w);
const narrow = (s: Strand): number => narrowAt(s, Math.min(s.width(0)[0], s.width(s.curve.length)[0]));
const heightOf = (s: Strand): number => Math.max(...Array.from({ length: 33 }, (_, i) => s.height((s.curve.length * i) / 32)[0]));
