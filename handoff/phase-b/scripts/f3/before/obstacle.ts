// Turns a tube or bulk carrier into an Obstacle: something a leaf can rest on.
//
// Every tube and bulk body is an oval swept along a line, so at a fixed v its ring is exactly
//   S(phi) = C + cos(phi) U + sin(phi) W,   phi = 2 pi u,
// and C, U, W follow from four evaluations. They are kept in a table of cubics by v, refined until it
// agrees with the carrier, because a leaf asks for thousands of closest points and evaluating the
// carrier itself for each step of each search takes far too long.
//
// Every answer depends on the point asked about and nothing else, so the order of questions cannot
// change a result.
import type { Carrier, Obstacle, SurfacePoint, Vec2, Vec3 } from 'file:///E:/projects/personal/engine/src/contract/types.ts';
import { IssueError } from 'file:///E:/projects/personal/engine/src/carriers/input.ts';
import { angle, cross, dist, dot, len, mul, unit } from 'file:///E:/projects/personal/engine/src/math/vec.ts';

/**
 * An obstacle that also knows its own long direction. The leaf counts its wrap around that axis when
 * there is one, and otherwise by how far the obstacle's normal has turned along the route.
 */
export interface Support extends Obstacle {
  /** Unit direction of the obstacle's axis beside p. */
  axis?(p: Vec3): Vec3;
  /**
   * Least signed distance from p to any stretch of the obstacle other than the one closest to p, never
   * more than the true one. Infinity when there is none within `within` mm. A stem that hooks back may
   * hide a thin shoot from a leaf that only asks for the closest point.
   */
  elsewhere?(p: Vec3, within: number): number;
}

export interface ObstacleOptions {
  /**
   * Edge length in mm of the meshes the two parts will get. Sets `facetError` to the most a facet that
   * long can cut under the tightest curve of the surface. Left out, facetError is 0.
   */
  edge?: number;
}

export interface CarrierObstacle extends Support {
  axis(p: Vec3): Vec3;
  elsewhere(p: Vec3, within: number): number;
  /** Where on the carrier the closest point is. */
  address(p: Vec3): { chart: string; u: number; v: number };
  /** Largest distance found between the table and the carrier, mm, and the number of cells. */
  readonly table: { error: number; cells: number };
}

const TAU = 2 * Math.PI;
/** The table is refined until it is this close to the carrier in the middle of every cell, mm. */
const TABLE_ERROR = 1e-7;
const FIRST_CELLS = 64;
const HALVINGS = 14;
/** Largest distance from the oval form that still counts as rounding, mm. */
const FORM_ERROR = 1e-6;
/** Starting places for a search: two per radius of axis, within these limits. */
const LEAST_SEEDS = 16;
const MOST_SEEDS = 256;
/** A coil needs more than that: the axis may not turn further than this from one to the next, radians. */
const SEED_TURN = 0.35;
/** Past this many a question takes too long to be of use, and the support is refused. */
const TOO_MANY_SEEDS = 8192;
const BUCKETS = 1024;
const STEPS = 40;
/** Step in mm after which a search is done. */
const SETTLED = 1e-7;
/** Closest to a pole that a search goes, in v. The ring has no direction at the pole itself. */
const NEAR_POLE = 1e-9;

/** C, U, W and their derivatives by v, 18 numbers, from the carrier itself. */
function ringOf(carrier: Carrier, chart: string, v: number): number[] {
  const [a, b, c, d] = [0, 0.25, 0.5, 0.75].map((u) => carrier.evaluate(chart, u, v)), out: number[] = [];
  for (const key of ['point', 'dv'] as const) {
    for (let i = 0; i < 3; i++) out.push((a[key][i] + c[key][i]) / 2);
    for (let i = 0; i < 3; i++) out.push((a[key][i] - c[key][i]) / 2);
    for (let i = 0; i < 3; i++) out.push((b[key][i] - d[key][i]) / 2);
  }
  return out;
}

