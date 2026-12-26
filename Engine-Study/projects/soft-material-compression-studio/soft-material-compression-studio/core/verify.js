// Checks on a finished pose. Each check reads the deformed triangles (or the map itself for interior
// orientation) and names the triangles or vertices that break it.

import { validateMesh } from './validate.js';
import { selfIntersections } from './intersect.js';

export const LIMITS = {
  volumePct: 1,      // % of target volume
  contactMm: 1e-7,   // vertices past the press, support or a stop
  facetMm: 0.25,     // sag of a stretched level 0 facet over the rounded press edge; shrinks with refinement
  baseMotionMm: 1e-9,
};

const WITNESSES = 16;

const pass = (id, observed, limit, unit, failed, witnesses = [], message) => ({
  id, status: failed ? 'fail' : 'pass', observed, limit, unit, witnesses, ...(message && { message }),
});
const skipped = (id, limit, unit) => ({ id, status: 'skipped', observed: null, limit, unit, witnesses: [] });

/** Deepest excursion over all items, with the worst offenders first. */
function worst(count, depth, limit) {
  let deepest = 0;
  const over = [];
  for (let i = 0; i < count; i++) {
    const d = depth(i);
    if (d > deepest) deepest = d;
    if (!(d <= limit)) over.push([d, i]);
  }
  over.sort((a, b) => b[0] - a[0]);
  return { deepest, failed: over.length > 0, witnesses: over.slice(0, WITNESSES).map(([, i]) => i) };
}

const PROBE = 0.02; // mm, step for differences of the map

/**
 * A surface triangle has no sign of its own, so its deformed normal is compared with the direction in
 * which the map carries the outward material direction at its centre. For any orientation-preserving
 * map the two agree; a negative product means the face shows its inside.
 */
export function invertedFaces(rest, current, indices, mapPoints) {
  const m = indices.length / 3;
  const probes = new Float64Array(6 * m), dot = new Float64Array(m);
  for (let t = 0; t < m; t++) {
    const a = 3 * indices[3 * t], b = 3 * indices[3 * t + 1], c = 3 * indices[3 * t + 2];
    const [nx, ny, nz] = cross(rest, a, b, c);
    dot[t] = Math.sqrt(nx * nx + ny * ny + nz * nz);
    const normal = [nx / dot[t], ny / dot[t], nz / dot[t]];
    for (let k = 0; k < 3; k++) {
      const centre = (rest[a + k] + rest[b + k] + rest[c + k]) / 3;
      probes[6 * t + k] = centre - PROBE * normal[k];
      probes[6 * t + 3 + k] = centre - 2 * PROBE * normal[k];
    }
  }
  const moved = mapPoints(probes);
  const faces = [];
  let smallest = Infinity;
  for (let t = 0; t < m; t++) {
    const [nx, ny, nz] = cross(current, 3 * indices[3 * t], 3 * indices[3 * t + 1], 3 * indices[3 * t + 2]);
    const p = 6 * t;
    // 1 at rest; the local volume ratio wherever the triangle follows the map closely.
    const ratio = (nx * (moved[p] - moved[p + 3]) + ny * (moved[p + 1] - moved[p + 4]) + nz * (moved[p + 2] - moved[p + 5])) / PROBE / dot[t];
    if (ratio < smallest) smallest = ratio;
    if (!(ratio > 0)) faces.push(t);
  }
  return { smallest, faces };
}

function cross(p, a, b, c) {
  const ux = p[b] - p[a], uy = p[b + 1] - p[a + 1], uz = p[b + 2] - p[a + 2];
  const vx = p[c] - p[a], vy = p[c + 1] - p[a + 1], vz = p[c + 2] - p[a + 2];
  return [uy * vz - uz * vy, uz * vx - ux * vz, ux * vy - uy * vx];
}

