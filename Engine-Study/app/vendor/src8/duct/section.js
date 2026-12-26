// Cross-sections. A section is a closed uniform cubic B-spline with K control points in material
// order. Coordinates are (p, q): p along the frame normal N (crown), q along the binormal B (right,
// looking downstream). Material coordinate m runs 0..1 from the crown through right, floor and left.
//
// The curve is two opposed splines: a crown run (m = 3/4 -> 1/4) and a floor run (1/4 -> 3/4) that
// share position, slope and curvature at the lateral turns m = 1/4 and 3/4.
import { GAUSS3, solveCyclicTridiagonal } from './math.js';

export const K = 96;
export const SECTORS = ['crown', 'right', 'floor', 'left'];

/** Uniform cubic B-spline weights at span fraction u. */
const basis = (u) => {
  const v = 1 - u;
  return [v * v * v / 6, (3 * u * u * u - 6 * u * u + 4) / 6, (-3 * u * u * u + 3 * u * u + 3 * u + 1) / 6, u * u * u / 6];
};
const basisD = (u) => {
  const v = 1 - u;
  return [-v * v / 2, (3 * u * u - 4 * u) / 2, (-3 * u * u + 2 * u + 1) / 2, u * u / 2];
};
const basisDD = (u) => [1 - u, 3 * u - 2, 1 - 3 * u, u];

const wrap = (i, n) => ((i % n) + n) % n;
export function curvePoint(c, m) {
  const x = (m - Math.floor(m)) * K, i = Math.floor(x), w = basis(x - i);
  let p = 0, q = 0;
  for (let k = 0; k < 4; k++) { const j = 2 * wrap(i - 1 + k, K); p += w[k] * c[j]; q += w[k] * c[j + 1]; }
  return [p, q];
}
/** Derivatives with respect to m. */
export function curveDerivatives(c, m) {
  const x = (m - Math.floor(m)) * K, i = Math.floor(x), w = basisD(x - i), z = basisDD(x - i);
  const d = [0, 0], dd = [0, 0];
  for (let k = 0; k < 4; k++) {
    const j = 2 * wrap(i - 1 + k, K);
    d[0] += w[k] * c[j] * K; d[1] += w[k] * c[j + 1] * K;
    dd[0] += z[k] * c[j] * K * K; dd[1] += z[k] * c[j + 1] * K * K;
  }
  return { d, dd };
}

// Fixed weight tables. The integration grid is 3 Gauss points on each of the K spans.
const Q_W = GAUSS3.x.map(basis), Q_D = GAUSS3.x.map(basisD);
/** Smooth perimeter, area and area centroid by Gauss quadrature on every spline span. */
export function integrate(c) {
  let L = 0, A = 0, Mp = 0, Mq = 0;
  for (let i = 0; i < K; i++) {
    const a = 2 * wrap(i - 1, K), b = 2 * i, d = 2 * ((i + 1) % K), e = 2 * ((i + 2) % K);
    for (let g = 0; g < 3; g++) {
      const w = Q_W[g], v = Q_D[g];
      const p = w[0] * c[a] + w[1] * c[b] + w[2] * c[d] + w[3] * c[e];
      const q = w[0] * c[a + 1] + w[1] * c[b + 1] + w[2] * c[d + 1] + w[3] * c[e + 1];
      const dp = v[0] * c[a] + v[1] * c[b] + v[2] * c[d] + v[3] * c[e];
      const dq = v[0] * c[a + 1] + v[1] * c[b + 1] + v[2] * c[d + 1] + v[3] * c[e + 1];
      const s = p * dq - q * dp;
      L += GAUSS3.w[g] * Math.sqrt(dp * dp + dq * dq);
      A += 0.5 * GAUSS3.w[g] * s;
      Mp += (GAUSS3.w[g] * s * p) / 3;
      Mq += (GAUSS3.w[g] * s * q) / 3;
    }
  }
  return { perimeter: L, area: A, centroid: [Mp / A, Mq / A] };
}
export function perimeterOf(c) {
  let L = 0;
  for (let i = 0; i < K; i++) {
    const a = 2 * wrap(i - 1, K), b = 2 * i, d = 2 * ((i + 1) % K), e = 2 * ((i + 2) % K);
    for (let g = 0; g < 3; g++) {
      const v = Q_D[g];
      const dp = v[0] * c[a] + v[1] * c[b] + v[2] * c[d] + v[3] * c[e];
      const dq = v[0] * c[a + 1] + v[1] * c[b + 1] + v[2] * c[d + 1] + v[3] * c[e + 1];
      L += GAUSS3.w[g] * Math.sqrt(dp * dp + dq * dq);
    }
  }
  return L;
}

