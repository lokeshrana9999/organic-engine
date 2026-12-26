// Where to put mesh lines: about `edge` apart, closer where the surface turns quickly.
import type { FineZone, Vec3 } from '../contract/types.ts';
import { dist } from '../math/vec.ts';

const SAMPLES = 96;

/**
 * Cut positions from breaks[0] to the last break. Every break is itself a cut.
 * `weight(a, b)` says how many edges the short stretch a..b is worth. `marks` are further places to
 * look at, for features too short to be met by even steps.
 */
export function placeStations(breaks: readonly number[], least: number, weight: (a: number, b: number) => number, marks: readonly number[] = []): number[] {
  const out = [breaks[0]];
  for (let k = 1; k < breaks.length; k++) {
    const a = breaks[k - 1], b = breaks[k], sums = [0];
    const at = [...new Set([...Array.from({ length: SAMPLES }, (_, i) => a + ((b - a) * i) / SAMPLES), ...marks.filter((x) => x > a && x < b), b])].sort((p, q) => p - q);
    for (let i = 1; i < at.length; i++) sums.push(sums[i - 1] + weight(at[i - 1], at[i]));
    const total = sums[sums.length - 1];
    // The small slack keeps an exact division from tipping over to one more cut by rounding.
    const count = Math.max(least, Math.ceil(total - 1e-6));
    for (let c = 1, i = 0; c < count; c++) {
      const want = (total * c) / count;
      while (sums[i + 1] < want) i++;
      out.push(at[i] + ((at[i + 1] - at[i]) * (want - sums[i])) / (sums[i + 1] - sums[i]));
    }
    out.push(b);
  }
  return out;
}

/** How much longer edges may get for every mm further away from a fine place. */
const WIDEN = 0.3;

/** The edge length wanted at a place, or undefined when it is the same everywhere. */
export function edgeNear(edge: number, fine: readonly FineZone[]): ((p: Vec3) => number) | undefined {
  const zones = fine.filter((z) => z.edge < edge);
  return zones.length ? (p) => zones.reduce((e, z) => Math.min(e, z.edge + WIDEN * Math.max(0, dist(p, z.at) - z.reach)), edge) : undefined;
}
