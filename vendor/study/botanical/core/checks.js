import { curveWidth, nearestPoint } from './curves.js';
import { ALONG } from './topology.js';
import { pathHeight } from './veins.js';

// Honest diagnostics: sampling adequacy and folding. These only observe; nothing is repaired.

/** Declared minimum number of mesh edges across a vein, a stroke or one noise wavelength. */
export const MIN_SAMPLES = 5;
const MAX_WITNESSES = 64;

/** Longest incident edge at each vertex, in the current rest plane. */
export function longestEdges(points, edges) {
  const { x, y, n } = points, { a, b, count } = edges, out = new Float64Array(n);
  for (let e = 0; e < count; e++) {
    const p = a[e], q = b[e], dx = x[p] - x[q], dy = y[p] - y[q], d = dx * dx + dy * dy;
    if (d > out[p]) out[p] = d;
    if (d > out[q]) out[q] = d;
  }
  for (let i = 0; i < n; i++) out[i] = Math.sqrt(out[i]);
  return out;
}

/**
 * Longest incident edge as seen across the vein or stroke at each vertex. Along a feature, edges may
 * be ALONG times longer; where features overlap the plain length counts.
 */
function edgesAcross(points, edges, { footprint, dirX, dirY }) {
  const { x, y, n } = points, { a, b, count } = edges, out = new Float64Array(n), k = 1 - 1 / (ALONG * ALONG);
  for (let e = 0; e < count; e++) {
    const p = a[e], q = b[e];
    if (footprint[p] === 0 && footprint[q] === 0) continue;
    const dx = x[p] - x[q], dy = y[p] - y[q], d = dx * dx + dy * dy;
    const sp = dx * dirX[p] + dy * dirY[p], sq = dx * dirX[q] + dy * dirY[q], lp = d - k * sp * sp, lq = d - k * sq * sq;
    if (lp > out[p]) out[p] = lp;
    if (lq > out[q]) out[q] = lq;
  }
  for (let i = 0; i < n; i++) out[i] = Math.sqrt(out[i]);
  return out;
}

/** Flags vertices where a layer's detail has fewer than MIN_SAMPLES edges across it. */
export function checkSampling(points, edges, longest, layers, evaluated, flags) {
  const diagnostics = [], summary = [];
  layers.forEach((layer, k) => {
    const e = evaluated[k], vertices = [], motifs = new Set();
    let worst = Infinity, feature = 0, flagged = 0;
    const flag = (p, samples, size) => {
      if (samples < worst) { worst = samples; feature = size; }
      if (samples >= MIN_SAMPLES) return;
      flags[p] = 1; flagged++;
      if (vertices.length < MAX_WITNESSES) vertices.push(p);
    };
    if (e.curves.length) {
      const { footprint } = e, across = (e.across ??= edgesAcross(points, edges, e));
      for (let p = 0; p < points.n; p++) if (footprint[p] > 0) flag(p, footprint[p] / across[p], footprint[p]);
      // A feature can also slip between vertices altogether: look for stretches without any.
      for (const { curve: c, hits } of e.gaps) for (let i = 0; i < hits.length; i++) {
        const j = Math.min(i + 1, c.n - 1), dot = c.n === 1, s = (c.s[i] + c.s[j]) / 2, // a dot is one segment without length
          W = curveWidth(c, s), run = c.s[j] - c.s[i];
        if (hits[i] > 0 || (!dot && run * W < 2 * (W / MIN_SAMPLES) ** 2) || pathHeight(c, s) === 0) continue;
        const p = nearestPoint(points.grid(), points, (c.x[i] + c.x[j]) / 2, (c.y[i] + c.y[j]) / 2);
        if (e.m[p] === 0) continue;
        flag(p, Math.min(W / longest[p], MIN_SAMPLES * 0.999), W); motifs.add(c.id);
      }
    } else if (e.wavelength > 0 && layer.strength !== 0) {
      for (let p = 0; p < points.n; p++) if (e.m[p] !== 0) flag(p, e.wavelength / longest[p], e.wavelength);
    }
    if (worst < Infinity) summary.push({ layer: layer.id, samples: worst, feature });
    const cliff = checkMaskEdge(points, edges, layer, e);
    if (cliff) for (const p of cliff.witness.vertices) flags[p] = 1;
    if (!flagged) { if (cliff) diagnostics.push(cliff); return; }
    if (e.curves.length) for (const id of motifsAt(e.curves, points, vertices)) motifs.add(id);
    diagnostics.push({
      code: 'UNDERSAMPLED', severity: 'warning', layers: [layer.id],
      message: `${layer.name ?? layer.id}: the smallest detail (${feature.toFixed(2)} mm) has ${worst.toFixed(1)} mesh edges across it; ${MIN_SAMPLES} are needed. ${flagged} vertices are marked.`,
      witness: { vertices, motifs: [...motifs].slice(0, MAX_WITNESSES) }, observed: worst, expected: MIN_SAMPLES, units: 'edges across', feature: { size: feature, units: 'mm' }, count: flagged,
    });
    if (cliff) diagnostics.push(cliff);
  });
  return { diagnostics, summary };
}

