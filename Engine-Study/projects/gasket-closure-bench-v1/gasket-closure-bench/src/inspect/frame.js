// Seam coordinates from the declared stations: s along the seam, t from inside
// to outside, and the closing axis pointing from side B towards side A.

const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const unit = (v) => { const l = Math.hypot(v[0], v[1], v[2]); return l > 0 && Number.isFinite(l) ? [v[0] / l, v[1] / l, v[2] / l] : null; };

/** Throws an Error with .code 'bad-stations' when the declaration cannot define a frame. */
export function createFrame(stations) {
  const bad = (message) => { throw Object.assign(new Error(message), { code: 'bad-stations' }); };
  const n = stations.length;
  const p = stations.map((x) => x.p), s = [0];
  const across = [], normal = [], tangent = [];
  for (let i = 0; i + 1 < n; i++) {
    const d = Math.hypot(p[i + 1][0] - p[i][0], p[i + 1][1] - p[i][1], p[i + 1][2] - p[i][2]);
    if (!(d > 0)) bad(`stations ${i} and ${i + 1} coincide`);
    s.push(s[i] + d);
  }
  for (let i = 0; i < n; i++) {
    const a = unit(stations[i].across), c = unit(stations[i].normal);
    if (!a || !c) bad(`station ${i} has a zero direction`);
    if (Math.abs(dot(a, c)) > 0.1) bad(`station ${i}: across and normal are not perpendicular`);
    const m = unit([a[1] * c[2] - a[2] * c[1], a[2] * c[0] - a[0] * c[2], a[0] * c[1] - a[1] * c[0]]);
    const j = i + 1 < n ? i : i - 1;
    const along = (p[j + 1][0] - p[j][0]) * m[0] + (p[j + 1][1] - p[j][1]) * m[1] + (p[j + 1][2] - p[j][2]) * m[2];
    if (!(Math.abs(along) > 1e-3 * (s[j + 1] - s[j]))) bad(`station ${i}: the station plane contains the seam direction`);
    across.push(a); normal.push(c); tangent.push(along > 0 ? m : [-m[0], -m[1], -m[2]]);
  }
  const length = s[n - 1];
  const d = (x, i) => (x[0] - p[i][0]) * tangent[i][0] + (x[1] - p[i][1]) * tangent[i][1] + (x[2] - p[i][2]) * tangent[i][2];

  // Result of the last locate(), kept in one object to avoid allocation.
  const at = { s: 0, t: 0, seg: 0, w: 0 };
  function locate(x) {
    let seg = -1, w = 0, best = Infinity, prev = d(x, 0);
    const first = prev;
    for (let i = 0; i + 1 < n; i++) {
      const next = d(x, i + 1);
      if (prev >= 0 && next <= 0) {
        // Strongly curved seams can offer several segments. The nearest one is meant.
        const f = prev - next > 0 ? prev / (prev - next) : 0;
        const q = Math.hypot(x[0] - p[i][0] - f * (p[i + 1][0] - p[i][0]), x[1] - p[i][1] - f * (p[i + 1][1] - p[i][1]), x[2] - p[i][2] - f * (p[i + 1][2] - p[i][2]));
        if (q < best) { best = q; seg = i; w = f; }
      }
      prev = next;
    }
    if (seg >= 0) at.s = s[seg] + w * (s[seg + 1] - s[seg]);
    else if (first < 0 && !(prev > 0 && prev < -first)) { seg = 0; w = 0; at.s = first; }
    else { seg = n - 2; w = 1; at.s = length + Math.max(prev, 0); }
    at.seg = seg; at.w = w;
    const A = across[seg], B = across[seg + 1], pa = p[seg], pb = p[seg + 1], v = 1 - w;
    const ax = v * A[0] + w * B[0], ay = v * A[1] + w * B[1], az = v * A[2] + w * B[2], l = Math.hypot(ax, ay, az) || 1;
    at.t = ((x[0] - v * pa[0] - w * pb[0]) * ax + (x[1] - v * pa[1] - w * pb[1]) * ay + (x[2] - v * pa[2] - w * pb[2]) * az) / l;
    return at;
  }
  function normalAt(x) {
    const { seg, w } = locate(x), A = normal[seg], B = normal[seg + 1];
    return unit([A[0] + w * (B[0] - A[0]), A[1] + w * (B[1] - A[1]), A[2] + w * (B[2] - A[2])]) ?? A;
  }
  return { length, locate, normalAt };
}
