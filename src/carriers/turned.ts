// A middle line turned further by effects, for closed shapes: what they add to its bends, how far they turn the section, and which
// of them to blame where it bends too tightly.
import { fade } from '../fields/index.ts';
import type { Vec3 } from '../contract/types.ts';
import { between, type Fn, type Jet } from '../math/interpolate.ts';
import { TurnedPath, type Path } from '../math/path.ts';
import { cellOf, gaussLegendre } from '../math/quadrature.ts';
import { DEG, combine, dot } from '../math/vec.ts';
import { attempt, turningOf, type Effect, type Share } from './effects.ts';
import type { Reader } from './input.ts';

/** Ways in which a closed shape turns along its length. */
export const LINE_WAYS = ['bend', 'sway', 'twist'] as const;
/** Largest share of the line over which turning fades out at either end. */
const CALM = 0.25;
const RULE = gaussLegendre(8);

/** Rescale a profile written over 0..1 to run over 0..length. */
export const stretch = (fn: Fn, length: number, k = 1): Fn => (s) => {
  const [y, y1, y2] = fn(s / length);
  return [y * k, (y1 * k) / length, (y2 * k) / (length * length)];
};

/** The running integral of a rate over the whole length, and its two derivatives. The rate has no kinks between its stations. */
function integral(rate: Fn, stations: readonly number[]): Fn {
  const cuts = between([0, ...stations, 1], 8), sums = [0], piece = (a: number, b: number): number => RULE.x.reduce((sum, x, i) => sum + RULE.w[i] * rate(a + (b - a) * x)[0], 0) * (b - a);
  for (let i = 1; i < cuts.length; i++) sums.push(sums[i - 1] + piece(cuts[i - 1], cuts[i]));
  return (t) => { const i = cellOf(cuts, t), [y, y1] = rate(t); return [sums[i] + piece(cuts[i], t), y, y1]; };
}

export interface Turned {
  route: Path;
  /** How far twists have turned the section, radians by arc length. Absent without any. */
  spin?: Fn;
  /** Places from 0 to 1 where a twist changes its course. */
  stations: readonly number[];
  /** What bends the line at an arc length, seen along a direction. Its own turning goes by the name ''. */
  shares?(s: number, towards: Vec3): Share[];
}

/**
 * `lead`: about how thick the shape is at either end. Its ends rely on a straight middle line, so effects fade out over that length.
 * `front`: what a bend above 0 turns towards at the start; a sway above 0 turns to tangent x front. Undefined with the refusal
 * among the issues.
 */
export function turnedBy(read: Reader, base: Path, effects: readonly Effect[], lead: readonly [number, number], front: () => Vec3): Turned | undefined {
  if (!effects.length) return { route: base, stations: [] };
  const L = base.length, calm = lead.map((r) => Math.min(r / L, CALM));
  const ends = { at: (t: number): Jet => { const a = fade(t / calm[0]), b = fade((1 - t) / calm[1]); return [a[0] * b[0], (a[1] * b[0]) / calm[0] - (a[0] * b[1]) / calm[1], (a[2] * b[0]) / calm[0] ** 2 - (2 * a[1] * b[1]) / (calm[0] * calm[1]) + (a[0] * b[2]) / calm[1] ** 2]; }, stations: [calm[0], 1 - calm[1]] };
  const turnings = attempt(read, () => LINE_WAYS.map((way) => turningOf(read.part, way, { x: [0], y: [0] }, effects, undefined, ends)));
  if (!turnings) return undefined;
  const [bend, sway, twist] = turnings, spin = twist.parts.length ? stretch(integral(twist.at, twist.stations), L, DEG) : undefined;
  const bent = bend.parts.length + sway.parts.length > 0, carried: Fn = spin ?? ((): Jet => [0, 0, 0]);
  const route = bent ? new TurnedPath(base, front(), { bend: stretch(bend.at, L, DEG / L), sway: stretch(sway.at, L, DEG / L), roll: carried, stations: [...bend.stations, ...sway.stations, ...twist.stations].map((t) => t * L) }) : base;
  const shares = (s: number, towards: Vec3): Share[] => {
    const t = Math.min(1, Math.max(0, s / L)), p = route.at(s), a = (route instanceof TurnedPath ? route.start : 0) + carried(t * L)[0];
    const N = combine(Math.cos(a), p.side, Math.sin(a), p.other, 0, p.tangent), left = combine(-Math.sin(a), p.side, Math.cos(a), p.other, 0, p.tangent);
    const mine = [...bend.parts.map((q) => ({ name: q.name, size: (q.at(t)[0] * DEG * dot(N, towards)) / L })), ...sway.parts.map((q) => ({ name: q.name, size: (q.at(t)[0] * DEG * dot(left, towards)) / L }))];
    return [{ name: '', size: dot(p.bend, towards) - mine.reduce((sum, q) => sum + q.size, 0) }, ...mine];
  };
  return { route, ...(spin ? { spin } : {}), stations: twist.parts.length ? twist.stations : [], shares };
}
