// Closed form of the generator's intended geometry, written down again from the brief's
// dimensions and evaluated from the request alone. It shares no code with src/build, so a
// change there shows up as a disagreement instead of moving both sides.
export const D = 0.5;
const TRAVEL_OPEN = 0.02, TRAVEL_CLOSED = 0.02;  // nominal gap +0.02 at approach 0, -0.02 at approach 1
const SEMI_WIDTH = 0.1, SEMI_DEPTH = 0.16;       // elliptic crown of each front
export const BAND = 0.04;                        // half-width of the contact band
export const RANGES = { approach: [0, 1], skewDeg: [-8, 8], taper: [-0.04, 0.04], crown: [-0.04, 0.04], offset: [-0.1, 0.1] };
const BASE = { approach: 0.7, skewDeg: 0, taper: 0, crown: 0, offset: 0 };

export const crownDepth = (t) => SEMI_DEPTH * (1 - Math.sqrt(1 - (t / SEMI_WIDTH) ** 2));
const zone = (depth) => (depth > 0 ? SEMI_WIDTH * Math.sqrt(Math.max(0, 1 - (1 - depth / SEMI_DEPTH) ** 2)) : 0);
/** Second derivative of the crown depth, an upper bound for |t| <= band half-width. */
export const CROWN_CURVATURE = (SEMI_DEPTH / SEMI_WIDTH ** 2) / (1 - (BAND / SEMI_WIDTH) ** 2) ** 1.5;

/** Section values at arc length s from the span start, at scale 1. */
export function sectionAt(request, s) {
  const r = { ...BASE, ...request }, x = s / D - 1;
  const nominal = TRAVEL_OPEN * (1 - r.approach) - TRAVEL_CLOSED * r.approach + r.taper * x + r.crown * (x * x - 1 / 3);
  const shift = Math.abs(r.offset + D * x * Math.tan((r.skewDeg * Math.PI) / 180));
  const half = zone(-nominal / 2);
  // Two equal convex fronts shifted by +-shift/2 are closest half way between their crests.
  const gap = shift / 2 < SEMI_WIDTH ? Math.max(0, nominal + 2 * crownDepth(shift / 2)) : null;
  return { nominal, shift, zone: half, gap, width: Math.max(0, 2 * half - shift), signedWidth: 2 * half - shift };
}

/** Contact area by Simpson's rule. The bend keeps it: the zones are symmetric about the seam line. */
export function contactArea(request, n = 4000) {
  let sum = 0;
  for (let i = 0; i <= n; i++) sum += sectionAt(request, (2 * D * i) / n).width * (i === 0 || i === n ? 1 : i % 2 ? 4 : 2);
  return (sum * 2 * D) / (3 * n);
}

/**
 * Can the request exist at all? Out of range, bands that cannot meet, or a flattened zone lying
 * over the opposing protected border. `margin` is the distance to the nearest geometric limit.
 */
export function feasible(request) {
  const r = { ...BASE, ...request };
  for (const [k, [lo, hi]] of Object.entries(RANGES)) if (!(r[k] >= lo && r[k] <= hi)) return { ok: false, margin: Infinity, reason: `${k} out of range` };
  let margin = Infinity, reason = null;
  const limit = (room, text) => { if (room < margin) { margin = room; reason = text; } };
  for (let i = 0; i <= 2048; i++) {
    const q = sectionAt(r, (2 * D * i) / 2048);
    limit(2 * BAND - q.shift, 'bands miss');
    if (q.zone > 0) limit(BAND - q.zone - q.shift, 'contact would reach the protected border');
  }
  return { ok: margin > 0, margin: Math.abs(margin), reason: margin > 0 ? null : reason };
}

/** Largest interval around the base value in which one parameter stays feasible, others fixed. */
export function feasibleRange(request, key) {
  const start = { ...BASE, ...request }[key];
  return RANGES[key].map((end) => {
    if (feasible({ ...request, [key]: end }).ok) return end;
    let good = start, bad = end;
    for (let k = 0; k < 50; k++) { const m = (good + bad) / 2; if (feasible({ ...request, [key]: m }).ok) good = m; else bad = m; }
    return start + (good - start) * (1 - 1e-4); // stay clear of the limit itself
  });
}
