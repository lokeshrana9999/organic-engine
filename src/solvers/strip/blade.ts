// The blade around its spine: outline, crosswise section and the lattice of the solved shape.
// Adapted from vendor/study/leaf/core/blade.js.
import type { Vec3 } from '../../contract/types.ts';
import { DEG, cross, unit } from '../../math/vec.ts';
import type { Pose } from './spine.ts';
import type { Blade, Strip } from './spec.ts';

/** Integration steps per half width. Even fractions of it are the lattice's columns. */
export const SECTION_STEPS = 24;
/** Share of the half width from which on a margin curls. */
const CURL_FROM = 0.6;

const smoothstep = (a: number, b: number, x: number): number => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

export function widthAt(blade: Blade, s: number): number {
  if (blade.profile === 'strip') return blade.maxWidth;
  if (blade.widths) {
    const x = Math.min(1, Math.max(0, s / blade.length)) * (blade.widths.length - 1), i = Math.min(blade.widths.length - 2, Math.floor(x));
    return blade.maxWidth * (blade.widths[i] + (x - i) * (blade.widths[i + 1] - blade.widths[i]));
  }
  const t = s / blade.length, m = blade.widestAt;
  if (t <= m) {
    const q = 1 - t / m;
    return blade.rootWidth + (blade.maxWidth - blade.rootWidth) * (1 - q * q) ** 1.15;
  }
  const q = (t - m) / (1 - m);
  return blade.tipWidth + (blade.maxWidth - blade.tipWidth) * (1 - q ** 2.1);
}

/** Half a section: x along the crosswise direction, z towards the front, and the slope angle. */
export interface HalfSection {
  x: Float64Array;
  z: Float64Array;
  a: Float64Array;
}
export const halfSection = (): HalfSection => ({ x: new Float64Array(SECTION_STEPS + 1), z: new Float64Array(SECTION_STEPS + 1), a: new Float64Array(SECTION_STEPS + 1) });

/** Integrates the slope from the spine outwards, so the width is kept however it curls. */
export function fillSection(half: number, cupRate: number, curl: number, lift: number, out: HalfSection): HalfSection {
  const { x, z, a } = out, dw = half / SECTION_STEPS;
  let X = 0, Z = 0, prev = 0;
  x[0] = 0; z[0] = 0; a[0] = 0;
  // Up to where the curl sets in every step turns by the same angle, so one rotation does for all of them.
  const even = curl === 0 ? SECTION_STEPS : Math.floor(CURL_FROM * SECTION_STEPS), turn = ((cupRate + lift) * half) / SECTION_STEPS;
  const co = Math.cos(turn), si = Math.sin(turn), h = Math.sin(turn / 2), run = Math.abs(turn) < 1e-6 ? dw : (dw * h) / (turn / 2);
  for (let i = 1, c = Math.cos(turn / 2), s = h; i <= even; i++) {
    X += run * c;
    Z += run * s;
    x[i] = X; z[i] = Z; a[i] = prev = i * turn;
    const next = c * co - s * si;
    s = s * co + c * si;
    c = next;
  }
  for (let i = even + 1; i <= SECTION_STEPS; i++) {
    const v = i / SECTION_STEPS, th = (cupRate + lift) * v * half + curl * smoothstep(CURL_FROM, 1, v);
    const d = th - prev, m = (th + prev) / 2, c = Math.abs(d) < 1e-6 ? dw : (dw * Math.sin(d / 2)) / (d / 2);
    X += c * Math.cos(m);
    Z += c * Math.sin(m);
    x[i] = X; z[i] = Z; a[i] = th;
    prev = th;
  }
  return out;
}

/** Cup and curl of one side at s. They fade in after the pinned strip, which stays flat. */
export function sideTerms(strip: Strip, s: number, half: number, side: 1 | -1, open: number): { cup: number; curl: number } {
  const { blade, controls: c } = strip, fade = smoothstep(blade.pinned, blade.pinned + 14, s);
  return {
    cup: ((c.cup * DEG * fade) / blade.maxWidth) * open,
    curl: (side > 0 ? c.curlLeft : c.curlRight) * DEG * fade * (half / (blade.maxWidth / 2)) * open,
  };
}

/** What each margin does, by station. Side 1 is the left, -1 the right. */
export interface Margins {
  /** Extra crosswise curvature that clears the support, 1/mm. */
  liftLeft: Float64Array;
  liftRight: Float64Array;
  /** Share of cup and curl that is kept. */
  openLeft: Float64Array;
  openRight: Float64Array;
}

