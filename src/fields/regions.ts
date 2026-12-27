// The kinds of region. Each is exactly 0 outside, exactly 1 beyond its soft edge, and level at both ends of the fade. The fade
// lies inside, so nothing leaks out of a region. Regions are limited to each other with `product`.
import type { Jet2, RestShape, Vec3 } from '../contract/types.ts';
import type { Jet } from '../math/interpolate.ts';
import { plus, scaled, still, through, times } from '../math/jet.ts';
import { dist, dot, sub } from '../math/vec.ts';
import { refuse, type Field } from './field.ts';

/** Width of a fade: a share of the extent it lies across, or millimetres. */
export type Soft = number | { mm: number };

/** From 0 at t = 0 to 1 at t = 1 with level ends and no jump in the second derivative. */
export const fade = (t: number): Jet => (t <= 0 ? [0, 0, 0] : t >= 1 ? [1, 0, 0] : [t * t * t * (t * (6 * t - 15) + 10), 30 * t * t * (1 - t) * (1 - t), 60 * t * (1 - t) * (1 - 2 * t)]);

const NOWHERE = still(0), EVERYWHERE = still(1);
const region = (feature: number, at: Field['at'], smooth = true): Field => ({ at, bound: 1, feature, smooth });
export const everywhere: Field = region(Infinity, () => EVERYWHERE);

const width = (on: RestShape, soft: Soft, extent: number): number => {
  const wide = typeof soft === 'number' ? soft : soft.mm / extent;
  return wide > 0 ? wide : refuse(on, 'bad-region', 'The soft edge of a region needs a width above 0.');
};
const range = (on: RestShape, [from, to]: readonly [number, number]): void => { if (!(from < to)) refuse(on, 'bad-region', `A region must end after it starts, got ${from} to ${to}.`); };

/** 1 between two places of a coordinate. A limit at or beyond `ends` is the shape's own end, and nothing fades there. */
function between(x: Jet2, [from, to]: readonly [number, number], soft: number, ends: readonly [number, number]): Jet2 {
  const up = from <= ends[0] ? EVERYWHERE : through(fade((x[0] - from) / soft), scaled(plus(x, still(-from)), 1 / soft));
  const down = to >= ends[1] ? EVERYWHERE : through(fade((to - x[0]) / soft), scaled(plus(x, still(-to)), -1 / soft));
  return times(up, down);
}

/** A stretch of the length, in shares of it. */
export function stretch(on: RestShape, where: readonly [number, number], soft: Soft): Field {
  range(on, where);
  const wide = width(on, soft, on.length);
  return region(wide * on.length, ({ rest }) => between(rest.along, where, wide, [0, 1]));
}

/** A band across a sheet, in shares of its widest half width: 0 is the middle line, 1 the side of u = 0, -1 the other. */
export function band(on: RestShape, where: readonly [number, number], soft: Soft): Field {
  if (!on.sheet) refuse(on, 'no-width', `'${on.part}' is not a sheet, so it has no band across. Use a turn around it.`);
  range(on, where);
  const wide = width(on, soft, on.wide);
  return region(wide * on.wide, ({ rest }) => between(scaled(rest.across, 1 / on.wide), where, wide, [-1, 1]));
}

/** One side of a sheet's middle line; `left` is the side of u = 0. */
export const side = (on: RestShape, which: 'left' | 'right', soft: Soft): Field => band(on, which === 'left' ? [0, 1] : [-1, 0], soft);

/** One face of a sheet, or both. On one face it has faded out where that face meets the rim; both together hold the rim too. */
export function face(on: RestShape, which: 'front' | 'back' | 'both', soft: Soft): Field {
  if (!on.sheet) refuse(on, 'no-faces', `'${on.part}' is not a sheet, so it has only its outside.`);
  if (which === 'both') return everywhere;
  const wide = width(on, soft, on.wide) * on.wide;
  return region(wide, ({ chart, rest }) => (chart === which ? through(fade(rest.edge[0] / wide), scaled(rest.edge, 1 / wide)) : NOWHERE));
}

/** A turn around a closed shape, degrees, from one angle on to the other; it may run across 0. `soft` is a share of the whole turn. */
export function turn(on: RestShape, [from, to]: readonly [number, number], soft: Soft): Field {
  if (on.sheet) refuse(on, 'no-turn', `'${on.part}' is a sheet, so there is no way around it. Use a band across it.`);
  range(on, [from, to]);
  const long = (to - from) / 360, start = from / 360, wide = width(on, soft, on.wide);
  if (long >= 1) return everywhere;
  return region(wide * on.wide, ({ rest: { across: u } }) => { const x = u[0] - start; return between([x - Math.floor(x), ...u.slice(1)] as unknown as Jet2, [0, long], wide, [-1, 2]); });
}

/** Within a distance of the outline of a sheet, in shares of its widest half width, or of either end of another shape, in shares of its length. */
export function nearEdge(on: RestShape, reach: number, soft: Soft): Field {
  if (!(reach > 0)) refuse(on, 'bad-region', 'A region beside the edge needs a reach above 0.');
  const extent = on.sheet ? on.wide : on.length, wide = width(on, soft, extent) * extent, far = reach * extent;
  return region(wide, ({ rest: { edge } }) => through(fade((far - edge[0]) / wide), scaled(plus(edge, still(-far)), -1 / wide)));
}

/**
 * Away from a fixed point, by the straight distance: nothing within `clear` mm, everything `soft` mm further on. For relief only,
 * as a surface point has no second derivatives to work out the field's own from: those are NaN.
 */
export function awayFrom({ at, clear, soft = clear, ease = fade }: { at: Vec3; clear: number; soft?: number; ease?: (t: number) => Jet }): Field {
  return region(soft, ({ surface: { point, du, dv } }) => {
    const d = dist(point, at), [f, f1] = ease(d / soft - clear / soft);
    if (!f1) return still(f);
    const way = sub(point, at), k = f1 / (soft * d);
    return [f, k * dot(way, du), k * dot(way, dv), NaN, NaN, NaN];
  }, false);
}
