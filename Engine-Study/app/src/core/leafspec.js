// The nine leaves. Angles run counter-clockwise from +X seen from above (90 = rear, 270 = front).
// Rest dimensions here are the authored values; recipe factors scale them in one explicit place.
// base: columns of the bed ring that carry the attachment, at fidelity 1. split: column doublings.
export const INNER = ['I-1', 'I-2', 'I-3', 'I-4', 'I-5', 'R-1'];
export const LEAF = {
  'I-1': { at: 122, base: 6, split: 1, rows: 38, L: 92, W: 38, t: 2.1, rank: 1, shape: 'lance' },
  'I-2': { at: 162, base: 8, split: 3, rows: 38, L: 89, W: 71, t: 2.0, rank: 2, shape: 'fan' },
  'I-3': { at: 292, base: 8, split: 3, rows: 32, L: 74, W: 74, t: 2.1, rank: 0, shape: 'cup' },
  'I-4': { at: 355, base: 8, split: 1, rows: 32, L: 98, W: 54, t: 2.2, rank: 3, shape: 'scoop' },
  'I-5': { at: 62, base: 6, split: 1, rows: 44, L: 84, W: 22, t: 1.9, rank: 4, shape: 'roll' },
  'R-1': { at: 200, base: 8, split: 1, rows: 200, L: 435, W: 25, t: 1.5, rank: 5, shape: 'ribbon' },
  'S-H': { at: 270, base: 8, split: 1, rows: 22, L: 46, W: 44, t: 2.8, rank: -1, shape: 'hood' },
};
export const GERM = [{ at: 80, h: 8, r: 1.1 }, { at: 92, h: 11, r: 1.25 }, { at: 104, h: 7.5, r: 1.05 }];
// Material classes on triangles. Point identity is separate: see `address` on the surface.
export const MAT = {
  skin: 1, bed: 2, rim: 3, well: 4, end: 5, germ: 6,
  'S-L': 10, 'S-R': 20, slBand: 11, srBand: 21, slIn: 12, srIn: 22, slLipOut: 13, slLipIn: 14, srLipOut: 23, srLipIn: 24,
  'S-H': 30, 'I-1': 31, 'I-2': 32, 'I-3': 33, 'I-4': 34, 'I-5': 35, 'R-1': 36,
};
export const MAT_NAME = Object.fromEntries(Object.entries(MAT).map(([k, v]) => [v, k]));
export const PART_OF = { 1: 'body', 2: 'body', 3: 'body', 4: 'well', 5: 'well', 6: 'G-1', 10: 'S-L', 11: 'S-L', 12: 'S-L', 13: 'S-L', 14: 'S-L', 20: 'S-R', 21: 'S-R', 22: 'S-R', 23: 'S-R', 24: 'S-R', 30: 'S-H', 31: 'I-1', 32: 'I-2', 33: 'I-3', 34: 'I-4', 35: 'I-5', 36: 'R-1' };