/** Smallest Jacobian determinant of the map over interior rest points; witnesses are those points. */
export function interiorRatio(points, mapPoints) {
  const n = points.length / 3;
  const probes = new Float64Array(12 * n);
  for (let i = 0; i < n; i++) for (let e = 0; e < 4; e++) for (let k = 0; k < 3; k++) {
    probes[12 * i + 3 * e + k] = points[3 * i + k] + (e === k + 1 ? PROBE : 0);
  }
  const q = mapPoints(probes);
  let smallest = Infinity;
  const bad = [];
  for (let i = 0; i < n; i++) {
    const o = 12 * i;
    const [cx, cy, cz] = cross(q, o, o + 3, o + 6);
    const ratio = (cx * (q[o + 9] - q[o]) + cy * (q[o + 10] - q[o + 1]) + cz * (q[o + 11] - q[o + 2])) / PROBE ** 3;
    if (ratio < smallest) smallest = ratio;
    if (!(ratio > 0)) bad.push([points[3 * i], points[3 * i + 1], points[3 * i + 2]]);
  }
  return { smallest, bad };
}

const FACET_TOLERANCE = 1e-4; // mm, how close the reported depth is to the true maximum

/**
 * Greatest depth of each flat triangle inside the press. The press surface is convex, so the depth
 * (triangle minus surface) is concave over a triangle and its tangent plane at any point bounds it from
 * above. Pieces whose bound cannot matter are dropped, the others are split in four.
 */
export function facetPenetration(p, indices, heightAt) {
  const depthAt = (x, y, z) => z - heightAt(x, y);
  const EPS = 1e-5; // mm, step for the slope of the surface

  // Depth at the centre of a piece, and the largest value its tangent plane takes at the corners.
  const bound = (t) => {
    const x = (t[0] + t[3] + t[6]) / 3, y = (t[1] + t[4] + t[7]) / 3, z = (t[2] + t[5] + t[8]) / 3;
    const depth = depthAt(x, y, z);
    const sx = (heightAt(x + EPS, y) - heightAt(x - EPS, y)) / (2 * EPS), sy = (heightAt(x, y + EPS) - heightAt(x, y - EPS)) / (2 * EPS);
    let most = depth;
    for (let k = 0; k < 9; k += 3) most = Math.max(most, depth + (t[k + 2] - z) - sx * (t[k] - x) - sy * (t[k + 1] - y));
    return { depth, most };
  };
  const split = ([ax, ay, az, bx, by, bz, cx, cy, cz]) => {
    const dx = (ax + bx) / 2, dy = (ay + by) / 2, dz = (az + bz) / 2, ex = (bx + cx) / 2, ey = (by + cy) / 2, ez = (bz + cz) / 2;
    const fx = (cx + ax) / 2, fy = (cy + ay) / 2, fz = (cz + az) / 2;
    return [[ax, ay, az, dx, dy, dz, fx, fy, fz], [dx, dy, dz, bx, by, bz, ex, ey, ez], [fx, fy, fz, ex, ey, ez, cx, cy, cz], [dx, dy, dz, ex, ey, ez, fx, fy, fz]];
  };

  // Triangles that stay within the limit only matter while they can raise the overall maximum.
  let seen = 0;
  const greatest = (i) => {
    const corners = [0, 1, 2].flatMap((k) => { const v = 3 * indices[3 * i + k]; return [p[v], p[v + 1], p[v + 2]]; });
    let deepest = -Infinity;
    for (let k = 0; k < 9; k += 3) deepest = Math.max(deepest, depthAt(corners[k], corners[k + 1], corners[k + 2]));
    for (let pieces = [corners]; pieces.length;) {
      const open = [];
      for (const piece of pieces) {
        const { depth, most } = bound(piece);
        deepest = Math.max(deepest, depth);
        if (most > Math.max(deepest, Math.min(seen, LIMITS.facetMm)) + FACET_TOLERANCE) open.push(piece);
      }
      pieces = open.flatMap(split);
    }
    seen = Math.max(seen, deepest);
    return deepest;
  };
  return worst(indices.length / 3, greatest, LIMITS.facetMm);
}

