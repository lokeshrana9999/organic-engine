// Flanges: an ordered loop of points, an origin and a tangent. The loop contract is strict; every
// departure from it needs a named adapter in the request, so nothing is reinterpreted silently.
import { sub, mad, dot, cross, len, unit, isVec3, solveCyclicTridiagonal, GAUSS5 } from './math.js';
import { K, interpolatingControls, integrate, sampleRing, boundsOf, selfCrossing, curvePoint } from './section.js';
import { DuctIssue, STATUS } from './errors.js';

export const LOOP_SAMPLES = 64;
const unsupported = (code, message, d) => new DuctIssue(STATUS.UNSUPPORTED, code, message, { stage: 'flange', ...d });

/** Periodic interpolating cubic through 2D points with chord-length knots; returns arc-uniform samples. */
function fitClosed(points) {
  const n = points.length, h = new Float64Array(n);
  for (let i = 0; i < n; i++) h[i] = Math.hypot(points[(i + 1) % n][0] - points[i][0], points[(i + 1) % n][1] - points[i][1]);
  const slopes = [0, 1].map((a) => {
    const lo = new Float64Array(n), di = new Float64Array(n), up = new Float64Array(n), r = new Float64Array(n);
    for (let i = 0; i < n; i++) {
      const p = (i + n - 1) % n, q = (i + 1) % n;
      lo[i] = h[i]; up[i] = h[p]; di[i] = 2 * (h[p] + h[i]);
      r[i] = 3 * ((h[i] * (points[i][a] - points[p][a])) / h[p] + (h[p] * (points[q][a] - points[i][a])) / h[i]);
    }
    return solveCyclicTridiagonal(lo, di, up, r);
  });
  const span = (i, t, a) => {
    const q = (i + 1) % n, y0 = points[i][a], y1 = points[q][a], m0 = slopes[a][i], m1 = slopes[a][q], w = h[i], d = (y1 - y0) / w;
    const c2 = (3 * d - 2 * m0 - m1) / w, c3 = (m0 + m1 - 2 * d) / (w * w);
    return [y0 + t * (m0 + t * (c2 + t * c3)), m0 + t * (2 * c2 + t * 3 * c3)];
  };
  const arc = (i, a, b) => {
    let s = 0;
    for (let g = 0; g < 5; g++) { const t = a + (b - a) * GAUSS5.x[g]; s += GAUSS5.w[g] * Math.hypot(span(i, t, 0)[1], span(i, t, 1)[1]); }
    return s * (b - a);
  };
  const cum = [0];
  for (let i = 0; i < n; i++) cum.push(cum[i] + arc(i, 0, h[i]));
  const total = cum[n];
  const at = (m) => {
    const want = (m - Math.floor(m)) * total;
    let i = 0;
    while (i < n - 1 && cum[i + 1] <= want) i++;
    let t = (h[i] * (want - cum[i])) / (cum[i + 1] - cum[i]);
    for (let k = 0; k < 8; k++) t -= (arc(i, 0, t) - (want - cum[i])) / Math.hypot(span(i, t, 0)[1], span(i, t, 1)[1]);
    return [span(i, t, 0)[0], span(i, t, 1)[0]];
  };
  const uniform = h.reduce((e, _, i) => Math.max(e, Math.abs(((cum[i + 1] - cum[i]) * n) / total - 1)), 0);
  return { total, at, spacingError: uniform };
}

/**
 * Read one flange into its own frame: N points from the origin to the marked loop point, B = T x N.
 * The result holds arc-uniform section controls that start at the mark.
 */
export function readFlange(flange, name, adapters) {
  // A flange does not change during most edits, so reuse its fit. Keyed by content, never by identity.
  const key = JSON.stringify([name, flange, adapters.resample ?? null, adapters.order ?? null]);
  if (!fits.has(key)) {
    if (fits.size > 32) fits.clear();
    fits.set(key, fitFlange(flange, name, adapters));
  }
  return fits.get(key);
}
const fits = new Map();

