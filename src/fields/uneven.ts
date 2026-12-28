// Patterns whose lines run in a direction that changes along the shape, and lines that stand at uneven distances.
import type { Jet2, RestShape } from '../contract/types.ts';
import { steady, type Jet } from '../math/interpolate.ts';
import { DEG } from '../math/vec.ts';
import { refuse } from './field.ts';
import { fade } from './regions.ts';
import { hashString, mix } from '../../vendor/study/botanical/core/hash.js';

/** Direction in degrees at places along the length, in shares of it. */
export type Directions = readonly (readonly [number, number])[];

/** Most that a line moves off its even place, as a share of the distance to the next. Two that move towards each other then still keep their order, and nowhere does the pattern run backwards. */
const APART = 0.25;
/** Around a closed shape the lines can't run nearer to its length, or a pattern along it nearer to across, than this sine. */
const FLATTEST = 0.2;

/** How far a line is moved, -1 to 1. */
const shift = (line: number, start: number): number => (2 * mix((Math.imul(line, 0x27d4eb2d) ^ start) >>> 0)) / 2 ** 32 - 1;

/** The number of a line at a place where even ones would have `a`. Lines `round` apart are the same one, on the other side of the seam of a closed shape. */
export function unevenly(a: number, uneven: number, seed: number, name: string, round = 0): Jet {
  const start = hashString(`${name}/uneven`, seed) as number, i = Math.floor(a), at = (n: number): number => APART * uneven * shift(round ? ((n % round) + round) % round : n, start);
  const from = at(i), way = at(i + 1) - from, [s, s1, s2] = fade(a - i);
  return [a - from - way * s, 1 - way * s1, -way * s2];
}
/** The same on a value that depends on the place along and across. */
export function moved(a: Jet2, [f, f1, f2]: Jet): Jet2 {
  return [f, f1 * a[1], f1 * a[2], f2 * a[1] * a[1] + f1 * a[3], f2 * a[1] * a[2] + f1 * a[4], f2 * a[2] * a[2] + f1 * a[5]];
}

const CELLS = 256, GAUSS = [[-0.9061798459386640, 0.2369268850561891], [-0.5384693101056831, 0.4786286704993665], [0, 0.5688888888888889], [0.5384693101056831, 0.4786286704993665], [0.9061798459386640, 0.2369268850561891]] as const;
/** What a function of the place along comes to up to there, mm, with its slopes. */
function summed(on: RestShape, f: (share: number) => readonly [number, number]): (mm: number) => Jet {
  const part = (a: number, b: number): number => GAUSS.reduce((s, [x, w]) => s + w * f((a + b + x * (b - a)) / 2)[0], 0) * ((b - a) / 2) * on.length;
  const sums = [0]; for (let i = 0; i < CELLS; i++) sums.push(sums[i] + part(i / CELLS, (i + 1) / CELLS));
  return (mm) => { const x = mm / on.length, i = Math.min(CELLS - 1, Math.max(0, Math.floor(x * CELLS))), [now, slope] = f(x); return [sums[i] + part(i / CELLS, x), now, slope / on.length]; };
}

/** The direction at a place along, in radians, and its slope over the whole length. */
function angles(on: RestShape, rows: Directions): (share: number) => Jet {
  if (!rows.length || rows.some(([x], i) => i > 0 && !(x > rows[i - 1][0]))) refuse(on, 'bad-direction', 'A direction needs stations [place, degrees] at rising places.');
  const x = rows.map((r) => r[0]), y = rows.map((r) => r[1] * DEG), end = x.length - 1, fn = x.length === 1 ? undefined : steady([x[0] - 1, ...x, x[end] + 1], [y[0], ...y, y[end]]);
  return (at) => (!fn || at <= x[0] ? [y[0], 0, 0] : at >= x[end] ? [y[end], 0, 0] : fn(at));
}
const flat = (on: RestShape, rows: Directions, least: (degrees: number) => number, what: string, hint: string): void => {
  const worst = rows.reduce((a, r) => (Math.abs(least(r[1])) < Math.abs(least(a[1])) ? r : a)), turned = rows.find((r) => Math.sign(least(r[1])) !== Math.sign(least(rows[0][1])));
  if (Math.abs(least(worst[1])) >= FLATTEST && !turned) return;
  refuse(on, 'bad-direction', `Around '${on.part}' ${what}, and ${turned ? `on the way from ${rows[0][1]} to ${turned[1]} degrees they would` : `a direction of ${worst[1]} degrees does not allow that`}.`, { observed: (turned ?? worst)[1], unit: 'deg', hint });
};
/** How many times closer than asked for lines may come where the direction changes. */
const CLOSER = 5;
/** Lines or bumps per mm where they are closest, by a look all over the shape. */
function steepest(on: RestShape, at: (X: number, Y: number) => Jet2, asked: number): number {
  let most = 0, where = 0;
  for (let i = 0; i <= 64; i++) for (const y of on.sheet ? [-1, -0.5, 0, 0.5, 1] : [0]) { const [, x1, y1] = at((i / 64) * on.length, y * on.wide), k = Math.hypot(x1, y1); if (k > most) { most = k; where = i / 64; } }
  if (most > CLOSER * asked) refuse(on, 'bad-direction', `The direction changes so fast on '${on.part}' that its lines come within ${+(1 / most).toPrecision(2)} mm of each other at ${+where.toFixed(2)} of the length, and they are to be ${+(1 / asked).toPrecision(3)} mm apart.`, { observed: 1 / most, limit: 1 / (CLOSER * asked), unit: 'mm', hint: 'Let it change over a longer stretch, or by less.' });
  return most;
}

