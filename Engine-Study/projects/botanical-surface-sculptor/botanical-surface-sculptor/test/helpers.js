import assert from 'node:assert/strict';

/** Reads a vein profile from a section polyline: baseline chord removed, peak and half-height width. */
export function readProfile(polyline, heightOf, acrossOf) {
  const pts = [];
  for (let i = 0; i < polyline.length; i += 3) { const p = polyline.subarray(i, i + 3); pts.push([acrossOf(p), heightOf(p)]); }
  pts.sort((a, b) => a[0] - b[0]);
  let top = 0;
  pts.forEach((p, i) => { if (p[1] > pts[top][1]) top = i; });
  const half = pts[top][1] / 2, cross = (step) => {
    for (let i = top; pts[i + step]; i += step) {
      const [a, b] = [pts[i], pts[i + step]];
      if (b[1] <= half) return a[0] + ((a[1] - half) / (a[1] - b[1])) * (b[0] - a[0]);
    }
    throw new Error('profile does not fall to half height');
  };
  return { peak: pts[top][1], at: pts[top][0], width: cross(1) - cross(-1) };
}

export const near = (actual, expected, tolerance, label = 'value') =>
  assert.ok(Math.abs(actual - expected) <= tolerance, `${label}: got ${actual}, expected ${expected} +- ${tolerance}`);
export const sameArray = (a, b, label) => {
  assert.equal(a.length, b.length, `${label} length`);
  for (let i = 0; i < a.length; i++) if (!Object.is(a[i], b[i])) assert.fail(`${label}[${i}]: ${a[i]} vs ${b[i]}`);
};
export const errors = (r) => r.diagnostics.filter((d) => d.severity === 'error').map((d) => d.code);