/** Rounded rectangle, height 1, width `aspect`, corner radius roundness * min(side)/2, by arc fraction. */
export function roundedRectangle(aspect, roundness) {
  const H = 1, W = aspect, R = (roundness * Math.min(W, H)) / 2, hw = W / 2 - R, hh = H / 2 - R, arc = (Math.PI / 2) * R;
  const total = 4 * hw + 4 * hh + 4 * arc;
  const parts = [
    [hw, (t) => [H / 2, t]],
    [arc, (t) => [hh + R * Math.cos(t / R), hw + R * Math.sin(t / R)]],
    [2 * hh, (t) => [hh - t, W / 2]],
    [arc, (t) => [-hh - R * Math.sin(t / R), hw + R * Math.cos(t / R)]],
    [2 * hw, (t) => [-H / 2, hw - t]],
    [arc, (t) => [-hh - R * Math.cos(t / R), -hw - R * Math.sin(t / R)]],
    [2 * hh, (t) => [-hh + t, -W / 2]],
    [arc, (t) => [hh + R * Math.sin(t / R), -hw - R * Math.cos(t / R)]],
    [hw, (t) => [H / 2, -hw + t]],
  ];
  const at = (m) => {
    let t = (m - Math.floor(m)) * total;
    for (let k = 0; k < parts.length; k++) {
      if (t <= parts[k][0] || k === parts.length - 1) return parts[k][1](Math.min(t, parts[k][0]));
      t -= parts[k][0];
    }
  };
  return { at, perimeter: total, cornerSpans: (arc / total) * K };
}

/** Smooth partition of unity over the four sectors, centred at m = 0, 1/4, 1/2, 3/4. */
export function sectorWeight(sector, m) {
  let d = Math.abs(m - Math.floor(m) - sector / 4);
  if (d > 0.5) d = 1 - d;
  if (d >= 0.25) return 0;
  const c = Math.cos(2 * Math.PI * d);
  return c * c;
}

/**
 * Control points for one station. The outline samples act as B-spline control points, which smooths the
 * arc-to-flat curvature jump without overshoot; the perimeter is then restored by uniform scaling.
 * Sector offsets move the wall along its own outward normal, in design units, before that correction.
 */
export function stationControls({ perimeter, aspect, roundness, offsets }) {
  const shape = roundedRectangle(aspect, roundness), k0 = perimeter / shape.perimeter, c = new Float64Array(2 * K);
  const e = 1e-5;
  for (let j = 0; j < K; j++) {
    const m = j / K, [p, q] = shape.at(m), a = shape.at(m - e), b = shape.at(m + e);
    const tp = b[0] - a[0], tq = b[1] - a[1], l = Math.hypot(tp, tq);
    let o = 0;
    for (let s = 0; s < 4; s++) o += offsets[s] * sectorWeight(s, m);
    // Outward normal of a loop running from +p toward +q.
    c[2 * j] = p * k0 + (o * tq) / l;
    c[2 * j + 1] = q * k0 - (o * tp) / l;
  }
  scaleTo(c, perimeter);
  return { controls: c, cornerSpans: shape.cornerSpans };
}
export function scaleTo(c, perimeter) {
  const k = perimeter / perimeterOf(c);
  for (let j = 0; j < c.length; j++) c[j] *= k;
  return k;
}

/** Periodic interpolation: control points whose uniform spline passes through K samples. */
export function interpolatingControls(samples) {
  const out = new Float64Array(2 * K), lower = new Float64Array(K).fill(1), diag = new Float64Array(K).fill(4);
  for (let a = 0; a < 2; a++) {
    const x = solveCyclicTridiagonal(lower, diag, lower, Float64Array.from({ length: K }, (_, i) => 6 * samples[2 * i + a]));
    for (let i = 0; i < K; i++) out[2 * i + a] = x[i];
  }
  return out;
}

/** Precomputed position weights for n equally spaced material coordinates. */
const ringTables = new Map();
export function ringTable(n) {
  if (!ringTables.has(n)) {
    const idx = new Uint16Array(4 * n), w = new Float64Array(4 * n);
    for (let j = 0; j < n; j++) {
      const x = (j / n) * K, i = Math.floor(x), b = basis(x - i);
      for (let k = 0; k < 4; k++) { idx[4 * j + k] = wrap(i - 1 + k, K); w[4 * j + k] = b[k]; }
    }
    ringTables.set(n, { idx, w });
  }
  return ringTables.get(n);
}
export function sampleRing(c, n, out = new Float64Array(2 * n)) {
  const { idx, w } = ringTable(n);
  for (let j = 0; j < n; j++) {
    let p = 0, q = 0;
    for (let k = 4 * j; k < 4 * j + 4; k++) { p += w[k] * c[2 * idx[k]]; q += w[k] * c[2 * idx[k] + 1]; }
    out[2 * j] = p; out[2 * j + 1] = q;
  }
  return out;
}

