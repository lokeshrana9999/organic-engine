// Display geometry in Float64: seam frame, plane cuts through the real triangles,
// filled cross-sections and polygon clipping. No DOM, no Three.js.

export const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
export const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
export const add = (a, b) => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
export const mul = (a, k) => [a[0] * k, a[1] * k, a[2] * k];
export const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
export const norm = (a) => { const n = Math.hypot(a[0], a[1], a[2]); return n > 0 ? [a[0] / n, a[1] / n, a[2] / n] : [0, 0, 0]; };
const mix = (a, b, k) => [a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k, a[2] + (b[2] - a[2]) * k];

export function bounds(positions) {
  const min = [Infinity, Infinity, Infinity], max = [-Infinity, -Infinity, -Infinity];
  for (let i = 0; i < positions.length; i += 3) for (let k = 0; k < 3; k++) {
    const x = positions[i + k];
    if (x < min[k]) min[k] = x;
    if (x > max[k]) max[k] = x;
  }
  const center = mul(add(min, max), 0.5);
  let r2 = 0;
  for (let i = 0; i < positions.length; i += 3) r2 = Math.max(r2, (positions[i] - center[0]) ** 2 + (positions[i + 1] - center[1]) ** 2 + (positions[i + 2] - center[2]) ** 2);
  return { min, max, center, radius: Math.sqrt(r2) || 1 };
}

/**
 * Frame along the seam, from the declared stations (contract: s and t definitions).
 * A mesh without a declared seal gets one straight frame along its longest side.
 */
export function seamFrame(snapshot) {
  let stations = snapshot.seal?.stations;
  const declared = !!stations;
  const box = bounds(snapshot.arrays.positions.data);
  if (!declared) {
    const size = sub(box.max, box.min);
    const axis = size.indexOf(Math.max(...size));
    const unit = (k) => [0, 1, 2].map((i) => (i === k ? 1 : 0));
    const p0 = [...box.center], p1 = [...box.center];
    p0[axis] = box.min[axis]; p1[axis] = box.max[axis];
    const normal = unit(axis === 1 ? 0 : 1);
    stations = [p0, p1].map((p) => ({ p, normal, across: cross(unit(axis), normal) }));
  }
  const start = [0];
  for (let i = 1; i < stations.length; i++) start.push(start[i - 1] + Math.hypot(...sub(stations[i].p, stations[i - 1].p)));
  const length = start[start.length - 1];
  const tangents = stations.map((st, i) => {
    const m = norm(cross(st.across, st.normal));
    const along = sub(stations[Math.min(i + 1, stations.length - 1)].p, stations[Math.max(i - 1, 0)].p);
    return dot(m, along) < 0 ? mul(m, -1) : m;
  });
  const at = (s) => {
    let i = 0;
    while (i < stations.length - 2 && s > start[i + 1]) i++;
    const k = (s - start[i]) / ((start[i + 1] - start[i]) || 1);
    const across = norm(mix(stations[i].across, stations[i + 1].across, k));
    const normal = norm(mix(stations[i].normal, stations[i + 1].normal, k));
    return { p: mix(stations[i].p, stations[i + 1].p, k), across, normal, tangent: norm(mix(tangents[i], tangents[i + 1], k)) };
  };
  const toPoint = (s, t) => { const f = at(s); return add(f.p, mul(f.across, t)); };
  const toST = (x) => {
    let best = null;
    for (let i = 0; i < stations.length - 1; i++) {
      const d0 = dot(sub(x, stations[i].p), tangents[i]), d1 = dot(sub(x, stations[i + 1].p), tangents[i + 1]);
      const span = d0 - d1;
      if (!(span > 0)) continue;
      const k = d0 / span;
      const miss = k < 0 ? -k : k > 1 ? k - 1 : 0;
      if (!best || miss < best.miss) best = { miss, s: start[i] + (start[i + 1] - start[i]) * k };
      if (miss === 0) break;
    }
    if (!best) return null;
    const f = at(best.s), d = sub(x, f.p);
    return { s: best.s, t: dot(d, f.across), h: dot(d, f.normal), inside: best.miss === 0 };
  };
  return { stations, tangents, start, length, at, toPoint, toST, declared, box };
}

/** Section plane for one of the three movable axes. `value` is in design units. */
export function sectionPlane(frame, axis, value) {
  const local = frame.at(axis === 's' ? value : frame.length / 2);
  if (axis === 's') return { origin: local.p, u: local.across, v: local.normal, n: cross(local.across, local.normal) };
  if (axis === 't') return { origin: add(local.p, mul(local.across, value)), u: local.tangent, v: local.normal, n: cross(local.tangent, local.normal) };
  const v = mul(local.across, 1);
  return { origin: add(local.p, mul(local.normal, value)), u: local.tangent, v, n: cross(local.tangent, v) };
}

