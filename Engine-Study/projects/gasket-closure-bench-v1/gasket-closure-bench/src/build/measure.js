// "Achieved" values, read back from finished vertex positions. Request values are never used here.
import { D } from './profile.js';
import { unbend } from './bend.js';

const gcd = (a, b) => (b ? gcd(b, a % b) : a);

/**
 * Sections are taken at stations where both sides have a vertex row. There the mesh section is
 * exactly the row polyline, so no interpolation along the seam is involved.
 */
export function measure(topo, positions, fixture) {
  const { F, K, cellsA, cellsB, section } = topo;
  const { kind, scale } = fixture;
  const nA = cellsA - 2 * K, nB = cellsB - 2 * K, common = gcd(nA, nB);

  const row = (side, station) => {
    const t = new Float64Array(F + 1), y = new Float64Array(F + 1);
    let s = 0;
    for (let j = 0; j <= F; j++) {
      const v = 3 * topo.spanVertex(side, station, j);
      const [sv, tv] = unbend(kind, positions[v] / scale, positions[v + 2] / scale);
      t[j] = tv; y[j] = positions[v + 1] / scale;
      if (j === F / 2) s = sv;
    }
    return { s, t, y };
  };
  const interpolate = (r, t, cursor) => {
    while (cursor.k < F - 1 && r.t[cursor.k + 1] < t) cursor.k++;
    const k = cursor.k, w = (t - r.t[k]) / (r.t[k + 1] - r.t[k]);
    return r.y[k] + w * (r.y[k + 1] - r.y[k]);
  };
  /** Smallest y distance between two row polylines over their common z' range (extrema sit at vertices). */
  const clearance = (a, b) => {
    const lo = Math.max(a.t[0], b.t[0]), hi = Math.min(a.t[F], b.t[F]);
    if (!(lo <= hi)) return null;
    let best = Infinity;
    for (const [p, q, sign] of [[a, b, 1], [b, a, -1]]) {
      const cursor = { k: 0 };
      for (let j = 0; j <= F; j++) if (p.t[j] >= lo && p.t[j] <= hi) best = Math.min(best, sign * (p.y[j] - interpolate(q, p.t[j], cursor)));
    }
    return best;
  };
  /** z' interval lying exactly on the mating plane. */
  const flat = (r) => {
    let lo = Infinity, hi = -Infinity;
    for (let j = 0; j <= F; j++) if (r.y[j] === 0) { lo = Math.min(lo, r.t[j]); hi = Math.max(hi, r.t[j]); }
    return [lo, hi];
  };

  const sections = [];
  for (let i = 0; i <= common; i++) {
    const a = row(0, (i * nA) / common), b = row(1, (i * nB) / common);
    const [al, ah] = flat(a), [bl, bh] = flat(b), lo = Math.max(al, bl), hi = Math.min(ah, bh);
    sections.push({ s: a.s, gap: clearance(a, b), width: Math.max(0, hi - lo) || 0, lo, hi, shift: a.t[F / 2] - b.t[F / 2], rim: a.y[F] - b.y[F] });
  }
  const start = sections[0], centre = sections[common / 2], end = sections[common];
  const min = (f) => sections.reduce((m, x) => (f(x) !== null && f(x) < m ? f(x) : m), Infinity);
  const max = (f) => sections.reduce((m, x) => Math.max(m, f(x)), -Infinity);

  let contactLength = 0;
  const touching = sections.filter((x) => x.width > 0);
  for (let i = 1; i <= common; i++) if (sections[i - 1].width > 0 && sections[i].width > 0) contactLength += sections[i].s - sections[i - 1].s;

  let borderClearance = Infinity;
  for (const [side, n] of [[0, nA], [1, nB]]) for (let i = 0; i <= n; i++) {
    for (const j of [section.bandStart, section.bandEnd]) borderClearance = Math.min(borderClearance, Math.abs(positions[3 * topo.spanVertex(side, i, j) + 1]) / scale);
  }
  const box = [0, 1, 2].map((k) => {
    let lo = Infinity, hi = -Infinity;
    for (let v = k; v < positions.length; v += 3) { if (positions[v] < lo) lo = positions[v]; if (positions[v] > hi) hi = positions[v]; }
    return hi - lo;
  });

  const scaled = (x) => x * scale + 0; // + 0 turns -0 into 0
  const du = (label, value) => ({ label, value: value === null ? null : Array.isArray(value) ? value.map(scaled) : scaled(value), unit: 'du' });
  const patch = touching.length > 0;
  // The front rims are never truncated, so they show the commanded body motion even where the crest is flattened.
  return {
    minFrontGap: du('Smallest front gap', min((x) => x.gap)),
    gapStart: du('Gap at start (-s)', start.gap),
    gapCentre: du('Gap at centre', centre.gap),
    gapEnd: du('Gap at end (+s)', end.gap),
    contactWidthStart: du('Contact width at start', start.width),
    contactWidthCentre: du('Contact width at centre', centre.width),
    contactWidthEnd: du('Contact width at end', end.width),
    contactWidthMin: du('Smallest contact width', min((x) => x.width)),
    contactWidthMax: du('Largest contact width', max((x) => x.width)),
    contactLength: du('Contact length along seam', contactLength),
    contactRangeS: du('Contact extent along seam', patch ? [touching[0].s, touching.at(-1).s] : null),
    contactRangeT: du('Contact extent through cover', patch ? [Math.min(...touching.map((x) => x.lo)), Math.max(...touching.map((x) => x.hi))] : null),
    borderClearance: du('Smallest height of the border line', borderClearance),
    lateralShiftStart: du('Lateral shift at start', start.shift),
    lateralShiftCentre: du('Lateral shift at centre', centre.shift),
    lateralShiftEnd: du('Lateral shift at end', end.shift),
    skewDeg: { label: 'Skew from shift', value: (Math.atan2(end.shift - start.shift, 2 * D) * 180) / Math.PI, unit: 'deg' },
    taper: du('Taper from rim gaps', (end.rim - start.rim) / 2),
    crown: du('Crown from rim gaps', (start.rim + end.rim) / 2 - centre.rim),
    closingTravel: du('Mean closing travel of the rims', restRim(topo) - (start.rim + 4 * centre.rim + end.rim) / 6),
    totalLength: du('Overall length (x)', box[0] / scale),
    totalHeight: du('Overall height (y)', box[1] / scale),
    totalDepth: du('Overall depth (z)', box[2] / scale),
    sectionsMeasured: { label: 'Sections measured', value: common + 1, unit: 'count' },
  };
}

/** Rim separation of the undeformed open pose. */
const restRim = (topo) => topo.rest[3 * topo.spanVertex(0, 0, topo.F) + 1] - topo.rest[3 * topo.spanVertex(1, 0, topo.F) + 1];
