// Any carrier as an Obstacle: tubes of any section, and sheets with their edges.
//
// `carrierObstacle` uses that a ring is an oval, which makes it fast and exact. Here nothing is known about the
// shape. Each chart is looked at once on a grid whose lines lie closer together where the surface turns, and is
// then a smooth patchwork through those places. A question finds the patches that may hold the closest point by the
// spheres around them, and runs Newton's method from every one that lies closer than its neighbours.
//
// Every answer depends on the point asked about and nothing else.
import type { Carrier, Vec2, Vec3 } from '../../contract/types.ts';
import { IssueError } from '../../carriers/input.ts';
import { carrierObstacle, type ObstacleOptions, type Support } from './obstacle.ts';

/** The patchwork is refined until it is this close to the carrier halfway between its lines, as a share of the size of the whole, and where that need not be exact. */
const CLOSE = 1.5e-6, ROUGHLY = 2e-5;
/** Lines each way to start from, and the most there may be. */
const FIRST = 16;
const MOST = 320;
/** Lines the other way on which that is looked at. */
const PROBES = 9;
/** Patches in a block, each way. */
const BLOCK = 8;
const STEPS = 40;
/** Step after which a search is done, as a share of the size. */
const SETTLED = 1e-12;

interface Grid {
  id: string;
  /** Places of the lines. */
  u: number[];
  v: number[];
  /** Place, change by u, by v and by both, 12 numbers for each crossing, row by row of v. */
  at: Float64Array;
  /** Middle and radius of the sphere around each patch, and around each block. */
  spheres: Float64Array;
  blocks: Float64Array;
  wide: number;
  round: boolean;
}

/** The cubic blending functions of a stretch of length h at share t, and their first two derivatives by place. */
const cubic = (t: number, h: number, out: Float64Array): void => {
  const s = 1 - t;
  out[0] = 1 - t * t * (3 - 2 * t); out[1] = h * t * s * s; out[2] = t * t * (3 - 2 * t); out[3] = -h * t * t * s;
  out[4] = (-6 * t * s) / h; out[5] = s * (1 - 3 * t); out[6] = -out[4]; out[7] = t * (3 * t - 2);
  out[8] = (12 * t - 6) / (h * h); out[9] = (6 * t - 4) / h; out[10] = -out[8]; out[11] = (6 * t - 2) / h;
};

/** Lines along one way of a chart, close enough together for cubics between them. */
function linesOf(carrier: Carrier, id: string, way: 'u' | 'v', close: number): number[] {
  const along = (s: number, x: number) => { const p = way === 'u' ? carrier.evaluate(id, x, s) : carrier.evaluate(id, s, x); return { p: p.point, d: way === 'u' ? p.du : p.dv }; };
  const sides = Array.from({ length: PROBES }, (_, k) => (k + 0.5) / PROBES);
  let lines = Array.from({ length: FIRST + 1 }, (_, i) => i / FIRST), found = lines.map((x) => sides.map((s) => along(s, x))), fine = lines.map(() => false);
  for (;;) {
    const next = [lines[0]], got = [found[0]], done: boolean[] = [];
    for (let i = 0; i + 1 < lines.length; i++) {
      const a = lines[i], b = lines[i + 1], h = b - a;
      if (!fine[i]) {
        const middle = sides.map((s) => along(s, a + h / 2));
        const off = Math.max(...sides.map((_, k) => Math.max(...[0, 1, 2].map((d) => Math.abs((found[i][k].p[d] + found[i + 1][k].p[d]) / 2 + (h * (found[i][k].d[d] - found[i + 1][k].d[d])) / 8 - middle[k].p[d])))));
        if (off > close) { next.push(a + h / 2); got.push(middle); done.push(false, false); } else done.push(true);
      } else done.push(true);
      next.push(b); got.push(found[i + 1]);
    }
    if (next.length === lines.length) return lines;
    if (next.length > MOST) throw new IssueError({ code: 'support-too-rough', message: `The surface of '${carrier.part}' changes too much in a small space to be rested on.`, parts: [carrier.part] });
    [lines, found, fine] = [next, got, done];
  }
}

