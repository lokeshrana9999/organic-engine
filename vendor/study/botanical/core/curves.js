import { ease, easeSlope } from './curve.js';

// Smooth curves in the rest plane and their raised footprints.
// Shared by veins and painted strokes.

export const JUNCTION_POWER = 6;
/** A branch starts on its parent's crest at this share of its height and reaches full height over `rise` mm. */
export const ROOT = 0.72;
const MAX_SEGMENT = 1.25; // mm

/**
 * Turns points into a smooth curve: unit tangents at the points, then Hermite subdivision so that
 * no segment is longer than MAX_SEGMENT.
 * @param {number[][]} points rest-plane [x, y]
 */
export function smoothCurve(points) {
  const pts = points.filter((p, i) => i === 0 || Math.hypot(p[0] - points[i - 1][0], p[1] - points[i - 1][1]) > 1e-9);
  const n = pts.length;
  if (n === 1) return { n: 1, x: Float64Array.of(pts[0][0]), y: Float64Array.of(pts[0][1]), tx: Float64Array.of(1), ty: Float64Array.of(0), s: Float64Array.of(0), length: 0 };
  const chord = [], dir = [];
  for (let i = 0; i < n - 1; i++) {
    const dx = pts[i + 1][0] - pts[i][0], dy = pts[i + 1][1] - pts[i][1], h = Math.hypot(dx, dy);
    chord.push(h); dir.push([dx / h, dy / h]);
  }
  // Tangents of the parabola through each point and its neighbours (Bessel tangents).
  const tangent = (i) => {
    if (n === 2) return dir[0];
    const mid = (j) => { const a = chord[j - 1], b = chord[j], w = a / (a + b); return [dir[j - 1][0] * (1 - w) + dir[j][0] * w, dir[j - 1][1] * (1 - w) + dir[j][1] * w]; };
    let t;
    if (i === 0) { const m = mid(1); t = [2 * dir[0][0] - m[0], 2 * dir[0][1] - m[1]]; }
    else if (i === n - 1) { const m = mid(n - 2); t = [2 * dir[n - 2][0] - m[0], 2 * dir[n - 2][1] - m[1]]; }
    else t = mid(i);
    const h = Math.hypot(t[0], t[1]);
    return h > 1e-9 ? [t[0] / h, t[1] / h] : dir[Math.min(i, n - 2)]; // exact U-turn: keep the incoming direction
  };
  const X = [], Y = [], TX = [], TY = [];
  for (let i = 0; i < n - 1; i++) {
    const a = pts[i], b = pts[i + 1], ta = tangent(i), tb = tangent(i + 1), h = chord[i];
    const k = Math.max(1, Math.ceil(h / MAX_SEGMENT));
    for (let j = 0; j < k; j++) {
      const t = j / k, t2 = t * t, t3 = t2 * t;
      const p1 = 3 * t2 - 2 * t3, q0 = (t3 - 2 * t2 + t) * h, q1 = (t3 - t2) * h;
      X.push(a[0] + p1 * (b[0] - a[0]) + q0 * ta[0] + q1 * tb[0]);
      Y.push(a[1] + p1 * (b[1] - a[1]) + q0 * ta[1] + q1 * tb[1]);
      const d1 = 6 * t - 6 * t2, e0 = 3 * t2 - 4 * t + 1, e1 = 3 * t2 - 2 * t;
      const gx = d1 * dir[i][0] + e0 * ta[0] + e1 * tb[0], gy = d1 * dir[i][1] + e0 * ta[1] + e1 * tb[1], g = Math.hypot(gx, gy) || 1;
      TX.push(gx / g); TY.push(gy / g);
    }
  }
  const last = tangent(n - 1);
  X.push(pts[n - 1][0]); Y.push(pts[n - 1][1]); TX.push(last[0]); TY.push(last[1]);
  const s = new Float64Array(X.length);
  for (let i = 1; i < X.length; i++) s[i] = s[i - 1] + Math.hypot(X[i] - X[i - 1], Y[i] - Y[i - 1]);
  return { n: X.length, x: Float64Array.from(X), y: Float64Array.from(Y), tx: Float64Array.from(TX), ty: Float64Array.from(TY), s, length: s[s.length - 1] };
}

