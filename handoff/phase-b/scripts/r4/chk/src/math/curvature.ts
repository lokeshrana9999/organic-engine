import type { Vec2, Vec3 } from '../contract/types.ts';
import { dot } from './vec.ts';

/**
 * Principal curvatures, largest first, from two tangent vectors a, b and the second form
 * (second derivatives . normal). Positive bends towards the normal.
 * The form is moved to orthonormal axes first: near a round spot the textbook mean/Gauss formula
 * subtracts two nearly equal numbers and loses half the digits.
 */
export function principal(a: Vec3, b: Vec3, aa: number, ab: number, bb: number): Vec2 {
  const E = dot(a, a), k = dot(a, b) / E, G = dot(b, b) - k * k * E;
  const p = aa / E, q = (ab - k * aa) / Math.sqrt(E * G), r = (bb - 2 * k * ab + k * k * aa) / G;
  const mean = (p + r) / 2, half = Math.hypot((p - r) / 2, q);
  return [mean + half, mean - half];
}
