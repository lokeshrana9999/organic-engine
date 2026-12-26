// Validity and goal checks. Every verdict is pass, fail, unverified or not-applicable, and says how it
// was reached. Sampled observations are not continuous guarantees.
import { sub, dot, cross, len, dist, mad, DEG } from './math.js';

const inPolygon = (ring, o, n, p, q) => {
  let inside = false;
  for (let i = 0, j = n - 1; i < n; j = i++) {
    const a = ring[o + 2 * i], b = ring[o + 2 * i + 1], c = ring[o + 2 * j], d = ring[o + 2 * j + 1];
    if ((b > q) !== (d > q) && p < ((c - a) * (q - b)) / (d - b) + a) inside = !inside;
  }
  return inside;
};

/** Box edges cut by each section plane: finds a bar that runs through the duct with every corner outside it. */
export function boxCrossesSection(box, frames, rings, nM) {
  const c = boxCorners(box), edges = [];
  for (let a = 0; a < 8; a++) for (const bit of [1, 2, 4]) if (!(a & bit)) edges.push([c[a], c[a | bit]]);
  for (let i = 0; i < frames.length; i++) {
    const f = frames[i];
    for (const [a, b] of edges) {
      const u = dot(sub(a, f.position), f.tangent), v = dot(sub(b, f.position), f.tangent);
      if (u * v > 0 || u === v) continue;
      const r = sub(mad(a, sub(b, a), u / (u - v)), f.position);
      if (inPolygon(rings, 2 * nM * i, nM, dot(r, f.normal), dot(r, f.binormal))) return i;
    }
  }
  return -1;
}

/** Is a world point inside the duct's swept sections? Sampled between consecutive section planes. */
export function pointInDuct(x, frames, rings, nM, radii) {
  let before = dot(sub(x, frames[0].position), frames[0].tangent);
  for (let i = 0; i + 1 < frames.length; i++) {
    const f = frames[i + 1], after = dot(sub(x, f.position), f.tangent);
    // Half open, so a point lying exactly on a section plane belongs to one slab instead of none.
    if (before >= 0 && after < 0) {
      const g = -after < before ? i + 1 : i, F = frames[g], r = sub(x, F.position);
      if (len(r) <= radii[g] * 1.5 + dist(frames[i].position, f.position) && inPolygon(rings, 2 * nM * g, nM, dot(r, F.normal), dot(r, F.binormal))) return i;
    }
    before = after;
  }
  return -1;
}

/**
 * Axial stretch 1 - kappa . x at the wall. It is the exact orientation factor of the swept surface:
 * zero or negative means neighbouring sections fold through each other.
 */
export function checkInversion(frames, rings, nM) {
  let min = Infinity, at = null;
  const rows = frames.map((f, i) => {
    const kp = dot(f.curvature, f.normal), kq = dot(f.curvature, f.binormal);
    let row = Infinity;
    for (let j = 0; j < nM; j++) {
      const o = 2 * (i * nM + j), g = 1 - kp * rings[o] - kq * rings[o + 1];
      if (g < row) row = g;
      if (g < min) { min = g; at = { ring: i, sample: j }; }
    }
    return row;
  });
  // Curvature of the row minima bounds what a parabola could hide between two stations.
  let hidden = 0;
  for (let i = 1; i + 1 < rows.length; i++) hidden = Math.max(hidden, Math.abs(rows[i - 1] - 2 * rows[i] + rows[i + 1]) / 8);
  const verdict = min <= 0 ? 'fail' : min - hidden <= 0 ? 'unverified' : 'pass';
  return { verdict, value: min, unit: 'ratio', betweenStations: hidden, witness: at, method: `sampled at ${rows.length} stations x ${nM} wall points` };
}