/** Range of the section slider for each axis, from the mesh itself. */
export function sectionRange(frame, axis, positions) {
  if (axis === 's') return frame.declared ? [-0.25 * frame.length, 1.25 * frame.length] : [0, frame.length];
  const f = frame.at(frame.length / 2), dir = axis === 't' ? f.across : f.normal;
  let lo = Infinity, hi = -Infinity;
  for (let i = 0; i < positions.length; i += 3) {
    const d = (positions[i] - f.p[0]) * dir[0] + (positions[i + 1] - f.p[1]) * dir[1] + (positions[i + 2] - f.p[2]) * dir[2];
    if (d < lo) lo = d;
    if (d > hi) hi = d;
  }
  return [lo, hi];
}

/**
 * Cut every triangle with a plane. Result: Float64 [u0,v0,u1,v1] per segment plus its triangle,
 * oriented with material on the left. A vertex exactly on the plane counts as the positive side,
 * so shared vertices are cut consistently and no segment is reported twice.
 */
export function cutTriangles(positions, indices, plane) {
  const { origin, u, v, n } = plane;
  const nv = positions.length / 3;
  const pu = new Float64Array(nv), pv = new Float64Array(nv), pd = new Float64Array(nv);
  for (let i = 0; i < nv; i++) {
    const x = positions[3 * i] - origin[0], y = positions[3 * i + 1] - origin[1], z = positions[3 * i + 2] - origin[2];
    pu[i] = x * u[0] + y * u[1] + z * u[2];
    pv[i] = x * v[0] + y * v[1] + z * v[2];
    pd[i] = x * n[0] + y * n[1] + z * n[2];
  }
  const seg = [], tri = [];
  // Interpolate from the lower vertex index, so both neighbours of an edge get the same bits.
  const cutEdge = (a, b) => { if (a > b) [a, b] = [b, a]; const k = pd[a] / (pd[a] - pd[b]); return [pu[a] + (pu[b] - pu[a]) * k, pv[a] + (pv[b] - pv[a]) * k]; };
  for (let f = 0; f < indices.length; f += 3) {
    const a = indices[f], b = indices[f + 1], c = indices[f + 2];
    const sa = pd[a] >= 0, sb = pd[b] >= 0, sc = pd[c] >= 0;
    if (sa === sb && sb === sc) continue;
    // Walk the triangle: one edge goes up through the plane, one comes down.
    const e = [[a, b, sa, sb], [b, c, sb, sc], [c, a, sc, sa]];
    let up, down;
    for (const [i, j, si, sj] of e) if (si !== sj) { if (sj) up = cutEdge(i, j); else down = cutEdge(i, j); }
    // With u x v = n and counter-clockwise faces, material lies left of the direction down -> up.
    seg.push(down[0], down[1], up[0], up[1]);
    tri.push(f / 3);
  }
  return { seg: Float64Array.from(seg), tri: Uint32Array.from(tri) };
}

/**
 * Fill a cut as trapezoids by a sweep over u with winding numbers.
 * Returns [{ u0, u1, lo0, lo1, hi0, hi1, side, winding }]; `side` is the side whose material is
 * entered and not yet left at that height. A slab whose winding does not return to zero belongs
 * to an open surface: it is outlined but never filled.
 */
