// Request parameters: defaults, ranges and validation. Values are checked, never clamped.
import { D, BAND_HALF_WIDTH, BORDER_DEPTH } from './profile.js';

export const DEFAULT_REQUEST = Object.freeze({
  approach: 0.7, skewDeg: 0, taper: 0, crown: 0, offset: 0,
  segmentsA: 48, segmentsB: 48, bandSegments: 8, sampling: 1,
});
export const DEFAULT_FIXTURE = Object.freeze({ kind: 'flat', scale: 1 });
export const FIXTURE_KINDS = Object.freeze(['flat', 'curved20']);

const limit = (label, unit, min, max, step, description, extra = {}) => Object.freeze({ min, max, unit, step, label, description, ...extra });

/** Lengths are given at fixture scale 1. `integer` parameters must also sit on their step. */
export const LIMITS = Object.freeze({
  approach: limit('Approach', '', 0, 1, 0.01, 'Closing travel. 0 is open, 0.5 is first contact of an aligned seam, 1 is full compression.'),
  skewDeg: limit('Skew', 'deg', -8, 8, 0.05, 'Yaw between the two crest lines in the mating plane, shared equally by A and B.'),
  taper: limit('Taper', 'du', -0.04, 0.04, 0.0005, 'Linear gap change along the seam: +taper at the +s end, -taper at the -s end.'),
  crown: limit('Crown', 'du', -0.04, 0.04, 0.0005, 'Quadratic gap change with zero mean: +2/3 crown at both ends, -1/3 crown at the centre.'),
  offset: limit('Lateral offset', 'du', -0.1, 0.1, 0.0005, 'Constant shift of A against B through the cover, shared equally by A and B.'),
  segmentsA: limit('Segments A', 'cells', 8, 192, 4, 'Cells along the span on side A. Multiples of 4 keep rows at the ends, quarters and centre.', { integer: true, connectivity: true }),
  segmentsB: limit('Segments B', 'cells', 8, 192, 4, 'Cells along the span on side B. May differ from side A.', { integer: true, connectivity: true }),
  bandSegments: limit('Band segments', 'cells', 4, 24, 2, 'Cells across the contact band. Even, so a column follows the crest.', { integer: true, connectivity: true }),
  sampling: limit('Sampling', 'x', 1, 2, 1, 'Linear refinement of every cell. 2 doubles all counts and records parent triangles.', { integer: true, connectivity: true }),
});
export const FIXTURE_LIMITS = Object.freeze({
  scale: limit('Scale', 'x', 1e-3, 1e4, 0.1, 'Multiplies every length, including D.'),
});
/** Limits that depend on several parameters at once, at scale 1. */
export const DERIVED_LIMITS = Object.freeze({
  minNominalGap: -2 * BORDER_DEPTH,          // below this the flattened zone reaches the protected border
  maxRelativeShift: 2 * BAND_HALF_WIDTH,     // at or beyond this the two bands cannot overlap at any approach
  borderMargin: 1e-5 * D,                    // the border must clear the mating plane by more than the measurement uncertainty
});

export const CONNECTIVITY_KEYS = Object.freeze(Object.keys(LIMITS).filter((k) => LIMITS[k].connectivity));

const problem = (status, code, parameter, message, extra = {}) => ({ status, code, parameter, message, ...extra });

/** Returns { request, fixture, problems }. `problems` is empty when every single value is admissible. */
export function resolveRequest(request = {}, fixture = {}) {
  const problems = [];
  const isObject = (x) => x !== null && typeof x === 'object' && !Array.isArray(x);
  if (!isObject(request)) { problems.push(problem('infeasible', 'bad-request', null, 'request must be an object')); request = {}; }
  if (!isObject(fixture)) { problems.push(problem('infeasible', 'bad-request', null, 'fixture must be an object')); fixture = {}; }
  const full = { ...DEFAULT_REQUEST, ...request }, fix = { ...DEFAULT_FIXTURE, ...fixture };

  const check = (key, value, lim) => {
    if (typeof value !== 'number' || !Number.isFinite(value)) {
      problems.push(problem('numerical-failure', 'non-finite-input', key, `${key} must be a finite number, got ${String(value)}`));
    } else if (value < lim.min || value > lim.max) {
      problems.push(problem('infeasible', 'out-of-range', key, `${key} = ${value} is outside [${lim.min}, ${lim.max}] ${lim.unit}`.trimEnd(), { value, min: lim.min, max: lim.max }));
    } else if (lim.integer && !Number.isInteger((value - lim.min) / lim.step)) {
      problems.push(problem('infeasible', 'off-step', key, `${key} = ${value} must be ${lim.min} plus a multiple of ${lim.step}`, { value, min: lim.min, max: lim.max, step: lim.step }));
    }
  };
  for (const key of Object.keys(full)) {
    if (LIMITS[key]) check(key, full[key], LIMITS[key]);
    else problems.push(problem('infeasible', 'unknown-parameter', key, `unknown request parameter ${key}`));
  }
  for (const key of Object.keys(fix)) {
    if (key === 'kind') {
      if (!FIXTURE_KINDS.includes(fix.kind)) problems.push(problem('infeasible', 'unknown-fixture', 'kind', `fixture kind must be one of ${FIXTURE_KINDS.join(', ')}, got ${String(fix.kind)}`));
    } else if (FIXTURE_LIMITS[key]) check(key, fix[key], FIXTURE_LIMITS[key]);
    else problems.push(problem('infeasible', 'unknown-parameter', key, `unknown fixture parameter ${key}`));
  }
  return { request: full, fixture: fix, problems };
}
