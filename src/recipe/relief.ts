// Raised detail described by a pattern and a height. Every layer is smooth, seeded, and fades to
// nothing before ends, rims and joins by itself, so an agent cannot tear the surface with it.
import type { Carrier, DetailLayer, Vec3 } from '../contract/types.ts';
import { awayFrom, spotOn } from '../fields/index.ts';
import type { ReliefSpec } from './types.ts';

/** A place that relief has to stay away from: nothing within `clear` mm, full height past twice that. */
export interface Quiet { at: Vec3; clear: number }

const TAU = 2 * Math.PI;
/** The fade of the patterns below. Its second derivative jumps, so new fields use `fade` in src/fields; changing it here would change old meshes. */
const step = (x: number): number => { const t = Math.min(1, Math.max(0, x)); return t * t * (3 - 2 * t); };

/** Seeded number in 0..1 for a name, the same on every machine. */
export function draw(seed: number, ...names: (string | number)[]): number {
  let h = (seed ^ 0x9e3779b9) >>> 0;
  for (const c of names.join('\u0000')) h = Math.imul(h ^ c.codePointAt(0)!, 0x01000193) >>> 0;
  h = Math.imul(h ^ (h >>> 16), 0x85ebca6b) >>> 0;
  h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35) >>> 0;
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

/** Midrib and side veins on a face, 0..1. `q` runs from -1 to 1 across, `v` from base to tip. */
export function veinField(count: number, stalk: number): (q: number, v: number) => number {
  return (q, v) => {
    const a = Math.abs(q), t = (v - stalk) / (1 - stalk);
    if (t <= 0) return 0;
    const rib = Math.exp(-((a / 0.09) ** 2)), wave = Math.cos(TAU * (t * count - 0.35 * count * a * 0.6));
    const side = 0.55 * step((wave - 0.35) / 0.65) * step(a / 0.12);
    return Math.max(rib * (1 - 0.4 * t), side) * step(t / 0.12) * step((1 - v) / 0.12) * step((1 - a) / 0.25);
  };
}

/** Smooth seeded bumps, periodic in u, between -1 and 1. */
function bumpField(seed: number, name: string, around: number, along: number): (u: number, v: number) => number {
  const at = (i: number, j: number): number => 2 * draw(seed, name, ((i % around) + around) % around, j) - 1;
  return (u, v) => {
    const x = u * around, y = v * along, i = Math.floor(x), j = Math.floor(y), a = step(x - i), b = step(y - j);
    return (1 - b) * ((1 - a) * at(i, j) + a * at(i + 1, j)) + b * ((1 - a) * at(i, j + 1) + a * at(i + 1, j + 1));
  };
}

/** Whether a layer is on a face of a sheet. lower and upper are older words for back and front. */
const shows = (chart: string, side: string | undefined): boolean => (chart === 'back' ? side !== 'upper' && side !== 'front' : chart === 'front' && side !== 'lower' && side !== 'back');

export function reliefLayer(spec: ReliefSpec, index: number, carrier: Carrier, seed: number, strength: number, quiet: readonly Quiet[], stalk = 0): DetailLayer {
  const { part, charts } = carrier, top = spec.height * strength, [girth, length] = charts[0].restSize, sheet = carrier.kind === 'sheet';
  const id = `${part}:${spec.pattern}:${index}`, ends = (v: number): number => step(v / 0.08) * step((1 - v) / 0.08);
  let field: (chart: string, u: number, v: number) => number, wavelength: number;
  if (spec.pattern === 'veins') {
    const veins = veinField(spec.count, stalk);
    field = (chart, u, v) => (shows(chart, spec.side) ? veins(1 - 2 * u, v) : 0);
    wavelength = length / spec.count;
  } else if (spec.pattern === 'ribs') {
    field = (_, u, v) => Math.cos(TAU * spec.count * u) * ends(v);
    wavelength = girth / spec.count;
  } else if (spec.pattern === 'rings') {
    field = (_, u, v) => step((Math.cos(TAU * spec.count * v) - 0.6) / 0.4) * ends(v);
    wavelength = length / spec.count / 3;
  } else {
    const cells = (mm: number): number => Math.max(3, Math.round((mm * spec.count) / 100));
    const bumps = bumpField(seed, id, cells(girth), cells(length));
    field = sheet
      ? (chart, u, v) => (!shows(chart, spec.side) ? 0 : bumps(u, v) * ends(v) * step((1 - Math.abs(1 - 2 * u)) / 0.2) * step((v - stalk) / 0.1))
      : (_, u, v) => bumps(u, v) * ends(v);
    wavelength = 100 / spec.count;
  }
  // On a hollow part it lies on the outside.
  const all = field, outside = charts[0].id;
  if (carrier.rest?.open) field = (chart, u, v) => (chart === outside ? all(chart, u, v) : 0);
  const away = quiet.map((q) => awayFrom(carrier, { ...q, ease: (t) => [step(t), 0, 0] }));
  const h = (chart: string, u: number, v: number): number => {
    const raw = top * field(chart, u, v);
    if (!raw || !quiet.length) return raw;
    const spot = spotOn(carrier, chart, u, v);
    return away.reduce((x, q) => x * q.at(spot)[0], raw);
  };
  const slope = (f: (x: number) => number, x: number): number => { const a = Math.max(0, x - 1e-5), b = Math.min(1, x + 1e-5); return (f(b) - f(a)) / (b - a); };
  return {
    id, part, wavelength,
    height: (chart, u, v) => { const at = h(chart, u, v); return { h: at, get slope() { return [slope((x) => h(chart, x, v), u), slope((x) => h(chart, u, x), v)] as const; } }; },
    ...(quiet.length ? { asked: (chart: string, u: number, v: number) => ({ h: top * field(chart, u, v) }) } : {}),
    bound: () => Math.abs(top),
  };
}
