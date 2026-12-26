// Colour scales for the surface maps and the shared line/sample colours.
// Sequential: one hue, light to dark. Diverging: two hues with neutral grey at zero.

export const SAMPLE = {
  A: { colour: '#1f62b8', dash: null },
  B: { colour: '#a8471f', dash: '6 4' },
};

const SEQUENTIAL = ['#e4eefb', '#b6d5f8', '#84b9f3', '#519ced', '#257de0', '#1b64be', '#0f4a96', '#0a2f63'];
const DIVERGING = ['#0f4a96', '#257de0', '#84b9f3', '#e9e9e9', '#f0a898', '#d8503f', '#93211f'];

const rgb = (hex) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));

function sample(stops, t) {
  const p = Math.min(1, Math.max(0, t)) * (stops.length - 1);
  const i = Math.min(stops.length - 2, Math.floor(p));
  const a = rgb(stops[i]);
  const b = rgb(stops[i + 1]);
  return a.map((v, k) => Math.round(v + (b[k] - v) * (p - i)));
}

export function lookupTable(kind, size = 256) {
  const stops = kind === 'strain' ? DIVERGING : SEQUENTIAL;
  const data = new Uint8Array(size * 4);
  for (let i = 0; i < size; i++) data.set([...sample(stops, i / (size - 1)), 255], i * 4);
  return data;
}

export function cssGradient(kind) {
  const stops = kind === 'strain' ? DIVERGING : SEQUENTIAL;
  return `linear-gradient(to right, ${stops.join(', ')})`;
}

/** Smallest 1/2/5-style number at or above value, so the legend does not flicker while editing. */
export function niceCeil(value) {
  if (!(value > 0)) return 1;
  const base = 10 ** Math.floor(Math.log10(value));
  for (const step of [1, 1.5, 2, 3, 4, 5, 6, 8, 10]) if (step * base >= value * (1 - 1e-9)) return step * base;
  return 10 * base;
}

/** Round tick values covering [min, max]. */
export function ticks(min, max, count) {
  const raw = (max - min) / Math.max(1, count);
  const base = 10 ** Math.floor(Math.log10(raw));
  const step = [1, 2, 5, 10].map((s) => s * base).find((s) => s >= raw - 1e-12);
  const out = [];
  for (let v = Math.ceil(min / step - 1e-9) * step; v <= max + step * 1e-9; v += step) out.push(Number(v.toFixed(6)));
  return out;
}
