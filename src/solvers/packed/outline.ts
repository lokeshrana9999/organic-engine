// Outline of a sheet as a share of its largest half width. Adapted from vendor/study/bud/core/field.js;
// the arithmetic is unchanged, so are the bits.

/** Station of the largest width. */
export const UMAX = 0.56;

const RISE = new Float64Array(1026);
for (let i = 0; i < 1026; i++) RISE[i] = Math.pow(Math.sin(0.5 * Math.PI * Math.min(1, i / 1024)), 1.35);

/** Widening part of the outline, from a fine table; the argument is u / UMAX. */
const rise = (x: number): number => {
  if (x <= 0) return 0;
  const q = Math.min(1, x) * 1024, i = q | 0;
  return RISE[i] + (q - i) * (RISE[i + 1] - RISE[i]);
};

/** Closing part of the outline toward the tip, one fine table per taper; the argument is the share of the way to the tip. */
const CLOSE = new Map<number, Float64Array>();

const WIDEST = new WeakMap<readonly number[], number>();
/** Station of the largest width. A given outline lists its shares at even steps, and its largest is 1. */
export function widestAt(given?: readonly number[]): number {
  if (!given) return UMAX;
  let at = WIDEST.get(given);
  if (at === undefined) WIDEST.set(given, at = given.lastIndexOf(Math.max(...given)) / (given.length - 1));
  return at;
}

/** Outline half width as a fraction of the largest half width; `u` in [0,1]. A given outline takes the place of the formula. */
export function outline(u: number, baseFrac: number, taper: number, given?: readonly number[]): number {
  if (given) { const q = Math.min(1, Math.max(0, u)) * (given.length - 1), i = Math.min(given.length - 2, q | 0); return given[i] + (q - i) * (given[i + 1] - given[i]); }
  if (u <= UMAX) return baseFrac + (1 - baseFrac) * rise(u / UMAX);
  const t = Math.min(1, (u - UMAX) / (1 - UMAX));
  let f = CLOSE.get(taper);
  if (!f) {
    if (CLOSE.size > 64) CLOSE.clear();
    f = new Float64Array(1026);
    for (let i = 0; i < 1024; i++) f[i] = Math.pow(1 - Math.pow(i / 1024, 1.9), 0.85 * taper);
    CLOSE.set(taper, f);
  }
  const q = t * 1024, i = q | 0;
  return 0.06 + 0.94 * (f[i] + (q - i) * (f[i + 1] - f[i]));
}

/** The same outline without the tip closing; used to scale shape fields so that they stay regular at the tip. */
export function envelope(u: number, baseFrac: number, taper: number, given?: readonly number[]): number {
  if (given) { const top = widestAt(given); if (u <= top) return outline(u, baseFrac, taper, given); const t = Math.min(1, (u - top) / (1 - top)); return 1 - 0.5 * t * t; }
  if (u <= UMAX) return outline(u, baseFrac, taper);
  const t = Math.min(1, (u - UMAX) / (1 - UMAX));
  return 1 - 0.5 * t * t;
}
