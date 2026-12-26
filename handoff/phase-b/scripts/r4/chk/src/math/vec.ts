// Small vector helpers on plain [x, y, z] arrays. The same operations as
// vendor/study/duct/core/math.js, typed against the contract's readonly Vec3.
import type { Vec3 } from '../contract/types.ts';

export const DEG = Math.PI / 180;
export const add = (a: Vec3, b: Vec3): Vec3 => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
export const sub = (a: Vec3, b: Vec3): Vec3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
export const mul = (a: Vec3, k: number): Vec3 => [a[0] * k, a[1] * k, a[2] * k];
/** a + b * k */
export const mad = (a: Vec3, b: Vec3, k: number): Vec3 => [a[0] + b[0] * k, a[1] + b[1] * k, a[2] + b[2] * k];
export const dot = (a: Vec3, b: Vec3): number => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
export const cross = (a: Vec3, b: Vec3): Vec3 => [
  a[1] * b[2] - a[2] * b[1],
  a[2] * b[0] - a[0] * b[2],
  a[0] * b[1] - a[1] * b[0],
];
export const len = (a: Vec3): number => Math.sqrt(dot(a, a));
export const dist = (a: Vec3, b: Vec3): number => len(sub(a, b));
export const unit = (a: Vec3): Vec3 => mul(a, 1 / len(a));
/** x*a + y*b + z*c */
export const combine = (x: number, a: Vec3, y: number, b: Vec3, z: number, c: Vec3): Vec3 => [
  x * a[0] + y * b[0] + z * c[0],
  x * a[1] + y * b[1] + z * c[1],
  x * a[2] + y * b[2] + z * c[2],
];
/** The part of a perpendicular to the unit vector t. */
export const reject = (a: Vec3, t: Vec3): Vec3 => mad(a, t, -dot(a, t));
/** Angle between two vectors. atan2 stays accurate near 0 and 180 degrees, where acos does not. */
export const angle = (a: Vec3, b: Vec3): number => Math.atan2(len(cross(a, b)), dot(a, b));
/** The world axis furthest from a direction, so a default frame never starts near-parallel to it. */
export function leastAligned(d: Vec3): Vec3 {
  const x = Math.abs(d[0]), y = Math.abs(d[1]), z = Math.abs(d[2]);
  if (x <= y && x <= z) return [1, 0, 0];
  return y <= z ? [0, 1, 0] : [0, 0, 1];
}
