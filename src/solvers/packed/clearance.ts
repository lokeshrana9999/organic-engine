// Measures the room between petals where it counts: on the smooth surface that the carriers show, with
// the bound of the relief added. The rest of the fit works on the height field, which meets that
// surface only at the nodes of the grid. Between two nodes a sheet does not follow the ripples that
// narrow relief puts into the field, so there the field can promise room that is not there.
//
// Runs only when some layer raises something. Still no height is asked for, only bounds.
import { smooth } from './profile.ts';
import type { FaceBounds } from './relief.ts';
import { Lengthwise, secondDerivatives } from './spline.ts';
import type { RingSheet, Ring } from './types.ts';
import { halfWidth, patternOf } from './pattern.ts';

/** Distance between samples, mm. */
const STEP = 0.3;
/** Two places of one sheet closer than this along the sheet are neighbours, not layers of a wound-up petal. */
const OWN = 6;

/** Samples of one sheet's middle surface. Everything but `points` and `normals` is fixed by the request. */
export interface Skin {
  rows: number;
  columns: number;
  half: number;
  /** Arc length along per row; share of the half width per column, and its place in mm per sample. */
  s: Float64Array;
  v: Float64Array;
  /** Nearest node of the ring's grid. */
  node: Int32Array;
  /** Most the relief rises within half a step around each sample; null when there is none. */
  front: Float64Array | null;
  back: Float64Array | null;
  rim: number;
  most: number;
  /** Weight of node rows per sample row, and of the nodes of a row per sample column, with derivatives. */
  along: Float64Array;
  alongD: Float64Array;
  across: Float64Array;
  acrossD: Float64Array;
  points: Float64Array;
  /** Unit normals of the middle surface, towards the axis. */
  normals: Float64Array;
}

/** `known`: a skin of the same sheet at another spacing. The bounds belong to the flat pattern, so they carry over. */
export function buildSkin(rg: Ring, p: RingSheet, bounds: FaceBounds | null, known?: Skin): Skin {
  const { NR, NC } = rg, { length, half } = patternOf(p), from = p.i * NR;
  const rows = Math.max(2, Math.ceil(length / STEP)) + 1, columns = 2 * Math.max(1, Math.ceil((0.5 * p.W * (1 + Math.abs(p.bias))) / STEP)) + 1;
  const n = rows * columns, s = new Float64Array(rows), v = new Float64Array(n), node = new Int32Array(n);
  const f = Array.from({ length: columns }, (_, b) => (2 * b) / (columns - 1) - 1);
  const srow = Array.from(rg.srow.subarray(from, from + NR));
  srow[NR - 1] = length;
  const line = new Lengthwise(srow, rg.strip), along = new Float64Array(rows * NR), alongD = new Float64Array(rows * NR);
  for (let a = 0; a < rows; a++) {
    s[a] = (length * a) / (rows - 1);
    const { w, d } = line.at(s[a]);
    along.set(w, a * NR);
    alongD.set(d, a * NR);
  }
  const across = new Float64Array(NR * columns * NC), acrossD = new Float64Array(NR * columns * NC), shares = new Float64Array(NR * NC);
  for (let j = 0; j < NR; j++) {
    const x = Array.from({ length: NC }, (_, m) => {
      const w = rg.rest[(from + j) * NC + m];
      return m === 0 ? -1 : m === NC - 1 ? 1 : w / halfWidth(p, rg.srow[from + j], w);
    });
    shares.set(x, j * NC);
    const M = secondDerivatives(x);
    for (let b = 0, m = 0; b < columns; b++) {
      while (m < NC - 2 && f[b] > x[m + 1]) m++;
      const h = x[m + 1] - x[m], t = (f[b] - x[m]) / h, u = 1 - t, o = (j * columns + b) * NC;
      const p0 = ((u * u * u - u) * h * h) / 6, p1 = ((t * t * t - t) * h * h) / 6, d0 = (-(3 * u * u - 1) * h) / 6, d1 = ((3 * t * t - 1) * h) / 6;
      for (let k = 0; k < NC; k++) {
        across[o + k] = p0 * M[m][k] + p1 * M[m + 1][k];
        acrossD[o + k] = d0 * M[m][k] + d1 * M[m + 1][k];
      }
      across[o + m] += u; across[o + m + 1] += t;
      acrossD[o + m] -= 1 / h; acrossD[o + m + 1] += 1 / h;
    }
  }
  for (let a = 0, j = 0; a < rows; a++) {
    while (j < NR - 1 && Math.abs(srow[j + 1] - s[a]) <= Math.abs(srow[j] - s[a])) j++;
    for (let b = 0, m = 0; b < columns; b++) {
      while (m < NC - 1 && Math.abs(shares[j * NC + m + 1] - f[b]) <= Math.abs(shares[j * NC + m] - f[b])) m++;
      node[a * columns + b] = (from + j) * NC + m;
      v[a * columns + b] = f[b] * halfWidth(p, s[a], f[b]);
    }
  }
  const ds = length / (rows - 1) / 2, df = 1 / (columns - 1);
  const face = (chart: 'front' | 'back'): Float64Array | null => {
    const out = new Float64Array(n);
    let any = false;
    for (let a = 0; a < rows; a++) for (let b = 0; b < columns; b++) {
      const h = bounds!.shares(chart, [s[a] - ds, s[a] + ds], [f[b] - df, f[b] + df]);
      out[a * columns + b] = h;
      any ||= h > 0;
    }
    return any ? out : null;
  };
  const front = known ? known.front : bounds && face('front'), back = known ? known.back : bounds && face('back'), rim = known?.rim ?? bounds?.rim ?? 0;
  let most = rim;
  for (const g of [front, back]) if (g) for (const h of g) most = Math.max(most, h);
  return { rows, columns, half, s, v, node, front, back, rim, most, along, alongD, across, acrossD, points: new Float64Array(3 * n), normals: new Float64Array(3 * n) };
}