const orient = (P, a, b, c, d) => {
  const ax = P[a] - P[d], ay = P[a + 1] - P[d + 1], az = P[a + 2] - P[d + 2], bx = P[b] - P[d], by = P[b + 1] - P[d + 1], bz = P[b + 2] - P[d + 2];
  const cx = P[c] - P[d], cy = P[c + 1] - P[d + 1], cz = P[c + 2] - P[d + 2];
  return ax * (by * cz - bz * cy) - ay * (bx * cz - bz * cx) + az * (bx * cy - by * cx);
};
/** Does segment pq pass through the interior of triangle abc? Offsets into P. */
const pierces = (P, p, q, a, b, c) => {
  if (orient(P, a, b, c, p) * orient(P, a, b, c, q) >= 0) return false;
  const u = orient(P, p, q, a, b), v = orient(P, p, q, b, c), w = orient(P, p, q, c, a);
  return (u > 0 && v > 0 && w > 0) || (u < 0 && v < 0 && w < 0);
};
/** First crossing between triangle sets A and B (or within A when B is null). `same` maps coincident vertices together. */
export function crossingTriangles(P, indices, A, B, same) {
  const box = (t, side) => {
    const v = [indices[3 * t], indices[3 * t + 1], indices[3 * t + 2]], b = { t, side, v, k: v.map(same), lo: [Infinity, Infinity, Infinity], hi: [-Infinity, -Infinity, -Infinity] };
    for (const i of v) for (let a = 0; a < 3; a++) { const x = P[3 * i + a]; if (x < b.lo[a]) b.lo[a] = x; if (x > b.hi[a]) b.hi[a] = x; }
    return b;
  };
  const all = A.map((t) => box(t, 0)).concat((B ?? []).map((t) => box(t, 1))).sort((x, y) => x.lo[0] - y.lo[0]);
  for (let i = 0; i < all.length; i++) {
    const a = all[i];
    for (let j = i + 1; j < all.length && all[j].lo[0] <= a.hi[0]; j++) {
      const b = all[j];
      if ((B && a.side === b.side) || b.lo[1] > a.hi[1] || b.hi[1] < a.lo[1] || b.lo[2] > a.hi[2] || b.hi[2] < a.lo[2]) continue;
      if (a.k.some((x) => b.k.includes(x))) continue;
      const [a0, a1, a2] = a.v.map((x) => 3 * x), [b0, b1, b2] = b.v.map((x) => 3 * x);
      if (pierces(P, a0, a1, b0, b1, b2) || pierces(P, a1, a2, b0, b1, b2) || pierces(P, a2, a0, b0, b1, b2)
        || pierces(P, b0, b1, a0, a1, a2) || pierces(P, b1, b2, a0, a1, a2) || pierces(P, b2, b0, a0, a1, a2)) {
        return { triangles: [a.t, b.t], position: [P[a0], P[a0 + 1], P[a0 + 2]] };
      }
    }
  }
  return null;
}

/** Wall bands farther apart along the duct than they are wide, tested triangle by triangle. */
export function wallCrossing(mesh, length) {
  const { frames, radii, positions, topology: top } = mesh, { nS, nM } = top, gap = length / nS, near = [];
  const ball = frames.slice(1).map((f, i) => ({ c: f.position.map((v, a) => (v + frames[i].position[a]) / 2), r: Math.hypot(Math.max(radii[i], radii[i + 1]), dist(f.position, frames[i].position) / 2) }));
  const band = (i) => Array.from({ length: 2 * nM }, (_, t) => 2 * nM * i + t);
  for (let i = 0; i < nS; i++) {
    const others = [];
    for (let j = i + 2; j < nS; j++) if ((j - i - 1) * gap > radii[i] + radii[j] && dist(ball[i].c, ball[j].c) < ball[i].r + ball[j].r) others.push(j);
    if (others.length) near.push([i, others]);
  }
  for (const [i, others] of near) {
    const hit = crossingTriangles(positions, top.indices, band(i), others.flatMap(band), (v) => v);
    if (hit) return { stations: hit.triangles.map((t) => (Math.floor(t / (2 * nM)) + 0.5) / nS).sort((a, b) => a - b), kind: 'remote', ...hit };
  }
  return null;
}

/** Cover against itself, then against every wall band it can reach. Rim vertices count as shared contact. */
export function coverCrossing(mesh) {
  const { frames, radii, positions, topology: top } = mesh, { nS, nM, coverBase } = top, first = 2 * nM * nS;
  const same = (v) => (v >= coverBase && v < coverBase + nM ? nS * nM + v - coverBase : v);
  const cover = Array.from({ length: top.indices.length / 3 - first }, (_, t) => first + t);
  const self = crossingTriangles(positions, top.indices, cover, null, same);
  if (self) return { kind: 'self', ...self };
  const c = frames[nS].position, bands = [];
  let r = 0;
  for (let i = coverBase; i < top.vertexCount; i++) r = Math.max(r, Math.hypot(positions[3 * i] - c[0], positions[3 * i + 1] - c[1], positions[3 * i + 2] - c[2]));
  for (let i = 0; i < nS; i++) if (dist(frames[i].position, c) < r + radii[i] + dist(frames[i].position, frames[i + 1].position)) for (let t = 0; t < 2 * nM; t++) bands.push(2 * nM * i + t);
  const wall = crossingTriangles(positions, top.indices, cover, bands, same);
  return wall && { kind: 'duct', ...wall };
}

