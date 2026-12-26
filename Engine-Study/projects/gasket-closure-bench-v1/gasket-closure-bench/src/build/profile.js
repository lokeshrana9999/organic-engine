// Cross-section of one compliant side, in reference units (D = 0.5 du).
//
//   depth ^      ______________        back (flat, filleted corners)
//         |    /                \
//         |   |                  |     flanks (inside at -z, outside at +z)
//         |    \_              _/
//         +-------`--......--'------>  z'     front (elliptic crown, crest at depth 0)
//
// `depth` is measured from the crest away from the mating plane.

export const D = 0.5;                    // reference half-width of the seam span
export const JOIN = 0.1;                 // length of each fused end zone beyond the span
export const FRONT_HALF_WIDTH = 0.08;
export const BAND_HALF_WIDTH = 0.04;     // contact band; the protected border is the rest of the front
export const BODY_HALF_WIDTH = 0.088;
export const BODY_HEIGHT = 0.15;         // crest to back
export const BACK_FILLET = 0.045;
export const OPEN_GAP = 0.02;            // nominal front separation at approach 0
export const MAX_COMPRESSION = 0.02;     // nominal overlap removed by truncation at approach 1
const CROWN_SEMI_WIDTH = 0.1;            // ellipse semi-axes of the front crown
const CROWN_SEMI_DEPTH = 0.16;

// Base cell counts at sampling 1. Band cells come from the request.
export const BORDER_CELLS = 5, FLANK_CELLS = 3, FILLET_CELLS = 4, BACK_CELLS = 8, JOIN_CELLS = 8;

/** Depth of the undeformed front below its crest. */
export function crownDepth(z) {
  const q = z / CROWN_SEMI_WIDTH;
  return CROWN_SEMI_DEPTH * (1 - Math.sqrt(1 - q * q));
}

/** Half-width of the zone flattened by removing `depth` from the crest. Inverse of crownDepth. */
export function flattenedHalfWidth(depth) {
  if (!(depth > 0)) return 0;
  const q = 1 - depth / CROWN_SEMI_DEPTH;
  return CROWN_SEMI_WIDTH * Math.sqrt(Math.max(0, 1 - q * q));
}

export const RIM_DEPTH = crownDepth(FRONT_HALF_WIDTH);
export const BORDER_DEPTH = crownDepth(BAND_HALF_WIDTH); // depth at the band/border line

/**
 * Closed list of section columns: front from -z to +z, outside flank, back, inside flank.
 * Counts are integer multiples of the sampling-1 counts and every coordinate is a function
 * of the ratio k/n, so sampling 2 contains the sampling-1 columns bit for bit.
 */
export function sectionColumns(bandSegments, sampling) {
  const border = BORDER_CELLS * sampling, band = bandSegments * sampling;
  const flank = FLANK_CELLS * sampling, fillet = FILLET_CELLS * sampling, back = BACK_CELLS * sampling;
  const half = band / 2;
  const front = [];
  for (let k = -border - half; k <= border + half; k++) {
    const a = Math.abs(k);
    const w = a <= half ? BAND_HALF_WIDTH * (a / half)
      : BAND_HALF_WIDTH + (FRONT_HALF_WIDTH - BAND_HALF_WIDTH) * ((a - half) / border);
    front.push({ z: k < 0 ? -w : w, depth: crownDepth(w) });
  }
  // Half of the body outline on the +z side, rim excluded, up to (not including) the back centre.
  const slope = (CROWN_SEMI_DEPTH * FRONT_HALF_WIDTH) / CROWN_SEMI_WIDTH ** 2 / Math.sqrt(1 - (FRONT_HALF_WIDTH / CROWN_SEMI_WIDTH) ** 2);
  const ctrl = [BODY_HALF_WIDTH, RIM_DEPTH + slope * (BODY_HALF_WIDTH - FRONT_HALF_WIDTH)]; // keeps the rim tangent-continuous
  const top = BODY_HEIGHT - BACK_FILLET, flat = BODY_HALF_WIDTH - BACK_FILLET;
  const side = [];
  for (let k = 1; k <= flank; k++) {
    const t = k / flank, u = 1 - t;
    side.push({ z: u * u * FRONT_HALF_WIDTH + 2 * u * t * ctrl[0] + t * t * BODY_HALF_WIDTH, depth: u * u * RIM_DEPTH + 2 * u * t * ctrl[1] + t * t * top });
  }
  for (let k = 1; k <= fillet; k++) {
    const a = (Math.PI / 2) * (k / fillet);
    side.push({ z: flat + BACK_FILLET * Math.cos(a), depth: k === fillet ? BODY_HEIGHT : top + BACK_FILLET * Math.sin(a) });
  }
  const crossing = [];
  for (let k = 1; k < back; k++) crossing.push({ z: flat * (1 - k / (back / 2)), depth: BODY_HEIGHT });
  const columns = [...front, ...side, ...crossing, ...side.toReversed().map((c) => ({ ...c, z: -c.z }))];

  const F = front.length - 1, J = columns.length;
  // One entry per cell between column j and j+1 (cyclic).
  const cells = [];
  for (let j = 0; j < J; j++) {
    const role = j < F ? (j < border || j >= border + band ? 'border' : 'band')
      : j < F + flank ? 'outside' : j >= J - flank ? 'inside' : 'back';
    const negativeZ = j < F / 2 || j >= F + (J - F) / 2;
    cells.push({ role, front: j < F, negativeZ });
  }
  return { columns, cells, frontCells: F, bandStart: border, bandEnd: border + band, count: J };
}