/** The base form counts as resolved when it turns by less than this along every mesh edge. */
export const MAX_TURN = 40;

/** Flags places where the base form (curl, waviness, bend) turns too sharply for the mesh. */
export function checkForm({ a, b, count }, N) {
  const limit = Math.cos((MAX_TURN * Math.PI) / 180), found = new Set();
  let least = 1, flagged = 0;
  for (let e = 0; e < count; e++) {
    const p = 3 * a[e], q = 3 * b[e], dot = N[p] * N[q] + N[p + 1] * N[q + 1] + N[p + 2] * N[q + 2];
    if (dot >= limit) continue;
    flagged++;
    if (dot < least) least = dot;
    found.add(a[e]).add(b[e]);
  }
  const vertices = [...found], turn = (Math.acos(Math.max(-1, least)) * 180) / Math.PI;
  return {
    vertices,
    diagnostics: flagged ? [{
      code: 'UNDERSAMPLED', severity: 'warning', layers: [], witness: { vertices: vertices.slice(0, MAX_WITNESSES), motifs: [] },
      message: `The base form turns by up to ${turn.toFixed(0)} degrees along one mesh edge (at most ${MAX_TURN} allowed) at ${vertices.length} vertices. Raise the sampling or calm the curl or waviness.`,
      observed: turn, expected: MAX_TURN, units: 'deg per edge', count: flagged,
    }] : [],
  };
}

/** A mask should leave at least this share of a layer's relief somewhere. */
export const MASK_SHARE = 0.5;

/** Largest |relief| of one layer on the mesh, mask and fades included. */
export function reliefOf({ m, h }) {
  let top = 0;
  for (let i = 0; i < h.length; i++) { const q = m[i] * Math.abs(h[i]); if (q > top) top = q; }
  return top;
}

/**
 * Reports a layer whose mask takes away more than half of its relief everywhere. For patterns this is
 * the largest mask weight on the mesh. For veins and strokes it is the masked relief over the requested
 * one, and `openRelief()` (the same curves without the mask) tells whether the mask is to blame.
 */
export function checkMaskLoss(layer, e, wanted, openRelief) {
  if (!(wanted > 0) || layer.strength === 0) return null;
  let share = 0;
  if (e.curves.length) {
    share = reliefOf(e) / wanted;
    if (share >= MASK_SHARE) return null;
    const { masked, open } = openRelief();
    if (!(masked < MASK_SHARE * open)) return null;
  } else for (let i = 0; i < e.m.length; i++) if (e.m[i] > share) share = e.m[i];
  if (share >= MASK_SHARE) return null;
  return {
    code: 'MASKED_OUT', severity: 'warning', layers: [layer.id], witness: {}, observed: share, expected: MASK_SHARE, units: 'x requested relief',
    message: `${layer.name ?? layer.id}: its mask lets through at most ${share < 0.005 ? 'nothing' : `${(100 * share).toFixed(0)} %`} of the requested relief. The masked area is narrower than its soft edge or lies beside the pattern. Widen it or reduce the feather.`,
  };
}

/** Declared minimum number of mesh edges across a feathered mask edge. */
const MIN_FEATHER_EDGES = 3;

