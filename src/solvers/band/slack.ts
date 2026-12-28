// A free stretch that is longer than the straight way: one wave to one side, which leaves and meets both supports in the way the
// band runs. With x along the straight way, 0 to c, it stands h (1 - cos(2 pi x / c)) / 2 off it.
import type { Vec2 } from '../../contract/types.ts';
import type { Piece, Straight } from './route.ts';

/** Places that its length is added up at. For a whole wave evenly spaced ones give it to rounding. */
const PLACES = 1024;

export interface Wave { length: number; /** Tightest radius, mm. */ tightest: number; piece: Piece }
/** `high`: how far the middle stands off, mm, above 0 to the left. */
export function wave({ angle, from, to }: Straight, high: number): Wave {
  const c = Math.hypot(to[0] - from[0], to[1] - from[1]), w = (2 * Math.PI) / c, way: Vec2 = [Math.cos(angle), Math.sin(angle)], left: Vec2 = [-way[1], way[0]];
  const pace = (x: number): number => Math.hypot(1, (high * w * Math.sin(w * x)) / 2), bend = (x: number): number => (high * w * w * Math.cos(w * x)) / 2 / pace(x) ** 3;
  const step = c / PLACES, sums = [0];
  for (let i = 0; i < PLACES; i++) sums.push(sums[i] + (step * (pace(i * step) + 4 * pace((i + 0.5) * step) + pace((i + 1) * step))) / 6);
  const length = sums[PLACES];
  let most = 0;
  for (let i = 0; i <= PLACES; i++) most = Math.max(most, Math.abs(bend(i * step)));
  const at = (share: number): ReturnType<Piece['at']> => {
    const want = share * length;
    let lo = 0, hi = PLACES;
    while (hi - lo > 1) { const m = (lo + hi) >> 1; if (sums[m] <= want) lo = m; else hi = m; }
    // On from the place before it, by the pace in the middle of the rest.
    let x = lo * step;
    for (let i = 0, start = x; i < 6; i++) x = start + (want - sums[lo]) / pace((start + x) / 2);
    x = Math.min(c, Math.max(0, x));
    const y = (high * (1 - Math.cos(w * x))) / 2, slope = (high * w * Math.sin(w * x)) / 2, size = Math.hypot(1, slope);
    return { p: [from[0] + x * way[0] + y * left[0], from[1] + x * way[1] + y * left[1]], way: [(way[0] + slope * left[0]) / size, (way[1] + slope * left[1]) / size], bend: bend(x) };
  };
  return { length, tightest: most > 0 ? 1 / most : Infinity, piece: { length, turn: 0, loose: true, at } };
}

/** How high it stands to be this long. */
export function highFor(line: Straight, length: number): number {
  const c = Math.hypot(line.to[0] - line.from[0], line.to[1] - line.from[1]);
  if (length <= c) return 0;
  let lo = 0, hi = length;
  for (let i = 0; i < 60; i++) { const m = (lo + hi) / 2; if (wave(line, m).length < length) lo = m; else hi = m; }
  return (lo + hi) / 2;
}
