// Contact coverage along the seam, from certified contact polygons only.

const STATIONS = 257; // sample stations for the contact width over the middle half

/** Sorted union of [lo, hi] pairs. Gaps up to `join` are rounding of shared polygon corners. */
function union(list, join) {
  const sorted = list.slice().sort((a, b) => a[0] - b[0] || a[1] - b[1]), out = [];
  let joined = 0;
  for (const [lo, hi] of sorted) {
    const last = out[out.length - 1];
    if (last && lo <= last[1] + join) { if (lo > last[1]) joined++; if (hi > last[1]) last[1] = hi; }
    else out.push([lo, hi]);
  }
  return { out, joined };
}

/** Area fraction of a polygon in (s, t) lying in [s0, s1]. */
function fractionWithin(st, s0, s1) {
  const area = (p) => { let a = 0; for (let i = 0; i < p.length; i++) { const q = p[(i + 1) % p.length]; a += p[i][0] * q[1] - q[0] * p[i][1]; } return Math.abs(a) / 2; };
  const clip = (p, sign, at) => {
    const out = [];
    for (let i = 0; i < p.length; i++) {
      const a = p[i], b = p[(i + 1) % p.length], da = sign * (a[0] - at), db = sign * (b[0] - at);
      if (da >= 0) out.push(a);
      if ((da > 0 && db < 0) || (da < 0 && db > 0)) { const w = da / (da - db); out.push([at, a[1] + w * (b[1] - a[1])]); }
    }
    return out;
  };
  const whole = area(st);
  return whole > 0 ? Math.min(1, area(clip(clip(st, 1, s0), -1, s1)) / whole) : 0;
}

/**
 * @param patches   [{ st: [[s,t],...], area, normalDot }] contacts between contactA and contactB
 * @param doubtful  [[s0, s1]] seam ranges touched by unresolved or faulty pairs
 */
export function measureCoverage({ length, patches, doubtful, tolerance, floor }) {
  // The s of one point computed through two polygons can differ by rounding.
  const round = Math.max(floor, 64 * 2 ** -52 * length);
  const ranges = [], q0 = length / 4, q1 = (3 * length) / 4;
  let totalArea = 0, middleArea = 0, worstNormalDot = null;
  const width = new Float64Array(STATIONS);
  // The odd offset keeps sample stations off regular mesh lines, where two neighbouring polygons both end.
  const OFFSET = 0.41421356;
  const stationAt = (i) => q0 + ((i + OFFSET) / STATIONS) * (q1 - q0);
  for (const { st, area, normalDot } of patches) {
    totalArea += area;
    if (worstNormalDot === null || normalDot > worstNormalDot) worstNormalDot = normalDot;
    if (st.length < 3) continue;
    let lo = Infinity, hi = -Infinity;
    for (const [s] of st) { if (s < lo) lo = s; if (s > hi) hi = s; }
    if (Math.min(hi, length) > Math.max(lo, 0)) ranges.push([Math.max(lo, 0), Math.min(hi, length)]);
    if (hi <= q0 || lo >= q1) continue;
    middleArea += area * (lo >= q0 && hi <= q1 ? 1 : fractionWithin(st, q0, q1));
    const step = (q1 - q0) / STATIONS;
    for (let i = Math.max(0, Math.ceil((lo - q0) / step - OFFSET)); i < STATIONS && stationAt(i) <= hi; i++) {
      const s = stationAt(i);
      let a = Infinity, b = -Infinity;
      for (let k = 0; k < st.length; k++) {
        const p = st[k], r = st[(k + 1) % st.length];
        if ((p[0] <= s && r[0] > s) || (r[0] <= s && p[0] > s)) { const t = p[1] + ((s - p[0]) / (r[0] - p[0])) * (r[1] - p[1]); if (t < a) a = t; if (t > b) b = t; }
      }
      if (b > a) width[i] += b - a;
    }
  }
  const { out: intervals, joined } = union(ranges, round);

  // Everything between the covered intervals is an interruption. Stretches that
  // an uncertain pair could still explain are unresolved, the rest is open.
  const holes = [];
  let at = 0;
  for (const [lo, hi] of intervals) { if (lo - at > round) holes.push([at, lo]); at = Math.max(at, hi); }
  if (length - at > round) holes.push([at, length]);
  const doubt = union(doubtful.map(([a, b]) => [Math.max(0, a - round), Math.min(length, b + round)]).filter(([a, b]) => b > a), 0).out;
  const interruptions = [];
  let largest = 0;
  const nearEnd = (a, b) => (a <= 0.1 * length && a <= length - b ? 'start' : length - b <= 0.1 * length ? 'end' : null);
  for (const [a, b] of holes) {
    largest = Math.max(largest, b - a);
    const push = (s0, s1, cls) => {
      if (!(s1 > s0)) return;
      const len = s1 - s0;
      interruptions.push({ s0, s1, length: len, class: cls === 'open' && len > tolerance ? 'open' : 'unresolved', nearEnd: nearEnd(s0, s1) });
    };
    let x = a;
    for (const [u, v] of doubt) {
      if (v <= x || u >= b) continue;
      push(x, Math.min(u, b), 'open');
      push(Math.max(x, u), Math.min(v, b), 'unresolved');
      x = Math.min(v, b);
    }
    push(x, b, 'open');
  }
  const coveredLength = intervals.reduce((sum, [a, b]) => sum + b - a, 0);
  const missing = (a, b) => holes.some(([u, v]) => u < b && v > a);
  let minWidth = Infinity;
  for (const w of width) minWidth = Math.min(minWidth, w);
  return {
    length, coveredLength, fraction: length > 0 ? Math.min(1, coveredLength / length) : 0,
    intervals, interruptions, largestInterruption: largest,
    firstFailingStation: holes.length ? holes[0][0] : null,
    endpoints: { start: intervals.length > 0 && intervals[0][0] <= round, end: intervals.length > 0 && length - intervals[intervals.length - 1][1] <= round },
    middleHalf: { covered: intervals.length > 0 && !missing(q0, q1), area: middleArea, minWidth },
    totalArea, worstNormalDot, joinedRoundingGaps: joined,
  };
}