function gridOf(carrier: Carrier, id: string, round: boolean, close: number): Grid {
  const u = linesOf(carrier, id, 'u', close), v = linesOf(carrier, id, 'v', close), wide = u.length, tall = v.length, at = new Float64Array(12 * wide * tall);
  for (let j = 0; j < tall; j++) for (let i = 0; i < wide; i++) {
    const s = carrier.evaluate(id, u[i], v[j]), k = 12 * (j * wide + i);
    at.set(s.point, k); at.set(s.du, k + 3); at.set(s.dv, k + 6);
  }
  for (let j = 0; j < tall; j++) for (let i = 0; i < wide; i++) {
    const lo = Math.max(0, j - 1), hi = Math.min(tall - 1, j + 1), k = 12 * (j * wide + i), a = 12 * (lo * wide + i) + 3, b = 12 * (hi * wide + i) + 3, c = 12 * (j * wide + i) + 3;
    // By the change to either side, each counted the more the closer it is.
    const p = v[j] - v[lo], q = v[hi] - v[j];
    for (let d = 0; d < 3; d++) at[k + 9 + d] = !p ? (at[b + d] - at[c + d]) / q : !q ? (at[c + d] - at[a + d]) / p : (((at[c + d] - at[a + d]) / p) * q + ((at[b + d] - at[c + d]) / q) * p) / (p + q);
  }
  const grid: Grid = { id, u, v, at, wide: wide - 1, round, spheres: new Float64Array(4 * (wide - 1) * (tall - 1)), blocks: new Float64Array(0) };
  const out = new Float64Array(18);
  for (let j = 0; j + 1 < tall; j++) for (let i = 0; i + 1 < wide; i++) {
    const h = [u[i + 1] - u[i], v[j + 1] - v[j]], middle = patch(grid, u[i] + h[0] / 2, v[j] + h[1] / 2, out).slice(0, 3);
    let r = 0;
    for (const [s, t] of [[0, 0], [0.5, 0], [1, 0], [0, 0.5], [1, 0.5], [0, 1], [0.5, 1], [1, 1]]) { const p = patch(grid, u[i] + s * h[0], v[j] + t * h[1], out); r = Math.max(r, Math.hypot(p[0] - middle[0], p[1] - middle[1], p[2] - middle[2])); }
    // A tenth more, for what lies between the places looked at.
    grid.spheres.set([middle[0], middle[1], middle[2], 1.1 * r], 4 * (j * (wide - 1) + i));
  }
  const W = Math.ceil((wide - 1) / BLOCK), T = Math.ceil((tall - 1) / BLOCK);
  grid.blocks = new Float64Array(4 * W * T);
  for (let y = 0; y < T; y++) for (let x = 0; x < W; x++) {
    const own: number[] = [];
    for (let j = y * BLOCK; j < Math.min(tall - 1, (y + 1) * BLOCK); j++) for (let i = x * BLOCK; i < Math.min(wide - 1, (x + 1) * BLOCK); i++) own.push(4 * (j * (wide - 1) + i));
    const middle = [0, 1, 2].map((d) => own.reduce((s, k) => s + grid.spheres[k + d], 0) / own.length);
    grid.blocks.set([...middle, Math.max(...own.map((k) => Math.hypot(grid.spheres[k] - middle[0], grid.spheres[k + 1] - middle[1], grid.spheres[k + 2] - middle[2]) + grid.spheres[k + 3]))], 4 * (y * W + x));
  }
  return grid;
}

const cellOf = (lines: readonly number[], x: number): number => {
  let lo = 0, hi = lines.length - 1;
  while (hi - lo > 1) { const m = (lo + hi) >> 1; if (lines[m] <= x) lo = m; else hi = m; }
  return lo;
};

const bu = new Float64Array(12), bv = new Float64Array(12);
/** Place, change by u and v, then the second changes uu, uv and vv, 18 numbers. */
function patch(g: Grid, u: number, v: number, out: Float64Array): Float64Array {
  const i = cellOf(g.u, u), j = cellOf(g.v, v), h = g.u[i + 1] - g.u[i], k = g.v[j + 1] - g.v[j], row = 12 * (g.wide + 1);
  cubic((u - g.u[i]) / h, h, bu);
  cubic((v - g.v[j]) / k, k, bv);
  out.fill(0);
  for (let b = 0; b < 2; b++) for (let a = 0; a < 2; a++) {
    const o = (j + b) * row + 12 * (i + a);
    for (let q = 0; q < 6; q++) {
      const du = 4 * (q === 1 || q === 4 ? 1 : q === 3 ? 2 : 0), dv = 4 * (q === 2 || q === 4 ? 1 : q === 5 ? 2 : 0);
      const p = bu[du + 2 * a], pd = bu[du + 2 * a + 1], r = bv[dv + 2 * b], rd = bv[dv + 2 * b + 1], w0 = p * r, w1 = pd * r, w2 = p * rd, w3 = pd * rd;
      for (let d = 0; d < 3; d++) out[3 * q + d] += w0 * g.at[o + d] + w1 * g.at[o + 3 + d] + w2 * g.at[o + 6 + d] + w3 * g.at[o + 9 + d];
    }
  }
  return out;
}

/** What a strip can rest on, of any carrier: the quick way for oval rings, and this one for all others. */
export function supportOf(carrier: Carrier, options: ObstacleOptions = {}): Support {
  if (carrier.kind !== 'sheet') {
    try { return carrierObstacle(carrier, options); } catch (error) { if (!(error instanceof IssueError) || error.issue.code !== 'unsupported-section') throw error; }
  }
  return surfaceObstacle(carrier, options);
}