export function fillCut(cut, sideOf = () => null, range = [-Infinity, Infinity]) {
  const { seg, tri } = cut;
  const items = [];
  const stops = [];
  for (let i = 0; i < tri.length; i++) {
    let a = seg[4 * i], av = seg[4 * i + 1], b = seg[4 * i + 2], bv = seg[4 * i + 3];
    if (a === b) continue;
    const enter = b > a ? 1 : -1; // material on the left: a segment running +u is a lower face
    if (a > b) [a, av, b, bv] = [b, bv, a, av];
    if (b <= range[0] || a >= range[1]) continue;
    items.push({ a, av, b, bv, enter, tri: tri[i], k: (bv - av) / (b - a) });
    stops.push(Math.max(a, range[0]), Math.min(b, range[1]));
  }
  stops.sort((x, y) => x - y);
  items.sort((x, y) => x.a - y.a);
  const height = (it, x) => (x === it.b ? it.bv : it.av + it.k * (x - it.a));
  const out = [];
  let next = 0, active = [];
  for (let i = 0; i + 1 < stops.length; i++) {
    const u0 = stops[i], u1 = stops[i + 1];
    if (!(u1 > u0)) continue;
    while (next < items.length && items[next].a <= u0) active.push(items[next++]);
    active = active.filter((it) => it.b >= u1);
    const mid = u0 + (u1 - u0) / 2;
    const row = active.map((it) => ({ it, v: height(it, mid) })).sort((x, y) => x.v - y.v || x.it.enter - y.it.enter)
      .filter((r, k, all) => !(k && r.v === all[k - 1].v && r.it.enter === all[k - 1].it.enter)); // a duplicated face bounds the solid once
    if (row.reduce((w, r) => w + r.it.enter, 0) !== 0) continue;
    let winding = 0;
    const open = { A: 0, B: 0 };
    for (let k = 0; k + 1 < row.length; k++) {
      const { enter, tri } = row[k].it, own = sideOf(tri);
      winding += enter;
      if (own in open) open[own] += enter;
      if (winding <= 0 || !(row[k + 1].v > row[k].v)) continue;
      const lo = row[k].it, hi = row[k + 1].it;
      out.push({ u0, u1, lo0: height(lo, u0), lo1: height(lo, u1), hi0: height(hi, u0), hi1: height(hi, u1), side: open.A > 0 ? 'A' : open.B > 0 ? 'B' : null, winding });
    }
  }
  return out;
}

/** Clip a convex 2D polygon to a rectangle (Sutherland-Hodgman). */
export function clipPolygon(poly, x0, y0, x1, y1) {
  let p = poly;
  const pass = (keep, meet) => {
    const out = [];
    for (let i = 0; i < p.length; i++) {
      const a = p[i], b = p[(i + 1) % p.length], ka = keep(a), kb = keep(b);
      if (ka) out.push(a);
      if (ka !== kb) out.push(meet(a, b));
    }
    p = out;
  };
  const atX = (x) => (a, b) => [x, a[1] + ((b[1] - a[1]) * (x - a[0])) / (b[0] - a[0])];
  const atY = (y) => (a, b) => [a[0] + ((b[0] - a[0]) * (y - a[1])) / (b[1] - a[1]), y];
  pass((a) => a[0] >= x0, atX(x0)); pass((a) => a[0] <= x1, atX(x1));
  pass((a) => a[1] >= y0, atY(y0)); pass((a) => a[1] <= y1, atY(y1));
  return p;
}

/** Clip a 2D segment to a rectangle, or null. */
export function clipSegment(ax, ay, bx, by, x0, y0, x1, y1) {
  let k0 = 0, k1 = 1;
  const dx = bx - ax, dy = by - ay;
  for (const [p, q] of [[-dx, ax - x0], [dx, x1 - ax], [-dy, ay - y0], [dy, y1 - ay]]) {
    if (p === 0) { if (q < 0) return null; continue; }
    const r = q / p;
    if (p < 0) { if (r > k1) return null; if (r > k0) k0 = r; } else { if (r < k0) return null; if (r < k1) k1 = r; }
  }
  return [ax + dx * k0, ay + dy * k0, ax + dx * k1, ay + dy * k1];
}

/**
 * Read the opening between side A and side B in a cut across the seam, at one t.
 * Positive: clear gap. Zero: touching. Negative: overlap. Display reading only, never the verdict.
 */
export function readGap(cut, sideOf, t) {
  const { seg, tri } = cut;
  let a = Infinity, b = -Infinity, triA = -1, triB = -1;
  for (let i = 0; i < tri.length; i++) {
    const side = sideOf(tri[i]);
    if (!side) continue;
    const u0 = seg[4 * i], v0 = seg[4 * i + 1], u1 = seg[4 * i + 2], v1 = seg[4 * i + 3];
    if (t < Math.min(u0, u1) || t > Math.max(u0, u1) || u0 === u1) continue;
    const v = v0 + ((v1 - v0) * (t - u0)) / (u1 - u0);
    if (side === 'A' && u1 > u0 && v < a) { a = v; triA = tri[i]; } // lower face of A
    if (side === 'B' && u1 < u0 && v > b) { b = v; triB = tri[i]; } // upper face of B
  }
  return triA < 0 || triB < 0 ? null : { gap: a - b, a, b, triA, triB };
}