function fitFlange(flange, name, adapters) {
  const applied = [];
  if (!flange || !isVec3(flange.origin) || !isVec3(flange.tangent) || !Array.isArray(flange.loop)) {
    throw unsupported('FLANGE_MALFORMED', `The ${name} flange needs an origin, a tangent and an ordered loop.`, { locks: [`${name} flange`] });
  }
  const { origin, loop } = flange, mark = flange.mark ?? 0;
  if (!(len(flange.tangent) > 1e-9)) throw unsupported('FLANGE_TANGENT_ZERO', `The ${name} tangent has no direction.`, { locks: [`${name} flange`] });
  if (loop.length < 8 || !loop.every(isVec3)) throw unsupported('LOOP_MALFORMED', `The ${name} loop needs at least 8 finite xyz samples.`, { locks: [`${name} loop`], requested: loop.length });
  if (!Number.isInteger(mark) || mark < 0 || mark >= loop.length) throw unsupported('MARK_OUT_OF_RANGE', `The ${name} mark is not a loop index.`, { locks: [`${name} loop`], requested: mark });
  const T = unit(flange.tangent), rel = loop.map((x) => sub(x, origin)), size = Math.max(...rel.map(len));
  rel.forEach((r, i) => {
    if (Math.abs(dot(r, T)) > 1e-6 * size) throw unsupported('LOOP_NOT_PLANAR', `The ${name} loop leaves the plane normal to its tangent.`, { locks: [`${name} loop`], achieved: dot(r, T), unit: 'du', witness: { sample: i, position: loop[i] } });
    const nx = rel[(i + 1) % rel.length];
    if (len(sub(nx, r)) < 1e-9 * size) throw unsupported('LOOP_DUPLICATE_SAMPLE', `The ${name} loop repeats a sample.`, { locks: [`${name} loop`], witness: { sample: i, position: loop[i] } });
  });
  const flat = mad(rel[mark], T, -dot(rel[mark], T));
  if (len(flat) < 1e-6 * size) throw unsupported('MARK_AT_ORIGIN', `The ${name} mark sits on the flange origin and gives no direction.`, { locks: [`${name} loop`] });
  const N = unit(flat), B = cross(T, N);
  let points = rel.map((_, i) => rel[(mark + i) % rel.length]).map((r) => [dot(r, N), dot(r, B)]);
  let signed = 0;
  points.forEach((a, i) => { const b = points[(i + 1) % points.length]; signed += (a[0] * b[1] - a[1] * b[0]) / 2; });
  if (signed < 0) {
    if (adapters.order !== 'reverse') {
      throw unsupported('LOOP_ORDER_REVERSED', `The ${name} loop runs clockwise about its tangent. Material order must be counterclockwise.`,
        { locks: [`${name} loop`], achieved: signed, unit: 'du^2', suggest: `Set adapters.${name}.order to "reverse".` });
    }
    points = [points[0], ...points.slice(1).reverse()];
    applied.push({ flange: name, adapter: 'order', value: 'reverse' });
  }
  const crossing = selfCrossing(Float64Array.from(points.flat()));
  if (crossing) throw unsupported('LOOP_SELF_CROSSING', `The ${name} loop crosses itself.`, { locks: [`${name} loop`], witness: { samples: crossing.m.map((m) => Math.round(m * points.length)) } });
  const fit = fitClosed(points);
  const native = points.length === LOOP_SAMPLES && fit.spacingError < 0.01;
  if (!native) {
    if (adapters.resample !== 'arc-length') {
      throw unsupported('LOOP_NEEDS_RESAMPLING', points.length === LOOP_SAMPLES
        ? `The ${name} loop has uneven sample spacing (${(100 * fit.spacingError).toFixed(1)}%).`
        : `The ${name} loop has ${points.length} samples. The native contract is ${LOOP_SAMPLES} equally spaced samples.`,
      { locks: [`${name} loop`], requested: points.length, achieved: LOOP_SAMPLES, unit: 'samples', suggest: `Set adapters.${name}.resample to "arc-length".` });
    }
    applied.push({ flange: name, adapter: 'resample', value: 'arc-length', from: points.length, to: K });
  }
  const samples = new Float64Array(2 * K);
  for (let j = 0; j < K; j++) samples.set(fit.at(j / K), 2 * j);
  const controls = interpolatingControls(samples), I = integrate(controls);
  // Fit error is measured at the user's own samples, not at the resampled ones.
  let fitError = 0;
  const dense = sampleRing(controls, 1536);
  for (const p of points) {
    let best = Infinity;
    for (let j = 0; j < dense.length; j += 2) best = Math.min(best, Math.hypot(dense[j] - p[0], dense[j + 1] - p[1]));
    fitError = Math.max(fitError, best);
  }
  const box = boundsOf(dense);
  return {
    name, origin: origin.slice(), tangent: T, normal: N, binormal: B, controls, applied, fitError,
    perimeter: I.perimeter, area: I.area, aspect: box.width / box.height, sampleCount: loop.length, mark,
    signedOrder: Math.sign(signed),
  };
}

/** Largest wall distance between two sections at equal material coordinate. */
export function sectionDeviation(a, b) {
  let worst = 0, m = 0;
  for (let j = 0; j < 192; j++) {
    const x = curvePoint(a, j / 192), y = curvePoint(b, j / 192), d = Math.hypot(x[0] - y[0], x[1] - y[1]);
    if (d > worst) { worst = d; m = j / 192; }
  }
  return { value: worst, m };
}

/** Express controls in a frame where the section's own normal sits at `angle` from N toward B. */
export function rotateControls(c, angle) {
  const cs = Math.cos(angle), sn = Math.sin(angle), out = new Float64Array(c.length);
  for (let j = 0; j < c.length; j += 2) { out[j] = cs * c[j] - sn * c[j + 1]; out[j + 1] = sn * c[j] + cs * c[j + 1]; }
  return out;
}

/** Move the material start of a section by m0 so it best matches a target; positions do not move. */
export function relabelControls(c, target) {
  const shifted = (m0) => {
    const s = new Float64Array(2 * K);
    for (let j = 0; j < K; j++) s.set(curvePoint(c, j / K + m0), 2 * j);
    return s;
  };
  const goal = sampleRing(target, K);
  const cost = (m0) => shifted(m0).reduce((e, v, i) => e + (v - goal[i]) ** 2, 0);
  let best = 0, f = Infinity;
  for (let i = 0; i < K; i++) { const v = cost(i / K); if (v < f) { f = v; best = i / K; } }
  let step = 1 / K;
  while (step > 1e-9) {
    const l = cost(best - step), r = cost(best + step);
    if (l < f && l <= r) { f = l; best -= step; } else if (r < f) { f = r; best += step; } else step /= 2;
  }
  return { controls: interpolatingControls(shifted(best)), shift: ((best % 1) + 1) % 1 };
}
