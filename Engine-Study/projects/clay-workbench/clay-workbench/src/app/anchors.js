// Point location on a displayed mesh from an anchor (root face + barycentrics), so overlays sit on real triangles.
const D = 8192;
export function createLocator(mesh) {
  const byRoot = new Map();
  for (let t = 0; t < mesh.faceRoot.length; t++) { const r = mesh.faceRoot[t]; if (!byRoot.has(r)) byRoot.set(r, []); byRoot.get(r).push(t); }
  return (positions, { face, bary }) => {
    const B = mesh.cornerBary;
    let best = null, slack = -Infinity;
    for (const t of byRoot.get(face) ?? []) {
      const o = 9 * t, x0 = B[o] / D, y0 = B[o + 1] / D, x1 = B[o + 3] / D - x0, y1 = B[o + 4] / D - y0, x2 = B[o + 6] / D - x0, y2 = B[o + 7] / D - y0;
      const det = x1 * y2 - x2 * y1, px = bary[0] - x0, py = bary[1] - y0, b = (px * y2 - x2 * py) / det, c = (x1 * py - px * y1) / det, a = 1 - b - c, m = Math.min(a, b, c);
      if (m > slack) { slack = m; best = [t, a, b, c]; if (m >= -1e-9) break; }
    }
    if (!best) return null;
    const [t, ...w] = best, out = [0, 0, 0];
    for (let k = 0; k < 3; k++) for (let j = 0; j < 3; j++) out[j] += w[k] * positions[3 * mesh.indices[3 * t + k] + j];
    return out;
  };
}