/** First triangle hit by a ray, in Float64. `accept(tri, point)` can reject clipped or hidden hits. */
export function pick(positions, indices, origin, dir, accept = () => true) {
  let best = null;
  for (let f = 0; f < indices.length; f += 3) {
    const a = 3 * indices[f], b = 3 * indices[f + 1], c = 3 * indices[f + 2];
    const ax = positions[a], ay = positions[a + 1], az = positions[a + 2];
    const e1x = positions[b] - ax, e1y = positions[b + 1] - ay, e1z = positions[b + 2] - az;
    const e2x = positions[c] - ax, e2y = positions[c + 1] - ay, e2z = positions[c + 2] - az;
    const px = dir[1] * e2z - dir[2] * e2y, py = dir[2] * e2x - dir[0] * e2z, pz = dir[0] * e2y - dir[1] * e2x;
    const det = e1x * px + e1y * py + e1z * pz;
    if (det === 0) continue;
    const tx = origin[0] - ax, ty = origin[1] - ay, tz = origin[2] - az;
    const u = (tx * px + ty * py + tz * pz) / det;
    if (u < 0 || u > 1) continue;
    const qx = ty * e1z - tz * e1y, qy = tz * e1x - tx * e1z, qz = tx * e1y - ty * e1x;
    const v = (dir[0] * qx + dir[1] * qy + dir[2] * qz) / det;
    if (v < 0 || u + v > 1) continue;
    const k = (e2x * qx + e2y * qy + e2z * qz) / det;
    if (k <= 0 || (best && k >= best.k)) continue;
    const point = add(origin, mul(dir, k));
    if (accept(f / 3, point)) best = { k, tri: f / 3, point };
  }
  return best;
}

/** Does segment a-b pass through the interior of a convex polygon? Touching its rim does not count. */
function entersPolygon(ax, ay, bx, by, poly, eps) {
  let lo = 0, hi = 1, turn = 0;
  for (let i = 0; i < poly.length; i++) { const q = poly[(i + 1) % poly.length]; turn += poly[i][0] * q[1] - q[0] * poly[i][1]; }
  const sign = turn < 0 ? -1 : 1;
  for (let i = 0; i < poly.length; i++) {
    const p = poly[i], q = poly[(i + 1) % poly.length], ex = q[0] - p[0], ey = q[1] - p[1], l = Math.hypot(ex, ey);
    if (!(l > 0)) continue;
    const at = (x, y) => (sign * (ex * (y - p[1]) - ey * (x - p[0]))) / l - eps; // depth inside this edge
    const d0 = at(ax, ay), d1 = at(bx, by);
    if (d0 <= 0 && d1 <= 0) return false;
    if (d0 < 0) lo = Math.max(lo, d0 / (d0 - d1)); else if (d1 < 0) hi = Math.min(hi, d0 / (d0 - d1));
    if (lo >= hi) return false;
  }
  return true;
}

/**
 * Pull the inspector's cell-by-cell route straight for drawing. A shortcut is taken only when it
 * stays clear of every polygon in `blocked`, so the drawn line is still free of contact.
 * Points are { s, t, h }; heights are kept from the original route.
 */
export function straightenRoute(points, blocked, eps) {
  if (points.length < 3) return points;
  const boxes = blocked.map((p) => [Math.min(...p.map((q) => q[0])), Math.min(...p.map((q) => q[1])), Math.max(...p.map((q) => q[0])), Math.max(...p.map((q) => q[1]))]);
  const clear = (a, b) => {
    const x0 = Math.min(a.s, b.s), x1 = Math.max(a.s, b.s), y0 = Math.min(a.t, b.t), y1 = Math.max(a.t, b.t);
    for (let i = 0; i < blocked.length; i++) {
      const [u0, v0, u1, v1] = boxes[i];
      if (u0 >= x1 || u1 <= x0 || v0 >= y1 || v1 <= y0) { if (!(x0 === x1 && u0 < x0 && u1 > x0 && v0 < y1 && v1 > y0) && !(y0 === y1 && v0 < y0 && v1 > y0 && u0 < x1 && u1 > x0)) continue; }
      if (entersPolygon(a.s, a.t, b.s, b.t, blocked[i], eps)) return false;
    }
    return true;
  };
  const out = [points[0]];
  for (let i = 0; i < points.length - 1;) {
    let j = points.length - 1;
    while (j > i + 1 && !clear(points[i], points[j])) j--;
    for (let k = i + 1; k <= j; k++) { const f = (k - i) / (j - i); out.push({ s: points[i].s + (points[j].s - points[i].s) * f, t: points[i].t + (points[j].t - points[i].t) * f, h: points[k].h }); }
    i = j;
  }
  return out;
}