/**
 * All pose checks. `mapPoints(points)` evaluates the same deformation at other rest points; it is only
 * used by the two orientation checks, and only in full mode.
 */
export function verifyPose({ rest, current, indices, interior, topVertices, baseVertices, heightAt, stopPlanes, minThickness, volume, targetVolume, pinned, mapPoints }, full) {
  const n = current.length / 3;
  const checks = [];

  if (full) checks.push(...validateMesh(current, indices).checks);
  else for (const id of ['closed', 'manifold', 'oriented', 'degenerate', 'outward']) checks.push(skipped(id, 0, ''));

  if (full) {
    const { smallest, faces } = invertedFaces(rest, current, indices, mapPoints);
    checks.push(pass('inverted-faces', smallest, 0, 'volume ratio', faces.length > 0, faces.slice(0, WITNESSES)));
    const inside = interiorRatio(interior, mapPoints);
    checks.push(pass('interior-orientation', inside.smallest, 0, 'volume ratio', inside.bad.length > 0, inside.bad.slice(0, WITNESSES)));
    const { count, pairs } = selfIntersections(current, indices, { limit: WITNESSES });
    checks.push(pass('self-intersection', count, 0, 'pairs', count > 0, pairs));
  } else {
    checks.push(skipped('inverted-faces', 0, 'volume ratio'), skipped('interior-orientation', 0, 'volume ratio'), skipped('self-intersection', 0, 'pairs'));
  }

  let thinnest = Infinity;
  const thin = [];
  for (const v of topVertices) {
    const z = current[3 * v + 2];
    if (z < thinnest) thinnest = z;
    if (!(z >= minThickness)) thin.push(v);
  }
  checks.push(pass('min-thickness', thinnest, minThickness, 'mm', thin.length > 0, thin.slice(0, WITNESSES)));

  const support = worst(n, (i) => -current[3 * i + 2], LIMITS.contactMm);
  checks.push(pass('support-penetration', support.deepest, LIMITS.contactMm, 'mm', support.failed, support.witnesses));

  const press = worst(n, (i) => current[3 * i + 2] - heightAt(current[3 * i], current[3 * i + 1]), LIMITS.contactMm);
  checks.push(pass('press-penetration', press.deepest, LIMITS.contactMm, 'mm', press.failed, press.witnesses));

  if (full) {
    // Vertices can clear a rounded press edge while the flat triangle between them does not.
    const facet = facetPenetration(current, indices, heightAt);
    checks.push(pass('press-facets', facet.deepest, LIMITS.facetMm, 'mm', facet.failed, facet.witnesses));
  } else checks.push(skipped('press-facets', LIMITS.facetMm, 'mm'));

  for (const [side, axis, sign] of [['left', 0, -1], ['right', 0, 1], ['front', 1, -1], ['back', 1, 1]]) {
    if (stopPlanes[side] === null) continue;
    const past = worst(n, (i) => sign * (current[3 * i + axis] - stopPlanes[side]), LIMITS.contactMm);
    checks.push(pass(`stop-${side}`, past.deepest, LIMITS.contactMm, 'mm', past.failed, past.witnesses));
  }

  const errorPct = 100 * Math.abs(volume / targetVolume - 1);
  checks.push(pass('volume', errorPct, LIMITS.volumePct, '% of target', !(errorPct < LIMITS.volumePct)));

  if (pinned) {
    const moved = worst(baseVertices.length, (i) => {
      const v = 3 * baseVertices[i];
      return Math.hypot(current[v] - rest[v], current[v + 1] - rest[v + 1], current[v + 2] - rest[v + 2]);
    }, LIMITS.baseMotionMm);
    checks.push(pass('pinned-base', moved.deepest, LIMITS.baseMotionMm, 'mm', moved.failed, moved.witnesses.map((i) => baseVertices[i])));
  }
  return checks;
}