/** Pairwise test of planar sections. Two sections of one duct that intersect mean the duct overlaps itself. */
export function checkSectionCollisions(frames, rings, nM, radii, length) {
  const n = frames.length, spans = (i, j, dir, P) => {
    // Interval(s) of the line P + t dir inside section i.
    const f = frames[i], o = 2 * nM * i, r = sub(P, f.position);
    const p0 = dot(r, f.normal), q0 = dot(r, f.binormal), dp = dot(dir, f.normal), dq = dot(dir, f.binormal), hits = [];
    let ax = rings[o + 2 * nM - 2] - p0, ay = rings[o + 2 * nM - 1] - q0, sa = dp * ay - dq * ax;
    for (let k = 0; k < nM; k++) {
      const bx = rings[o + 2 * k] - p0, by = rings[o + 2 * k + 1] - q0, sb = dp * by - dq * bx;
      if ((sa < 0) !== (sb < 0)) { const t = sa / (sa - sb); hits.push((ax + (bx - ax) * t) * dp + (ay + (by - ay) * t) * dq); }
      ax = bx; ay = by; sa = sb;
    }
    return hits.sort((a, b) => a - b);
  };
  let worst = 0, witness = null, pairs = 0, tested = 0, remote = 0, coplanar = 0;
  for (let i = 0; i < n; i++) {
    const a = frames[i], [ax, ay, az] = a.position, [tx, ty, tz] = a.tangent;
    for (let j = i + 1; j < n; j++) {
      const b = frames[j], dx = b.position[0] - ax, dy = b.position[1] - ay, dz = b.position[2] - az, reach = radii[i] + radii[j];
      if (dx * dx + dy * dy + dz * dz > reach * reach) continue;
      const c = tx * b.tangent[0] + ty * b.tangent[1] + tz * b.tangent[2], s = Math.sqrt(Math.max(0, 1 - c * c));
      const ha = dx * tx + dy * ty + dz * tz, hb = -(dx * b.tangent[0] + dy * b.tangent[1] + dz * b.tangent[2]);
      if (Math.abs(ha) > radii[j] * s + 1e-12 || Math.abs(hb) > radii[i] * s + 1e-12) continue;
      tested++;
      if (s < 1e-9) { coplanar++; continue; }
      const raw = cross(a.tangent, b.tangent), dir = [raw[0] / s, raw[1] / s, raw[2] / s];
      // Point on both planes: position_i + u Ti + v Tj.
      const u = (0 - c * -hb) / (1 - c * c), v = -hb / (1 - c * c);
      const P = mad(mad(a.position, a.tangent, u), b.tangent, v);
      const A = spans(i, j, dir, P), B = spans(j, i, dir, P);
      let overlap = 0, mid = 0;
      for (let k = 0; k + 1 < A.length; k += 2) for (let l = 0; l + 1 < B.length; l += 2) {
        const lo = Math.max(A[k], B[l]), hi = Math.min(A[k + 1], B[l + 1]);
        if (hi - lo > overlap) { overlap = hi - lo; mid = (lo + hi) / 2; }
      }
      if (overlap > 1e-9) {
        const gap = ((j - i) / (n - 1)) * length, far = gap > reach;
        pairs++; if (far) remote++;
        if (overlap > worst) { worst = overlap; witness = { stations: [i / (n - 1), j / (n - 1)], kind: far ? 'remote' : 'local', position: mad(P, dir, mid), overlap }; }
      }
    }
  }
  const verdict = pairs ? 'fail' : coplanar ? 'unverified' : 'pass';
  return { verdict, value: worst, unit: 'du', collidingPairs: pairs, remotePairs: remote, narrowTests: tested, coplanarPairs: coplanar, witness,
    method: `${n} planar sections tested pairwise; a crossing narrower than the ${(length / (n - 1)).toFixed(3)} du station spacing can be missed` };
}

export function checkFrames(frames) {
  let turn = 0, roll = 0, at = 0, handed = Infinity;
  for (let i = 1; i < frames.length; i++) {
    const a = frames[i - 1], b = frames[i];
    turn = Math.max(turn, Math.acos(Math.min(1, dot(a.tangent, b.tangent))) / DEG);
    const r = Math.acos(Math.min(1, Math.max(-1, dot(a.normal, b.normal)))) / DEG;
    if (r > roll) { roll = r; at = i; }
    handed = Math.min(handed, dot(cross(b.tangent, b.normal), b.binormal));
  }
  const verdict = handed < 0.999 || roll >= 90 ? 'fail' : turn > 25 || roll > 45 ? 'unverified' : 'pass';
  return { verdict, value: roll, unit: 'deg between adjacent stations', maxTurn: turn, handedness: handed, witness: { ring: at }, method: 'all adjacent mesh stations' };
}

