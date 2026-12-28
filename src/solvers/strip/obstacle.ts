// Turns a tube or bulk carrier into an Obstacle: something a strip can rest on.
//
// Every tube and bulk body is an oval swept along a line, so at a fixed v its ring is exactly
//   S(phi) = C + cos(phi) U + sin(phi) W,   phi = 2 pi u,
// and C, U, W follow from four evaluations. They are kept in a table of cubics by v, refined until it
// agrees with the carrier, because a strip asks for thousands of closest points and evaluating the
// carrier itself for each step of each search takes far too long.
//
// Searches start at even steps along the body. That is enough where the surface runs smoothly. Where it
// turns quickly, as at the raised ring of a jointed pipe, a search can settle on the wrong side of the
// ring. Those stretches are cut into short pieces, the distance to the ring in the middle of each piece
// is worked out, and every piece that could still hold the closest point is searched.
//
// Every answer depends on the point asked about and nothing else, so the order of questions cannot
// change a result.
import type { Carrier, Obstacle, SurfacePoint, Vec2, Vec3 } from '../../contract/types.ts';
import { IssueError } from '../../carriers/input.ts';
import { angle, cross, dist, dot, len, mul, unit } from '../../math/vec.ts';

/**
 * An obstacle that also knows its own long direction. The strip counts its wrap around that axis when
 * there is one, and otherwise by how far the obstacle's normal has turned along the route.
 */
export interface Support extends Obstacle {
  /** Unit direction of the obstacle's axis beside p. */
  axis?(p: Vec3): Vec3;
  /**
   * Least signed distance from p to any stretch of the obstacle other than the one closest to p, never
   * more than the true one. Infinity when there is none within `within` mm. A pole that hooks back may
   * hide a thin shoot from a strip that only asks for the closest point. A narrow ring or groove counts as
   * another stretch where it stands out past the tangent plane at the closest point.
   */
  elsewhere?(p: Vec3, within: number): number;
}

