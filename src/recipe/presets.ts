// The named kinds of part that are settings of a general one: each works out the numbers a sheet, a tube or a solid is made from.
import type { DetailLayer, Vec3 } from '../contract/types.ts';
import type { Profile } from '../carriers/index.ts';
import { DEG, add, combine, cross, dot, mad, sub, unit } from '../math/vec.ts';
import { effectsOf } from './effects.ts';
import { SUNK, fadeIssues, inFrame, rootOf, shown, solidOf, uphill, walled, type Filling } from './general.ts';
import { heading, type Frame } from './place.ts';
import { GIVE, PUSH, ringOf, type Packing } from './packed.ts';
import { draw, veinField } from './relief.ts';
import { defaultRequest, type PackedRequest, type RingRequest } from '../solvers/packed/index.ts';
import { RINGS, type Filled, type FilledRecipe } from './types.ts';

export function stem({ name, on, f }: Filled, frame: Frame, { seed, look }: FilledRecipe): Filling {
  const angle = on ? f.angle : 0, { start, under } = rootOf(frame, angle, Array.isArray(f.radius) ? f.radius[0][1] : f.radius, SUNK.tube), length = f.length + under;
  let points: Vec3[], front: Vec3 | undefined;
  if (f.points) points = f.points.map((p: Vec3) => mad(frame.origin, inFrame(frame, p), 1));
  else {
    const { ahead, above } = heading(frame, angle), side = cross(ahead, above), joints = (f.joints ?? []) as { at: number; bend: number; sway: number; soft: number }[];
    const n = joints.length ? Math.min(60, Math.ceil(6 / Math.min(...joints.map((j) => j.soft)) + 6)) : 6, shake = (f.wander * 2 * look * length * 6) / n;
    const turned = (t: number, way: 'bend' | 'sway'): number => joints.reduce((sum, j) => { const x = Math.min(1, Math.max(0, (t - j.at) / j.soft + 0.5)); return sum + j[way] * x * x * (3 - 2 * x); }, f[way] * t) * DEG;
    points = [start];
    front = above;
    for (let i = 0, at = start; i < n; i++) {
      // The hidden start goes straight, so the way out of the parent is what was asked for.
      const t = Math.max(0, ((i + 0.5) / n) * length - under) / f.length, a = turned(t, 'bend'), b = turned(t, 'sway');
      at = mad(at, combine(Math.cos(a) * Math.cos(b), ahead, Math.sin(a) * Math.cos(b), above, Math.sin(b), side), length / n);
      const off = i < n - 1 ? shake * Math.min(1, t * 3) : 0, turn = 2 * Math.PI * draw(seed, name, 'way', i);
      points.push(off ? add(at, combine(off * Math.cos(turn) * draw(seed, name, 'far', i), above, off * Math.sin(turn) * draw(seed, name, 'far', i), side, 0, ahead)) : at);
    }
  }
  const own = effectsOf(f.effects), wrong = fadeIssues(name, own), effects = f.points ? own : shown(f.length, under).effects(own);
  // Which way bends go only matters where there are effects.
  const facing = own.length ? { effects, facing: front ?? uphill(frame, unit(sub(points[1], points[0]))) } : {};
  return { wrong, bare: 0, hollow: walled({ f } as Filled, f.points ? undefined : shown(f.length, under).level as (x: Profile) => Profile, frame.through), hidden: f.points ? 0 : under / length, root: Array.isArray(f.radius) ? f.radius[0][1] : f.radius, shape: { type: 'tube', spec: { part: name, points, radius: f.radius, oval: f.oval, ...facing, up: Math.abs(dot(frame.out, unit(sub(points[1], points[0])))) < 0.98 ? frame.out : frame.side } } };
}

export const body = (p: Filled, frame: Frame): Filling => solidOf(p, frame, p.f.up.some((x: number) => x) ? p.f.up : undefined);

export function leaf({ name, f }: Filled, frame: Frame, { look }: FilledRecipe): Filling {
  const narrow = f.stalkWidth || Math.min(f.width, Math.max(Math.min(0.16 * f.width, 0.8 * frame.girth), 1.5 * f.thickness));
  const { ahead, above } = heading(frame, f.angle), { start, under } = rootOf(frame, f.angle, narrow / 2, SUNK.sheet), length = f.length + under;
  const side = cross(ahead, above), r = f.roll * DEG, at = (t: number): number => (under + t * f.length) / length, stalk = at(f.stalk);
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
  const own = effectsOf(f.effects);
  return {
    wrong: fadeIssues(name, own), bare: stalk, hidden: under / length, root: narrow / 3,
    shape: { type: 'sheet', spec: {
      part: name, length, width, thickness, baseRadius: narrow / 2, tipRadius,
      base: { position: start, direction: ahead, facing: combine(Math.cos(r), above, Math.sin(r), side, 0, ahead) },
      bend: inBlade(-f.droop), sway: inBlade(f.sway), twist: inBlade(f.twist), cup: [[0, 0], [stalk, 0.2 * f.cup], [at(wide), f.cup], [1, f.cup]],
      ...(own.length ? { effects: shown(f.length, under).effects(own) } : {}),
    } },
  };
}

/** The solver's own hints name settings that a flower in a recipe does not have. */
const CROWDED = 'Use fewer or narrower petals in the ring named, make inner rings shorter, or open the flower more.';
const FLOWER_HINTS: Record<string, string> = { 'no-core': 'Use fewer petals or another opening.', 'too-thick-for-bend': CROWDED, 'tip-trapped': CROWDED, 'no-room': CROWDED, 'fit-not-converged': CROWDED, crossing: CROWDED, 'gap-too-small': 'Lower veins or the amounts of the relief effects, or use fewer petals.', 'relief-at-root': 'Lower veins or the amounts of the relief effects.' };

function flowerRequest(f: Record<string, any>): PackedRequest {
  const base = defaultRequest(), given = f.rings as Record<string, number>[] | undefined;
  const outer = base.rings[0].petal.length, wanted = given ?? RINGS;
  const rings = wanted.map((w, i): RingRequest => {
    const from = ringOf(i, wanted.length), length = outer * w.length;
    // The strip each petal stands on must leave room for its neighbours round the ring.
    const room = (1.1 * 2 * Math.PI * from.radius) / w.count;
    return {
      ...from, id: `R${i}`, count: w.count, petal: { ...from.petal, thickness: 0.42, length, width: outer * w.width, baseWidth: Math.min(from.petal.baseWidth, room, outer * w.width) },
      open: { ...from.open, angle: w.spread, recurve: w.recurve, cup: w.cup },
    };
  });
  return { ...base, rings, opening: f.opening, fit: { ...base.fit, maxOffset: PUSH } };
}

export function flower({ f }: Filled, look: number): Packing {
  const request = flowerRequest(f), scale = f.size / request.rings[0].petal.length, height = f.veins * 2 * look / scale;
  const on = (chart: string): boolean => chart === f.veinFace || (f.veinFace === 'both' && chart !== 'rim');
  const layer = (part: string, ring: RingRequest, k: number): DetailLayer => {
    const veins = veinField(f.veinCount, 0.25), h = height * k;
    return { id: `${part}:veins`, part, wavelength: ring.petal.length / f.veinCount, bound: ({ chart }) => (on(chart) ? h : 0), height: (chart, u, v) => ({ h: on(chart) ? h * veins(2 * u - 1, v) : 0, slope: [0, 0] }) };
  };
  return { request, scale, size: f.size, give: GIVE, hints: FLOWER_HINTS, ...(height ? { lines: { layer, key: [height, f.veinCount, f.veinFace] } } : {}) };
}
