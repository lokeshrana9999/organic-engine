// Triangles between two neighbouring mesh lines of a flat pattern.

export type Flat = readonly [number, number];

/** How far apart two points of the lines may be in parameter and still be considered for one triangle. */
const REACH = 0.6;
/** Price of a triangle that is turned over or has no area. Finite, so that a strip always comes out. */
const TURNED = 1e9;

/**
 * The best shaped strip between two lines that are walked side by side, as the order of steps: true
 * goes one point along `inner`, false one along `outer`. The triangles must run counter-clockwise as
 * (inner, next inner, outer) and (inner, next outer, outer). `at` holds the lines' parameters.
 *
 * Going by the parameters alone would fan the round of a sharp tip out from a point that cannot see
 * it past the hollow beside the tip, and choosing step by step runs into the same trap further on.
 */
export function bestStrip(inner: readonly Flat[], atInner: readonly number[], outer: readonly Flat[], atOuter: readonly number[]): boolean[] {
  const n = inner.length, m = outer.length;
  /** Longest side squared over twice the area: 1.15 for an equal-sided triangle, large for a sliver. */
  const cost = (a: Flat, b: Flat, c: Flat): number => {
    const px = b[0] - a[0], py = b[1] - a[1], qx = c[0] - a[0], qy = c[1] - a[1], area = px * qy - py * qx;
    const longest = Math.max(px * px + py * py, qx * qx + qy * qy, (px - qx) ** 2 + (py - qy) ** 2);
    return area > longest / TURNED ? longest / area : TURNED;
  };
  // best[j][k]: least total cost of a strip that has come to inner point j and outer point k.
  const best = new Float64Array(n * m).fill(Infinity), from = new Uint8Array(n * m);
  best[0] = 0;
  for (let j = 0, first = 0; j < n; j++) {
    while (first < m - 1 && atOuter[first + 1] < atInner[Math.max(0, j - 1)] - REACH) first++;
    for (let k = first; k < m && (k === first || atOuter[k - 1] <= atInner[Math.min(n - 1, j + 1)] + REACH); k++) {
      const i = j * m + k;
      if (j > 0 && best[i - m] < Infinity) {
        best[i] = best[i - m] + cost(inner[j - 1], inner[j], outer[k]);
        from[i] = 1;
      }
      if (k > 0 && best[i - 1] < Infinity) {
        const c = best[i - 1] + cost(inner[j], outer[k], outer[k - 1]);
        if (c < best[i]) { best[i] = c; from[i] = 0; }
      }
    }
  }
  const steps: boolean[] = [];
  for (let j = n - 1, k = m - 1; j > 0 || k > 0;) {
    const alongInner = from[j * m + k] === 1;
    steps.push(alongInner);
    if (alongInner) j--; else k--;
  }
  return steps.reverse();
}