export function boundsOf(ring) {
  let p0 = Infinity, p1 = -Infinity, q0 = Infinity, q1 = -Infinity;
  for (let j = 0; j < ring.length; j += 2) {
    if (ring[j] < p0) p0 = ring[j]; if (ring[j] > p1) p1 = ring[j];
    if (ring[j + 1] < q0) q0 = ring[j + 1]; if (ring[j + 1] > q1) q1 = ring[j + 1];
  }
  return { height: p1 - p0, width: q1 - q0, p0, p1, q0, q1 };
}

/** First proper crossing between non-adjacent polygon edges, or null. */
export function selfCrossing(ring) {
  const n = ring.length / 2;
  for (let i = 0; i < n; i++) {
    const ax = ring[2 * i], ay = ring[2 * i + 1], i1 = (i + 1) % n, bx = ring[2 * i1], by = ring[2 * i1 + 1];
    const x0 = Math.min(ax, bx), x1 = Math.max(ax, bx), y0 = Math.min(ay, by), y1 = Math.max(ay, by);
    for (let j = i + 2; j < n; j++) {
      if (i === 0 && j === n - 1) continue;
      const cx = ring[2 * j], cy = ring[2 * j + 1], j1 = (j + 1) % n, dx = ring[2 * j1], dy = ring[2 * j1 + 1];
      if (Math.max(cx, dx) < x0 || Math.min(cx, dx) > x1 || Math.max(cy, dy) < y0 || Math.min(cy, dy) > y1) continue;
      const d1 = (bx - ax) * (cy - ay) - (by - ay) * (cx - ax), d2 = (bx - ax) * (dy - ay) - (by - ay) * (dx - ax);
      const d3 = (dx - cx) * (ay - cy) - (dy - cy) * (ax - cx), d4 = (dx - cx) * (by - cy) - (dy - cy) * (bx - cx);
      if (d1 * d2 < 0 && d3 * d4 < 0) return { m: [i / n, j / n] };
    }
  }
  return null;
}

/**
 * Smallest opposing clearance: from every ring sample shoot the inward wall normal and take the first
 * wall it meets. This is an open-section span, not a wall thickness.
 */
export function opposingClearance(ring) {
  const n = ring.length / 2;
  let best = Infinity, at = null;
  for (let i = 0; i < n; i++) {
    const a = 2 * ((i + n - 1) % n), b = 2 * ((i + 1) % n), px = ring[2 * i], py = ring[2 * i + 1];
    let tx = ring[b] - ring[a], ty = ring[b + 1] - ring[a + 1];
    const l = Math.hypot(tx, ty); tx /= l; ty /= l;
    const nx = -ty, ny = tx; // inward
    let hit = Infinity, hm = 0, s0 = null, side0 = 0;
    for (let k = 2; k <= n - 1; k++) {
      const j = (i + k) % n, x = ring[2 * j] - px, y = ring[2 * j + 1] - py, side = x * tx + y * ty;
      if (k > 2 && side0 * side <= 0 && side0 !== side) {
        const f = side0 / (side0 - side), depth = (s0[0] + (x - s0[0]) * f) * nx + (s0[1] + (y - s0[1]) * f) * ny;
        if (depth > 0 && depth < hit) { hit = depth; hm = ((j - 1 + f + n) % n) / n; }
      }
      s0 = [x, y]; side0 = side;
    }
    if (hit < best) { best = hit; at = { m: i / n, opposite: hm }; }
  }
  return { value: best, at };
}

/** Tightest radius on each lateral turn, the quarter of the wall centred on m = 1/4 and 3/4. */
export function lateralTurns(c) {
  return [0.25, 0.75].map((centre) => {
    let best = { m: centre, radius: Infinity };
    for (let k = -K / 4; k <= K / 4; k++) {
      const m = centre + k / (2 * K), { d, dd } = curveDerivatives(c, m), v = Math.hypot(d[0], d[1]);
      const kappa = (d[0] * dd[1] - d[1] * dd[0]) / (v * v * v);
      if (kappa > 0 && 1 / kappa < best.radius) best = { m, radius: 1 / kappa };
    }
    return best;
  });
}

