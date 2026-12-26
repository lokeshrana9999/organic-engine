// The pose: gap law, lateral shift, feasibility and vertex placement.
import { D, BAND_HALF_WIDTH, BORDER_DEPTH, OPEN_GAP, MAX_COMPRESSION, flattenedHalfWidth } from './profile.js';
import { DERIVED_LIMITS } from './limits.js';
import { bend } from './bend.js';

/** Nominal front separation at x = s/D. Constant beyond the span: a join carries the gap of its span end. */
export function nominalGap(r, x) {
  return OPEN_GAP * (1 - r.approach) - MAX_COMPRESSION * r.approach + r.taper * x + r.crown * (x * x - 1 / 3);
}
const tangent = (deg) => Math.tan((deg * Math.PI) / 180);
/** Lateral position of A relative to B at x = s/D. Each side takes half. */
export const relativeShift = (r, x) => r.offset + D * x * tangent(r.skewDeg);

const FEASIBILITY_STATIONS = 128; // fixed, so feasibility does not depend on the tessellation

/** First violated combined limit, or null. */
export function infeasibility(r) {
  // The gap law is quadratic, so its minimum over the span is at an end or at the parabola's vertex.
  const candidates = [-1, 1];
  if (r.crown > 0 && Math.abs(r.taper) < 2 * r.crown) candidates.push(-r.taper / (2 * r.crown));
  let x0 = -1, gap = Infinity;
  for (const x of candidates) { const g = nominalGap(r, x); if (g < gap) { gap = g; x0 = x; } }
  if (BORDER_DEPTH + gap / 2 <= DERIVED_LIMITS.borderMargin) {
    return { status: 'infeasible', code: 'over-compression', parameter: null, value: gap, limit: DERIVED_LIMITS.minNominalGap, s: D * x0,
      message: `nominal gap ${gap.toFixed(5)} du at s = ${(D * x0).toFixed(3)} is at or below ${DERIVED_LIMITS.minNominalGap.toFixed(5)} du: contact would reach the protected border` };
  }
  for (const x of [-1, 1]) {
    const shift = Math.abs(relativeShift(r, x));
    if (shift >= DERIVED_LIMITS.maxRelativeShift) {
      return { status: 'infeasible', code: 'bands-miss', parameter: null, value: shift, limit: DERIVED_LIMITS.maxRelativeShift, s: D * x,
        message: `lateral shift ${shift.toFixed(5)} du at s = ${(D * x).toFixed(3)} is at or above the band width ${DERIVED_LIMITS.maxRelativeShift.toFixed(5)} du: the bands cannot meet at any approach` };
    }
  }
  for (let i = 0; i <= FEASIBILITY_STATIONS; i++) {
    const x = (2 * i) / FEASIBILITY_STATIONS - 1, depth = -nominalGap(r, x) / 2;
    if (!(depth > 0)) continue;
    const reach = flattenedHalfWidth(depth) + Math.abs(relativeShift(r, x));
    if (reach > BAND_HALF_WIDTH) {
      return { status: 'infeasible', code: 'patch-over-border', parameter: null, value: reach, limit: BAND_HALF_WIDTH, s: D * x,
        message: `at s = ${(D * x).toFixed(3)} the flattened zone reaches ${reach.toFixed(5)} du from the opposing band centre, past the band edge at ${BAND_HALF_WIDTH} du: it lies over the protected border` };
    }
  }
  return null;
}

/**
 * Vertex positions of a pose. The front height is truncated at the mating plane and written as
 * the literal 0 on both sides, so contact is exact: A never goes below y = 0 and B never above it.
 * `snap` flattens heights up to that size (at scale 1); only breakpoint keyframes use it.
 */
export function placeVertices(topo, r, fixture, snap = 0) {
  const { ring, F, J, vertexCount, baseS, baseY, baseZ } = topo;
  const { kind, scale } = fixture;
  const out = new Float64Array(3 * vertexCount);
  for (let i = 0, v = 0; i < ring.length; i++) {
    const st = ring[i], sign = st.side ? -1 : 1;
    const half = nominalGap(r, st.clamped) / 2;
    const shift = st.crease ? 0 : (sign * st.blend * relativeShift(r, st.clamped)) / 2;
    for (let j = 0; j < J; j++, v++) {
      let y;
      if (st.crease) y = 0;
      else if (j <= F) { const h = half + baseY[v]; y = h > snap ? st.blend * h : 0; }
      else y = baseY[v] + st.blend * half;
      const [x, z] = bend(kind, baseS[v], baseZ[v] + shift);
      out[3 * v] = scale * x;
      out[3 * v + 1] = y === 0 ? 0 : sign * scale * y;
      out[3 * v + 2] = scale * z;
    }
  }
  return out;
}

/** Checks on the finished numbers that the construction is meant to guarantee. Returns a message or null. */
export function selfCheck(topo, positions) {
  const { ring, F, J, K, section } = topo;
  for (let i = 0, v = 0; i < ring.length; i++) {
    const st = ring[i], inSpan = !st.sign, sign = st.side ? -1 : 1;
    for (let j = 0; j < J; j++, v++) {
      const x = positions[3 * v], y = sign * positions[3 * v + 1], z = positions[3 * v + 2];
      if (!Number.isFinite(x + y + z)) return `vertex ${v} is not finite`;
      if (st.crease ? y !== 0 : y < 0) return `vertex ${v} is on the wrong side of the mating plane`;
      const border = j <= section.bandStart || (j >= section.bandEnd && j <= F);
      if (!st.crease && (j > F || (inSpan && border)) && !(y > 0)) return `protected vertex ${v} lies on the mating plane`;
    }
  }
  return null;
}
