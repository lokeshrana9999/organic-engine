import { mix } from './hash.js';

// 2D gradient noise with analytic derivatives, C2, scaled so that |value| <= 1.
const DIRECTIONS = 64, GX = new Float64Array(DIRECTIONS), GY = new Float64Array(DIRECTIONS);
for (let i = 0; i < DIRECTIONS; i++) {
  GX[i] = Math.SQRT2 * Math.cos((2 * Math.PI * (i + 0.5)) / DIRECTIONS);
  GY[i] = Math.SQRT2 * Math.sin((2 * Math.PI * (i + 0.5)) / DIRECTIONS);
}
const corner = (ix, iy, seed) => mix((Math.imul(ix, 0x27d4eb2d) ^ Math.imul(iy, 0x165667b1) ^ seed) >>> 0) & (DIRECTIONS - 1);

/** Writes [value, d/dx, d/dy] into `out`. `seed` should already be hashed. */
export function gradientNoise(x, y, seed, out) {
  const ix = Math.floor(x), iy = Math.floor(y), fx = x - ix, fy = y - iy;
  const a = corner(ix, iy, seed), b = corner(ix + 1, iy, seed), c = corner(ix, iy + 1, seed), d = corner(ix + 1, iy + 1, seed);
  const na = GX[a] * fx + GY[a] * fy, nb = GX[b] * (fx - 1) + GY[b] * fy;
  const nc = GX[c] * fx + GY[c] * (fy - 1), nd = GX[d] * (fx - 1) + GY[d] * (fy - 1);
  const sx = fx * fx * fx * (fx * (6 * fx - 15) + 10), sy = fy * fy * fy * (fy * (6 * fy - 15) + 10);
  const dx = 30 * fx * fx * (1 - fx) * (1 - fx), dy = 30 * fy * fy * (1 - fy) * (1 - fy);
  const k = na - nb - nc + nd;
  out[0] = na + sx * (nb - na) + sy * (nc - na) + sx * sy * k;
  out[1] = GX[a] + sx * (GX[b] - GX[a]) + sy * (GX[c] - GX[a]) + sx * sy * (GX[a] - GX[b] - GX[c] + GX[d]) + dx * (nb - na + sy * k);
  out[2] = GY[a] + sx * (GY[b] - GY[a]) + sy * (GY[c] - GY[a]) + sx * sy * (GY[a] - GY[b] - GY[c] + GY[d]) + dy * (nc - na + sx * k);
}