export interface ObstacleOptions {
  /**
   * Edge length in mm of the meshes the two parts will get. Sets `facetError` to the most a facet that
   * long can cut under the tightest curve of the surface. Left out, facetError is 0.
   */
  edge?: number;
  /** Questions come close after each other, so that the last answer says how far to look for the next. Of two places equally close it may then find either. */
  close?: boolean;
  /** Close enough to lay something against it, and quicker to set up for a surface that takes long to ask. */
  rough?: boolean;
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
/** The carrier is looked at in this many more places per first cell: a narrow ring may miss a cell's ends and middle. */
const PROBES = 32;
/** Where around the ring, u. Any place will do that sees both C, U and W. */
const PROBE_U = 0.137;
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
/** A stretch between two starts is rough when its surface turns outwards, or turns at all, by more than HOLLOW or SHARP, radians. */
const HOLLOW = 0.04;
const STANDS = 0.1;
const SHARP = 0.6;
/** Turning of the surface within one piece of a rough stretch, radians. */
const PIECE_TURN = 0.2;
/** Lines along the body on which that is looked at. */
const LINES = 8;
/** Half pieces that a search may walk before it is given up. */
const WALK = 8;
/**
 * A piece counts as standing out past a tangent plane from this height on, mm, plus this share of the way to it:
 * a hollow as shallow as that is seen by whoever compares the closest points of a few places.
 */
const RISE = 5e-3;
const SLANT = 0.01;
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
  if (carrier.kind === 'sheet') refuse('not-a-support', `'${carrier.part}' is a thin sheet. Only a tube or a solid can be rested on.`);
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
  const probes: Vec3[] = Array.from({ length: FIRST_CELLS * PROBES }, (_, i) => carrier.evaluate(chart, PROBE_U, (i + 0.5) / (FIRST_CELLS * PROBES)).point);
  const probeC = Math.cos(TAU * PROBE_U), probeS = Math.sin(TAU * PROBE_U);
  /** Whether the cubics c over a..b miss the carrier at a probe. */
  const missed = (a: number, b: number, c: readonly number[]): boolean => {
    for (let i = Math.max(0, Math.ceil(a * probes.length - 0.5)); i < probes.length && (i + 0.5) / probes.length < b; i++) {
      const t = ((i + 0.5) / probes.length - a) / (b - a), at = (k: number): number => c[k] + t * (c[k + 1] + t * (c[k + 2] + t * c[k + 3]));
      for (let d = 0; d < 3; d++) if (Math.abs(at(4 * d) + probeC * at(4 * d + 12) + probeS * at(4 * d + 24) - probes[i][d]) > 2 * TABLE_ERROR) return true;
    }
    return false;
  };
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
    if (depth < HALVINGS && (off > TABLE_ERROR || missed(a, b, c))) {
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
  const widen = (i: number, v: number): void => {
    load(v);
    const k = 5 * i, wider = Math.max(Math.hypot(ring[3], ring[4], ring[5]), Math.hypot(ring[6], ring[7], ring[8])) - seed[k + 3];
    slack[i] = Math.max(slack[i], 1.1 * Math.hypot(ring[0] - seed[k], ring[1] - seed[k + 1], ring[2] - seed[k + 2]) + Math.max(0, wider));
  };

  // ---- rough stretches and their pieces
  const LINE = Array.from({ length: LINES }, (_, j) => [Math.cos((TAU * j) / LINES), Math.sin((TAU * j) / LINES)]);
  /** At v: the direction along the body on every line, and the way out of the surface there. */
  const directions = (v: number, along: Float64Array, out: Float64Array): void => {
    load(v);
    for (let j = 0; j < LINES; j++) {
      const [c, n] = LINE[j], o = 3 * j;
      const bx = ring[9] + c * ring[12] + n * ring[15], by = ring[10] + c * ring[13] + n * ring[16], bz = ring[11] + c * ring[14] + n * ring[17], b = Math.sqrt(bx * bx + by * by + bz * bz);
      along[o] = bx / b; along[o + 1] = by / b; along[o + 2] = bz / b;
      const ax = c * ring[6] - n * ring[3], ay = c * ring[7] - n * ring[4], az = c * ring[8] - n * ring[5];
      out[o] = outward * (ay * bz - az * by); out[o + 1] = outward * (az * bx - ax * bz); out[o + 2] = outward * (ax * by - ay * bx);
    }
  };
  // 0 smooth, 1 a shallow hollow, 2 steep enough to stand out from the surface beside it.
  const facingOut = new Float64Array(3 * LINES), rough = new Uint8Array(SEEDS), firstPiece = new Uint32Array(SEEDS + 1), ends: number[] = [0];
  for (let i = 0, k = 0; i < SEEDS; i++) {
    const a = i / SEEDS, b = (i + 1) / SEEDS, places: number[] = [];
    while (k + 1 < cells && starts[k + 1] <= a) k++;
    for (let m = k; m < cells && starts[m] < b; m++) for (let j = 0; j < 4; j++) {
      const v = starts[m] + (j / 4) * (starts[m + 1] - starts[m]);
      if (v > a && v < b) places.push(v);
    }
    places.push(b);
    let last = new Float64Array(3 * LINES), here = new Float64Array(3 * LINES), thin = Infinity, widest = 0;
    directions(a === 0 ? NEAR_POLE : a, last, facingOut);
    const hollow = new Float64Array(LINES), whole = new Float64Array(LINES), part = new Float64Array(LINES), cuts: number[] = [];
    widen(i, a);
    for (const v of places) {
      widen(i, v);
      directions(v === 1 ? 1 - NEAR_POLE : v, here, facingOut);
      const size = Math.hypot(ring[3], ring[4], ring[5]);
      thin = Math.min(thin, size);
      widest = Math.max(widest, size);
      let most = 0;
      for (let j = 0; j < LINES; j++) {
        const o = 3 * j, x = here[o] - last[o], y = here[o + 1] - last[o + 1], z = here[o + 2] - last[o + 2], turned = 2 * Math.asin(Math.min(1, Math.sqrt(x * x + y * y + z * z) / 2));
        whole[j] += turned;
        part[j] += turned;
        most = Math.max(most, part[j]);
        if (x * facingOut[o] + y * facingOut[o + 1] + z * facingOut[o + 2] > 0) hollow[j] += turned;
      }
      if (most > PIECE_TURN && v < b) { cuts.push(v); part.fill(0); }
      [last, here] = [here, last];
    }
    // An end cap turns a lot as well, but always inwards and down to a point: one start is enough there.
    rough[i] = Math.max(...hollow) > STANDS || (thin > 0.5 * widest && Math.max(...whole) > SHARP) ? 2 : Math.max(...hollow) > HOLLOW ? 1 : 0;
    // The others are only cut for a search that fails.
    if (rough[i]) ends.push(...cuts, b);
    else for (let j = 1; j <= 4; j++) ends.push(a + ((b - a) * j) / 4);
    firstPiece[i + 1] = ends.length - 1;
  }
  // The flank of a ring may run on into the next stretch, and must be judged together with the rest of the ring.
  const steep = rough.slice();
  for (let i = 0; i < SEEDS; i++) if (!rough[i] && (steep[i - 1] || steep[i + 1])) rough[i] = 1;
  const PIECES = ends.length - 1;
  if (PIECES > 4 * TOO_MANY_SEEDS) refuse('support-too-coiled', `'${carrier.part}' turns too often along its length to be rested on.`);
  /** Of each piece its middle ring: C, the directions of U and W, their lengths. Then how far a line runs in half the piece, and its speed and bend by v over that half. */
  const PIECE = 14, piece = new Float64Array(PIECE * PIECES);
  /** Pieces are measured when they are first needed: those of a smooth stretch hardly ever are. */
  const measured = new Uint8Array(PIECES);
  const measurePiece = (j: number): void => {
    measured[j] = 1;
    const half = (ends[j + 1] - ends[j]) / 2, middle = ends[j] + half;
    let speed = 0, bend = 0;
    for (let m = 0; m <= 8; m++) {
      load(Math.min(1 - NEAR_POLE, Math.max(NEAR_POLE, middle + (m / 4 - 1) * half)));
      for (const [c, n] of LINE) {
        speed = Math.max(speed, Math.hypot(ring[9] + c * ring[12] + n * ring[15], ring[10] + c * ring[13] + n * ring[16], ring[11] + c * ring[14] + n * ring[17]));
        bend = Math.max(bend, Math.hypot(ring[18] + c * ring[21] + n * ring[24], ring[19] + c * ring[22] + n * ring[25], ring[20] + c * ring[23] + n * ring[26]));
      }
    }
    load(middle);
    const a = Math.hypot(ring[3], ring[4], ring[5]), b = Math.hypot(ring[6], ring[7], ring[8]);
    // A tenth more, for what lies between the places looked at.
    piece.set([ring[0], ring[1], ring[2], ring[3] / a, ring[4] / a, ring[5] / a, ring[6] / b, ring[7] / b, ring[8] / b, a, b, 1.1 * speed * half, (1.1 * speed * half) ** 2 / 2, (1.1 * bend * half * half) / 2], PIECE * j);
  };

  // The last search's result. Written by `find`, read straight afterwards by the four questions below.
  let X = 0, Y = 0, Z = 0, nx = 0, ny = 0, nz = 0, distance = 0, phi = 0, place = 0;

  /**
   * Newton's method on the distance, from the place on the axis v0, or from v0 itself when `slide` is false.
   * True when it settles at a least distance.
   * The steps are worked out from the surface's own slope and curvature, not from how fast u and v run
   * there, so a pole, where u spins without moving, is an ordinary place.
   */
  const descend = (px: number, py: number, pz: number, v0: number, slide = true): boolean => {
    let v = v0;
    load(v);
    // Slide along the axis to the point level with p, then start at the closest point of that oval.
    const cc = ring[9] * ring[9] + ring[10] * ring[10] + ring[11] * ring[11];
    if (slide && cc > 0) {
      const by = ((px - ring[0]) * ring[9] + (py - ring[1]) * ring[10] + (pz - ring[2]) * ring[11]) / cc;
      v = Math.min(1 - 0.25 / SEEDS, Math.max(0.25 / SEEDS, v + Math.min(1 / SEEDS, Math.max(-1 / SEEDS, by))));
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

  /** Distance from p to the middle ring of a piece. */
  const toRing = (px: number, py: number, pz: number, j: number): number => {
    const k = PIECE * j, ex = px - piece[k], ey = py - piece[k + 1], ez = pz - piece[k + 2], a = piece[k + 9], b = piece[k + 10];
    return fromOval(ex * ex + ey * ey + ez * ez, ex * piece[k + 3] + ey * piece[k + 4] + ez * piece[k + 5], ex * piece[k + 6] + ey * piece[k + 7] + ez * piece[k + 8], a, b);
  };
  const roughAt = (v: number, from = 1): boolean => rough[Math.min(SEEDS - 1, Math.floor(v * SEEDS))] >= from;
  /**
   * Goes to the closest point of the ring at v and strips it behind like a search does. Returns how fast the distance
   * grows with v there, times the distance: 0 at a closest point of the whole surface.
   */
  const visit = (px: number, py: number, pz: number, v: number): number => {
    load(v);
    const ex = px - ring[0], ey = py - ring[1], ez = pz - ring[2], a = Math.hypot(ring[3], ring[4], ring[5]), b = Math.hypot(ring[6], ring[7], ring[8]);
    const x = (ex * ring[3] + ey * ring[4] + ez * ring[5]) / a, y = (ex * ring[6] + ey * ring[7] + ez * ring[8]) / b;
    let f = ovalAngle(x, y, a, b), c = Math.cos(f), n = Math.sin(f);
    for (let i = 0; i < 4; i++) {
      const slope = x * a * n - y * b * c - (a * a - b * b) * c * n, bend = x * a * c + y * b * n - (a * a - b * b) * (c * c - n * n);
      if (!(bend > 0)) break;
      f -= slope / bend;
      c = Math.cos(f); n = Math.sin(f);
    }
    const ax = c * ring[6] - n * ring[3], ay = c * ring[7] - n * ring[4], az = c * ring[8] - n * ring[5];
    const bx = ring[9] + c * ring[12] + n * ring[15], by = ring[10] + c * ring[13] + n * ring[16], bz = ring[11] + c * ring[14] + n * ring[17];
    X = ring[0] + c * ring[3] + n * ring[6]; Y = ring[1] + c * ring[4] + n * ring[7]; Z = ring[2] + c * ring[5] + n * ring[8];
    nx = ay * bz - az * by; ny = az * bx - ax * bz; nz = ax * by - ay * bx;
    const size = outward / Math.sqrt(nx * nx + ny * ny + nz * nz);
    nx *= size; ny *= size; nz *= size; phi = f; place = v;
    return (X - px) * bx + (Y - py) * by + (Z - pz) * bz;
  };
  /**
   * Search from piece j, for a point closer than its middle ring. The curvature of a profile may jump at a crest,
   * and Newton's method can then go back and forth across it for ever. So when it fails, walk downhill along the
   * body until the distance grows again, and halve that stretch. A walk that strips least..most, in v, is 'gone': what lies there is searched by itself.
   */
  const descendFrom = (px: number, py: number, pz: number, j: number, start: number, least: number, most: number): 'found' | 'gone' | 'lost' => {
    const closer = (): boolean => Math.sqrt((px - X) ** 2 + (py - Y) ** 2 + (pz - Z) ** 2) <= start + SETTLED, step = (ends[j + 1] - ends[j]) / 2;
    // A step may also have thrown it to another ring altogether.
    if (descend(px, py, pz, ends[j] + step, false) && closer() && place >= least && place <= most) return 'found';
    let down = ends[j] + step, up = down;
    const slope = visit(px, py, pz, down);
    if (!Number.isFinite(slope)) return 'lost';
    if (slope !== 0) for (let i = 1; ; i++) {
      up = Math.min(1 - NEAR_POLE, Math.max(NEAR_POLE, down - Math.sign(slope) * step));
      if (up < least || up > most) return 'gone';
      if (visit(px, py, pz, up) * slope <= 0) break;
      if (i === WALK || up === down) return 'lost';
      down = up;
    }
    for (let i = 0; i < 52 && down !== up; i++) {
      const m = (down + up) / 2;
      if (visit(px, py, pz, m) * slope > 0) down = m; else up = m;
    }
    return closer() ? 'found' : 'lost';
  };

  const score = new Float64Array(SEEDS), near = new Float64Array(PIECES);
  /** Whether seed i is the closest of its stretch: only those are worth a search. Rough neighbours are searched by themselves. */
  const leads = (i: number): boolean => !((i > 0 && !rough[i - 1] && score[i - 1] < score[i]) || (i + 1 < SEEDS && !rough[i + 1] && score[i + 1] <= score[i]));
  /**
   * The closest point in the stretches from..to, as far as they may hold one closer than `limit`, by looking at every
   * piece. The distance, Infinity when there is none that close, or NaN when a piece that may be closer gave no answer.
   */
  const scan = (px: number, py: number, pz: number, from: number, to: number, limit: number): number => {
    let floor = Infinity, got = Infinity, doubt = Infinity, gone = false;
    // A smooth stretch goes on into its smooth neighbours, a run of rough ones ends where it ends.
    const smooth = !rough[from], least = (smooth && from > 0 && !rough[from - 1] ? from - 1 : from) / SEEDS, most = (smooth && to + 1 < SEEDS && !rough[to + 1] ? to + 2 : to + 1) / SEEDS;
    for (let i = from; i <= to; i++) {
      const out = score[i] - slack[i] > limit;
      for (let j = firstPiece[i]; j < firstPiece[i + 1]; j++) {
        if (!out && !measured[j]) measurePiece(j);
        near[j] = out ? Infinity : toRing(px, py, pz, j);
        if (near[j] < floor) floor = near[j];
      }
    }
    let x = NaN, y = NaN, z = NaN, a = NaN, b = NaN, c = NaN, f = NaN, v = NaN;
    for (let j = firstPiece[from]; j < firstPiece[to + 1]; j++) {
      const k = PIECE * j, d = near[j], way = piece[k + 11];
      if (d === Infinity) continue;
      // A closest point inside the piece has the lines through it level with p there, so the middle ring is at most this much further.
      const low = d - (d > way ? Math.min(way, piece[k + 12] / (d - way) + piece[k + 13]) : way);
      if (low > got || low > floor) continue;
      const end = descendFrom(px, py, pz, j, d, least, most);
      if (end === 'gone') { gone = true; continue; }
      if (end === 'lost') { if (low < doubt) doubt = low; continue; }
      const found = Math.sqrt((px - X) ** 2 + (py - Y) ** 2 + (pz - Z) ** 2);
      if (found < got) { got = found; x = X; y = Y; z = Z; a = nx; b = ny; c = nz; f = phi; v = place; }
    }
    if (doubt < got || (got > floor + SETTLED && floor < Infinity && !gone)) return NaN;
    X = x; Y = y; Z = z; nx = a; ny = b; nz = c; phi = f; place = v;
    return got;
  };
  // Several questions in a row are often about one point. Asking again gives the same bits either way.
  let askedX = NaN, askedY = NaN, askedZ = NaN;
  // The best of the searches so far.
  let inside = false, sx = NaN, sy = NaN, sz = NaN, sn = NaN, tn = NaN, un = NaN, sf = NaN, sv = NaN;
  const keep = (px: number, py: number, pz: number, d: number): void => {
    const within = (px - X) * nx + (py - Y) * ny + (pz - Z) * nz < 0;
    // Inside one stretch is inside the body, however close the outside of another one is.
    if (within === inside ? d >= distance : inside) return;
    inside = within;
    distance = d; sx = X; sy = Y; sz = Z; sn = nx; tn = ny; un = nz; sf = phi; sv = place;
  };
  /** Closest point to p. Leaves NaN behind when no search settles: never a made-up answer. */
  const find = (p: Vec3): void => {
    const px = p[0], py = p[1], pz = p[2];
    if (px === askedX && py === askedY && pz === askedZ) return;
    askedX = px; askedY = py; askedZ = pz;
    // The surface is at least `score - slack` from p along a stretch. Beside the seed whose middle is closest
    // to p it is at most `most` away. Other seeds say nothing about that: next to a sudden step in the radius,
    // p may lie closer to the axis than the thick part is wide and still be outside.
    let most = Infinity, closest = Infinity;
    for (let i = 0, k = 0; i < SEEDS; i++, k += 5) {
      const x = px - seed[k], y = py - seed[k + 1], z = pz - seed[k + 2], d = Math.sqrt(x * x + y * y + z * z);
      score[i] = d - seed[k + 3];
      if (d < closest) { closest = d; most = rough[i] ? Infinity : d - seed[k + 4]; }
    }
    distance = Infinity;
    inside = false;
    sx = sy = sz = sn = tn = un = sf = sv = NaN;
    let doubt = Infinity;
    for (let i = 0; i < SEEDS; i++) {
      const low = score[i] - slack[i];
      if (rough[i]) {
        // Neighbouring rough stretches are one: behind the far side of a ring is not inside the body.
        let to = i;
        while (to + 1 < SEEDS && rough[to + 1]) to++;
        const d = scan(px, py, pz, i, to, Math.min(most, distance));
        if (Number.isNaN(d)) { for (; i <= to; i++) doubt = Math.min(doubt, score[i] - slack[i]); } else if (d < Infinity) keep(px, py, pz, d);
        i = to;
        continue;
      }
      if (low > most || low > distance || !leads(i)) continue;
      if (descend(px, py, pz, (i + 0.5) / SEEDS)) {
        if (!roughAt(place)) keep(px, py, pz, Math.sqrt((px - X) ** 2 + (py - Y) ** 2 + (pz - Z) ** 2));
        continue;
      }
      const d = scan(px, py, pz, i, i, Infinity);
      if (Number.isNaN(d)) doubt = Math.min(doubt, low); else if (!roughAt(place)) keep(px, py, pz, d);
    }
    // A stretch that gave no answer may hold a closer point.
    if (doubt < distance) sx = NaN;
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
        if (!(low < within && low < least)) continue;
        if (rough[i] === 2) {
          for (let j = firstPiece[i], k = PIECE * j; j < firstPiece[i + 1]; j++, k += PIECE) {
            if (!measured[j]) measurePiece(j);
            const across = piece[k + 9] * (piece[k + 3] * a + piece[k + 4] * b + piece[k + 5] * c), over = piece[k + 10] * (piece[k + 6] * a + piece[k + 7] * b + piece[k + 8] * c);
            const height = (piece[k] - x) * a + (piece[k + 1] - y) * b + (piece[k + 2] - z) * c + Math.sqrt(across * across + over * over);
            if (height <= RISE) continue;
            const away = toRing(p[0], p[1], p[2], j);
            if (!(height <= RISE + SLANT * away)) least = Math.min(least, away - piece[k + 11]);
          }
          continue;
        }
        if (!leads(i)) continue;
        if (!descend(p[0], p[1], p[2], (i + 0.5) / SEEDS)) { least = low; continue; }
        // A search that ends in the closest point has found nothing else, and steep stretches have their own turn.
        if (!roughAt(place, 2) && Math.abs(X - x) + Math.abs(Y - y) + Math.abs(Z - z) > 1e-3) least = Math.min(least, (p[0] - X) * nx + (p[1] - Y) * ny + (p[2] - Z) * nz);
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

/** Distance to an oval in space: `square` is the squared distance to its middle, x and y are the places along its axes. */
function fromOval(square: number, x: number, y: number, a: number, b: number): number {
  const off = Math.max(0, square - x * x - y * y);
  if (Math.abs(a - b) < 1e-9 * a) return Math.sqrt(off + (Math.sqrt(x * x + y * y) - a) ** 2);
  const f = ovalAngle(x, y, a, b);
  return Math.sqrt(off + (x - a * Math.cos(f)) ** 2 + (y - b * Math.sin(f)) ** 2);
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
