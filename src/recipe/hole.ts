// A hole through a sheet, through the wall of a hollow part, or right through a solid one, or a pocket that stops inside: the
// shape that is taken away, whose side becomes the wall of the hole and whose end the floor of a pocket.
import { makeTube, type TubeSpec } from '../carriers/index.ts';
import { turnedCarrier } from '../join/turned.ts';
import type { Vec3 } from '../contract/types.ts';
import { monotone } from '../math/interpolate.ts';
import { DEG, add, combine, cross, mad, mul, sub, unit } from '../math/vec.ts';
import { heading, sagOf, type Frame } from './place.ts';
import type { ShapeResult } from './parts.ts';
import { LEAST, type Pocket } from './pocket.ts';
import type { Filled } from './types.ts';

/** How far what is taken away reaches past the faces it goes through, as a share of the hole's radius. */
const PAST = 0.5;
/** The rounding of the floor of a pocket that says nothing about it: a share of its least half width, or of its depth if that is less. */
const FLOOR = 0.25, OF_DEPTH = 0.5;
/** The rounded point of a cone that says nothing about it, as a share of the half width it begins with. */
const POINT = 0.2;
/** Places along a pocket at which its shape is given, and how far its middle stops before the deepest place, as a share of the depth. */
const ROWS = 32, SHORT = 0.02;

/** Distance of a line between two places from the middle, [0, 0]. */
function fromMiddle([ax, ay]: readonly [number, number], [bx, by]: readonly [number, number]): number {
  const x = bx - ax, y = by - ay, t = Math.min(1, Math.max(0, -(ax * x + ay * y) / (x * x + y * y || 1)));
  return Math.hypot(ax + t * x, ay + t * y);
}

export function hole(p: Filled, frame: Frame): ShapeResult {
  const { name, f } = p;
  if (f.depth !== undefined && (f.end === 'round' || f.end === 'cone' || f.sections || f.mouth || f.bend || f.sway || f.least !== undefined)) return shapedPocket(p, frame);
  const pairs = f.outline as [number, number][] | undefined, radius = pairs ? Math.max(...pairs.map((p) => Math.hypot(...p))) : f.radius * Math.max(1, f.oval), { ahead, above } = heading(frame, f.angle);
  const r = f.roll * DEG, front = combine(Math.cos(r), above, Math.sin(r), cross(ahead, above), 0, ahead), left = cross(ahead, front), slant = Math.max(0.35, Math.sin(f.angle * DEG));
  // Through a solid it starts from the middle line, and has to come out on both sides.
  const half = ((frame.from ? frame.depth + sagOf(frame, radius) : Math.max(frame.depth, frame.girth)) + radius * Math.abs(Math.cos(f.angle * DEG))) / slant + PAST * radius;
  // A pocket is measured from where its axis meets the surface, which is the place it was given.
  const mouth = mad(frame.origin, frame.out, frame.depth), depth: number | undefined = f.depth, narrow = pairs ? Math.min(...pairs.map((p, i) => fromMiddle(p, pairs[(i + 1) % pairs.length]))) : f.radius * Math.min(1, f.oval);
  const floor = (d: number): number => f.floor ?? Math.min(FLOOR * narrow, OF_DEPTH * d), corner = depth === undefined ? undefined : floor(depth);
  const up = depth === undefined ? 0 : (sagOf(frame, radius) + radius * Math.abs(Math.cos(f.angle * DEG))) / slant + PAST * radius;
  const start = mad(frame.origin, ahead, -half), end = depth === undefined ? mad(frame.origin, ahead, half) : mad(mouth, ahead, up);
  const made = makeTube({
    part: name, line: corner === undefined ? { position: start, direction: ahead, length: 2 * half } : { position: mad(mouth, ahead, corner - depth!), direction: ahead, length: Math.max(0, depth! - corner) + up }, ...(corner === undefined ? {} : { floor: corner }), facing: front, up: front, radius: pairs ? radius : f.radius, oval: pairs ? 1 : f.oval, section: pairs ? 'oval' : f.section,
    ...(f.section === 'rounded' && !pairs ? { roundness: f.roundness } : {}),
    // Seen from outside, to the left and the way the parent runs.
    ...(pairs ? { meet: { points: pairs.map(([x, y]) => mad(mad(end, front, y), left, x)), over: 1, whole: true } } : {}),
  });
  if (made.status !== 'ok') return { issues: made.issues };
  const main = turnedCarrier(made.carrier);
  const pocket: Pocket | undefined = depth === undefined ? undefined : { at: mouth, way: mul(ahead, -1), depth, narrow, floor, line: middleOf(mouth, ahead, (sagOf(frame, radius) + radius * Math.abs(Math.cos(f.angle * DEG))) / slant, radius, depth, (d) => mad(mouth, ahead, -d)), made: (d) => (d === depth ? main : hole({ ...p, f: { ...f, depth: d } }, frame).shape?.main) };
  return { shape: { main, joined: true, loose: [], layers: [], contacts: [], stalk: 0, hidden: 0, frame, root: Math.min(pairs ? radius : f.radius * Math.min(1, f.oval), frame.girth), opening: 'hole', ...(pocket ? { pocket } : {}), ...(f.round === undefined ? {} : { round: f.round }) }, issues: [] };
}