export function carrierObstacle(carrier: Carrier, options: ObstacleOptions = {}): CarrierObstacle {
  const refuse = (code: string, message: string): never => {
    throw new IssueError({ code, message, parts: [carrier.part] });
  };
  if (carrier.kind === 'sheet') refuse('not-a-support', `'${carrier.part}' is a thin sheet. Only a tube or a bulk body can be rested on.`);
  const { edge } = options;
  if (edge !== undefined && !(edge > 0 && Number.isFinite(edge))) refuse('bad-edge', `Edge length must be a positive number of mm, got ${edge}.`);
  const chart = carrier.charts[0].id;

  // The oval form is a property of today's carriers, not of the contract, so it is checked.
  let facing = 0;
  for (let i = 0; i < 24; i++) {
    const v = (i + 0.5) / 24, u = (i * 0.381966) % 1, s = carrier.evaluate(chart, u, v), c = Math.cos(TAU * u), n = Math.sin(TAU * u), q = ringOf(carrier, chart, v);
    const p: Vec3 = [0, 1, 2].map((d) => q[d] + c * q[d + 3] + n * q[d + 6]) as unknown as Vec3;
    if (!(dist(p, s.point) <= FORM_ERROR)) refuse('unsupported-section', `'${carrier.part}' does not have oval rings, so it cannot be turned into an obstacle.`);
    facing += Math.sign(dot(cross(s.du, s.dv), s.normal));
  }
  const outward = facing < 0 ? -1 : 1;

  // ---- the table
  const from: number[] = [], coefficients: number[] = [];
  let error = 0;
  const cell = (a: number, b: number, p: number[], q: number[], depth: number): void => {
    const h = b - a, c: number[] = [];
    for (let i = 0; i < 9; i++) {
      const y = p[i], m = p[i + 9] * h, rise = q[i] - y, n = q[i + 9] * h;
      c.push(y, m, 3 * rise - 2 * m - n, m + n - 2 * rise);
    }
    const mid = ringOf(carrier, chart, (a + b) / 2);
    let off = 0;
    for (let i = 0; i < 9; i++) {
      const k = 4 * i, value = c[k] + 0.5 * (c[k + 1] + 0.5 * (c[k + 2] + 0.5 * c[k + 3])), slope = c[k + 1] + c[k + 2] + 0.75 * c[k + 3];
      // The slope catches an error that happens to vanish in the middle.
      off = Math.max(off, Math.abs(value - mid[i]), Math.abs(slope - mid[i + 9] * h) / 8);
    }
    if (off > TABLE_ERROR && depth < HALVINGS) {
      cell(a, (a + b) / 2, p, mid, depth + 1);
      cell((a + b) / 2, b, mid, q, depth + 1);
      return;
    }
    error = Math.max(error, off);
    from.push(a);
    coefficients.push(...c);
  };
  let before = ringOf(carrier, chart, 0);
  for (let i = 0; i < FIRST_CELLS; i++) {
    const next = ringOf(carrier, chart, (i + 1) / FIRST_CELLS);
    cell(i / FIRST_CELLS, (i + 1) / FIRST_CELLS, before, next, 0);
    before = next;
  }
  const cells = from.length, starts = Float64Array.from([...from, 1]), table = Float64Array.from(coefficients);
  const bucket = new Uint32Array(BUCKETS + 1);
  for (let i = 0, k = 0; i <= BUCKETS; i++) {
    while (k + 1 < cells && starts[k + 1] <= i / BUCKETS) k++;
    bucket[i] = k;
  }

  /** C, U, W, then their first and second derivatives by v. */
  const ring = new Float64Array(27);
  const load = (v: number): void => {
    let k = bucket[Math.floor(v * BUCKETS)];
    while (k + 1 < cells && starts[k + 1] <= v) k++;
    const h = starts[k + 1] - starts[k], t = (v - starts[k]) / h, at = 36 * k;
    for (let i = 0; i < 9; i++) {
      const j = at + 4 * i, a = table[j + 1], b = table[j + 2], c = table[j + 3];
      ring[i] = table[j] + t * (a + t * (b + t * c));
      ring[i + 9] = (a + t * (2 * b + 3 * t * c)) / h;
      ring[i + 18] = (2 * b + 6 * t * c) / (h * h);
    }
  };

  // ---- where a search may start
  let long = 0, thick = 0, was: Vec3 | undefined;
  for (let i = 0; i <= MOST_SEEDS; i++) {
    load(i / MOST_SEEDS);
    const here: Vec3 = [ring[0], ring[1], ring[2]];
    if (was) long += dist(was, here);
    was = here;
    thick += (Math.hypot(ring[3], ring[4], ring[5]) + Math.hypot(ring[6], ring[7], ring[8])) / (2 * MOST_SEEDS + 2);
  }
  // Fastest turning of the axis, radians per v. Where the axis stands still it has no direction to turn.
  let turning = 0, way: Vec3 | undefined, wayAt = 0;
  for (let k = 0; k < cells; k++) for (let j = 0; j < 4; j++) {
    const v = starts[k] + ((j + 0.5) / 4) * (starts[k + 1] - starts[k]);
    load(v);
    const t: Vec3 = [ring[9], ring[10], ring[11]];
    if (!(len(t) > 1e-6 * long)) continue;
    if (way) turning = Math.max(turning, angle(way, t) / (v - wayAt));
    way = t;
    wayAt = v;
  }
  const SEEDS = Math.max(LEAST_SEEDS, Math.min(MOST_SEEDS, Math.ceil((2 * long) / thick)), Math.ceil(turning / SEED_TURN));
  if (SEEDS > TOO_MANY_SEEDS) refuse('support-too-coiled', `'${carrier.part}' turns too often along its length to be rested on.`);
  const seed = new Float64Array(5 * SEEDS); // C, largest and smallest radius
  for (let i = 0; i < SEEDS; i++) {
    load((i + 0.5) / SEEDS);
    const a = Math.hypot(ring[3], ring[4], ring[5]), b = Math.hypot(ring[6], ring[7], ring[8]);
    seed.set([ring[0], ring[1], ring[2], Math.max(a, b), Math.min(a, b)], 5 * i);
  }
  /** How much closer than a seed says its stretch of the body may be: half the way to its neighbours, and a tenth for the bend. */
  const slack = new Float64Array(SEEDS);
  for (let i = 0; i < SEEDS; i++) for (const v of [i / SEEDS, (i + 1) / SEEDS]) {
    load(v);
    const k = 5 * i, wider = Math.max(Math.hypot(ring[3], ring[4], ring[5]), Math.hypot(ring[6], ring[7], ring[8])) - seed[k + 3];
    slack[i] = Math.max(slack[i], 1.1 * Math.hypot(ring[0] - seed[k], ring[1] - seed[k + 1], ring[2] - seed[k + 2]) + Math.max(0, wider));
  }

  // The last search's result. Written by `find`, read straight afterwards by the four questions below.
  let X = 0, Y = 0, Z = 0, nx = 0, ny = 0, nz = 0, distance = 0, phi = 0, place = 0;

  /**
   * Newton's method on the distance, from the place on the axis v0. True when it settles at a least distance.
   * The steps are worked out from the surface's own slope and curvature, not from how fast u and v run
   * there, so a pole, where u spins without moving, is an ordinary place.
   */
  const descend = (px: number, py: number, pz: number, v0: number): boolean => {
    let v = v0;
    load(v);
    // Slide along the axis to the point level with p, then start at the closest point of that oval.
    const cc = ring[9] * ring[9] + ring[10] * ring[10] + ring[11] * ring[11];
    if (cc > 0) {
      const slide = ((px - ring[0]) * ring[9] + (py - ring[1]) * ring[10] + (pz - ring[2]) * ring[11]) / cc;
      v = Math.min(1 - 0.25 / SEEDS, Math.max(0.25 / SEEDS, v + Math.min(1 / SEEDS, Math.max(-1 / SEEDS, slide))));
      load(v);
    }
    const a = Math.sqrt(ring[3] * ring[3] + ring[4] * ring[4] + ring[5] * ring[5]), b = Math.sqrt(ring[6] * ring[6] + ring[7] * ring[7] + ring[8] * ring[8]);
    const ex = px - ring[0], ey = py - ring[1], ez = pz - ring[2], most = 0.5 * Math.max(a, b);
    let f = ovalAngle((ex * ring[3] + ey * ring[4] + ez * ring[5]) / a, (ex * ring[6] + ey * ring[7] + ez * ring[8]) / b, a, b);
    for (let i = 0, last = false; i < STEPS; i++) {
      if (i) load(v);
      const c = Math.cos(f), n = Math.sin(f);
      const ox = c * ring[3] + n * ring[6], oy = c * ring[4] + n * ring[7], oz = c * ring[5] + n * ring[8];
      const ax = c * ring[6] - n * ring[3], ay = c * ring[7] - n * ring[4], az = c * ring[8] - n * ring[5];
      const bx = ring[9] + c * ring[12] + n * ring[15], by = ring[10] + c * ring[13] + n * ring[16], bz = ring[11] + c * ring[14] + n * ring[17];
      let mx = ay * bz - az * by, my = az * bx - ax * bz, mz = ax * by - ay * bx;
      const size = outward / Math.sqrt(mx * mx + my * my + mz * mz);
      mx *= size; my *= size; mz *= size;
      const x = ring[0] + ox, y = ring[1] + oy, z = ring[2] + oz, dx = x - px, dy = y - py, dz = z - pz;
      if (last) {
        X = x; Y = y; Z = z; nx = mx; ny = my; nz = mz; phi = f; place = v;
        return true;
      }
      const g1 = dx * ax + dy * ay + dz * az, g2 = dx * bx + dy * by + dz * bz, over = dx * mx + dy * my + dz * mz;
      const e11 = ax * ax + ay * ay + az * az, e12 = ax * bx + ay * by + az * bz, e22 = bx * bx + by * by + bz * bz;
      let h11 = e11 - over * (mx * ox + my * oy + mz * oz);
      let h12 = e12 + over * (mx * (c * ring[15] - n * ring[12]) + my * (c * ring[16] - n * ring[13]) + mz * (c * ring[17] - n * ring[14]));
      let h22 = e22 + over * (mx * (ring[18] + c * ring[21] + n * ring[24]) + my * (ring[19] + c * ring[22] + n * ring[25]) + mz * (ring[20] + c * ring[23] + n * ring[26]));
      let det = h11 * h22 - h12 * h12;
      const newton = h11 > 0 && det > 1e-10 * e11 * e22;
      if (!newton) {
        // Not bowl-shaped here: step to the closest point of the tangent plane instead.
        h11 = e11; h12 = e12; h22 = e22;
        det = h11 * h22 - h12 * h12;
      }
      let df = -(h22 * g1 - h12 * g2) / det, dv = -(h11 * g2 - h12 * g1) / det;
      const length = Math.sqrt(e11 * df * df + 2 * e12 * df * dv + e22 * dv * dv);
      if (!(length < Infinity)) return false;
      if (length > most) { df *= most / length; dv *= most / length; }
      // Each step squares the error, so what is left after a step this small is below rounding.
      last = newton && length < SETTLED;
      const far = v > 0.5, q = far ? 1 - v : v, dq = far ? -dv : dv;
      if (q * q * e22 < 2 * (ox * ox + oy * oy + oz * oz)) {
        // On the round of a pole (q, f) are polar coordinates: walk straight, also across the pole.
        const along = q + dq, aside = q * df, to = Math.max(NEAR_POLE, Math.sqrt(along * along + aside * aside));
        f += Math.atan2(aside, along);
        v = far ? 1 - to : to;
      } else {
        f += df;
        v = Math.min(1 - NEAR_POLE, Math.max(NEAR_POLE, v + dv));
      }
    }
    return false;
  };

  const score = new Float64Array(SEEDS);
  /** Whether seed i is the closest of its stretch: only those are worth a search. */
  const leads = (i: number): boolean => !((i > 0 && score[i - 1] < score[i]) || (i + 1 < SEEDS && score[i + 1] <= score[i]));
  // Several questions in a row are often about one point. Asking again gives the same bits either way.
  let askedX = NaN, askedY = NaN, askedZ = NaN;
  /** Closest point to p. Leaves NaN behind when no search settles: never a made-up answer. */
  const find = (p: Vec3): void => {
    const px = p[0], py = p[1], pz = p[2];
    if (px === askedX && py === askedY && pz === askedZ) return;
    askedX = px; askedY = py; askedZ = pz;
    // The surface is at least `score - slack` from p along a stretch, and somewhere at most `most`.
    let most = Infinity;
    for (let i = 0, k = 0; i < SEEDS; i++, k += 5) {
      const x = px - seed[k], y = py - seed[k + 1], z = pz - seed[k + 2], d = Math.sqrt(x * x + y * y + z * z);
      score[i] = d - seed[k + 3];
      if (d - seed[k + 4] < most) most = d - seed[k + 4];
    }
    distance = Infinity;
    let inside = false;
    let sx = NaN, sy = NaN, sz = NaN, sn = NaN, tn = NaN, un = NaN, sf = NaN, sv = NaN;
    for (let i = 0; i < SEEDS; i++) {
      if (score[i] - slack[i] > most || score[i] - slack[i] > distance || !leads(i)) continue;
      if (!descend(px, py, pz, (i + 0.5) / SEEDS)) continue;
      const d = Math.sqrt((px - X) ** 2 + (py - Y) ** 2 + (pz - Z) ** 2), within = (px - X) * nx + (py - Y) * ny + (pz - Z) * nz < 0;
      // Inside one stretch is inside the body, however close the outside of another one is.
      if (within === inside ? d >= distance : inside) continue;
      inside = within;
      distance = d; sx = X; sy = Y; sz = Z; sn = nx; tn = ny; un = nz; sf = phi; sv = place;
    }
    X = sx; Y = sy; Z = sz; nx = sn; ny = tn; nz = un; phi = sf; place = sv;
    distance = (px - X) * nx + (py - Y) * ny + (pz - Z) * nz;
  };
  const turn = (): number => {
    const u = phi / TAU - Math.floor(phi / TAU);
    return u < 1 ? u : 0;
  };

  class Foot {
    readonly point: Vec3 = [X, Y, Z];
    readonly normal: Vec3 = [nx, ny, nz];
    readonly u = turn();
    readonly v = place;
    /** Worked out when asked for: most callers only need the point and the normal. */
    get curvature(): Vec2 {
      return Number.isNaN(this.v) ? [NaN, NaN] : carrier.evaluate(chart, this.u, this.v).curvature;
    }
  }

  let facetError = 0;
  if (edge !== undefined) {
    let sharpest = 0;
    for (let i = 0; i < 128; i++) for (let j = 0; j < 32; j++) {
      const s: SurfacePoint = carrier.evaluate(chart, j / 32, (i + 0.5) / 128);
      sharpest = Math.max(sharpest, Math.abs(s.curvature[0]) + Math.abs(s.curvature[1]));
    }
    // Middle of a square facet: its two sides each sag by edge^2 / 8 over their own radius.
    facetError = (edge * edge * sharpest) / 8;
  }

  return {
    part: carrier.part,
    facetError,
    table: { error, cells },
    clearance(p) {
      find(p);
      return distance;
    },
    foot(p) {
      find(p);
      return new Foot();
    },
    elsewhere(p, within) {
      find(p);
      const x = X, y = Y, z = Z, a = nx, b = ny, c = nz, d = distance, f = phi, v = place;
      let least = Infinity;
      for (let i = 0; i < SEEDS; i++) {
        const low = score[i] - slack[i];
        if (!(low < within && low < least) || !leads(i)) continue;
        if (!descend(p[0], p[1], p[2], (i + 0.5) / SEEDS)) { least = low; continue; }
        // A search that ends in the closest point has found nothing else.
        if (Math.abs(X - x) + Math.abs(Y - y) + Math.abs(Z - z) > 1e-3) least = Math.min(least, (p[0] - X) * nx + (p[1] - Y) * ny + (p[2] - Z) * nz);
      }
      X = x; Y = y; Z = z; nx = a; ny = b; nz = c; distance = d; phi = f; place = v;
      return least < within ? least : Infinity;
    },
    address(p) {
      find(p);
      return { chart, u: turn(), v: place };
    },
    axis(p) {
      find(p);
      // At the very end the axis has no speed; a little way in it runs the same way.
      load(Math.min(1 - 1e-4, Math.max(1e-4, place)));
      const t: Vec3 = [ring[9], ring[10], ring[11]];
      return len(t) > 0 ? unit(t) : mul(t, NaN);
    },
  };
}

/** Angle, as the ring counts it, of the point of an oval closest to (x, y). A few steps along its evolute. */
function ovalAngle(x: number, y: number, a: number, b: number): number {
  const px = Math.abs(x), py = Math.abs(y);
  let c = Math.SQRT1_2, n = Math.SQRT1_2;
  for (let i = 0; i < 3; i++) {
    const ex = ((a * a - b * b) * c * c * c) / a, ey = ((b * b - a * a) * n * n * n) / b;
    const r = Math.sqrt((a * c - ex) ** 2 + (b * n - ey) ** 2), qx = px - ex, qy = py - ey, q = Math.sqrt(qx * qx + qy * qy) || 1;
    c = Math.min(1, Math.max(0, ((qx * r) / q + ex) / a));
    n = Math.min(1, Math.max(0, ((qy * r) / q + ey) / b));
    const size = Math.sqrt(c * c + n * n) || 1;
    c /= size;
    n /= size;
  }
  return Math.atan2(y < 0 ? -n : n, x < 0 ? -c : c);
}
