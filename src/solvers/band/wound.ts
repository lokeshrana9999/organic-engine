// A band whose middle leaves its plane: the same surface as `carrier.ts`, on a frame that turns with the way.
//
// With C the middle, T its way on, Y the way across and N = T x Y: T' = bend N, N' = -bend T + twist Y, Y' = -twist N. A place of it
// is C + x Y + n N, with (x, n) on the outline of the section.
import type { SurfacePoint, Vec3 } from '../../contract/types.ts';
import { add, angle, combine, cross, dot, len, mul } from '../../math/vec.ts';
import { BandCarrier, type Line } from './carrier.ts';
import type { Rail, Run } from './free.ts';

/** `frame.across` is not used here: each place has its own. */
export class WoundBand extends BandCarrier {
  readonly runs: readonly Run[];
  constructor(part: string, runs: readonly Run[], width: number, thickness: number, sag: number) {
    // By its lengths alone it is a band laid out straight; so it counts its stretches, and is measured at rest.
    super(part, { origin: [0, 0, 0], ahead: [1, 0, 0], left: [0, 0, 1], across: [0, 1, 0] }, runs.map((r) => ({ length: r.length, turn: 0, ...(r.on === undefined ? {} : { on: true as never }), at: (s) => ({ p: [s * r.length, 0], way: [1, 0], bend: 0 }) })), width, thickness, sag);
    this.runs = runs;
  }

  rail(v: number): Rail & { pace: number } { const n = this.runs.length, i = Math.min(n - 1, Math.max(0, Math.floor(v * n))), run = this.runs[i]; return { ...run.at(Math.min(1, Math.max(0, v * n - i))), pace: run.length * n }; }
  protected override line(v: number): Line { const { point, way, across, bend, pace } = this.rail(v); return { point, way, out: cross(way, across), pace, bend }; }
  protected override winds(a: Line, b: Line, turn: number): number { const by = angle(a.out, b.out); return Math.max(by / turn, (this.flat * by) / 4 / this.edge); }
  /** Rows are at least so close that a turned cell of the mesh lies near the surface, mm of its middle. */
  private get edge(): number { return Math.max(20 * this.sag, this.flat / 16); }

  protected override on(c: number, u: number, v: number): SurfacePoint {
    const { half: h, flat } = this;
    if (c > 3) {
      const { point, way, across } = this.rail(c - 4), out = cross(way, across), [x, y, dx, dy] = this.rim(u), n = (1 - 2 * v) * y;
      return { point: combine(1, point, x, across, n, out), normal: mul(way, c === 4 ? -1 : 1), du: combine(dx, across, (1 - 2 * v) * dy, out, 0, out), dv: mul(out, -2 * y), curvature: [0, 0] };
    }
    const { point, way: T, across: Y, bend: k, twist: w, pace } = this.rail(v), N = cross(T, Y);
    // The outline: where, the way on by u, how that turns, and the way out.
    let x: number, n: number, dx: number, dn: number, ddx = 0, ddn = 0, face: Vec3;
    if (c < 2) { const sign = c ? -1 : 1; [x, n, dx, dn, face] = [flat * (1 - 2 * u), sign * h, -2 * flat, 0, mul(N, sign)]; }
    else { const sign = c === 2 ? 1 : -1, a = Math.PI * u, [s, t] = [Math.sin(a), Math.cos(a)]; [x, n, dx, dn, ddx, ddn, face] = [sign * (flat + h * s), h * t, sign * h * Math.PI * t, -h * Math.PI * s, -sign * h * Math.PI ** 2 * s, -h * Math.PI ** 2 * t, combine(sign * s, Y, t, N, 0, N)]; }
    const du = combine(dx, Y, dn, N, 0, N), ds = combine(1 - k * n, T, w * n, Y, -w * x, N), raw = cross(du, ds), normal = mul(raw, (dot(raw, face) < 0 ? -1 : 1) / len(raw));
    const uu = combine(ddx, Y, ddn, N, 0, N), us = combine(-dx * w, N, -dn * k, T, dn * w, Y), ss = add(combine((1 - k * n) * k - w * w * n, N, k * w * x, T, -w * w * x, Y), [0, 0, 0]);
    const [E, F, G] = [dot(du, du), dot(du, ds), dot(ds, ds)], [L, M, P] = [dot(uu, normal), dot(us, normal), dot(ss, normal)], area = E * G - F * F, mean = (E * P - 2 * F * M + G * L) / (2 * area), gauss = (L * P - M * M) / area, off = Math.sqrt(Math.max(0, mean * mean - gauss));
    return { point: combine(1, point, x, Y, n, N), normal, du, dv: mul(ds, pace), curvature: [mean + off, mean - off] };
  }
}