/** The middle of a pocket, from just above the surface. Its first stretch ends below its edge. */
function middleOf(mouth: Vec3, ahead: Vec3, edge: number, radius: number, depth: number, at: (deep: number) => Vec3): Vec3[] {
  const from = edge + 0.02 * depth, to = depth * (1 - SHORT);
  return [mad(mouth, ahead, 0.1 * radius), ...(from < to ? Array.from({ length: 13 }, (_, i) => at(from + ((to - from) * i) / 12)) : [at(to)])];
}

/**
 * A pocket whose section changes on the way in, that bends, or that ends round or in a cone. The tube that is taken away runs from
 * its floor out through the mouth, so it is laid out once by itself to see where its mouth comes to lie, and then put in its place.
 */
function shapedPocket(p: Filled, frame: Frame): ShapeResult {
  const { name, f } = p, depth: number = f.depth, pairs = f.outline as [number, number][] | undefined, { ahead, above } = heading(frame, f.angle), r = f.roll * DEG, front = combine(Math.cos(r), above, Math.sin(r), cross(ahead, above), 0, ahead);
  const size = pairs ? Math.max(...pairs.map((q) => Math.hypot(...q))) : f.radius as number, round = pairs ? Math.min(...pairs.map((q, i) => fromMiddle(q, pairs[(i + 1) % pairs.length]))) / size : 1;
  // ---- how wide it is on the way in: a number of the hole holds until a section says something else
  const sections = (f.sections ?? []) as Record<string, number | undefined>[], along = (key: string, own: number): ((t: number) => number) => {
    const rows = sections.filter((q) => q[key] !== undefined).map((q): [number, number] => [q.at!, q[key]!]);
    if (!rows.length) return () => own;
    if (rows[0][0] > 0) rows.unshift([0, own]);
    const fn = monotone(rows.map((q) => q[0]), rows.map((q) => q[1]), 'zero'), last = rows.at(-1)![0];
    return (t) => fn(Math.min(last, Math.max(rows[0][0], t)))[0];
  };
  const radiusAt = along('radius', size), ovalAt = along('oval', f.oval ?? 1), roundnessAt = along('roundness', f.roundness ?? 1), turnAt = along('turn', 0), { wider = 0, over = 1 } = f.mouth ?? {};
  // A funnel runs on outwards as steeply as it reaches the surface.
  const flare = (d: number): number => { const x = d / over; return x >= 1 ? 0 : wider * (x < 0 ? 1 - 2 * x : (1 - x) ** 2); }, sideOf = (d: number): number => (pairs ? round : Math.min(1, ovalAt(d / depth)));
  // ---- its end
  const last = radiusAt(1), narrow = last * sideOf(depth), cone = f.end === 'cone', tip = cone ? (f.floor ?? POINT * last) * Math.SQRT1_2 : 0;
  if (cone && !(tip > 0 && tip < 0.7 * last)) return { issues: [{ code: 'floor-too-round', message: `The point of the cone in which '${name}' ends has a rounding of ${f.floor} mm, and it begins with a radius of ${last} mm.`, parts: [name], observed: f.floor, limit: Number((0.98 * last).toFixed(3)), unit: 'mm', hint: "Lower `floor`, or use end: 'round'." }] };
  // The rounded point of a cone of 90 degrees reaches this far past the ring where it begins, as a share of the radius there.
  const past = Math.SQRT2 - 1, floor = (d: number): number => (cone ? last - tip + past * tip : f.end === 'round' ? narrow : f.floor ?? Math.min(FLOOR * narrow, OF_DEPTH * d)), corner = cone ? past * tip : floor(depth);
  const body = depth - corner, wide = size + wider, slant = Math.max(0.35, Math.sin(f.angle * DEG)), edge = (sagOf(frame, wide) + wide * Math.abs(Math.cos(f.angle * DEG))) / slant, up = edge + PAST * wide, L = body + up, mouth = mad(frame.origin, frame.out, frame.depth);
  if (!(body > 0) || (cone && depth <= floor(depth))) return { issues: [{ code: 'pocket-too-shallow', message: `A depth of ${depth} mm has no room for the end of the pocket '${name}', which is ${Number(floor(depth).toFixed(3))} mm high.`, parts: [name], at: mouth, observed: depth, limit: Number(floor(depth).toFixed(3)), unit: 'mm', hint: 'Make it deeper, or narrower at its end.' }] };
  const top = depth - floor(depth), radius = (d: number): number => (radiusAt(d / depth) + flare(d)) * (cone && d > top ? 1 - (d - top) / last : 1);
  // Level where a flat floor begins, so that the rounding beside it goes on from the wall. By the way out from the floor.
  const level = cone ? 0 : 0.01, places = [...new Set([0, ...(cone ? [0.25, 0.5, 0.75, 1].map((k) => (body - top) * k) : [level * body]), ...Array.from({ length: ROWS }, (_, i) => ((i + 1) / ROWS) * body), ...sections.map((q) => body - q.at! * depth), ...(wider ? Array.from({ length: 9 }, (_, i) => body - (over * i) / 8) : [])])].filter((s) => s >= 0 && s <= body).sort((a, b) => a - b).filter((s, i, all) => !i || s - all[i - 1] > 1e-4 * body);
  const rows = (value: (d: number) => number): [number, number][] | number => { const list = places.map((s): [number, number] => [s / L, value(body - Math.max(s, level * body))]); return list.every((q) => q[1] === list[0][1]) ? list[0][1] : [...list, [1, value(-up)]]; };
  const radii = rows(radius), lead = [Math.max(corner, cone ? last : narrow), up] as const, turns = (['bend', 'sway'] as const).filter((way) => f[way]).map((way) => ({ name: way, do: way, amount: f[way] as number, where: { along: [0, body / L] as [number, number] } }));
  // ---- where it lies: laid out from anywhere, then moved so that its middle meets the surface in the place and the way it was given
  let start: Vec3 = mad(mouth, ahead, -body), way = ahead, side = front, middle = (s: number): Vec3 => mad(mouth, ahead, s - body);
  if (turns.length) {
    const thin = 1e-3 * L, trial = makeTube({ part: name, line: { position: [0, 0, 0], direction: ahead, length: L }, facing: front, up: front, radius: thin, open: { start: true, end: true }, lead, effects: turns });
    if (trial.status !== 'ok') return { issues: trial.issues };
    const { id } = trial.carrier.charts[0], on = (s: number, u: number): Vec3 => trial.carrier.evaluate(id, u, Math.min(1, Math.max(0, s / L))).point, centre = (s: number): Vec3 => mul(add(on(s, 0), on(s, 0.5)), 0.5);
    const from = centre(body), t = unit(sub(centre(L), from)), n0 = sub(on(body, 0), from), n = unit(n0), put = (v: Vec3): Vec3 => { const [x, y, z] = [t, n, cross(t, n)].map((a) => a[0] * v[0] + a[1] * v[1] + a[2] * v[2]); return combine(x, ahead, y, front, z, cross(ahead, front)); };
    start = add(mouth, put(sub(centre(0), from)));
    way = unit(put(ahead)); side = unit(put(front));
    middle = (s) => add(mouth, put(sub(centre(s), from)));
  }
  const end = mad(mouth, ahead, up), left = cross(ahead, front), grown = radius(-up) / size, varied = !pairs && sections.some((q) => q.oval !== undefined || q.roundness !== undefined);
  const spec: TubeSpec = {
    part: name, line: { position: start, direction: way, length: L }, facing: side, up: side, lead, ...(turns.length ? { effects: turns } : {}), ...(cone ? { tip: body - top } : { floor: corner }), radius: radii,
    oval: pairs ? 1 : varied ? rows((d) => ovalAt(d / depth)) : f.oval, section: pairs ? 'oval' : f.section, twist: rows((d) => turnAt(d / depth)),
    ...(f.section === 'rounded' && !pairs ? { roundness: varied ? rows((d) => roundnessAt(d / depth)) : f.roundness } : {}),
    ...(pairs ? { meet: { points: pairs.map(([x, y]) => mad(mad(end, front, grown * y), left, grown * x)), over: 1, whole: true } } : {}),
  };
  const made = makeTube(spec);
  if (made.status !== 'ok') return { issues: made.issues };
  const main = turnedCarrier(made.carrier), { rest } = made.carrier, chart = main.charts[0].id, inAt = (v: number): number => body - rest!.at(chart, 0, v).along[0] * L;
  let low = 0, high = 1;
  for (let i = 0; i < 40; i++) { const v = (low + high) / 2; if (inAt(v) > 0) low = v; else high = v; }
  const deepest = Math.min(...Array.from({ length: 33 }, (_, i) => radius((top * i) / 32) * sideOf((top * i) / 32)));
  const pocket: Pocket = {
    at: mouth, way: mul(ahead, -1), depth, narrow, floor, made: (d) => (d === depth ? main : shapedPocket({ ...p, f: { ...f, depth: d } }, frame).shape?.main),
    line: middleOf(mouth, ahead, edge, wide, depth, (d) => (d <= body ? middle(body - d) : mad(start, way, body - d))),
    shaped: { mouth: low, inwards: mul(way, -1), least: f.least ?? LEAST, steep: Math.sin(f.angle * DEG), inAt },
  };
  return { shape: { main, joined: true, loose: [], layers: [], contacts: [], stalk: 0, hidden: 0, frame, root: Math.min(deepest, frame.girth), opening: 'hole', pocket, ...(f.round === undefined ? {} : { round: f.round }) }, issues: [] };
}
