// The kinds of field: the same everywhere, a profile, a wave, and seeded noise.
import type { Jet2, RestShape } from '../contract/types.ts';
import { steady, type Fn } from '../math/interpolate.ts';
import { still, through, through2 } from '../math/jet.ts';
import { DEG } from '../math/vec.ts';
import { refuse, type Field, type Spot } from './field.ts';
import { gradientNoise, seedOf } from './noise.ts';

export const constant = (value: number): Field => ({ at: () => still(value), bound: Math.abs(value), feature: Infinity, smooth: true });

/** Values at places along the length (shares of it) or across a sheet (shares of its widest half width, -1 to 1), joined smoothly and never overshooting. */
export function profile(on: RestShape, way: 'along' | 'across', stations: readonly (readonly [number, number])[]): Field {
  if (way === 'across' && !on.sheet) refuse(on, 'no-width', `'${on.part}' is not a sheet, so nothing runs across it. Use a wave or a turn around it.`);
  if (!stations.length || stations.some(([x], i) => i > 0 && !(x > stations[i - 1][0]))) refuse(on, 'bad-profile', 'A profile needs stations [place, value] at rising places.');
  const x = stations.map((r) => r[0]), y = stations.map((r) => r[1]), unit = way === 'along' ? on.length : on.wide, end = x.length - 1;
  // A level stretch at both ends makes the curve arrive there level, so that it runs on without a kink beyond them.
  const fn: Fn = x.length === 1 ? () => [y[0], 0, 0] : steady([x[0] - 1, ...x, x[end] + 1], [y[0], ...y, y[end]]);
  const read = (at: number): ReturnType<Fn> => (at <= x[0] ? [y[0], 0, 0] : at >= x[end] ? [y[end], 0, 0] : fn(at));
  return {
    bound: Math.max(...y.map(Math.abs)), feature: Math.min(Infinity, ...x.slice(1).map((v, i) => (v - x[i]) * unit)), smooth: true,
    at: way === 'along' ? ({ rest: { along } }) => through(read(along[0]), along) : ({ rest: { across } }) => through(read(across[0] / on.wide), across.map((v) => v / on.wide) as unknown as Jet2),
  };
}

/** Cosine and sine of a direction, exact where it runs straight along or straight across. */
const heading = (degrees: number): [number, number] => {
  const quarter = degrees / 90;
  return Number.isInteger(quarter) ? ([[1, 0], [0, 1], [-1, 0], [0, -1]] as [number, number][])[((quarter % 4) + 4) % 4] : [Math.cos(degrees * DEG), Math.sin(degrees * DEG)];
};

/** `direction` in degrees: 0 runs along the shape, 90 across or around it. Give the number of waves over the whole extent that way, or their spacing in mm. */
export interface WaveSpec { count?: number; spacing?: number; direction?: number; /** Degrees by which the first crest lies before the start. */ phase?: number }

/** Millimetres along and across at a place, for a rest that is laid out in mm. */
const inMm = (on: RestShape, { rest: { along, across } }: Spot): [Jet2, Jet2] => [along.map((x) => x * on.length) as unknown as Jet2, on.sheet ? across : across.map((x) => x * on.wide) as unknown as Jet2];

/** Even waves between -1 and 1. Around a closed shape their number is a whole one, so they meet. */
export function wave(on: RestShape, { count, spacing, direction = 0, phase = 0 }: WaveSpec): Field {
  const [c, s] = heading(direction), extent = Math.abs(c) * on.length + Math.abs(s) * (on.sheet ? 2 : 1) * on.wide;
  const long = spacing ?? extent / (count ?? NaN);
  if (!(long > 0) || (spacing !== undefined && count !== undefined)) refuse(on, 'bad-wave', 'A wave needs either a count or a spacing in mm, above 0.');
  const x = c / long, y = on.sheet ? s / long : Math.round((s / long) * on.wide) / on.wide;
  if (!x && !y) refuse(on, 'bad-wave', `Waves ${long} mm long do not fit around '${on.part}', which measures ${on.wide.toFixed(1)} mm there.`, { observed: long, limit: on.wide, unit: 'mm' });
  const k = 2 * Math.PI, start = phase * DEG;
  return { bound: 1, feature: 1 / Math.hypot(x, y), smooth: true, at: (spot) => {
    const [X, Y] = inMm(on, spot), a = k * (x * X[0] + y * Y[0]) + start, f = Math.cos(a), f1 = -k * Math.sin(a), f2 = -k * k * f;
    return through2([f, f1 * x, f1 * y, f2 * x * x, f2 * x * y, f2 * y * y], X, Y);
  } };
}

/** `spacing`: mm from one bump to the next across the direction; `stretch`: how many times longer they are along it. `name` keeps two uses of one seed apart. */
export interface NoiseSpec { seed: number; name?: string; spacing: number; stretch?: number; direction?: number }

/** Seeded bumps between -1 and 1. A longer shape gets more of them, not longer ones. */
export function noise(on: RestShape, { seed, name = 'noise', spacing, stretch = 1, direction = 0 }: NoiseSpec): Field {
  if (!(spacing > 0 && stretch > 0)) refuse(on, 'bad-noise', 'Noise needs a spacing and a stretch above 0.');
  // One bump and one hollow take two cells of the lattice.
  const cell = spacing / 2, [c, s] = heading(direction), ax = c / (cell * stretch), bx = -s / cell;
  let ay = s / (cell * stretch), by = c / cell, turn: [number, number] | undefined;
  if (!on.sheet) {
    // Once around has to be a whole step of the lattice, or the two sides of the seam would differ.
    turn = [Math.round(ay * on.wide) || 0, Math.round(by * on.wide) || 0];
    if (!turn[0] && !turn[1]) turn[Math.abs(by) >= Math.abs(ay) ? 1 : 0] = 1;
    [ay, by] = [turn[0] / on.wide, turn[1] / on.wide];
  }
  // Two cells over the steepest way through the lattice, which is not quite the asked one around a closed shape.
  const size = ax * ax + ay * ay + bx * bx + by * by, area = ax * by - ay * bx, steepest = Math.sqrt((size + Math.sqrt(Math.max(0, size * size - 4 * area * area))) / 2);
  const start = seedOf(name, seed);
  return { bound: 1, feature: 2 / steepest, smooth: true, at: (spot) => {
    const [X, Y] = inMm(on, spot), [f, fa, fb, faa, fab, fbb] = gradientNoise(ax * X[0] + ay * Y[0], bx * X[0] + by * Y[0], start, turn);
    return through2([
      f, fa * ax + fb * bx, fa * ay + fb * by,
      faa * ax * ax + 2 * fab * ax * bx + fbb * bx * bx, faa * ax * ay + fab * (ax * by + ay * bx) + fbb * bx * by, faa * ay * ay + 2 * fab * ay * by + fbb * by * by,
    ], X, Y);
  } };
}
