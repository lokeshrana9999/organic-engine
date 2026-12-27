// Seeded gradient noise after vendor/study/botanical/core/noise.js, with second derivatives, and on a lattice that may close on itself.
import type { Jet2 } from '../contract/types.ts';
import { hashString, mix } from '../../vendor/study/botanical/core/hash.js';

const DIRECTIONS = 64;
const GX = Array.from({ length: DIRECTIONS }, (_, i) => Math.SQRT2 * Math.cos((2 * Math.PI * (i + 0.5)) / DIRECTIONS));
const GY = Array.from({ length: DIRECTIONS }, (_, i) => Math.SQRT2 * Math.sin((2 * Math.PI * (i + 0.5)) / DIRECTIONS));

const corner = (i: number, j: number, seed: number): number => mix((Math.imul(i, 0x27d4eb2d) ^ Math.imul(j, 0x165667b1) ^ seed) >>> 0) & (DIRECTIONS - 1);

/** The seed for a named use of noise, so that two uses with one seed do not look alike. */
export const seedOf = (name: string, seed: number): number => hashString(name, seed) as number;

/**
 * Noise between -1 and 1 at a point of the lattice, with its derivatives by x and y. With `turn`, a step of the lattice by whole
 * numbers, the noise is the same again after that step.
 */
export function gradientNoise(x: number, y: number, seed: number, turn?: readonly [number, number]): Jet2 {
  const i = Math.floor(x), j = Math.floor(y), p = x - i, q = y - j;
  const at = (a: number, b: number): number => {
    if (!turn) return corner(a, b, seed);
    // Of all the lattice points that stand for the same place, always the one within the first turn.
    const [m, n] = turn, k = Math.abs(n) >= Math.abs(m) ? Math.floor(b / n) : Math.floor(a / m);
    return corner(a - k * m, b - k * n, seed);
  };
  const a = at(i, j), b = at(i + 1, j), c = at(i, j + 1), d = at(i + 1, j + 1);
  const na = GX[a] * p + GY[a] * q, nb = GX[b] * (p - 1) + GY[b] * q - na, nc = GX[c] * p + GY[c] * (q - 1) - na, k = GX[d] * (p - 1) + GY[d] * (q - 1) - nb - nc - na;
  const bx = GX[b] - GX[a], by = GY[b] - GY[a], cx = GX[c] - GX[a], cy = GY[c] - GY[a], kx = GX[d] - GX[a] - bx - cx, ky = GY[d] - GY[a] - by - cy;
  const s = p * p * p * (p * (6 * p - 15) + 10), s1 = 30 * p * p * (1 - p) * (1 - p), s2 = 60 * p * (1 - p) * (1 - 2 * p);
  const t = q * q * q * (q * (6 * q - 15) + 10), t1 = 30 * q * q * (1 - q) * (1 - q), t2 = 60 * q * (1 - q) * (1 - 2 * q);
  return [
    na + s * nb + t * nc + s * t * k,
    GX[a] + s * bx + t * cx + s * t * kx + s1 * (nb + t * k),
    GY[a] + s * by + t * cy + s * t * ky + t1 * (nc + s * k),
    2 * s1 * (bx + t * kx) + s2 * (nb + t * k),
    t1 * (cx + s * kx) + s1 * (by + t * ky + t1 * k),
    2 * t1 * (cy + s * ky) + t2 * (nc + s * k),
  ];
}