/** Bring the samples of a ring's petals to its current grid. */
export function sampleRing(rg: Ring): void {
  const { NR, NC } = rg;
  rg.skins!.forEach((k, i) => {
    const { rows, columns } = k, X = new Float64Array(6 * NR * columns), o0 = i * NR * NC;
    for (let j = 0; j < NR; j++) for (let b = 0; b < columns; b++) {
      const c = (j * columns + b) * NC, o = 6 * (j * columns + b);
      for (let m = 0; m < NC; m++) {
        const at = o0 + j * NC + m, w = k.across[c + m], d = k.acrossD[c + m], x = rg.x[at], y = rg.y[at], z = rg.z[at];
        X[o] += w * x; X[o + 1] += w * y; X[o + 2] += w * z; X[o + 3] += d * x; X[o + 4] += d * y; X[o + 5] += d * z;
      }
    }
    const r = new Float64Array(9);
    for (let a = 0; a < rows; a++) for (let b = 0; b < columns; b++) {
      r.fill(0);
      for (let j = 0; j < NR; j++) {
        const w = k.along[a * NR + j], d = k.alongD[a * NR + j], o = 6 * (j * columns + b);
        for (let q = 0; q < 3; q++) { r[q] += w * X[o + q]; r[3 + q] += w * X[o + 3 + q]; r[6 + q] += d * X[o + q]; }
      }
      const at = 3 * (a * columns + b);
      const nx = r[7] * r[5] - r[8] * r[4], ny = r[8] * r[3] - r[6] * r[5], nz = r[6] * r[4] - r[7] * r[3], l = 1 / Math.hypot(nx, ny, nz);
      k.points[at] = r[0]; k.points[at + 1] = r[1]; k.points[at + 2] = r[2];
      k.normals[at] = nx * l; k.normals[at + 1] = ny * l; k.normals[at + 2] = nz * l;
    }
  });
}

/** A place where two sheets are closer than they should be. `a` is on `ringA`, `b` on `ringB`; both are samples. */
export interface Tight { ringA: Ring; petalA: number; a: number; ringB: Ring; petalB: number; b: number; gap: number }

/**
 * Every sample of `rg` and of the solved rings inside it whose gap to another sheet is below `least`,
 * where `rg` is one of the two. Goes from the raised face, or from the edge, to the nearest sample of
 * the other sheet and there takes the distance to its tangent plane, or to its edge when it is past it.
 */
