// Adapted from vendor/study/bud/core/profile.js.
/** Ring profile: pitch angle along the spine and its integrated half-plane curve. */

export const DEG = Math.PI / 180;
import type { ProfileError, ProfilePoint, RingRequest } from './types.ts';

export type Pitch = (s: number) => number;
export const smooth = (u: number): number => (u <= 0 ? 0 : u >= 1 ? 1 : u * u * (3 - 2 * u));

const STRIP_CELLS = 4;
const BODY_CELLS = 84;

/** Integral of sin(theta) over [a,b] by composite Simpson. */
function sinIntegral(theta: Pitch, a: number, b: number, n = 48): number {
  const h = (b - a) / n;
  let s = Math.sin(theta(a)) + Math.sin(theta(b));
  for (let i = 1; i < n; i++) s += (i & 1 ? 4 : 2) * Math.sin(theta(a + i * h));
  return (s * h) / 3;
}

/** Monotone bisection for f(x) = target; returns null when the target is outside the bracket. */
function bisect(f: Pitch, lo: number, hi: number, target: number): number | null {
  const flo = f(lo) - target;
  const fhi = f(hi) - target;
  if (flo > 0 || fhi < 0) return null;
  for (let i = 0; i < 60; i++) {
    const m = 0.5 * (lo + hi);
    if (f(m) - target < 0) lo = m; else hi = m;
  }
  return 0.5 * (lo + hi);
}

/**
 * Closed pitch curve: leaves the strip at attachAngle, reaches bellyRadius at bellyPosition,
 * then leans in until the radius is tipRadius and the pitch is vertical again.
 */
export function closedPitch(ring: RingRequest): { theta: Pitch; error?: undefined } | { error: ProfileError; theta?: undefined } {
  const a = ring.petal.attachLength;
  const L = ring.petal.length;
  const c = ring.closed;
  const th0 = ring.attachAngle * DEG;
  const sb = Math.max(a + 0.08 * L, c.bellyPosition * L);
  const rStrip = ring.radius + a * Math.sin(th0);
  const lower = (B: number): Pitch => (s) => {
    const u = (s - a) / (sb - a);
    const w = Math.sin(Math.PI * Math.min(1, Math.max(0, u)));
    return th0 * (1 - smooth(u)) + B * w * w;
  };
  const B = bisect((x) => rStrip + sinIntegral(lower(x), a, sb), -100 * DEG, 100 * DEG, c.bellyRadius);
  if (B === null) return { error: { what: 'bellyRadius', reachable: [rStrip + sinIntegral(lower(-1.5), a, sb), rStrip + sinIntegral(lower(1.5), a, sb)], requested: c.bellyRadius } };
  const q = (u: number): number => smooth(u / 0.62) * (1 - smooth((u - 0.72) / 0.28));
  const upper = (A: number): Pitch => (s) => A * q((s - sb) / (L - sb));
  const A = bisect((x) => c.bellyRadius + sinIntegral(upper(x), sb, L), -88 * DEG, 88 * DEG, c.tipRadius);
  if (A === null) return { error: { what: 'tipRadius', reachable: [c.bellyRadius + sinIntegral(upper(-88 * DEG), sb, L), c.bellyRadius + sinIntegral(upper(88 * DEG), sb, L)], requested: c.tipRadius } };
  const lo = lower(B);
  const up = upper(A);
  return { theta: (s) => (s <= a ? th0 : s < sb ? lo(s) : s < L ? up(s) : 0) };
}

export function openPitch(ring: RingRequest): Pitch {
  const a = ring.petal.attachLength;
  const L = ring.petal.length;
  const th0 = ring.attachAngle * DEG;
  const o = ring.open;
  return (s) => {
    if (s <= a) return th0;
    const rise = smooth((s - a) / (0.3 * L));
    const back = smooth((s / L - o.recurveStart) / (1.08 - o.recurveStart));
    return th0 + (o.angle * DEG - th0) * rise + o.recurve * DEG * back;
  };
}

/**
 * Keep a pitch curve outside a smallest radius `floor(s)`: where the curve would come closer to the axis, the radius
 * follows the floor instead. The change starts and ends smoothly, and the result is again a pitch curve, so arc length holds.
 */
export function keepOutside(theta: Pitch, floor: Pitch, r0: number, from: number, L: number, sMax: number): Pitch {
  const n = 480; const h = (sMax - from) / n;
  const R = new Float64Array(n + 1); const T = new Float64Array(n + 1);
  R[0] = r0;
  for (let i = 0; i < n; i++) { const a = from + i * h; R[i + 1] = R[i] + (h / 6) * (Math.sin(theta(a)) + 4 * Math.sin(theta(a + 0.5 * h)) + Math.sin(theta(a + h))); }
  let any = false; const Q = Float64Array.from(R);
  for (let i = 0; i <= n; i++) {
    const core = floor(from + i * h); const x = R[i] - core;     // distance left to the floor
    const soft = 1.5 - 1.2 * smooth(((from + i * h) / L - 0.68) / 0.27);
    if (x >= soft) continue;
    any = true;
    Q[i] = core + (x <= -soft ? 0 : ((x + soft) * (x + soft)) / (4 * soft));
  }
  if (!any) return theta;
  for (let i = 0; i <= n; i++) {
    const a = Math.max(0, i - 6); const b = Math.min(n, i + 6);
    const lift = (Q[b] - R[b] - Q[a] + R[a]) / ((b - a) * h);
    const t = theta(from + i * h);
    T[i] = lift === 0 ? 0 : Math.asin(Math.max(-0.94, Math.min(0.94, Math.sin(t) + lift))) - t;
  }
  return (s) => {
    if (s <= from) return theta(s);
    const q = Math.min(n - 1e-9, (s - from) / h); const i = q | 0;
    return theta(s) + (T[i] + (q - i) * (T[i + 1] - T[i])) * (s > sMax ? 1 - smooth((s - sMax) / 2) : 1);
  };
}