/** A mask edge narrower than the mesh would show as a ragged step. */
function checkMaskEdge(points, { a, b, count }, layer, { m, h }) {
  const limit = 1.875 / MIN_FEATHER_EDGES, vertices = []; // the easing curve's steepest slope is 1.875
  let worst = 0, flagged = 0;
  for (let e = 0; e < count; e++) {
    const p = a[e], q = b[e], step = Math.abs(m[p] - m[q]);
    if (step <= limit || Math.max(Math.abs(h[p]), Math.abs(h[q])) < 1e-3) continue;
    flagged++;
    if (step > worst) worst = step;
    if (vertices.length < MAX_WITNESSES) vertices.push(p, q);
  }
  return flagged ? {
    code: 'UNDERSAMPLED', severity: 'warning', layers: [layer.id], witness: { vertices: [...new Set(vertices)], motifs: [] },
    message: `${layer.name ?? layer.id}: its mask edge is only ${(1.875 / worst).toFixed(1)} mesh edges wide; ${MIN_FEATHER_EDGES} are needed. Widen the feather or raise the sampling.`,
    observed: 1.875 / worst, expected: MIN_FEATHER_EDGES, units: 'edges across', count: flagged,
  } : null;
}

function motifsAt(curves, points, vertices) {
  const found = new Set();
  for (const p of vertices) {
    let best = null, bestD = Infinity;
    for (const c of curves) for (let i = 0; i < c.n; i++) {
      const d = (c.x[i] - points.x[p]) ** 2 + (c.y[i] - points.y[p]) ** 2;
      if (d < bestD) { bestD = d; best = c.id; }
    }
    if (best) found.add(best);
  }
  return found;
}

/**
 * Folding, per triangle.
 *  base:     the base triangle must face the exact base normal, and S_x must keep its direction.
 *  flat:     the flat outline must not overlap itself (analytic, see RestMap.flatness).
 *  offset:   P = S + h N has Jacobian I + h dN/dS. Its smaller eigenvalue reaches 0 when h reaches
 *            the focal distance (radius of curvature). `reach` = 1 - eigenvalue, so 1 is the limit.
 *  inverted: the displaced triangle must not face away from the base triangle.
 */