export function tightPlaces(rg: Ring, inner: readonly Ring[], least: number): Tight[] {
  const all = [rg, ...inner].flatMap((ring) => ring.skins!.map((skin, petal) => ({ ring, petal, skin })));
  let most = 0, total = 0;
  const first = all.map(({ skin }) => { const at = total; total += skin.rows * skin.columns; most = Math.max(most, skin.most, skin.half + skin.most + least); return at; });
  const reach = most + STEP, cell = reach / 2, P = new Float64Array(3 * total), owner = new Int32Array(total);
  all.forEach(({ skin }, k) => { P.set(skin.points, 3 * first[k]); owner.fill(k, first[k], first[k] + skin.rows * skin.columns); });
  // Samples sorted into boxes: counted, then filled.
  const lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity];
  for (let i = 0; i < 3 * total; i++) { lo[i % 3] = Math.min(lo[i % 3], P[i]); hi[i % 3] = Math.max(hi[i % 3], P[i]); }
  const size = lo.map((x, d) => Math.floor((hi[d] - x) / cell) + 1), [sx, sy, sz] = size;
  const box = (i: number): number => (Math.floor((P[3 * i] - lo[0]) / cell) * sy + Math.floor((P[3 * i + 1] - lo[1]) / cell)) * sz + Math.floor((P[3 * i + 2] - lo[2]) / cell);
  const start = new Int32Array(sx * sy * sz + 1), list = new Int32Array(total);
  for (let i = 0; i < total; i++) start[box(i) + 1]++;
  for (let c = 1; c < start.length; c++) start[c] += start[c - 1];
  const next = start.slice();
  for (let i = 0; i < total; i++) list[next[box(i)]++] = i;
  // In the order of the boxes, so that a search reads them in one go.
  const X = new Float64Array(total), Y = new Float64Array(total), Z = new Float64Array(total), O = new Int32Array(total);
  list.forEach((q, c) => { X[c] = P[3 * q]; Y[c] = P[3 * q + 1]; Z[c] = P[3 * q + 2]; O[c] = owner[q]; });
  // Samples of one sheet follow each other inside a box. Most of what a search meets is its own sheet close by,
  // so for each such run: where it ends, and its extent in the flat pattern, to pass over it in one step.
  const end = new Int32Array(total), extent = new Float64Array(4 * total);
  for (let c = 0; c < start.length - 1; c++) for (let q = start[c]; q < start[c + 1];) {
    const o = O[q], { skin } = all[o];
    let e = q, s0 = Infinity, s1 = -Infinity, v0 = Infinity, v1 = -Infinity;
    for (; e < start[c + 1] && O[e] === o; e++) {
      const i = list[e] - first[o], s = skin.s[Math.floor(i / skin.columns)], v = skin.v[i];
      s0 = Math.min(s0, s); s1 = Math.max(s1, s); v0 = Math.min(v0, v); v1 = Math.max(v1, v);
    }
    end[q] = e;
    extent.set([s0, s1, v0, v1], 4 * q);
    q = e;
  }
  const apart = (x: number, from: number): number => Math.max(0, from - x, x - from - cell);

  const found: Tight[] = [], near = new Float64Array(all.length), who = new Int32Array(all.length), seen: number[] = [];
  // Further than this the nearest sample may lie outside the boxes searched, and a wrong one says nothing.
  const far = reach * reach;
  near.fill(far);
  all.forEach(({ ring, petal, skin }, k) => {
    const { rows, columns, points, normals } = skin, own = ring === rg;
    for (let a = 0; a < rows; a++) for (let b = 0; b < columns; b++) {
      const i = a * columns + b, edge = a === 0 || b === 0 || a === rows - 1 || b === columns - 1;
      const px = points[3 * i], py = points[3 * i + 1], pz = points[3 * i + 2], nx = normals[3 * i], ny = normals[3 * i + 1], nz = normals[3 * i + 2];
      for (let mode = -1; mode <= 1; mode++) {
        if (mode === 0 && !edge) continue;
        // From the raised face on one side, or from the middle of the rounded edge.
        const up = mode * (skin.half + ((mode > 0 ? skin.front : skin.back)?.[i] ?? 0)), x = px + up * nx, y = py + up * ny, z = pz + up * nz;
        const x0 = Math.max(0, Math.floor((x - reach - lo[0]) / cell)), x1 = Math.min(sx - 1, Math.floor((x + reach - lo[0]) / cell));
        const y0 = Math.max(0, Math.floor((y - reach - lo[1]) / cell)), y1 = Math.min(sy - 1, Math.floor((y + reach - lo[1]) / cell));
        const z0 = Math.max(0, Math.floor((z - reach - lo[2]) / cell)), z1 = Math.min(sz - 1, Math.floor((z + reach - lo[2]) / cell));
        seen.length = 0;
        for (let cx = x0; cx <= x1; cx++) for (let cy = y0; cy <= y1; cy++) {
          const row = (cx * sy + cy) * sz;
          if (start[row + z0] === start[row + z1 + 1] || apart(x, lo[0] + cx * cell) ** 2 + apart(y, lo[1] + cy * cell) ** 2 > far) continue;
          for (let run = start[row + z0], last = start[row + z1 + 1]; run < last; run = end[run]) {
            const o = O[run];
            if (!own && o >= rg.n) continue;
            if (o === k) {
              const e = 4 * run, sa = skin.s[a], va = skin.v[i];
              if (extent[e] > sa - OWN && extent[e + 1] < sa + OWN && extent[e + 2] > va - OWN && extent[e + 3] < va + OWN) continue;
            }
            for (let c = run, stop = end[run]; c < stop; c++) {
              const dx = X[c] - x, dy = Y[c] - y, dz = Z[c] - z, d = dx * dx + dy * dy + dz * dz;
              if (d >= near[o] || mode * ((X[c] - px) * nx + (Y[c] - py) * ny + (Z[c] - pz) * nz) < 0) continue;
              const q = list[c];
              if (o === k) {
                const other = q - first[k];
                if (Math.abs(skin.s[Math.floor(other / columns)] - skin.s[a]) < OWN && Math.abs(skin.v[other] - skin.v[i]) < OWN) continue;
              }
              if (near[o] === far) seen.push(o);
              near[o] = d; who[o] = q;
            }
          }
        }
        for (const o of seen) {
          const t = all[o].skin, q = who[o] - first[o], d = near[o];
          near[o] = far;
          const gap = distance(t, q, x, y, z, px, py, pz, d) - (mode === 0 ? skin.half + skin.rim : 0);
          if (gap < least) found.push({ ringA: ring, petalA: petal, a: i, ringB: all[o].ring, petalB: all[o].petal, b: q, gap });
        }
      }
    }
  });
  return found;
}