/** Pitch samples (cell ends and middles) on a grid aligned with the end of the strip. */
export function samplePitch(theta: Pitch, attachLength: number, sMax: number): Float64Array {
  const n = STRIP_CELLS + BODY_CELLS;
  const out = new Float64Array(2 * n + 1);
  const hs = attachLength / STRIP_CELLS;
  const hb = (sMax - attachLength) / BODY_CELLS;
  for (let i = 0; i <= 2 * n; i++) {
    const s = i <= 2 * STRIP_CELLS ? 0.5 * i * hs : attachLength + 0.5 * (i - 2 * STRIP_CELLS) * hb;
    out[i] = theta(s);
  }
  return out;
}

/** Half-plane curve for a blend of the two pitch curves. Its parameter is arc length by construction. */
export class Profile {
  readonly tc: Float64Array; readonly to: Float64Array; readonly a: number; readonly sMax: number; readonly r0: number; readonly z0: number;
  readonly n: number; readonly hs: number; readonly hb: number;
  readonly th: Float64Array; readonly R: Float64Array; readonly Z: Float64Array; readonly sn: Float64Array; readonly cs: Float64Array; readonly K: Float64Array;
  private readonly out: ProfilePoint;

  constructor(thetaClosed: Float64Array, thetaOpen: Float64Array, attachLength: number, sMax: number, r0: number, z0: number) {
    this.tc = thetaClosed; this.to = thetaOpen;
    this.a = attachLength; this.sMax = sMax;
    this.r0 = r0; this.z0 = z0;
    this.n = STRIP_CELLS + BODY_CELLS;
    this.hs = attachLength / STRIP_CELLS;
    this.hb = (sMax - attachLength) / BODY_CELLS;
    this.th = new Float64Array(2 * this.n + 1);
    this.R = new Float64Array(this.n + 1);
    this.Z = new Float64Array(this.n + 1);
    this.sn = new Float64Array(this.n + 1);
    this.cs = new Float64Array(this.n + 1);
    this.K = new Float64Array(this.n + 1);
    this.out = { R: 0, Z: 0, st: 0, ct: 1, kap: 0 };
  }

  setProgress(p: number): void {
    const { tc, to, th, R, Z, sn, cs, n } = this;
    const strip = 2 * STRIP_CELLS;
    for (let i = 0; i < th.length; i++) th[i] = i <= strip ? tc[i] : tc[i] + p * (to[i] - tc[i]);
    // curvature at the nodes, joined linearly in at(): the sheet spacing depends on it and has to be continuous
    for (let i = STRIP_CELLS + 1; i < n; i++) this.K[i] = (th[2 * i + 1] - th[2 * i - 1]) / this.hb;
    this.K[n] = (th[2 * n] - th[2 * n - 1]) / (0.5 * this.hb);
    R[0] = this.r0; Z[0] = this.z0;
    sn[0] = Math.sin(th[0]); cs[0] = Math.cos(th[0]);
    for (let i = 0; i < n; i++) {
      const h = i < STRIP_CELLS ? this.hs : this.hb;
      const m = th[2 * i + 1];
      const e = th[2 * i + 2];
      sn[i + 1] = Math.sin(e); cs[i + 1] = Math.cos(e);
      R[i + 1] = R[i] + (h / 6) * (sn[i] + 4 * Math.sin(m) + sn[i + 1]);
      Z[i + 1] = Z[i] + (h / 6) * (cs[i] + 4 * Math.cos(m) + cs[i + 1]);
    }
  }

  /** Hermite evaluation at arc length s (clamped to the table, which extends past the longest petal). */
  at(s: number, o: ProfilePoint = this.out): ProfilePoint {
    let i: number; let h: number; let u: number;
    if (s <= this.a) { h = this.hs; u = s / h; i = u < STRIP_CELLS ? (u > 0 ? u | 0 : 0) : STRIP_CELLS - 1; u -= i; }
    else { h = this.hb; u = (s - this.a) / h; i = u < BODY_CELLS ? u | 0 : BODY_CELLS - 1; u -= i; i += STRIP_CELLS; }
    const u2 = u * u; const u3 = u2 * u;
    const h00 = 2 * u3 - 3 * u2 + 1; const h01 = 1 - h00; const h10 = (u3 - 2 * u2 + u) * h; const h11 = (u3 - u2) * h;
    o.R = h00 * this.R[i] + h01 * this.R[i + 1] + h10 * this.sn[i] + h11 * this.sn[i + 1];
    o.Z = h00 * this.Z[i] + h01 * this.Z[i + 1] + h10 * this.cs[i] + h11 * this.cs[i + 1];
    const t0 = this.th[2 * i]; const tm = this.th[2 * i + 1]; const t1 = this.th[2 * i + 2];
    const c1 = -3 * t0 + 4 * tm - t1; const c2 = 2 * t0 - 4 * tm + 2 * t1;
    const th = t0 + u * (c1 + u * c2);
    o.st = Math.sin(th); o.ct = Math.cos(th);
    o.kap = this.K[i] + u * (this.K[i + 1] - this.K[i]);
    return o;
  }
}
