// How far each part of an edited design has moved at most, on the exact shapes and not on their meshes.
import type { Carrier, Vec3 } from '../contract/types.ts';
import type { Plan } from '../recipe/index.ts';
import { dist } from '../math/vec.ts';

/** Places looked at along each way over a chart, besides the stations that a shape was made from, and how many of the best are followed up. */
const ACROSS = 16, ALONG = 80, BEST = 6;
/** Steps get shorter from the grid's own down to this share of a chart. */
const FINEST = 1e-6;

/** Where along a shape something begins, ends or has its peak: a grid alone steps over what is short. */
const stationsOf = (c: Carrier): readonly number[] => {
  const s = c as Carrier & { lines?: { stations?: readonly number[] }; outside?: Carrier };
  return s.outside ? stationsOf(s.outside) : s.lines?.stations ?? [];
};

/** Greatest distance between the two places of one address, mm. A shape that is the same object has not been made anew. */
export function movedAtMost(was: Carrier, now: Carrier): number {
  if (was === now) return 0;
  const marks = [...stationsOf(was), ...stationsOf(now)].filter((v) => v > 0 && v < 1), rows = [...new Set([...Array.from({ length: ALONG + 1 }, (_, i) => i / ALONG), ...marks])];
  let most = 0;
  for (const { id, periodic } of now.charts) {
    if (!was.charts.some((c) => c.id === id)) continue;
    const far = (u: number, v: number): number => dist(was.evaluate(id, u, v).point as Vec3, now.evaluate(id, u, v).point as Vec3), seen: [number, number, number][] = [];
    for (const v of rows) for (let i = 0; i <= ACROSS; i++) { const u = i / ACROSS; seen.push([far(u, v), u, v]); }
    seen.sort((a, b) => b[0] - a[0]);
    most = Math.max(most, seen[0][0]);
    // The peak lies between the places looked at, so the best of them climb the rest of the way.
    const held = (x: number, round: boolean): number => (round ? x - Math.floor(x) : Math.min(1, Math.max(0, x)));
    if (seen[0][0] > 0) for (let [best, u, v] of seen.slice(0, BEST)) {
      for (let step = 0.5; step / ALONG > FINEST;) {
        let better = false;
        for (const [a, b] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
          const x = held(u + (a * step) / ACROSS, periodic[0]), y = held(v + (b * step) / ALONG, periodic[1]), d = far(x, y);
          if (d > best * (1 + 1e-9)) { [best, u, v] = [d, x, y]; better = true; }
        }
        if (!better) step /= 2;
      }
      most = Math.max(most, best);
    }
  }
  return most;
}

/** The same for every part that both designs have, by its name in the recipe. */
export function movement(before: Pick<Plan, 'carriers'>, after: Pick<Plan, 'carriers'>): Record<string, number> {
  const out: Record<string, number> = {};
  for (const [name, now] of after.carriers) {
    const was = before.carriers.get(name), owner = name.split('/')[0];
    if (was) out[owner] = Math.max(out[owner] ?? 0, movedAtMost(was, now));
  }
  return out;
}
