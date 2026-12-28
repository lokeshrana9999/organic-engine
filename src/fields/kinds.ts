// The kinds of field: the same everywhere, a profile, a wave, and seeded noise.
import type { Jet2, RestShape } from '../contract/types.ts';
import { steady, type Fn } from '../math/interpolate.ts';
import { still, through, through2 } from '../math/jet.ts';
import { DEG } from '../math/vec.ts';
import { refuse, strength, sum, type Field, type Spot } from './field.ts';
import { gradientNoise, seedOf } from './noise.ts';
import { fade } from './regions.ts';
import { along as run, lattice, moved, unevenly, type Directions } from './uneven.ts';

export const constant = (value: number): Field => ({ list: [0, value], at: () => still(value), bound: Math.abs(value), feature: Infinity, smooth: true });

/** Values at places along the length (shares of it) or across a sheet (shares of its widest half width, -1 to 1), joined smoothly and never overshooting. */
export function profile(on: RestShape, way: 'along' | 'across', stations: readonly (readonly [number, number])[]): Field {
  if (way === 'across' && !on.sheet) refuse(on, 'no-width', `'${on.part}' is not a sheet, so nothing runs across it. Use a wave or a turn around it.`);
  if (!stations.length || stations.some(([x], i) => i > 0 && !(x > stations[i - 1][0]))) refuse(on, 'bad-profile', 'A profile needs stations [place, value] at rising places.');
  const x = stations.map((r) => r[0]), y = stations.map((r) => r[1]), unit = way === 'along' ? on.length : on.wide, end = x.length - 1;
  // A level stretch at both ends makes the curve arrive there level, so that it runs on without a kink beyond them.
  const fn: Fn = x.length === 1 ? () => [y[0], 0, 0] : steady([x[0] - 1, ...x, x[end] + 1], [y[0], ...y, y[end]]);
  const read = (at: number): ReturnType<Fn> => (at <= x[0] ? [y[0], 0, 0] : at >= x[end] ? [y[end], 0, 0] : fn(at));
  return {
    list: [1, +(way === 'across'), on.wide, x.length, ...stations.flatMap(([a, b]) => [a, b])],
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
export interface WaveSpec { count?: number; spacing?: number; direction?: number | Directions; /** From 0 to 1: how far each line is moved off its even place, by `seed` and `name`. */ uneven?: number; seed?: number; name?: string; /** Degrees by which the first crest lies before the start. */ phase?: number; /** Around a closed shape, a slanting wave runs around at least this many times. */ least?: number }

/** Millimetres along and across at a place, for a rest that is laid out in mm. */
const inMm = (on: RestShape, { rest: { along, across } }: Spot): [Jet2, Jet2] => [along.map((x) => x * on.length) as unknown as Jet2, on.sheet ? across : across.map((x) => x * on.wide) as unknown as Jet2];

/** What the compiled library has to know for the same. */
const mmList = (on: RestShape): number[] => [+on.sheet, on.length, on.wide];

/** How far a shape reaches in a direction, mm: its length, or the whole way across or around it. */
export function reach(on: RestShape, direction: number): number {
  const [c, s] = heading(direction);
  return Math.abs(c) * on.length + Math.abs(s) * (on.sheet ? 2 : 1) * on.wide;
}

/** Turns of a wave per mm along and across. Around a closed shape their number is a whole one, so they meet. */
function pace(on: RestShape, { count, spacing, direction = 0, least = 0 }: WaveSpec & { direction?: number }): [number, number] {
  const [c, s] = heading(direction), long = spacing ?? reach(on, direction) / (count ?? NaN);
  if (!(long > 0) || (spacing !== undefined && count !== undefined)) refuse(on, 'bad-wave', 'A wave needs either a count or a spacing in mm, above 0.');
  const x = c / long, y = on.sheet ? s / long : (Math.sign(s) * Math.max(s ? least : 0, Math.round((Math.abs(s) / long) * on.wide))) / on.wide;
  if (!x && !y) refuse(on, 'bad-wave', `Waves ${long} mm long do not fit around '${on.part}', which measures ${on.wide.toFixed(1)} mm there.`, { observed: long, limit: on.wide, unit: 'mm' });
  return [x, y];
}

/** After how many lines the same one comes again on a shape that closes: around, along or both. */
const shared = (a: number, b: number): number => (b ? shared(b, a % b) : Math.abs(a));
/** The number of a line at each place, in turns of the wave, where the direction changes or the lines are uneven, and how much closer than even two may come. */
function counted(on: RestShape, { direction = 0, uneven = 0, seed = 0, name = 'lines', ...spec }: WaveSpec, start: number): { spacing: number; at(spot: Spot): [Jet2, Jet2, Jet2] } {
  const own = typeof direction === 'number' ? pace(on, { ...spec, direction }) : undefined, long = own ? 1 / Math.hypot(...own) : spec.spacing ?? reach(on, (direction as Directions)[0][1]) / (spec.count ?? NaN);
  if (!(long > 0)) refuse(on, 'bad-wave', 'A wave needs either a count or a spacing in mm, above 0.');
  const way = own ? { round: shared(on.sheet ? 0 : Math.round(own[1] * on.wide), on.round ? Math.round(own[0] * on.length) : 0), at: (X: number, Y: number): Jet2 => [own[0] * X + own[1] * Y, own[0], own[1], 0, 0, 0] } : run(on, direction as Directions, long);
  return { spacing: ('steepest' in way ? 1 / way.steepest : long) / (uneven ? 1 + uneven : 1), at: (spot) => {
    const [X, Y] = inMm(on, spot), [a, ...slopes] = way.at(X[0], Y[0]), all = [a + start, ...slopes] as unknown as Jet2;
    return [uneven ? moved(all, unevenly(all[0], uneven, seed, name, way.round)) : all, X, Y];
  } };
}
const plain = ({ direction, uneven }: WaveSpec): boolean => !uneven && (direction === undefined || typeof direction === 'number');

/** Even waves between -1 and 1. */
export function wave(on: RestShape, spec: WaveSpec): Field {
  if (!plain(spec)) {
    const lines = counted(on, spec, (spec.phase ?? 0) / 360);
    return { bound: 1, feature: lines.spacing, smooth: true, at: (spot) => { const [a, X, Y] = lines.at(spot), k = 2 * Math.PI, f = Math.cos(k * a[0]); return through2(moved(a, [f, -k * Math.sin(k * a[0]), -k * k * f]), X, Y); } };
  }
  const [x, y] = pace(on, spec as WaveSpec & { direction?: number }), k = 2 * Math.PI, start = (spec.phase ?? 0) * DEG;
  return { list: [2, ...mmList(on), x, y, start], bound: 1, feature: 1 / Math.hypot(x, y), smooth: true, at: (spot) => {
    const [X, Y] = inMm(on, spot), a = k * (x * X[0] + y * Y[0]) + start, f = Math.cos(a), f1 = -k * Math.sin(a), f2 = -k * k * f;
    return through2([f, f1 * x, f1 * y, f2 * x * x, f2 * x * y, f2 * y * y], X, Y);
  } };
}

/** Even raised lines from 0 to 1, crests where those of the wave are. `share`: how much of the spacing each takes up at its foot. */
export function ridges(on: RestShape, { share = 0.5, ...spec }: WaveSpec & { share?: number }): Field {
  if (!(share > 0 && share <= 1)) refuse(on, 'bad-wave', `Raised lines take up a share of their spacing above 0 and at most 1, got ${share}.`);
  if (!plain(spec)) {
    const lines = counted(on, spec, (spec.phase ?? 0) / 360), half = share / 2;
    return { bound: 1, feature: share * lines.spacing, smooth: true, at: (spot) => {
      const [a, X, Y] = lines.at(spot), off = a[0] - Math.round(a[0]), [f, f1, f2] = fade(1 - Math.abs(off) / half), d = -Math.sign(off) / half;
      return through2(moved(a, [f, f1 * d, f2 * d * d]), X, Y);
    } };
  }
  const [x, y] = pace(on, spec as WaveSpec & { direction?: number }), half = share / 2, start = (spec.phase ?? 0) / 360;
  return { list: [3, ...mmList(on), x, y, start, half], bound: 1, feature: share / Math.hypot(x, y), smooth: true, at: (spot) => {
    // Level on the crest and at the foot, so it does not matter that the distance has a crease in both places.
    const [X, Y] = inMm(on, spot), a = x * X[0] + y * Y[0] + start, off = a - Math.round(a), [f, f1, f2] = fade(1 - Math.abs(off) / half), d = -Math.sign(off) / half;
    return through2([f, f1 * d * x, f1 * d * y, f2 * d * d * x * x, f2 * d * d * x * y, f2 * d * d * y * y], X, Y);
  } };
}

/** `spacing`: mm from one bump to the next across the direction; `stretch`: how many times longer they are along it. `name` keeps two uses of one seed apart. */
export interface NoiseSpec { seed: number; name?: string; spacing: number; stretch?: number; direction?: number | Directions; /** Finer noise on top: how many layers in all, how many times finer each is than the one before and how much weaker. Together they stay between -1 and 1. */ layers?: { count: number; finer?: number; weaker?: number } }

/** Seeded bumps between -1 and 1. A longer shape gets more of them, not longer ones. */
export function noise(on: RestShape, { layers, ...spec }: NoiseSpec): Field {
  if (!layers || layers.count < 2) return oneNoise(on, spec);
  const { count, finer = 2, weaker = 0.5 } = layers, shares = Array.from({ length: count }, (_, i) => weaker ** i), all = shares.reduce((a, b) => a + b, 0);
  return sum(...shares.map((w, i) => strength(oneNoise(on, { ...spec, spacing: spec.spacing / finer ** i, name: `${spec.name ?? 'noise'}${i ? `/${i}` : ''}` }), w / all)));
}
function oneNoise(on: RestShape, { seed, name = 'noise', spacing, stretch = 1, direction = 0 }: Omit<NoiseSpec, 'layers'>): Field {
  if (!(spacing > 0 && stretch > 0)) refuse(on, 'bad-noise', 'Noise needs a spacing and a stretch above 0.');
  if (typeof direction !== 'number') {
    const net = lattice(on, direction, spacing / 2, stretch), start = seedOf(name, seed);
    return { bound: 1, feature: 2 / net.steepest, smooth: true, at: (spot) => { const [X, Y] = inMm(on, spot), [p, q] = net.at(X[0], Y[0]); return through2(through2(gradientNoise(p[0], q[0], start, net.turn), p, q), X, Y); } };
  }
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
  return { list: [4, ...mmList(on), ax, ay, bx, by, start, ...(turn ? [1, ...turn] : [0])], bound: 1, feature: 2 / steepest, smooth: true, at: (spot) => {
    const [X, Y] = inMm(on, spot), [f, fa, fb, faa, fab, fbb] = gradientNoise(ax * X[0] + ay * Y[0], bx * X[0] + by * Y[0], start, turn);
    return through2([
      f, fa * ax + fb * bx, fa * ay + fb * by,
      faa * ax * ax + 2 * fab * ax * bx + fbb * bx * bx, faa * ax * ay + fab * (ax * by + ay * bx) + fbb * bx * by, faa * ay * ay + 2 * fab * ay * by + fbb * by * by,
    ], X, Y);
  } };
}