export const sectionAt = (strip: Strip, margins: Margins, i: number, s: number, side: 1 | -1, out: HalfSection): HalfSection => {
  const half = widthAt(strip.blade, s) / 2, left = side > 0;
  const { cup, curl } = sideTerms(strip, s, half, side, (left ? margins.openLeft : margins.openRight)[i]);
  return fillSection(half, cup, curl, (left ? margins.liftLeft : margins.liftRight)[i], out);
};

/** Every section at the lattice's columns, row by row: place, direction across the blade, and half the width by station. */
export interface Sections {
  x: Float64Array;
  z: Float64Array;
  cosine: Float64Array;
  sine: Float64Array;
  half: Float64Array;
}

export function sectionsOf(strip: Strip, margins: Margins): Sections {
  const { stations: S, across: A } = strip.sampling, { blade } = strip, row = A + 1, H = A / 2, stride = SECTION_STEPS / H, n = (S + 1) * row, buf = halfSection();
  const out: Sections = { x: new Float64Array(n), z: new Float64Array(n), cosine: new Float64Array(n), sine: new Float64Array(n), half: new Float64Array(S + 1) };
  for (let i = 0; i <= S; i++) {
    const s = (blade.length * i) / S;
    out.half[i] = widthAt(blade, s) / 2;
    for (const side of [1, -1] as const) {
      sectionAt(strip, margins, i, s, side, buf);
      for (let m = side > 0 ? 0 : 1; m <= H; m++) {
        const k = i * row + H + side * m, a = buf.a[m * stride];
        out.x[k] = side * buf.x[m * stride];
        out.z[k] = buf.z[m * stride];
        out.cosine[k] = Math.cos(a);
        out.sine[k] = side * Math.sin(a);
      }
    }
  }
  return out;
}

/**
 * The solved shape: the middle surface at (stations + 1) x (across + 1) places, with column 0 at the
 * right edge and row 0 at the root.
 */
export interface Lattice {
  stations: number;
  across: number;
  length: number;
  /** Half the thickness. */
  half: number;
  widths: Float64Array;
  middle: Float64Array;
  /** Unit direction across the blade, towards the left. */
  acrossway: Float64Array;
  /** Change of the middle surface from one station to the next, at fixed column. */
  alongway: Float64Array;
  normals: Float64Array;
}

export function buildLattice(strip: Strip, frames: readonly Pose[], sections: Sections): Lattice {
  const { stations: S, across: A } = strip.sampling, { blade } = strip, row = A + 1, H = A / 2, n = 3 * (S + 1) * row;
  const middle = new Float64Array(n), acrossway = new Float64Array(n), alongway = new Float64Array(n), normals = new Float64Array(n);
  const widths = new Float64Array(S + 1);
  for (let i = 0; i <= S; i++) {
    const { P, B, N } = frames[i];
    widths[i] = 2 * sections.half[i];
    for (let j = 0; j <= A; j++) {
      const at = i * row + j, k = 3 * at, x = sections.x[at], z = sections.z[at], c = sections.cosine[at], sn = sections.sine[at];
      for (let d = 0; d < 3; d++) {
        middle[k + d] = P[d] + x * B[d] + z * N[d];
        acrossway[k + d] = c * B[d] + sn * N[d];
      }
    }
  }
  for (let i = 0; i <= S; i++) for (let j = 0; j <= A; j++) {
    const k = 3 * (i * row + j), lo = Math.max(0, i - 1), hi = Math.min(S, i + 1), a = 3 * (lo * row + j), b = 3 * (hi * row + j);
    const { T, N } = frames[i], ds = blade.length / S;
    const along: Vec3 = j === H ? [T[0] * ds, T[1] * ds, T[2] * ds]
      : [(middle[b] - middle[a]) / (hi - lo), (middle[b + 1] - middle[a + 1]) / (hi - lo), (middle[b + 2] - middle[a + 2]) / (hi - lo)];
    const normal = j === H ? N : unit(cross(along, [acrossway[k], acrossway[k + 1], acrossway[k + 2]]));
    for (let d = 0; d < 3; d++) {
      alongway[k + d] = along[d];
      normals[k + d] = normal[d];
    }
  }
  return { stations: S, across: A, length: blade.length, half: blade.thickness / 2, widths, middle, acrossway, alongway, normals };
}

/** Lattice points of the two faces: all of the front, then all of the back. */
export function facesOf(q: Lattice): Float64Array {
  const n = q.middle.length, out = new Float64Array(2 * n);
  for (let k = 0; k < n; k++) {
    out[k] = q.middle[k] + q.half * q.normals[k];
    out[n + k] = q.middle[k] - q.half * q.normals[k];
  }
  return out;
}
