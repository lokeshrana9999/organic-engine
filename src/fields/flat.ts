// What "along", "across" and "from the edge" mean on a sheet that a contact solver bent, given only its flat pattern.
import type { Jet2, RestPoint, RestShape } from '../contract/types.ts';

/** Step in u and v for the slopes, which are taken by differences. Good enough to raise relief with, not to bend a shape by. */
const STEP = 1e-4;

/** One place of the pattern: share of the length, mm across from the middle line, and mm from the outline. */
export interface FlatPlace { along: number; across: number; edge: number }

export function flatRest(part: string, length: number, wide: number, place: (chart: string, u: number, v: number) => FlatPlace, sharp = false): RestShape {
  return { part, sheet: true, ...(sharp ? { sharp } : {}), length, wide, at: (chart, u, v): RestPoint => {
    // At the ends of a chart the slopes come from the last places inside it.
    const inside = (x: number): number => Math.min(1 - STEP, Math.max(STEP, x)), a = inside(u), b = inside(v);
    const grid = [-1, 0, 1].map((i) => [-1, 0, 1].map((j) => place(chart, a + i * STEP, b + j * STEP))), here = place(chart, u, v);
    const jet = (key: keyof FlatPlace): Jet2 => {
      const f = (i: number, j: number): number => grid[i + 1][j + 1][key];
      return [
        here[key], (f(1, 0) - f(-1, 0)) / (2 * STEP), (f(0, 1) - f(0, -1)) / (2 * STEP),
        (f(1, 0) - 2 * f(0, 0) + f(-1, 0)) / STEP ** 2, (f(1, 1) - f(1, -1) - f(-1, 1) + f(-1, -1)) / (4 * STEP ** 2), (f(0, 1) - 2 * f(0, 0) + f(0, -1)) / STEP ** 2,
      ];
    };
    let slow: RestPoint | undefined;
    const all = (): RestPoint => (slow ??= { along: jet('along'), across: jet('across'), edge: jet('edge') });
    return { get along() { return all().along; }, get across() { return all().across; }, get edge() { return all().edge; } };
  } };
}