/** Footprint width of a curve at arc length s: a linear taper, widened by the share `flare` at the start
 * and easing back over `flareLength` mm. */
export function curveWidth(c, s) {
  const w = c.length > 0 ? c.width0 + (c.width1 - c.width0) * (s / c.length) : c.width0;
  return c.flare > 0 && s < c.flareLength ? w * (1 + c.flare * (1 - ease(s / c.flareLength))) : w;
}

/** Uniform bins over the rest plane, so that a curve only visits nearby vertices. */
export function makeGrid(points, cell = 1) {
  const { n, x, y } = points;
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (let i = 0; i < n; i++) {
    if (x[i] < x0) x0 = x[i]; if (x[i] > x1) x1 = x[i];
    if (y[i] < y0) y0 = y[i]; if (y[i] > y1) y1 = y[i];
  }
  const nx = Math.max(1, Math.floor((x1 - x0) / cell) + 1), ny = Math.max(1, Math.floor((y1 - y0) / cell) + 1);
  const start = new Uint32Array(nx * ny + 1), items = new Uint32Array(n), id = new Uint32Array(n);
  for (let i = 0; i < n; i++) {
    id[i] = Math.floor((y[i] - y0) / cell) * nx + Math.floor((x[i] - x0) / cell);
    start[id[i] + 1]++;
  }
  for (let i = 0; i < nx * ny; i++) start[i + 1] += start[i];
  const fill = start.slice(0, nx * ny);
  for (let i = 0; i < n; i++) items[fill[id[i]]++] = i;
  return { x0, y0, nx, ny, cell, start, items };
}

/** Index of the point nearest to (x, y). */
export function nearestPoint(grid, points, x, y) {
  let best = 0, bestD = Infinity;
  const cx = Math.floor((x - grid.x0) / grid.cell), cy = Math.floor((y - grid.y0) / grid.cell);
  for (let r = 0; r <= Math.max(grid.nx, grid.ny); r++) {
    if (bestD <= ((r - 1) * grid.cell) ** 2 && r > 0) break;
    for (let j = cy - r; j <= cy + r; j++) {
      if (j < 0 || j >= grid.ny) continue;
      const stride = j === cy - r || j === cy + r ? 1 : Math.max(1, 2 * r);
      for (let i = cx - r; i <= cx + r; i += stride) {
        if (i < 0 || i >= grid.nx) continue;
        for (let k = grid.start[j * grid.nx + i]; k < grid.start[j * grid.nx + i + 1]; k++) {
          const p = grid.items[k], d = (points.x[p] - x) ** 2 + (points.y[p] - y) ** 2;
          if (d < bestD) { bestD = d; best = p; }
        }
      }
    }
  }
  return best;
}

/**
 * Visits every point within the footprint of a curve and calls
 *   visit(point, distance, s, width, nx, ny, tx, ty)
 * where distance >= 0, (nx, ny) = grad(distance) and (tx, ty) = grad(s).
 *
 * A point p belongs to the segment whose two end planes (normal to the shared vertex tangents)
 * bracket it; t = a / (a - b) with a, b the signed plane distances. Neighbouring segments share
 * planes, so there are no gaps, no overlaps and no polyline facets in the distance.
 * Free curve starts and ends get a round cap.
 *
 * @param curve from smoothCurve, plus width0, width1
 * @param pad extra reach outside the footprint in mm (used by mesh sizing)
 */
