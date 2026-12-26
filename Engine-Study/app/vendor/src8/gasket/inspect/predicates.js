// Robust geometric sign predicates on Float64 coordinates.
//
// Each predicate first evaluates a floating-point determinant with a proven
// forward error bound (Shewchuk 1997, stage A). When the bound cannot certify
// the sign, the determinant is re-evaluated exactly with BigInt integers.
// Every finite double is m * 2^e, so scaling by a common power of two makes
// the arithmetic exact. No epsilon ever decides a sign.
//
// Point arguments are any indexables of three finite numbers.

const EPS = 2 ** -53;
const O3D_BOUND = (7 + 56 * EPS) * EPS;
const O2D_BOUND = (3 + 16 * EPS) * EPS;
// Below this magnitude, products may have lost bits to underflow.
const UNDERFLOW_GUARD = 1e-200;

export const stats = { exactFallbacks: 0 };

const buf = new DataView(new ArrayBuffer(8));

/** Decompose a finite double into [BigInt mantissa, integer exponent]; x === m * 2**e. */
export function decompose(x) {
  if (!Number.isFinite(x)) throw new RangeError('predicate input is not finite');
  if (x === 0) return [0n, 0];
  buf.setFloat64(0, x);
  const hi = buf.getUint32(0);
  const lo = buf.getUint32(4);
  const biased = (hi >>> 20) & 0x7ff;
  let m = (BigInt(hi & 0xfffff) << 32n) | BigInt(lo);
  let e;
  if (biased === 0) e = -1074;
  else { m |= 1n << 52n; e = biased - 1075; }
  return [hi >>> 31 ? -m : m, e];
}

/** Scale points to a shared integer grid. Returns { points: BigInt[][], exponent }. */
export function toIntegerGrid(points) {
  const parts = points.map((p) => [decompose(p[0]), decompose(p[1]), decompose(p[2])]);
  let min = Infinity;
  for (const p of parts) for (const [m, e] of p) if (m !== 0n && e < min) min = e;
  if (min === Infinity) min = 0;
  return {
    exponent: min,
    points: parts.map((p) => p.map(([m, e]) => (m === 0n ? 0n : m << BigInt(e - min)))),
  };
}

const sgn = (b) => (b > 0n ? 1 : b < 0n ? -1 : 0);

/** Exact sign of dot(cross(b-a, c-a), d-a) for BigInt points on a shared grid. */
export function orient3dBig(a, b, c, d) {
  const bx = b[0] - a[0], by = b[1] - a[1], bz = b[2] - a[2];
  const cx = c[0] - a[0], cy = c[1] - a[1], cz = c[2] - a[2];
  const dx = d[0] - a[0], dy = d[1] - a[1], dz = d[2] - a[2];
  return sgn(dx * (by * cz - bz * cy) + dy * (bz * cx - bx * cz) + dz * (bx * cy - by * cx));
}

/**
 * Sign of dot(cross(b-a, c-a), d-a).
 * +1: d is on the side the counter-clockwise normal of (a,b,c) points to.
 *  0: the four points are exactly coplanar.
 */
export function orient3d(a, b, c, d) {
  const bx = b[0] - a[0], by = b[1] - a[1], bz = b[2] - a[2];
  const cx = c[0] - a[0], cy = c[1] - a[1], cz = c[2] - a[2];
  const dx = d[0] - a[0], dy = d[1] - a[1], dz = d[2] - a[2];
  const bycz = by * cz, bzcy = bz * cy;
  const bzcx = bz * cx, bxcz = bx * cz;
  const bxcy = bx * cy, bycx = by * cx;
  const det = dx * (bycz - bzcy) + dy * (bzcx - bxcz) + dz * (bxcy - bycx);
  const permanent =
    Math.abs(dx) * (Math.abs(bycz) + Math.abs(bzcy)) +
    Math.abs(dy) * (Math.abs(bzcx) + Math.abs(bxcz)) +
    Math.abs(dz) * (Math.abs(bxcy) + Math.abs(bycx));
  if (permanent > UNDERFLOW_GUARD) {
    const bound = O3D_BOUND * permanent;
    if (det > bound) return 1;
    if (det < -bound) return -1;
  } else if (permanent === 0 && noTinyDifferences(bx, by, bz, cx, cy, cz, dx, dy, dz)) {
    return 0; // every term has a structurally zero factor
  }
  stats.exactFallbacks++;
  const g = toIntegerGrid([a, b, c, d]).points;
  return orient3dBig(g[0], g[1], g[2], g[3]);
}

