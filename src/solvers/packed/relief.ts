// Turns the bounds of detail layers into room between petals. This runs once, before a pose is
// solved: it asks each layer only for its bound over a region, never for its height.
import type { DetailLayer, Region, Vec2 } from '../../contract/types.ts';
import { buildSkin, type Skin } from './clearance.ts';
import { widestAt } from './outline.ts';
import type { FacePad, Pads } from './pads.ts';
import { BACK, FRONT, RIM, halfWidth, patternOf, type Pattern } from './pattern.ts';
import type { RingSheet, Ring } from './types.ts';

/** Knot distance as a share of the coarser grid step. A finer one would ask for bumps the grid cannot follow. */
const KNOTS = 0.55;

const clip = (x: number, lo: number, hi: number): number => (x < lo ? lo : x > hi ? hi : x);

/** What the layers of one sheet may raise. */
export interface FaceBounds {
  /** Anywhere on the rim. */
  readonly rim: number;
  /** A face, or the edge next to it, within a rectangle: `along` in mm, `across` in shares of the half width. */
  shares(chart: string, along: Vec2, across: Vec2): number;
}

/** The most the layers of one sheet raise a face, or the edge next to it, within a rectangle of the flat pattern. */
class Bounds implements FaceBounds {
  private readonly p: RingSheet;
  private readonly pattern: Pattern;
  private readonly layers: readonly DetailLayer[];
  readonly rim: number;

  constructor(p: RingSheet, layers: readonly DetailLayer[]) {
    this.p = p;
    this.pattern = patternOf(p);
    this.layers = layers;
    this.rim = this.ask({ chart: RIM, u: [0, 1], v: [0, 1] });
  }

  private ask(region: Region): number {
    let sum = 0;
    for (const l of this.layers) {
      const b = l.bound(region);
      if (!(b >= 0 && Number.isFinite(b))) throw new RangeError(`Layer '${l.id}' gives ${b} as its bound on '${region.chart}'.`);
      sum += b;
    }
    return sum;
  }

  /** `across` in shares of the half width, -1..1 with + counter-clockwise; `along` in mm. */
  shares(chart: string, along: Vec2, across: Vec2): number {
    const L = this.pattern.length;
    const v: Vec2 = [clip(along[0] / L, 0, 1), clip(along[1] / L, 0, 1)];
    let most = this.ask({ chart, u: [clip(0.5 - 0.5 * across[1], 0, 1), clip(0.5 - 0.5 * across[0], 0, 1)], v });
    if (this.rim > 0) {
      const touch = (piece: string, from = 0, to = 1): void => {
        const r = this.pattern.rim.find((x) => x.piece === piece)!;
        // A corner belongs to whatever comes near it.
        const pad = (r.to - r.from) * 1e-9 + 2 * (this.pattern.rim[1].to - this.pattern.rim[1].from);
        const u: Vec2 = [r.from + (r.to - r.from) * from, r.from + (r.to - r.from) * to];
        most = Math.max(most, this.ask({ chart: RIM, u: [clip(u[0] - pad, 0, 1), clip(u[1] + pad, 0, 1)], v: [0, 1] }));
      };
      if (across[1] >= 1) touch('side-0', v[0], v[1]);
      if (across[0] <= -1) touch('side-1', 1 - v[1], 1 - v[0]);
      if (v[0] <= 0) { touch('base-out'); touch('base-in'); }
      if (v[1] >= 1) touch('tip');
    }
    return most;
  }

  /** A rectangle in mm, widened by what the edge adds. 0 when it misses the sheet. */
  box(chart: string, along: Vec2, across: Vec2): number {
    const L = this.pattern.length, extra = this.pattern.half + this.rim;
    const s0 = along[0] - extra, s1 = along[1] + extra;
    if (s1 < 0 || s0 > L) return 0;
    const a = clip(s0, 0, L), b = clip(s1, 0, L), peak = clip(widestAt(this.p.widths) * L, a, b), inner = this.p.widths ? Array.from({ length: 15 }, (_, i) => a + ((i + 1) / 16) * (b - a)) : [];
    // The width rises to one peak and falls again, so its extremes are at the ends or the peak. A given outline may do otherwise.
    const share = (w: number, low: boolean): number => {
      const widths = [a, b, peak, ...inner].map((s) => halfWidth(this.p, s, w));
      return w / ((w > 0) === low ? Math.max(...widths) : Math.min(...widths));
    };
    const from = share(across[0] - extra, true), to = share(across[1] + extra, false);
    if (to < -1 || from > 1) return 0;
    return this.shares(chart, [a, b], [from, to]);
  }
}

