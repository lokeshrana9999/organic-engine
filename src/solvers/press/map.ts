// The map of space that presses a shape between two parallel planes. y counts along the axis from the middle between them.
//
//   along      y -> f(y), which only rises: it is y itself up to a little before a plane, and from there it flattens out so
//              that the furthest place of the shape lands on the plane
//   sideways   the distance r from the axis grows by m = 1 + k b(f(y)), with b = (1 - (f / p)^2)^2: 1 in the middle, 0 at both planes
//
// As f rises and m is above 0, no two places can land on each other. A side on which the shape doesn't reach its plane stays as it is.
import type { Vec3 } from '../../contract/types.ts';
import type { Jet } from '../../math/interpolate.ts';
import { add, combine, dot, mad, sub } from '../../math/vec.ts';

/** How far before a plane the map sets in: a share of what is pressed away on that side, at most this share of the way to the plane. */
const SOON = 1 / 6, MOST = 0.5;

export interface Press {
  /** A place on the axis, in the middle between the planes. */
  middle: Vec3;
  /** Unit, from the base to the plate. */
  axis: Vec3;
  /** From the middle to each plane, mm. */
  half: number;
  /** How far the shape at rest reaches from the middle, towards the base and towards the plate, mm. */
  reach: readonly [number, number];
  /** Growth sideways in the middle, as a share. */
  swell: number;
}

/** f with two derivatives for y on the side that reaches `reach`, both counted towards that plane. */
function side(y: number, half: number, reach: number): Jet {
  const over = reach - half;
  if (!(over > 0)) return [y, 1, 0];
  const w = Math.min(SOON * over, MOST * half), from = half - w;
  if (y <= from) return [y, 1, 0];
  const S = 1 + over / w, left = Math.max(0, 1 - (y - from) / w / S);
  return [half - w * left ** S, left ** (S - 1), -((S - 1) / (S * w)) * left ** (S - 2)];
}

export function along({ half, reach }: Press, y: number): Jet {
  if (y >= 0) return side(y, half, reach[1]);
  const [f, f1, f2] = side(-y, half, reach[0]);
  return [-f, f1, -f2];
}

/** m with two derivatives by y. */
export function widened({ half, swell }: Press, [f, f1, f2]: Jet): Jet {
  const x = f / half, b = 1 - x * x, b1 = (-4 * x * b) / half, b2 = (12 * x * x - 4) / (half * half);
  return [1 + swell * b * b, swell * b1 * f1, swell * (b2 * f1 * f1 + b1 * f2)];
}

/** Where a place goes, and how directions and bends at it go along. */
export function pressed(press: Press, p: Vec3): { point: Vec3; carry(d: Vec3): Vec3; /** Second derivative along two directions. */ bent(d: Vec3, e: Vec3): Vec3 } {
  const { middle, axis } = press, from = sub(p, middle), y = dot(from, axis), r = mad(from, axis, -y), f = along(press, y), m = widened(press, f);
  return {
    point: add(middle, combine(f[0], axis, m[0], r, 0, r)),
    carry: (d) => { const dy = dot(d, axis); return combine(f[1] * dy, axis, m[0], mad(d, axis, -dy), m[1] * dy, r); },
    bent: (d, e) => { const dy = dot(d, axis), ey = dot(e, axis); return add(combine(f[2] * dy * ey, axis, m[1] * dy, mad(e, axis, -ey), m[1] * ey, mad(d, axis, -dy)), combine(m[2] * dy * ey, r, 0, r, 0, r)); },
  };
}
