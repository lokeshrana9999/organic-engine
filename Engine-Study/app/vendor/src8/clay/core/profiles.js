// Stroke cross-sections as functions of geodesic distance d. S5 is the quintic smoothstep, so every profile is C2.
export const S5 = (t) => (t <= 0 ? 0 : t >= 1 ? 1 : t * t * t * (10 + t * (6 * t - 15)));
const dS5 = (t) => (t <= 0 || t >= 1 ? 0 : 30 * t * t * (1 - t) * (1 - t));

const RING_CENTRE = 0.62, RING_HALF = 0.38;

export const isRing = (s) => s.kind === 'stamp' && s.stamp === 'ring';
export const shoulderWidth = (s) => (isRing(s) ? RING_HALF : 1) * s.radius * s.falloff;
export const wavelength = (s) => 2 * shoulderWidth(s);

// Returns evaluate(d) -> height, leaving the slope dh/dd in evaluate.slope.
export function profile(s) {
  const r = s.radius, w = shoulderWidth(s), amp = s.kind === 'groove' || (s.kind === 'stamp' && s.stamp !== 'ring') ? -s.strength : s.strength;
  const ring = isRing(s), c = RING_CENTRE * r;
  const f = (d) => {
    if (d >= r) { f.slope = 0; return 0; }
    const t = ring ? 1 - Math.abs(d - c) / w : (r - d) / w;
    f.slope = (amp * dS5(t) * (ring ? (d > c ? -1 : 1) : -1)) / w;
    return amp * S5(t);
  };
  f.slope = 0;
  return f;
}
