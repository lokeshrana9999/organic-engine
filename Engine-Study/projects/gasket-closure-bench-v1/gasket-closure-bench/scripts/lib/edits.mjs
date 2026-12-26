// The 300 slider moves timed by the bench and by the browser check: one parameter at a time, closed, open and
// leaking poses mixed. Every combination of the ranges can be built, so each edit is a full generation and inspection.
export const RANGES = { approach: [0.35, 0.75], taper: [-0.005, 0.005], crown: [-0.004, 0.005], offset: [-0.004, 0.004], skewDeg: [-0.3, 0.3] };
const KEYS = Object.keys(RANGES);

/** Edit number i as { key, value }. */
export function editAt(i) {
  const k = ((i % 5) + 5) % 5, key = KEYS[k], [a, b] = RANGES[key];
  return { key, value: a + (b - a) * (0.5 - 0.5 * Math.cos((2 * Math.PI * i) / (60 + 10 * k))) };
}