/** Samples of a ring's petals, with their relief's bounds, for measuring the gaps that the fit leaves. */
export function buildSkins(rg: Ring, layers: readonly DetailLayer[]): Skin[] {
  return rg.petals.map((p) => {
    const mine = layers.filter((l) => l.part === p.id);
    return buildSkin(rg, p, mine.length ? new Bounds(p, mine) : null);
  });
}

/** The same for the same ring laid out at another spacing, without asking the layers again. */
export const reuseSkins = (rg: Ring, known: readonly Skin[]): Skin[] => rg.petals.map((p, i) => buildSkin(rg, p, null, known[i]));

/** Room for the relief on a ring's petals, or null when there is none to make. */
export function buildPads(rg: Ring, layers: readonly DetailLayer[]): Pads | null {
  const { NR, NC, n } = rg;
  const mine = rg.petals.map((p) => layers.filter((l) => l.part === p.id));
  if (!mine.some((l) => l.length)) return null;
  const step = KNOTS * Math.max(rg.maxW / rg.across, (rg.maxL - rg.a) / (rg.along - rg.strip));
  let most = 0, wide = 0, longest = 0;
  for (const p of rg.petals) {
    wide = Math.max(wide, 0.5 * p.W * (1 + Math.abs(p.bias)));
    longest = Math.max(longest, p.L);
  }
  // The spline still carries a coefficient two steps on, and its box two steps further.
  const cells = Math.ceil(wide / step) + 5, columns = 2 * cells + 4, rows = Math.ceil(longest / step) + 9, from = -cells * step;
  let widestRim = 0;

  const petals = rg.petals.map((p, i) => {
    const bounds = new Bounds(p, mine[i]);
    const face = (chart: string): FacePad | null => {
      const coef = new Float64Array(rows * columns), room = new Float64Array((2 * NR - 1) * (2 * NC - 1));
      let max = 0;
      for (let a = 0; a < rows; a++) for (let b = 0; b < columns; b++) {
        // Coefficient (a, b) belongs to the knot at (a - 1, b - 1) and is felt two steps around it.
        const s = (a - 1) * step, v = from + (b - 1) * step;
        const h = bounds.box(chart, [s - 2 * step, s + 2 * step], [v - 2 * step, v + 2 * step]);
        coef[a * columns + b] = h;
        max = Math.max(max, h);
      }
      const share = (j: number, m: number): number => {
        const w = rg.rest[(i * NR + j) * NC + m];
        return w / halfWidth(p, rg.srow[i * NR + j], w);
      };
      // Points of the grid at half its spacing: the odd ones lie midway between two nodes.
      const along = (a: number): number => (rg.srow[i * NR + (a >> 1)] + rg.srow[i * NR + ((a + 1) >> 1)]) / 2;
      const across = (a: number, b: number): number => {
        let sum = 0;
        for (const j of [a >> 1, (a + 1) >> 1]) for (const m of [b >> 1, (b + 1) >> 1]) sum += share(j, m) / 4;
        return sum;
      };
      const lastRow = 2 * NR - 2, lastColumn = 2 * NC - 2;
      for (let a = 0; a <= lastRow; a++) for (let b = 0; b <= lastColumn; b++) {
        const a0 = Math.max(0, a - 1), a1 = Math.min(lastRow, a + 1), b0 = Math.max(0, b - 1), b1 = Math.min(lastColumn, b + 1);
        let lo = 1, hi = -1;
        for (let q = a0; q <= a1; q++) { lo = Math.min(lo, across(q, b0)); hi = Math.max(hi, across(q, b1)); }
        room[a * (lastColumn + 1) + b] = bounds.shares(chart, [along(a0), along(a1)], [b0 === 0 ? -1 : lo, b1 === lastColumn ? 1 : hi]);
      }
      widestRim = Math.max(widestRim, p.t + max);
      return max > 0 ? { coef, room, max } : null;
    };
    const out = { inner: face(FRONT), outer: face(BACK) };
    most = Math.max(most, (out.inner?.max ?? 0) + (out.outer?.max ?? 0));
    return out;
  });
  if (!(most > 0)) return null;
  const inner = Math.max(...petals.map((p) => p.inner?.max ?? 0)), outer = Math.max(...petals.map((p) => p.outer?.max ?? 0));
  return { step, rows, columns, from, reachAcross: wide + 4 * step + widestRim, petals, sagShare: inner > 0 && outer > 0 ? 0.5 : 1, most: inner + outer, sec: new Float64Array(n * NR * NC).fill(1), slope: new Float64Array(n * NR * NC) };
}