/** From a point to the raised petal around its sample q. (px, py, pz) says on which side the point belongs. */
function distance(t: Skin, q: number, x: number, y: number, z: number, px: number, py: number, pz: number, d2: number): number {
  const { rows, columns, points: P, normals: N } = t, a = Math.floor(q / columns), b = q % columns, o = 3 * q;
  const dx = x - P[o], dy = y - P[o + 1], dz = z - P[o + 2];
  let out2 = 0, past = false;
  // Past the edge the distance is to the rounded edge itself. What only leads along the edge does not count.
  const beyond = (inward: number, one: number, two: number): void => {
    const ex = P[3 * one] - P[3 * two], ey = P[3 * one + 1] - P[3 * two + 1], ez = P[3 * one + 2] - P[3 * two + 2];
    const ux = P[o] - P[3 * inward], uy = P[o + 1] - P[3 * inward + 1], uz = P[o + 2] - P[3 * inward + 2], ee = ex * ex + ey * ey + ez * ez;
    const f = (ux * ex + uy * ey + uz * ez) / ee, g = (dx * ex + dy * ey + dz * ez) / ee;
    if (dx * (ux - f * ex) + dy * (uy - f * ey) + dz * (uz - f * ez) <= 0) return;
    past = true;
    const slip = g * g * ee;
    out2 = Math.max(out2, slip <= STEP * STEP ? d2 - slip : d2);
  };
  if (b === 0 || b === columns - 1) beyond(b === 0 ? q + 1 : q - 1, a > 0 ? q - columns : q, a < rows - 1 ? q + columns : q);
  if (a === 0 || a === rows - 1) beyond(a === 0 ? q + columns : q - columns, b > 0 ? q - 1 : q, b < columns - 1 ? q + 1 : q);
  if (past) return Math.sqrt(Math.max(0, out2)) - t.half - t.rim;
  const side = (px - P[o]) * N[o] + (py - P[o + 1]) * N[o + 1] + (pz - P[o + 2]) * N[o + 2] >= 0 ? 1 : -1;
  return side * (dx * N[o] + dy * N[o + 1] + dz * N[o + 2]) - t.half - ((side > 0 ? t.front : t.back)?.[q] ?? 0);
}

/** How freely a sample's place may move: 0 on the attachment strip, 1 well above it. */
export const freedom = (rg: Ring, petal: number, sample: number): number =>
  smooth((rg.sig[Math.floor(rg.skins![petal].node[sample] / rg.NC)] - rg.a) / (0.13 * rg.maxL));