export function surfaceObstacle(carrier: Carrier, { edge, close, rough }: ObstacleOptions = {}): Support & { address(p: Vec3): { chart: string; u: number; v: number } } {
  const size = Math.max(...carrier.charts.flatMap((c) => c.restSize)), grids = carrier.charts.map((c) => gridOf(carrier, c.id, c.periodic[0], (rough ? ROUGHLY : CLOSE) * size));
  const s = new Float64Array(18), settled = SETTLED * size;
  let X: Vec3 = [NaN, NaN, NaN], N: Vec3 = [NaN, NaN, NaN], distance = NaN, chart = '', U = NaN, V = NaN, asked: Vec3 = [NaN, NaN, NaN];

  /** Newton's method on the distance, from the middle of a patch. Where it settles is written to U and V, when it is closer than what was found. */
  const search = (g: Grid, p: Vec3, u: number, v: number, best: number): number => {
    const far = (): number => Math.hypot(s[0] - p[0], s[1] - p[1], s[2] - p[2]);
    patch(g, u, v, s);
    let d = far(), done = false;
    for (let n = 0; n < STEPS && !done; n++) {
      const dx = s[0] - p[0], dy = s[1] - p[1], dz = s[2] - p[2], by = (a: number, b: number): number => s[a] * s[b] + s[a + 1] * s[b + 1] + s[a + 2] * s[b + 2], over = (a: number): number => dx * s[a] + dy * s[a + 1] + dz * s[a + 2];
      const g1 = over(3), g2 = over(6), E = by(3, 3), F = by(3, 6), G = by(6, 6);
      let a = E + over(9), b = F + over(12), c = G + over(15);
      if (!(a > 0 && a * c - b * b > 1e-8 * E * G)) { a = E * (1 + 1e-9); b = F; c = G * (1 + 1e-9); }
      const stuckU = !g.round && ((u <= 0 && g1 > 0) || (u >= 1 && g1 < 0)), stuckV = (v <= 0 && g2 > 0) || (v >= 1 && g2 < 0), det = a * c - b * b;
      let du = stuckU ? 0 : stuckV ? -g1 / a : -(c * g1 - b * g2) / det, dv = stuckV ? 0 : stuckU ? -g2 / c : -(a * g2 - b * g1) / det;
      if (!Number.isFinite(du)) du = 0;
      if (!Number.isFinite(dv)) dv = 0;
      const most = Math.max(Math.abs(du) * 8, Math.abs(dv) * 8, 1);
      du /= most; dv /= most;
      if (Math.sqrt(du * du * E + 2 * du * dv * F + dv * dv * G) < settled) { done = true; }
      let moved = false;
      for (let k = 0; k < 30; k++, du /= 2, dv /= 2) {
        const x = g.round ? u + du - Math.floor(u + du) : Math.min(1, Math.max(0, u + du)), y = Math.min(1, Math.max(0, v + dv));
        patch(g, x, y, s);
        const now = far();
        if (now <= d) { moved = now < d || x !== u || y !== v; d = now; u = x; v = y; break; }
        if (k === 29) patch(g, u, v, s);
      }
      if (!moved) done = true;
    }
    if (d < best) { U = u; V = v; }
    return d;
  };

  /** How far the middles of the patches lie off, each worked out once for a question. */
  const reach = grids.map((g) => ({ far: new Float64Array(g.spheres.length / 4), asked: new Uint32Array(g.spheres.length / 4) }));
  let question = 0;
  const find = (p: Vec3): void => {
    if (p[0] === asked[0] && p[1] === asked[1] && p[2] === asked[2]) return;
    asked = [p[0], p[1], p[2]];
    // The closest point is at most as far as the furthest place of any patch.
    let most = close && Number.isFinite(X[0]) ? Math.hypot(X[0] - p[0], X[1] - p[1], X[2] - p[2]) + 1e-6 * size : Infinity;
    const bound = (): number => { let least = Infinity; for (const { blocks } of grids) for (let k = 0; k < blocks.length; k += 4) { const x = blocks[k] - p[0], y = blocks[k + 1] - p[1], z = blocks[k + 2] - p[2]; least = Math.min(least, Math.sqrt(x * x + y * y + z * z) + blocks[k + 3]); } return least; };
    most = Math.min(most, bound());
    const near: { g: Grid; i: number; j: number; d: number; low: number }[] = [], [px, py, pz] = p;
    question++;
    const gather = (every: boolean): void => { for (const [n, g] of grids.entries()) {
      const W = Math.ceil(g.wide / BLOCK), tall = g.v.length - 1, { spheres, blocks } = g, { far: known, asked: when } = reach[n];
      const far = (k: number): number => {
        const c = k / 4;
        if (when[c] === question) return known[c];
        when[c] = question;
        const x = spheres[k] - px, y = spheres[k + 1] - py, z = spheres[k + 2] - pz;
        return (known[c] = Math.sqrt(x * x + y * y + z * z));
      };
      for (let b = 0; b < blocks.length / 4; b++) {
        const bx = blocks[4 * b] - px, by = blocks[4 * b + 1] - py, bz = blocks[4 * b + 2] - pz;
        if (Math.sqrt(bx * bx + by * by + bz * bz) - blocks[4 * b + 3] > most) continue;
        const x = (b % W) * BLOCK, y = Math.floor(b / W) * BLOCK;
        for (let j = y; j < Math.min(tall, y + BLOCK); j++) for (let i = x; i < Math.min(g.wide, x + BLOCK); i++) {
          const k = 4 * (j * g.wide + i), d = far(k), low = d - g.spheres[k + 3];
          if (d < most) most = d;
          if (low > most) continue;
          let least = true;
          if (!every) for (let m = -1; m <= 1 && least; m++) for (let n = -1; n <= 1 && least; n++) {
            const jj = j + m, ii = g.round ? (i + n + g.wide) % g.wide : i + n;
            if ((m || n) && jj >= 0 && jj < tall && ii >= 0 && ii < g.wide && far(4 * (jj * g.wide + ii)) < d) least = false;
          }
          if (least) near.push({ g, i, j, d, low });
        }
      }
    } };
    gather(false);
    // A small patch beside a large one may be nearer by its middle and yet not reach as near: then every patch that does is asked.
    if (!near.length) { most = bound(); gather(true); }
    near.sort((a, b) => a.d - b.d);
    let best = Infinity, on: Grid | undefined, bu = NaN, bv = NaN;
    for (const { g, i, j, low } of near) {
      if (low > best) continue;
      const d = search(g, p, (g.u[i] + g.u[i + 1]) / 2, (g.v[j] + g.v[j + 1]) / 2, best);
      if (d < best) { best = d; on = g; bu = U; bv = V; }
    }
    if (!on) { X = [NaN, NaN, NaN]; N = X; distance = NaN; return; }
    // At a pole, where all of u is one place, the way out is that of the places beside it.
    const y = Math.min(1 - 1e-6, Math.max(1e-6, bv));
    patch(on, bu, bv, s);
    X = [s[0], s[1], s[2]]; U = bu; V = bv; chart = on.id;
    if (y !== bv) patch(on, bu, y, s);
    const n: Vec3 = [s[4] * s[8] - s[5] * s[7], s[5] * s[6] - s[3] * s[8], s[3] * s[7] - s[4] * s[6]], l = outward.get(on.id)! * Math.hypot(...n);
    N = [n[0] / l, n[1] / l, n[2] / l];
    distance = (p[0] - X[0]) * N[0] + (p[1] - X[1]) * N[1] + (p[2] - X[2]) * N[2];
    // Past an edge that is not round the way to p is not the way out, but p is outside all the same.
    if (distance > 0) distance = best; else if (best - Math.abs(distance) > 1e-6 * size) distance = best;
  };
  const outward = new Map(carrier.charts.map(({ id }) => { const { du, dv, normal } = carrier.evaluate(id, 0.37, 0.43); return [id, Math.sign(normal[0] * (du[1] * dv[2] - du[2] * dv[1]) + normal[1] * (du[2] * dv[0] - du[0] * dv[2]) + normal[2] * (du[0] * dv[1] - du[1] * dv[0]))]; }));

  let facetError = 0;
  if (edge !== undefined) {
    // On a sheet only its faces count: nothing rests on the narrow round of its edge.
    let sharpest = 0;
    for (const { id } of carrier.kind === 'sheet' ? carrier.charts.slice(0, 2) : carrier.charts.slice(0, 1)) for (let i = 0; i < 64; i++) for (let j = 0; j < 32; j++) {
      const [a, b] = carrier.evaluate(id, (j + 0.5) / 32, (i + 0.5) / 64).curvature;
      sharpest = Math.max(sharpest, Math.abs(a) + Math.abs(b));
    }
    facetError = (edge * edge * sharpest) / 8;
  }
  return {
    part: carrier.part, facetError,
    clearance(p) { find(p); return distance; },
    foot(p) {
      find(p);
      const [id, u, v, point, normal] = [chart, U, V, X, N];
      return { point, normal, get curvature(): Vec2 { return Number.isNaN(u) ? [NaN, NaN] : carrier.evaluate(id, u, v).curvature; } };
    },
    address(p) { find(p); return { chart, u: U, v: V }; },
  };
}
