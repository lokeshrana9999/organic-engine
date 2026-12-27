// Values that depend on a surface's two coordinates, with exact first and second derivatives.
import type { Jet } from './interpolate.ts';
import type { Jet2 } from '../contract/types.ts';

export type { Jet2 };

export const still = (value: number): Jet2 => [value, 0, 0, 0, 0, 0];
export const plus = (a: Jet2, b: Jet2): Jet2 => [a[0] + b[0], a[1] + b[1], a[2] + b[2], a[3] + b[3], a[4] + b[4], a[5] + b[5]];
export const scaled = (a: Jet2, k: number): Jet2 => [a[0] * k, a[1] * k, a[2] * k, a[3] * k, a[4] * k, a[5] * k];
export const times = (a: Jet2, b: Jet2): Jet2 => [
  a[0] * b[0], a[1] * b[0] + a[0] * b[1], a[2] * b[0] + a[0] * b[2],
  a[3] * b[0] + 2 * a[1] * b[1] + a[0] * b[3], a[4] * b[0] + a[1] * b[2] + a[2] * b[1] + a[0] * b[4], a[5] * b[0] + 2 * a[2] * b[2] + a[0] * b[5],
];

/** A function of one number, given by its value and two derivatives at x, taken along the surface. */
export const through = ([f, f1, f2]: Jet, x: Jet2): Jet2 =>
  [f, f1 * x[1], f1 * x[2], f2 * x[1] * x[1] + f1 * x[3], f2 * x[1] * x[2] + f1 * x[4], f2 * x[2] * x[2] + f1 * x[5]];

/** A function of two numbers, given with its derivatives by them, where both depend on the surface's coordinates. */
export const through2 = ([f, fx, fy, fxx, fxy, fyy]: Jet2, x: Jet2, y: Jet2): Jet2 => {
  const mixed = (i: 1 | 2, j: 1 | 2, ij: 3 | 4 | 5): number => fxx * x[i] * x[j] + fxy * (x[i] * y[j] + x[j] * y[i]) + fyy * y[i] * y[j] + fx * x[ij] + fy * y[ij];
  return [f, fx * x[1] + fy * y[1], fx * x[2] + fy * y[2], mixed(1, 1, 3), mixed(1, 2, 4), mixed(2, 2, 5)];
};

/** Square root and inverse, for `through`. */
export const root = (x: number): Jet => { const r = Math.sqrt(x); return [r, 1 / (2 * r), -1 / (4 * r * x)]; };
export const inverse = (x: number): Jet => [1 / x, -1 / (x * x), 2 / (x * x * x)];
