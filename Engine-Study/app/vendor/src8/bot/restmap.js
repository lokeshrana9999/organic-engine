import { Curve } from './curve.js';

// The rest plane: one formula for every leaf.
//   x = u L - |v| sweep_s(u),   y = v w_s(u)
// so a row of constant u is a straight segment from the midrib to the margin.

const FULLNESS_GAIN = 1.4;

/** Outline of one half: width and sweep in mm, with u-derivatives. */
class Half {
  constructor(table, halfWidth, fullness, stemHalf) {
    this.width = new Curve(table?.width ?? [[0, 1], [1, 1]]);
    this.sweepCurve = new Curve(table?.sweep ?? [[0, 0], [1, 0]]);
    this.halfWidth = halfWidth;
    this.stemHalf = stemHalf;
    // Fullness map f -> f (1+k) / (1 + k f): fixes 0 and 1, monotone, so the maximum is preserved.
    this.k = fullness >= 0 ? FULLNESS_GAIN * fullness : 1 / (1 - FULLNESS_GAIN * fullness) - 1;
    const { x, y } = this.width;
    let peak = 0;
    for (let i = 1; i < y.length; i++) if (y[i] > y[peak]) peak = i;
    this.peakU = x[peak];
    this.w = 0; this.wu = 0; this.sw = 0; this.swu = 0;
  }

  eval(u) {
    const f0 = this.width.eval(u), g = 1 + this.k * f0;
    const f = f0 * (1 + this.k) / g, fu = this.width.slope * (1 + this.k) / (g * g);
    let w = this.halfWidth * f, wu = this.halfWidth * fu;
    if (u < this.peakU && this.stemHalf > 0) {
      // Starts at the stem half width and is fully the outline at the widest row.
      const c = 1 - u / this.peakU, s = this.stemHalf;
      w += s * (1 - f) * c * c;
      wu += s * (-fu * c * c - (1 - f) * 2 * c / this.peakU);
    }
    this.w = w; this.wu = wu;
    this.sw = this.halfWidth * this.sweepCurve.eval(u);
    this.swu = this.halfWidth * this.sweepCurve.slope;
  }
}

/** Maps addresses (u, v) to rest coordinates (x, y) in mm with first derivatives. */
export class RestMap {
  constructor(form, outline, stem, kind) {
    this.kind = kind;
    this.length = form.length;
    this.stemLength = stem?.length ?? 0;
    this.stemHalf = stem?.halfWidth ?? 0;
    this.left = new Half(outline?.left, form.widthLeft, form.fullnessLeft ?? 0, this.stemHalf);
    this.right = new Half(outline?.right, form.widthRight, form.fullnessRight ?? 0, this.stemHalf);
    /** The blade tip is one point: every v has the same position there. */
    this.pointedTip = kind === 'blade';
    this.x = 0; this.y = 0; this.xu = 0; this.xv = 0; this.yu = 0; this.yv = 0;
  }

  half(v) { return v < 0 ? this.right : this.left; }

  /** `side` picks the one-sided derivative on the midrib (v = 0). */
  eval(u, v, side = v) {
    if (u < 0) {
      this.x = u * this.stemLength; this.y = v * this.stemHalf;
      this.xu = this.stemLength; this.xv = 0; this.yu = 0; this.yv = this.stemHalf;
      return this;
    }
    const h = side < 0 ? this.right : this.left, s = side < 0 ? -1 : 1, a = Math.abs(v);
    h.eval(u);
    this.x = u * this.length - a * h.sw; this.y = v * h.w;
    this.xu = this.length - a * h.swu; this.xv = -s * h.sw;
    this.yu = v * h.wu; this.yv = h.w;
    return this;
  }

  /**
   * Smallest area factor of the flat leaf shape, relative to its row: J / (L w). At or below 0 the
   * outline overlaps itself (rows cross). J is linear in |v| and positive on the midrib, so the
   * margin decides. An observation at N rows per half.
   */
  flatness(N = 1000) {
    let least = Infinity, u = 0, side = 'L';
    if (this.kind !== 'blade') return { least: 1, u, side };
    for (const h of [this.left, this.right]) for (let i = 1; i < N; i++) {
      h.eval(i / N);
      const q = ((this.length - h.swu) * h.w + h.sw * h.wu) / (this.length * h.w);
      if (q < least) { least = q; u = i / N; side = h === this.left ? 'L' : 'R'; }
    }
    return { least, u, side };
  }

  /** Address of a rest point, or null outside the blade. Solves for the row through (x, y). */
  locate(x, y) {
    const h = y < 0 ? this.right : this.left, a = Math.abs(y);
    // Rows never cross, so F(u) = u L - a sweep/w - x increases wherever the row reaches a.
    let lo = 0, hi = 1, best = null;
    const N = 64;
    let prevF = NaN, prevU = 0;
    for (let i = 0; i <= N && !best; i++) {
      const u = i / N; h.eval(u);
      const F = h.w > 1e-12 && a <= h.w * 1.000001 ? u * this.length - a * h.sw / h.w - x : NaN;
      if (F === 0) best = [u, u];
      else if (F > 0 && prevF < 0) best = [prevU, u];
      else if (Number.isFinite(F) && !Number.isFinite(prevF) && F > 0 && i > 0) best = [prevU, u];
      else if (!Number.isFinite(F) && prevF < 0) best = [prevU, u];
      prevF = F; prevU = u;
    }
    if (!best) return null;
    [lo, hi] = best;
    for (let i = 0; i < 60; i++) {
      const u = (lo + hi) / 2; h.eval(u);
      if (u * this.length * h.w - a * h.sw - x * h.w > 0) hi = u; else lo = u;
    }
    const u = (lo + hi) / 2; h.eval(u);
    const v = h.w > 0 ? a / h.w : 0;
    if (v > 1 + 1e-9 || Math.abs(u * this.length - v * h.sw - x) > 1e-6) return null;
    return [u, y < 0 ? -Math.min(v, 1) : Math.min(v, 1)];
  }
}

/**
 * Rest coordinates and the inverse Jacobian (u_x, u_y, v_x, v_y) for a list of addresses.
 * Layers use the inverse Jacobian to turn address-space gradients into mm slopes.
 */
export function evaluateRest(map, addresses) {
  const n = addresses.length / 2;
  const x = new Float64Array(n), y = new Float64Array(n);
  const ux = new Float64Array(n), uy = new Float64Array(n), vx = new Float64Array(n), vy = new Float64Array(n);
  const w = new Float64Array(n), wu = new Float64Array(n); // half width of the row and its slope
  for (let i = 0; i < n; i++) {
    const u = addresses[2 * i], v = addresses[2 * i + 1];
    map.eval(u, v);
    x[i] = map.x; y[i] = map.y; w[i] = map.yv; wu[i] = u < 0 ? 0 : map.half(v).wu;
    const J = map.xu * map.yv - map.xv * map.yu;
    if (J > 1e-9) {
      ux[i] = map.yv / J; uy[i] = -map.xv / J; vx[i] = -map.yu / J; vy[i] = map.xu / J;
      if (v === 0 && u >= 0) { // on the midrib use the mean of both one-sided inverses
        map.eval(u, 0, -1);
        const K = map.xu * map.yv - map.xv * map.yu;
        uy[i] = 0.5 * (uy[i] - map.xv / K); vy[i] = 0.5 * (vy[i] + map.xu / K);
      }
    } // else: the pointed tip, where every address gradient is taken as zero
  }
  return { n, addresses, x, y, ux, uy, vx, vy, w, wu };
}
