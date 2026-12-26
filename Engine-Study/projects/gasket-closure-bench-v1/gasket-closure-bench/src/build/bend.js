// The 20 degree fixture: a bend in the xz plane about an axis parallel to y.
// y never enters the map, so the mating plane y = 0 stays exact.
import { D } from './profile.js';

export const BEND_RADIUS = (2 * D) / ((20 * Math.PI) / 180); // the z' = 0 arc keeps length 2D over the span

/** (s, z') -> [x, z] at scale 1. */
export function bend(kind, s, z) {
  if (kind !== 'curved20') return [s, z];
  const phi = s / BEND_RADIUS, r = BEND_RADIUS + z;
  return [r * Math.sin(phi), r * Math.cos(phi) - BEND_RADIUS];
}

/** Inverse of `bend` for measuring finished positions: [x, z] -> [s, z']. */
export function unbend(kind, x, z) {
  if (kind !== 'curved20') return [x, z];
  const c = z + BEND_RADIUS;
  return [Math.atan2(x, c) * BEND_RADIUS, Math.hypot(x, c) - BEND_RADIUS];
}

/** Unit inside-to-outside direction at arc position s. */
export function acrossAt(kind, s) {
  if (kind !== 'curved20') return [0, 0, 1];
  return [Math.sin(s / BEND_RADIUS), 0, Math.cos(s / BEND_RADIUS)];
}