export function checkFold(tri, base, positions, height, layers, contributions, rest) {
  const S = base.positions, N = base.normals, P = positions, T = tri.length;
  const baseBad = [], offsetBad = [];
  let baseCount = 0, offsetCount = 0, reach = 0, reachTri = -1, minTurn = 1, limitH = 0;
  for (let t = 0; t < T; t += 3) {
    const a = 3 * tri[t], b = 3 * tri[t + 1], c = 3 * tri[t + 2];
    const e1x = S[b] - S[a], e1y = S[b + 1] - S[a + 1], e1z = S[b + 2] - S[a + 2];
    const e2x = S[c] - S[a], e2y = S[c + 1] - S[a + 1], e2z = S[c + 2] - S[a + 2];
    const cx = e1y * e2z - e1z * e2y, cy = e1z * e2x - e1x * e2z, cz = e1x * e2y - e1y * e2x;
    const facing = cx * (N[a] + N[b] + N[c]) + cy * (N[a + 1] + N[b + 1] + N[c + 1]) + cz * (N[a + 2] + N[b + 2] + N[c + 2]);
    if (!(facing > 0)) { baseCount++; if (baseBad.length < MAX_WITNESSES) baseBad.push(t / 3); continue; }
    const ha = height[tri[t]], hb = height[tri[t + 1]], hc = height[tri[t + 2]];
    if (ha === 0 && hb === 0 && hc === 0) continue;
    const h = Math.abs(ha) > Math.abs(hb) ? (Math.abs(ha) > Math.abs(hc) ? ha : hc) : Math.abs(hb) > Math.abs(hc) ? hb : hc;
    const d1x = N[b] - N[a], d1y = N[b + 1] - N[a + 1], d1z = N[b + 2] - N[a + 2];
    const d2x = N[c] - N[a], d2y = N[c + 1] - N[a + 1], d2z = N[c + 2] - N[a + 2];
    const cc = cx * cx + cy * cy + cz * cz;
    const trace = ((d1y * e2z - d1z * e2y + e1y * d2z - e1z * d2y) * cx + (d1z * e2x - d1x * e2z + e1z * d2x - e1x * d2z) * cy + (d1x * e2y - d1y * e2x + e1x * d2y - e1y * d2x) * cz) / cc;
    const det = ((d1y * d2z - d1z * d2y) * cx + (d1z * d2x - d1x * d2z) * cy + (d1x * d2y - d1y * d2x) * cz) / cc;
    const half = 0.5 * h * trace, disc = half * half - h * h * det, r = Math.sqrt(disc > 0 ? disc : 0) - half;
    if (r > reach) { reach = r; reachTri = t / 3; limitH = h; }
    const f1x = P[b] - P[a], f1y = P[b + 1] - P[a + 1], f1z = P[b + 2] - P[a + 2];
    const f2x = P[c] - P[a], f2y = P[c + 1] - P[a + 1], f2z = P[c + 2] - P[a + 2];
    const dx = f1y * f2z - f1z * f2y, dy = f1z * f2x - f1x * f2z, dz = f1x * f2y - f1y * f2x;
    const turn = dx * cx + dy * cy + dz * cz;
    if (!(turn > 0) || r >= 1) {
      offsetCount++;
      if (offsetBad.length < MAX_WITNESSES) offsetBad.push(t / 3);
    }
    if (turn < minTurn * Math.sqrt((dx * dx + dy * dy + dz * dz) * cc)) minTurn = turn / Math.sqrt((dx * dx + dy * dy + dz * dz) * cc);
  }
  const diagnostics = [];
  if (baseCount || base.minReach <= 0 || rest.flat.least <= 0) {
    const { least, u, side } = rest.flat, half = side === 'L' ? 'left' : 'right';
    const vertices = baseBad.length ? cornersOf(tri, baseBad) : [base.minReach <= 0 ? base.minReachVertex : nearestTo(rest.points.addresses, u, side === 'L' ? 1 : -1)];
    const outline = least <= 0, coarse = !outline && base.minReach > 0 && baseBad.every((t) => flatArea(rest.points, tri, t) <= 0);
    diagnostics.push({
      code: 'FOLDED', severity: 'error', layers: [], witness: { triangles: baseBad, vertices },
      message: outline
        ? `The flat outline of the ${half} half overlaps itself near ${(100 * u).toFixed(1)} % of the length, before any bending. Reduce its fullness or half width, or lengthen the leaf.`
        : coarse
          ? `The mesh is too coarse for this outline: ${baseCount} triangles are inside out in the flat layout, although the shape itself does not fold. Rebuild the connectivity or raise the sampling.`
          : `The base form folds over itself (${baseCount} triangles) before any layer is added. Reduce tip curl, cupping, waviness or half width.`,
      observed: outline ? least : base.minReach, expected: 0,
      units: outline ? 'area of the flat outline, relative (must stay above 0)' : 'remaining stretch along the midrib (must stay above 0)', count: baseCount,
    });
  }
  if (offsetCount) {
    const vertices = cornersOf(tri, offsetBad), blame = blameLayers(layers, contributions, vertices);
    const names = blame.map((id) => layers.find((l) => l.id === id)?.name ?? id).join(', ');
    diagnostics.push({
      code: 'FOLDED', severity: 'error', layers: blame, witness: { triangles: offsetBad, vertices },
      message: reach >= 1
        ? `The relief folds at ${offsetCount} triangles: ${Math.abs(limitH).toFixed(2)} mm of displacement exceeds the ${(Math.abs(limitH) / reach).toFixed(2)} mm bend radius there. Contributing layers: ${names}.`
        : `The relief turns ${offsetCount} triangles inside out. Contributing layers: ${names}.`,
      observed: reach, expected: 1, units: 'displacement / bend radius (must stay below 1)', count: offsetCount,
    });
  }
  return { diagnostics, reach, reachTriangle: reachTri, minTurn };
}

/** Twice the signed area of a triangle in the flat layout. */
function flatArea({ x, y }, tri, t) {
  const a = tri[3 * t], b = tri[3 * t + 1], c = tri[3 * t + 2];
  return (x[b] - x[a]) * (y[c] - y[a]) - (y[b] - y[a]) * (x[c] - x[a]);
}

function nearestTo(addresses, u, v) {
  let best = 0, least = Infinity;
  for (let i = 0; 2 * i < addresses.length; i++) {
    const d = Math.hypot(addresses[2 * i] - u, addresses[2 * i + 1] - v);
    if (d < least) { least = d; best = i; }
  }
  return best;
}

const cornersOf = (tri, list) => [...new Set(list.flatMap((t) => [tri[3 * t], tri[3 * t + 1], tri[3 * t + 2]]))];

/** Layers by total |contribution| at the witnesses, largest first; minor ones (< 10 %) are left out. */
export function blameLayers(layers, contributions, vertices) {
  const share = layers.map((l) => [l.id, vertices.reduce((s, p) => s + Math.abs(contributions[l.id]?.[p] ?? 0), 0)]);
  const top = Math.max(0, ...share.map((s) => s[1]));
  return share.filter((s) => s[1] > 0.1 * top).sort((a, b) => b[1] - a[1]).map((s) => s[0]);
}
