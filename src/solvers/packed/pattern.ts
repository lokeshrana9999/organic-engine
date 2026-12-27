// The flat pattern of a sheet and its addresses. Both are fixed before any pose is solved, which is
// what lets a detail layer state its bound first.
//
// Charts, as on makeSheet's sheets: 'front' faces the axis, 'back' faces out; u runs from the
// counter-clockwise margin (0) to the other (1), v from base (0) to tip (1). 'rim' is the half-round
// edge: u goes once around from the middle of the base over the u = 0 margin, v from front to back.
import type { RestShape } from '../../contract/types.ts';
import { flatRest } from '../../fields/flat.ts';
import { outline, widestAt } from './outline.ts';
import type { RingSheet } from './types.ts';

export const FRONT = 'front', BACK = 'back', RIM = 'rim';

/** Sides of the outline in the order rim u passes them; the corners between them are small arcs. */
export type RimPiece = 'base-out' | 'corner-0' | 'side-0' | 'corner-1' | 'tip' | 'corner-2' | 'side-1' | 'corner-3' | 'base-in';

export interface Pattern {
  /** Length of the middle surface. The rounded edge adds half a thickness. */
  length: number;
  /** Half the thickness. */
  half: number;
  /** Rim pieces with the stretch of u each covers. */
  rim: readonly { piece: RimPiece; from: number; to: number }[];
}

/** Half width of the middle surface at arc length s, on the counter-clockwise (side >= 0) or the other side. */
export function halfWidth(p: RingSheet, s: number, side: number): number {
  const w = 0.5 * p.W * outline(s / (p.L - 0.5 * p.t), p.baseW / p.W, p.taper, p.widths) * (1 + (side >= 0 ? p.bias : -p.bias));
  return (w * w) / (w + 0.5 * p.t);
}

export function patternOf(p: RingSheet): Pattern {
  const length = p.L - 0.5 * p.t, half = 0.5 * p.t, arc = 0.5 * Math.PI * half;
  const pieces: [RimPiece, number][] = [
    ['base-out', halfWidth(p, 0, 1)], ['corner-0', arc], ['side-0', length], ['corner-1', arc],
    ['tip', halfWidth(p, length, 1) + halfWidth(p, length, -1)],
    ['corner-2', arc], ['side-1', length], ['corner-3', arc], ['base-in', halfWidth(p, 0, -1)],
  ];
  const all = pieces.reduce((sum, [, l]) => sum + l, 0);
  let at = 0, done = 0;
  const rim = pieces.map(([piece, l], i) => {
    const from = at;
    done += l;
    at = i === pieces.length - 1 ? 1 : done / all;
    return { piece, from, to: at };
  });
  return { length, half, rim };
}

/** Which piece of the outline a rim address lies on, how far along it, 0..1, and its place: share f of the half width and arc length s. */
export function rimPlace({ length: L, rim }: Pattern, u: number): { piece: string; t: number; f: number; s: number; span: number } {
  const r = rim.find((x) => u <= x.to)!, span = r.to - r.from, t = Math.min(1, Math.max(0, (u - r.from) / span));
  const [f, s] = {
    'base-out': [t, 0], 'corner-0': [1, 0], 'side-0': [1, L * t], 'corner-1': [1, L], tip: [1 - 2 * t, L],
    'corner-2': [-1, L], 'side-1': [-1, L * (1 - t)], 'corner-3': [-1, 0], 'base-in': [t - 1, 0],
  }[r.piece];
  return { piece: r.piece, t, f, s, span };
}

/** The sheet at rest. It does not depend on any pose, so relief can be described before the sheets are packed. */
export function restOfSheet(p: RingSheet): RestShape {
  const pattern = patternOf(p), { length: L } = pattern, widest = (side: number): number => halfWidth(p, widestAt(p.widths) * (p.L - 0.5 * p.t), side);
  return flatRest(p.id, L, Math.max(widest(1), widest(-1)), (chart, u, v) => {
    if (chart === RIM) { const { f, s } = rimPlace(pattern, u); return { along: s / L, across: f * halfWidth(p, s, f), edge: 0 }; }
    const f = 1 - 2 * u, s = L * v, half = halfWidth(p, s, f);
    return { along: v, across: f * half, edge: Math.max(0, Math.min(half * (1 - Math.abs(f)), s, L - s)) };
  });
}