export function projectCurve(curve, points, grid, scratch, visit, pad = 0) {
  const { n, x, y, tx, ty, s } = curve, flared = curve.flare > 0 ? curve.flareLength : -1;
  const px = points.x, py = points.y, { x0, y0, nx, ny, cell, start, items } = grid;
  const { stamp, dist } = scratch, id = ++scratch.generation, touched = scratch.touched;
  const { bs, bw, bnx, bny, btx, bty } = scratch;
  let count = 0;
  const hits = new Uint32Array(Math.max(1, n - 1));
  const record = (p, d, q, w, ax, ay, cx, cy) => {
    if (stamp[p] === id) { if (d >= dist[p]) return; } else { stamp[p] = id; touched[count++] = p; }
    dist[p] = d; bs[p] = q; bw[p] = w; bnx[p] = ax; bny[p] = ay; btx[p] = cx; bty[p] = cy;
  };
  for (let i = 0; i < Math.max(1, n - 1); i++) {
    const j = n > 1 ? i + 1 : i;
    const xa = x[i], ya = y[i], xb = x[j], yb = y[j], wa = curveWidth(curve, s[i]), wb = curveWidth(curve, s[j]);
    const reach = Math.max(wa, wb) / 2 + pad, h = s[j] - s[i];
    const c0 = Math.max(0, Math.floor((Math.min(xa, xb) - reach - x0) / cell)), c1 = Math.min(nx - 1, Math.floor((Math.max(xa, xb) + reach - x0) / cell));
    const r0 = Math.max(0, Math.floor((Math.min(ya, yb) - reach - y0) / cell)), r1 = Math.min(ny - 1, Math.floor((Math.max(ya, yb) + reach - y0) / cell));
    const tax = tx[i], tay = ty[i], tbx = tx[j], tby = ty[j], reject = reach + 0.25 * h;
    const first = i === 0, last = j === n - 1;
    for (let r = r0; r <= r1; r++) for (let k = start[r * nx + c0], e = start[r * nx + c1 + 1]; k < e; k++) {
      const p = items[k], ax = px[p] - xa, ay = py[p] - ya;
      const a = ax * tax + ay * tay;
      if (a < 0 && !first) continue;
      const lateral = ax * tay - ay * tax;
      if (lateral > reject || lateral < -reject) continue;
      const bx = px[p] - xb, by = py[p] - yb, b = bx * tbx + by * tby;
      if (b >= 0 && !last) continue;
      if (a < 0 || b >= 0) { // round caps
        const start_ = a < 0, qx = start_ ? ax : bx, qy = start_ ? ay : by, d = Math.sqrt(qx * qx + qy * qy);
        const w = start_ ? wa : wb;
        if (d >= w / 2 + pad) continue;
        if (2 * d < w) hits[i]++;
        const inv = d > 1e-12 ? 1 / d : 0;
        record(p, d, start_ ? s[i] : s[j], w, qx * inv, qy * inv, 0, 0);
        continue;
      }
      const t = a / (a - b), t2 = t * t, t3 = t2 * t;
      const p1 = 3 * t2 - 2 * t3, q0 = (t3 - 2 * t2 + t) * h, q1 = (t3 - t2) * h;
      const dx = ax - p1 * (xb - xa) - q0 * tax - q1 * tbx, dy = ay - p1 * (yb - ya) - q0 * tay - q1 * tby;
      let gx = tax + t * (tbx - tax), gy = tay + t * (tby - tay);
      const g = Math.sqrt(gx * gx + gy * gy); gx /= g; gy /= g;
      const signed = dy * gx - dx * gy, d = signed < 0 ? -signed : signed, w = s[i] < flared ? curveWidth(curve, s[i] + t * h) : wa + t * (wb - wa);
      if (d >= w / 2 + pad) continue;
      if (2 * d < w) hits[i]++;
      const o = signed < 0 ? -1 : 1;
      record(p, d, s[i] + t * h, w, -gy * o, gx * o, gx, gy);
    }
  }
  for (let c = 0; c < count; c++) { const p = touched[c]; visit(p, dist[p], bs[p], bw[p], bnx[p], bny[p], btx[p], bty[p]); }
  return hits;
}

export function makeScratch(n) {
  const f = () => new Float64Array(n);
  return { generation: 0, stamp: new Uint32Array(n), touched: new Uint32Array(n), dist: f(), bs: f(), bw: f(), bnx: f(), bny: f(), btx: f(), bty: f() };
}

