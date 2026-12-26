// The flat pattern of a petal and its addresses. Both are fixed before any pose is solved, which is
// what lets a detail layer state its bound first.
//
// Charts, as on makeSheet's sheets: 'front' faces the axis, 'back' faces out; u runs from the
// counter-clockwise margin (0) to the other (1), v from base (0) to tip (1). 'rim' is the half-round
// edge: u goes once around from the middle of the base over the u = 0 margin, v from front to back.
import { outline } from './outline.ts';
import type { Petal } from './types.ts';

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
export function halfWidth(p: Petal, s: number, side: number): number {
  const w = 0.5 * p.W * outline(s / (p.L - 0.5 * p.t), p.baseW / p.W, p.taper) * (1 + (side >= 0 ? p.bias : -p.bias));
  return (w * w) / (w + 0.5 * p.t);
}

export function patternOf(p: Petal): Pattern {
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
