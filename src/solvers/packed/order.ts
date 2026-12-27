// Adapted from vendor/study/bud/core/order.js.
/** Overlap order: which petal lies over which, local exceptions, and cycles among petals that share an area. */
import type { Vec2 } from '../../contract/types.ts';
import { setOpening, setupRow } from './field.ts';
import { outline } from './outline.ts';
import type { PackedRequest, OrderException, Ring } from './types.ts';

export interface Conflict {
  code: string;
  ids: string[];
  /** Shares of the length between which it occurs. */
  area: { sMin: number; sMax: number };
  text: string;
}

const TAU = 2 * Math.PI;

/** Exceptions that reverse the ring order, as a lookup used by the field. Also returns order conflicts. */
export function attachSwaps(rings: readonly Ring[], request: PackedRequest): { conflicts: Conflict[] } {
  const conflicts = findConflicts(rings, request);
  for (const rg of rings) {
    rg.swaps = null;
    for (const e of request.orderExceptions) {
      const a = rg.petals.find((p) => p.id === e.above); const b = rg.petals.find((p) => p.id === e.below);
      if (!a || !b || rg.dir === 0) continue;
      let d = (((b.i - a.i) * rg.dir) % rg.n + rg.n) % rg.n;    // 1..n/2: `above` is already the upper one
      if (rg.n === 2) d = 2;
      if (d <= rg.n / 2 && rg.n !== 2) continue;
      if (!rg.swaps) rg.swaps = new Map();
      const w = { sMin: e.sMin, sMax: e.sMax, L: Math.max(a.L, b.L) };
      rg.swaps.set(a.i * 64 + b.i, w); rg.swaps.set(b.i * 64 + a.i, w);
    }
  }
  return { conflicts };
}

/** Columns of the closed pack covered by each sheet copy. */
function columnCover(rg: Ring, s: number, phi: number): number[] {
  setupRow(rg, s, rg.row2);
  const R = Math.max(1, rg.row2.R);
  const out: number[] = [];
  for (let k = 0; k < rg.extI.length; k++) {
    const p = rg.petals[rg.extI[k]];
    if (s > p.L) continue;
    const w = 0.5 * p.W * outline(s / p.L, p.baseW / p.W, p.taper, p.widths);
    const v = R * (phi - rg.extPhi[k]);
    if (v > w * (1 + p.bias) || v < -w * (1 - p.bias)) continue;
    out.push(k);
  }
  return out;
}