/**
 * Height of a set of curves at every point, with slopes:
 *   profile  h(d) = H (1 - (2d/W)^2)^2
 *   junction h = (sum h_i^p)^(1/p), p = 6, applied separately to raised and recessed curves.
 * `weight(point, curve)` optionally scales one curve (margin fade) and leaves its slope in
 * weight.dx, weight.dy.
 */
export function evaluateCurves(curves, points, grid, scratch, active, weight) {
  const n = points.n, P = JUNCTION_POWER;
  const h = new Float64Array(n), hx = new Float64Array(n), hy = new Float64Array(n);
  const footprint = new Float64Array(n), tallest = new Float64Array(n), members = new Uint8Array(n);
  const dirX = new Float64Array(n), dirY = new Float64Array(n), inside = new Uint8Array(n);
  const gaps = [];
  const groups = [curves.filter((c) => c.height0 >= 0), curves.filter((c) => c.height0 < 0)];
  for (let g = 0; g < 2; g++) {
    if (!groups[g].length) continue;
    const sign = g === 0 ? 1 : -1;
    const sum = new Float64Array(n), sx = new Float64Array(n), sy = new Float64Array(n);
    for (const c of groups[g]) {
      if (c.height0 === 0 && c.height1 === 0) continue; // nothing to show, nothing to resolve
      const H0 = Math.abs(c.height0), H1 = Math.abs(c.height1), L = c.length || 1, f0 = c.fade[0] * L, rise = c.rise ?? 0, f1 = c.fade[1] * L;
      const dW = c.length > 0 ? (c.width1 - c.width0) / L : 0;
      const slopeOfWidth = (s) => {
        if (!(c.flare > 0) || s >= c.flareLength) return dW;
        const q = s / c.flareLength;
        return dW * (1 + c.flare * (1 - ease(q))) - ((c.width0 + dW * s) * c.flare * easeSlope(q)) / c.flareLength;
      };
      const hits = projectCurve(c, points, grid, scratch, (p, d, s, W, nx, ny, tx, ty) => {
        if (active[p] === 0) return;
        if (footprint[p] === 0 || W < footprint[p]) footprint[p] = W;
        // Direction of the feature, or none where several overlap (used by the sampling check).
        if (inside[p]++) { dirX[p] = 0; dirY[p] = 0; } else { dirX[p] = tx; dirY[p] = ty; }
        const r = 2 * d / W, k = 1 - r * r;
        let H = H0 + (H1 - H0) * (s / L), Hs = (H1 - H0) / L;
        if (s < rise) { const e = ROOT + (1 - ROOT) * ease(s / rise); Hs = Hs * e + (H * (1 - ROOT) * easeSlope(s / rise)) / rise; H *= e; }
        if (s < f0) { const e = ease(s / f0); Hs = Hs * e + H * easeSlope(s / f0) / f0; H *= e; }
        if (L - s < f1) { const e = ease((L - s) / f1); Hs = Hs * e - H * easeSlope((L - s) / f1) / f1; H *= e; }
        let q = H * k * k;
        const qd = -8 * H * k * r / W, qs = Hs * k * k + 4 * H * k * r * r * slopeOfWidth(s) / W;
        let gx = qd * nx + qs * tx, gy = qd * ny + qs * ty;
        if (weight) {
          const m = weight(p, c);
          if (m !== 1) { gx = gx * m + q * weight.dx; gy = gy * m + q * weight.dy; q *= m; }
        }
        if (q <= 0) return;
        const q5 = q * q * q * q * q;
        sum[p] += q5 * q; sx[p] += q5 * gx; sy[p] += q5 * gy;
        members[p]++;
        if (q > tallest[p]) tallest[p] = q;
      });
      gaps.push({ curve: c, hits });
    }
    for (let p = 0; p < n; p++) {
      if (sum[p] < 1e-290) continue;
      const v = members[p] === 1 ? tallest[p] : Math.pow(sum[p], 1 / P), k = sign / (v * v * v * v * v);
      h[p] += sign * v; hx[p] += k * sx[p]; hy[p] += k * sy[p];
    }
  }
  return { h, hx, hy, footprint, dirX, dirY, tallest, members, gaps };
}
