// One sequential ramp for both heatmaps and one diverging ramp for signed deviation, shared by shader and legends.
// The sequential stops follow viridis (monotone lightness, readable with colour-vision deficiency).
export const sequential = ['#440154', '#46327e', '#365c8d', '#277f8e', '#1fa187', '#4ac16d', '#a0da39', '#fde725'];
export const diverging = ['#123a5e', '#3f78a8', '#a9c4da', '#eef0f0', '#e2b98f', '#b9742f', '#6b3a0c'];
export const materialTints = ['#6f8fb3', '#c2a878', '#83a58c', '#a88aa6', '#8d9299', '#b98f80', '#6fa3a6', '#a7a266'];

const rgb = (hex) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
export function rampBytes(stops, n = 256) {
  const c = stops.map(rgb), out = new Uint8Array(n * 4);
  for (let i = 0; i < n; i++) {
    const t = i / (n - 1) * (c.length - 1), k = Math.min(c.length - 2, Math.floor(t)), f = t - k;
    for (let j = 0; j < 3; j++) out[4 * i + j] = Math.round(c[k][j] * (1 - f) + c[k + 1][j] * f);
    out[4 * i + 3] = 255;
  }
  return out;
}
export const cssGradient = (stops) => `linear-gradient(to right, ${stops.join(', ')})`;
export const hexToBytes = rgb;