/**
 * The radial alternative: distance from the area centroid as a periodic cubic spline of angle, sampled at
 * equal angles. Reports every angle where a ray meets the wall more than once (no radial function
 * exists) and, where one does exist, how far the rebuilt outline misses the section.
 */
export function radialConstruction(c, samples = 64) {
  const N = 1152, ring = sampleRing(c, N), { centroid, perimeter } = integrate(c);
  const rays = [], failures = [];
  const angle = new Float64Array(N), radius = new Float64Array(N);
  for (let j = 0; j < N; j++) {
    const x = ring[2 * j] - centroid[0], y = ring[2 * j + 1] - centroid[1];
    angle[j] = Math.atan2(y, x); radius[j] = Math.hypot(x, y);
  }
  const hits = (th) => {
    const out = [], ux = Math.cos(th), uy = Math.sin(th);
    for (let j = 0; j < N; j++) {
      const k = (j + 1) % N, ax = ring[2 * j] - centroid[0], ay = ring[2 * j + 1] - centroid[1];
      const bx = ring[2 * k] - centroid[0], by = ring[2 * k + 1] - centroid[1];
      const a = ux * ay - uy * ax, b = ux * by - uy * bx;
      if ((a < 0) === (b < 0)) continue;
      const f = a / (a - b), r = (ax + (bx - ax) * f) * ux + (ay + (by - ay) * f) * uy;
      if (r > 0) out.push(r);
    }
    return out.sort((a, b) => a - b);
  };
  // Angle must grow monotonically along the wall for r(theta) to exist.
  const folded = [];
  for (let j = 0; j < N; j++) {
    let d = angle[(j + 1) % N] - angle[j];
    d -= 2 * Math.PI * Math.round(d / (2 * Math.PI));
    if (d <= 0) folded.push(j / N);
  }
  for (let i = 0; i < samples; i++) {
    const th = (2 * Math.PI * i) / samples, h = hits(th);
    rays.push({ angle: th, radius: h.length ? h[h.length - 1] : 0, hits: h.length });
    if (h.length !== 1) failures.push({ angle: th, hits: h.length, radii: h });
  }
  // Periodic spline through the outermost radii, interpolated exactly.
  const y = rays.map((r) => r.radius), ones = y.map(() => 1), M = solveCyclicTridiagonal(ones, y.map(() => 4), ones, y.map((v) => 6 * v));
  const eval1 = (th) => {
    const x = ((th / (2 * Math.PI)) % 1 + 1) % 1 * samples, i = Math.floor(x), w = basis(x - i);
    let r = 0; for (let k = 0; k < 4; k++) r += w[k] * M[wrap(i - 1 + k, samples)];
    return r;
  };
  const outline = new Float64Array(2 * N);
  let length = 0, maxDeviation = 0, at = 0;
  for (let j = 0; j < N; j++) {
    const th = (2 * Math.PI * j) / N, r = eval1(th);
    outline[2 * j] = centroid[0] + r * Math.cos(th); outline[2 * j + 1] = centroid[1] + r * Math.sin(th);
  }
  for (let j = 0; j < N; j++) {
    const k = (j + 1) % N;
    length += Math.hypot(outline[2 * k] - outline[2 * j], outline[2 * k + 1] - outline[2 * j + 1]);
    let best = Infinity;
    for (let i = 0; i < N; i += 1) {
      const d = (outline[2 * i] - ring[2 * j]) ** 2 + (outline[2 * i + 1] - ring[2 * j + 1]) ** 2;
      if (d < best) best = d;
    }
    if (best > maxDeviation) { maxDeviation = best; at = j / N; }
  }
  // Samples that land on the two lateral turns, where curvature concentrates in a flat section.
  const b = boundsOf(ring), half = b.height / 2;
  const onTurns = rays.filter((r) => Math.abs(r.radius * Math.sin(r.angle)) > b.width / 2 - half).length;
  return {
    exists: folded.length === 0 && failures.length === 0,
    foldedMaterial: folded, failures, rays, centroid, outline, samples, samplesOnTurns: onTurns,
    perimeter: length, perimeterError: length / perimeter - 1, maxDeviation: Math.sqrt(maxDeviation), worstAt: at,
  };
}
/** Both constructions on one station specification, for the section editor and the reports. */
export function compareConstructions(spec, samples = 64) {
  const { controls, cornerSpans } = stationControls(spec), I = integrate(controls);
  const ring = sampleRing(controls, 384);
  return {
    opposed: { controls, perimeter: I.perimeter, perimeterError: I.perimeter / spec.perimeter - 1, area: I.area,
      turns: lateralTurns(controls), cornerSpans, selfCrossing: selfCrossing(ring) },
    radial: radialConstruction(controls, samples),
  };
}