/** Signed distance to an oriented box. Convex and 1-Lipschitz, inside and out. */
export function boxDistance(box) {
  const a = (box.yawDeg ?? 0) * DEG, c = Math.cos(a), s = Math.sin(a), h = box.size.map((v) => v / 2), o = box.center;
  return (x, y, z) => {
    const dx = x - o[0], dy = y - o[1], u = Math.abs(c * dx + s * dy) - h[0], v = Math.abs(c * dy - s * dx) - h[1], w = Math.abs(z - o[2]) - h[2];
    return Math.hypot(Math.max(u, 0), Math.max(v, 0), Math.max(w, 0)) + Math.min(Math.max(u, v, w), 0);
  };
}
export function boxCorners(box) {
  const a = (box.yawDeg ?? 0) * DEG, c = Math.cos(a), s = Math.sin(a), out = [];
  for (const i of [-0.5, 0.5]) for (const j of [-0.5, 0.5]) for (const k of [-0.5, 0.5]) {
    const x = i * box.size[0], y = j * box.size[1];
    out.push([box.center[0] + c * x - s * y, box.center[1] + s * x + c * y, box.center[2] + k * box.size[2]]);
  }
  return out;
}

/** Value and one subgradient of the box distance. */
export function boxDistanceGradient(box) {
  const a = (box.yawDeg ?? 0) * DEG, c = Math.cos(a), s = Math.sin(a), h = box.size.map((v) => v / 2), o = box.center;
  return (x) => {
    const dx = x[0] - o[0], dy = x[1] - o[1], r = [c * dx + s * dy, c * dy - s * dx, x[2] - o[2]];
    const e = r.map((v, i) => Math.abs(v) - h[i]), out = e.map((v) => Math.max(v, 0)), d = Math.hypot(...out);
    let g;
    if (d > 0) g = out.map((v, i) => (Math.sign(r[i]) * v) / d);
    else { const k = e[0] >= e[1] && e[0] >= e[2] ? 0 : e[1] >= e[2] ? 1 : 2; g = [0, 0, 0]; g[k] = Math.sign(r[k]) || 1; }
    return { value: d > 0 ? d : Math.max(...e), gradient: [c * g[0] - s * g[1], s * g[0] + c * g[1], g[2]] };
  };
}

/**
 * Smallest box distance over a triangle mesh by branch and bound, to within `tol`. The distance is
 * convex, so its tangent plane at a triangle's centre bounds it from below over that triangle.
 */
export function meshBoxClearance(positions, indices, box, tol = 1e-7) {
  const f = boxDistance(box), fg = boxDistanceGradient(box), stack = [], n = positions.length / 3, dv = new Float64Array(n);
  const P = (i) => [positions[3 * i], positions[3 * i + 1], positions[3 * i + 2]];
  let best = Infinity, vertex = 0;
  for (let i = 0; i < n; i++) { dv[i] = f(positions[3 * i], positions[3 * i + 1], positions[3 * i + 2]); if (dv[i] < best) { best = dv[i]; vertex = i; } }
  let point = P(vertex), triangle = -1;
  for (let t = 0; t < indices.length; t += 3) {
    const a = indices[t], b = indices[t + 1], c = indices[t + 2];
    if (triangle < 0 && (a === vertex || b === vertex || c === vertex)) triangle = t / 3;
    const ax = positions[3 * a], ay = positions[3 * a + 1], az = positions[3 * a + 2];
    const e = Math.hypot(positions[3 * b] - ax, positions[3 * b + 1] - ay, positions[3 * b + 2] - az)
      + Math.hypot(positions[3 * c] - ax, positions[3 * c + 1] - ay, positions[3 * c + 2] - az);
    if (Math.min(dv[a], dv[b], dv[c]) - e < best - tol) stack.push([P(a), P(b), P(c), t / 3]);
  }
  // Once the wall is inside the box only the depth is open, and 1e-3 du is enough to report it.
  let work = 0;
  while (stack.length && work < 100000) {
    work++;
    const [a, b, c, t] = stack.pop(), g = [(a[0] + b[0] + c[0]) / 3, (a[1] + b[1] + c[1]) / 3, (a[2] + b[2] + c[2]) / 3];
    const { value, gradient } = fg(g), low = value + Math.min(dot(gradient, sub(a, g)), dot(gradient, sub(b, g)), dot(gradient, sub(c, g)));
    if (value < best) { best = value; point = g; triangle = t; }
    if (low >= best - (best < 0 ? 1e-3 : tol)) continue;
    const mid = (p, q) => [(p[0] + q[0]) / 2, (p[1] + q[1]) / 2, (p[2] + q[2]) / 2], ab = mid(a, b), bc = mid(b, c), ca = mid(c, a);
    for (const m of [ab, bc, ca]) { const d = f(m[0], m[1], m[2]); if (d < best) { best = d; point = m; triangle = t; } }
    stack.push([a, ab, ca, t], [ab, b, bc, t], [ca, bc, c, t], [ab, bc, ca, t]);
  }
  return { value: best, point, triangle, converged: stack.length === 0, tolerance: best < 0 ? 1e-3 : tol, work };
}