/** Millimetres the way a pattern repeats, by those along and across, with slopes by both. On a sheet it is exact on the middle line. Around a closed shape as many lines go round everywhere, so there the distance between them changes instead. */
export function along(on: RestShape, rows: Directions, long: number): { round: number; steepest: number; at(X: number, Y: number): Jet2 } {
  const angle = angles(on, rows);
  if (on.sheet) {
    const way = summed(on, (x) => { const [t, t1] = angle(x); return [Math.cos(t), -Math.sin(t) * t1]; });
    const at = (X: number, Y: number): Jet2 => {
      const [w, w1, w2] = way(X), [t, d, d2] = angle(X / on.length), [t1, t2] = [d / on.length, d2 / on.length ** 2], [c, s] = [Math.cos(t), Math.sin(t)];
      return [(w + s * Y) / long, (w1 + c * t1 * Y) / long, s / long, (w2 + (c * t2 - s * t1 * t1) * Y) / long, (c * t1) / long, 0];
    };
    return { round: 0, steepest: steepest(on, at, 1 / long), at };
  }
  flat(on, rows, (a) => Math.sin(a * DEG), 'as many lines have to go round everywhere, so they cannot turn to run right around it', 'Keep the direction between 12 and 168 degrees, for bumps between 57 and 123.');
  const mean = rows.reduce((s, r) => s + Math.sin(r[1] * DEG), 0) / rows.length, round = Math.sign(mean) * Math.max(1, Math.round((Math.abs(mean) * on.wide) / long)), y = round / on.wide;
  const way = summed(on, (x) => { const [t, t1] = angle(x), s = Math.sin(t); return [Math.cos(t) / s, -t1 / (s * s)]; });
  const at = (X: number, Y: number): Jet2 => { const [w, w1, w2] = way(X); return [y * (w + Y), y * w1, y, y * w2, 0, 0]; };
  return { round: Math.abs(round), steepest: steepest(on, at, 1 / long), at };
}

/** The place in the lattice of noise that is stretched along a direction that changes, and how the lattice closes around a closed shape. */
export function lattice(on: RestShape, rows: Directions, cell: number, stretch: number): { turn?: [number, number]; steepest: number; at(X: number, Y: number): [Jet2, Jet2] } {
  const angle = angles(on, rows);
  if (on.sheet) {
    const p = along(on, rows, cell * stretch), q = along(on, rows.map(([x, a]) => [x, a + 90] as const), cell);
    return { steepest: Math.max(p.steepest, q.steepest), at: (X, Y) => [p.at(X, Y), q.at(X, Y)] };
  }
  flat(on, rows, (a) => Math.cos(a * DEG), 'the streaks have to meet where it closes, so they cannot turn to run right around it', 'Keep the direction of noise within 78 degrees of the length.');
  const round = Math.max(1, Math.round(on.wide / cell)), y = round / on.wide, way = summed(on, (x) => { const [t, t1] = angle(x), c = Math.cos(t); return [-Math.tan(t), -t1 / (c * c)]; });
  const at = (X: number, Y: number): Jet2 => { const [w, w1, w2] = way(X); return [y * (w + Y), y * w1, y, y * w2, 0, 0]; };
  return { turn: [0, round], steepest: Math.max(1 / (cell * stretch), steepest(on, at, 1 / cell)), at: (X, Y) => [[X / (cell * stretch), 1 / (cell * stretch), 0, 0, 0, 0], at(X, Y)] };
}