function noTinyDifferences(...v) {
  for (const x of v) if (x !== 0 && Math.abs(x) < 1e-90) return false;
  return true;
}

/**
 * Exact-sign 2D orientation of points projected by dropping `axis` (0=x,1=y,2=z).
 * Kept axes are cyclic: drop x -> (y,z), drop y -> (z,x), drop z -> (x,y), so for
 * a triangle whose normal has a positive component on `axis`, ccw stays +1.
 */
export function orient2d(a, b, c, axis) {
  const u = (axis + 1) % 3, v = (axis + 2) % 3;
  const l = (a[u] - c[u]) * (b[v] - c[v]);
  const r = (a[v] - c[v]) * (b[u] - c[u]);
  const det = l - r;
  const sum = Math.abs(l) + Math.abs(r);
  if (sum > UNDERFLOW_GUARD) {
    const bound = O2D_BOUND * sum;
    if (det > bound) return 1;
    if (det < -bound) return -1;
  } else if (sum === 0 && noTinyDifferences(a[u] - c[u], b[v] - c[v], a[v] - c[v], b[u] - c[u])) {
    return 0;
  }
  stats.exactFallbacks++;
  const g = toIntegerGrid([a, b, c]).points;
  return sgn((g[0][u] - g[2][u]) * (g[1][v] - g[2][v]) - (g[0][v] - g[2][v]) * (g[1][u] - g[2][u]));
}

/** True only when a, b, c are exactly collinear (zero-area triangle). */
export function isDegenerate(a, b, c) {
  return orient2d(a, b, c, 0) === 0 && orient2d(a, b, c, 1) === 0 && orient2d(a, b, c, 2) === 0;
}

/** Bitwise position equality (treats -0 and 0 as equal). */
export const samePoint = (a, b) => a[0] === b[0] && a[1] === b[1] && a[2] === b[2];

/** orient3d without the exact fallback: 1, -1 or 0 when certified, NaN when the filter cannot decide. */
export function orient3dFilter(a, b, c, d) {
  const bx = b[0] - a[0], by = b[1] - a[1], bz = b[2] - a[2];
  const cx = c[0] - a[0], cy = c[1] - a[1], cz = c[2] - a[2];
  const dx = d[0] - a[0], dy = d[1] - a[1], dz = d[2] - a[2];
  const bycz = by * cz, bzcy = bz * cy, bzcx = bz * cx, bxcz = bx * cz, bxcy = bx * cy, bycx = by * cx;
  const det = dx * (bycz - bzcy) + dy * (bzcx - bxcz) + dz * (bxcy - bycx);
  const permanent =
    Math.abs(dx) * (Math.abs(bycz) + Math.abs(bzcy)) +
    Math.abs(dy) * (Math.abs(bzcx) + Math.abs(bxcz)) +
    Math.abs(dz) * (Math.abs(bxcy) + Math.abs(bycx));
  if (permanent > UNDERFLOW_GUARD) {
    const bound = O3D_BOUND * permanent;
    return det > bound ? 1 : det < -bound ? -1 : NaN;
  }
  return permanent === 0 && noTinyDifferences(bx, by, bz, cx, cy, cz, dx, dy, dz) ? 0 : NaN;
}