/** Cycles and contradictions of the order relation, each with the area shared by all petals involved. */
function findConflicts(rings: readonly Ring[], request: PackedRequest): Conflict[] {
  const ex = request.orderExceptions;
  const conflicts: Conflict[] = [];
  if (!ex.length) return conflicts;
  const ringOf = new Map<string, Ring>();
  for (const rg of rings) for (const p of rg.petals) ringOf.set(p.id, rg);
  for (const e of ex) {
    const a = ringOf.get(e.above)!; const b = ringOf.get(e.below)!;
    if (a !== b && a.index > b.index) conflicts.push({ code: 'NESTING_REVERSED', ids: [e.above, e.below], area: { sMin: e.sMin, sMax: e.sMax }, text: `${e.above} belongs to an inner ring and cannot lie outside ${e.below}: the sheets of ${b.id} are attached around it` });
  }
  for (let i = 0; i < ex.length; i++) for (let j = i + 1; j < ex.length; j++) {
    if (ex[i].above === ex[j].below && ex[i].below === ex[j].above) {
      const lo = Math.max(ex[i].sMin, ex[j].sMin); const hi = Math.min(ex[i].sMax, ex[j].sMax);
      if (lo < hi) conflicts.push({ code: 'ORDER_CONTRADICTION', ids: [ex[i].above, ex[i].below], area: { sMin: lo, sMax: hi }, text: `${ex[i].above} and ${ex[i].below} are each asked to lie over the other between ${Math.round(lo * 100)}% and ${Math.round(hi * 100)}% of the length` });
    }
  }
  const cycles = new Map<string, { ids: string[]; sMin: number; sMax: number; deg: Vec2 }>();
  const partial = new Map<string, { lo: number; hi: number; e: OrderException; natural: boolean }>();
  for (const rg of rings) {
    const mine = ex.filter((e) => ringOf.get(e.above) === rg && ringOf.get(e.below) === rg);
    if (!mine.length || rg.dir === 0 || rg.profileError) continue;
    setOpening(rg, 0, { amount: 0, cx: 1, cy: 0, z0: 0, z1: 1 });
    const over = (k: number, l: number, u: number): boolean => {              // copy k over copy l at normalised length u
      const a = rg.extI[k]; const b = rg.extI[l];
      const dflt = rg.dir * (l - k) > 0;
      if (Math.abs(k - l) > rg.n / 2) return dflt;
      for (const e of mine) if (u >= e.sMin && u <= e.sMax) {
        if (rg.petals[a].id === e.above && rg.petals[b].id === e.below) return true;
        if (rg.petals[a].id === e.below && rg.petals[b].id === e.above) return false;
      }
      return dflt;
    };
    for (let q = 1; q < 40; q++) {
      const u = q / 40; const s = u * rg.maxL;
      for (let c = 0; c < 72; c++) {
        const phi = (c * TAU) / 72;
        const set = columnCover(rg, s, phi);
        for (let i = 0; i < set.length; i++) for (let j = i + 1; j < set.length; j++) {
          for (const e of mine) {
            const x = rg.petals[rg.extI[set[i]]].id; const y = rg.petals[rg.extI[set[j]]].id;
            if (!((x === e.above && y === e.below) || (y === e.above && x === e.below)) || Math.abs(set[i] - set[j]) > rg.n / 2) continue;
            const key = `${e.above}>${e.below}`;
            const r = partial.get(key) || { lo: 1, hi: 0, e, natural: over(set[i], set[j], -1) === (x === e.above) };
            r.lo = Math.min(r.lo, u); r.hi = Math.max(r.hi, u); partial.set(key, r);
          }
          for (let l = j + 1; l < set.length; l++) {
            const [a, b, d] = [set[i], set[j], set[l]];
            const ab = over(a, b, u); const bd = over(b, d, u); const ad = over(a, d, u);
            if (ab === bd && ad !== ab) {
              const loop = ab ? [a, b, d] : [d, b, a];
              const ids = loop.map((k) => rg.petals[rg.extI[k]].id);
              const key = ids.slice().sort().join();
              const r = cycles.get(key) || { ids, sMin: u, sMax: u, deg: [360, 0] as Vec2 };
              r.sMin = Math.min(r.sMin, u); r.sMax = Math.max(r.sMax, u);
              r.deg = [Math.min(r.deg[0], c * 5), Math.max(r.deg[1], c * 5)];
              cycles.set(key, r);
            }
          }
        }
      }
    }
  }
  for (const c of cycles.values()) conflicts.push({ code: 'ORDER_CYCLE', ids: c.ids, area: { sMin: c.sMin, sMax: c.sMax }, text: `${c.ids.join(' over ')} over ${c.ids[0]}: no layering satisfies this where the three sheets share an area (${Math.round(c.sMin * 100)}-${Math.round(c.sMax * 100)}% of the length)` });
  for (const r of partial.values()) {
    if (r.natural) continue;
    if (r.e.sMin > r.lo + 0.03 || r.e.sMax < r.hi - 0.03) conflicts.push({ code: 'ORDER_SWITCH_IN_CONTACT', ids: [r.e.above, r.e.below], area: { sMin: r.lo, sMax: r.hi }, text: `${r.e.above} and ${r.e.below} overlap from ${Math.round(r.lo * 100)}% to ${Math.round(r.hi * 100)}% of the length; reversing the order only between ${Math.round(r.e.sMin * 100)}% and ${Math.round(r.e.sMax * 100)}% would make them pass through each other` });
  }
  return conflicts;
}

