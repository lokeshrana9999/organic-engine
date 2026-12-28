// What brush strokes do to a finished exact shape: how far each moves a place, and which way, with exact slopes.
//
// How near a place is to a stroke is measured on the shape before any stroke: on the flat pattern of a sheet, and on closed shapes
// by the straight way between places that face the same way and lie near each other along the length. So a stroke never reaches a
// layer that only lies close by. Beyond its radius a stroke moves nothing at all, not even by rounding.
import type { Vec3 } from '../contract/types.ts';
import { fade } from '../fields/regions.ts';
import type { Field } from '../fields/field.ts';
import { add, dot, len, mad, mul, sub } from '../math/vec.ts';

export type Brush = 'push' | 'pull' | 'inflate' | 'grab' | 'smooth';
/** One of the places that the brush is set down at. */
export interface Touch { /** Where distances are measured: mm along and across a flat pattern, or in space on a closed shape. */ q: Vec3; /** In space. */ at: Vec3; /** Out of the face it is on. */ out: Vec3; /** mm along the length. */ s: number }
export interface Stroke {
  name: string; brush: Brush;
  /** On the back of a sheet, whose normals are those of its front. */
  back?: boolean;
  /** mm, and for smooth the share of the way to even. */
  amount: number;
  /** Instead of an amount: the way that a grab takes the place, mm. */
  shift?: Vec3;
  radius: number;
  /** mm at its border over which it fades. */
  falloff: number;
  /** Limits it to a place, and keeps it off what is joined or fixed. */
  mask?: Field;
  touches: readonly Touch[];
  /** So that it is 1 where it is strongest. */
  scale: number;
  /** Whether places lie on a flat pattern, where facing says nothing. */
  flat: boolean;
}

type Slopes = readonly [number, number, number];
/** A place on the shape before any stroke, by two directions along it. */
export interface Ground {
  q: Vec3; qa: Vec3; qb: Vec3;
  /** Its normal, and how that turns. */
  n: Vec3; na: Vec3; nb: Vec3;
  /** mm along the length. */
  s: Slopes;
  field(f: Field): Slopes;
  /** What the pushes under the strokes come to at a place so far off, mm, and how much of that may be evened out here. */
  pushes(off: Vec3): Slopes;
  ends(): Slopes;
}

/** Where on a closed shape a place no longer faces the way the brush does: by the cosine between them. */
const FACING = 0.3;
/** Brush places this far apart, as a share of the radius. */
export const APART = 0.2;
/** Mesh edges across the falloff. */
export const ACROSS = 4;
const NONE: Vec3 = [0, 0, 0], HERE: Vec3 = [0, 0, 0];

/** How strong a stroke is at a place, and the way that its places face there together. */
function reach({ touches, radius, falloff, flat }: Pick<Stroke, 'touches' | 'radius' | 'falloff' | 'flat'>, { q, qa, qb, n, na, nb, s }: Pick<Ground, 'q' | 'qa' | 'qb' | 'n' | 'na' | 'nb' | 's'>, off: Vec3): { w: Slopes; out: readonly [Vec3, Vec3, Vec3] } | undefined {
  // The fourth powers added up and taken back: about the largest of them, without a kink between two.
  let S = 0, Sa = 0, Sb = 0, M = NONE, Ma = NONE, Mb = NONE;
  for (const p of touches) {
    const x = q[0] + off[0] - p.q[0], y = q[1] + off[1] - p.q[1], z = q[2] + off[2] - p.q[2], d = Math.sqrt(x * x + y * y + z * z);
    if (d >= radius) continue;
    const [f, f1] = fade((d - radius + falloff) / falloff), k = d > 1e-12 ? -f1 / falloff / d : 0;
    let w = 1 - f, a = k * (x * qa[0] + y * qa[1] + z * qa[2]), b = k * (x * qb[0] + y * qb[1] + z * qb[2]);
    if (!flat) {
      const far = s[0] - p.s, sign = Math.sign(far);
      for (const [[g, g1], ga, gb] of [[fade(dot(n, p.out) / FACING), dot(na, p.out) / FACING, dot(nb, p.out) / FACING], [fade((3 * radius - Math.abs(far)) / radius), (-sign * s[1]) / radius, (-sign * s[2]) / radius]] as const) { a = a * g + w * g1 * ga; b = b * g + w * g1 * gb; w *= g; }
    }
    const w3 = w * w * w, w4 = w3 * w;
    S += w4; Sa += 4 * w3 * a; Sb += 4 * w3 * b;
    M = mad(M, p.out, w4); Ma = mad(Ma, p.out, 4 * w3 * a); Mb = mad(Mb, p.out, 4 * w3 * b);
  }
  if (!(S > 1e-60)) return undefined;
  const w = S ** 0.25, k = w / (4 * S), size = len(M) || 1, way = mul(M, 1 / size), turned = (d: Vec3): Vec3 => mul(mad(d, way, -dot(d, way)), 1 / size);
  return { w: [w, k * Sa, k * Sb], out: [way, turned(Ma), turned(Mb)] };
}

/** What a stroke comes to at its own places when nothing is made of it yet: the greatest has to be its amount. */
export const scaleOf = (stroke: Omit<Stroke, 'scale'>): number => 1 / Math.max(...stroke.touches.map((p) => reach(stroke, { q: p.q, qa: NONE, qb: NONE, n: p.out, na: NONE, nb: NONE, s: [p.s, 0, 0] }, HERE)!.w[0]));

/** How far a place is moved by pushes along its normal, and by strokes in space, with the slopes of both. */
export interface Moved { h: Slopes; d: Vec3; a: Vec3; b: Vec3; still: boolean }

/** Places around one, as shares of the radius, that evening out takes the mean of: on a flat pattern, and in space. */
const RING = [0, 1, 2, 3, 4, 5].map((i) => (i * Math.PI) / 3), EVEN: Vec3[] = [HERE, ...[0.3, 0.6].flatMap((r) => RING.map((g): Vec3 => [r * Math.cos(g), r * Math.sin(g), 0]))];
const BALL: Vec3[] = [HERE, ...[0, 1, 2].flatMap((i) => [-1, 1].map((x) => [0, 1, 2].map((k) => (k === i ? 0.45 * x : 0)) as unknown as Vec3)), ...[-1, 1].flatMap((x) => [-1, 1].flatMap((y) => [-1, 1].map((z): Vec3 => [0.26 * x, 0.26 * y, 0.26 * z])))];

/** The strokes one after the other on top of the pushes. */
export function struck(strokes: readonly Stroke[], ground: Ground, hasPushes: boolean): Moved {
  const masks = new Map<Stroke, Slopes>(), times = ([p, pa, pb]: Slopes, [q, qa, qb]: Slopes): Slopes => [p * q, pa * q + p * qa, pb * q + p * qb];
  const strong = (stroke: Stroke, off: Vec3) => {
    const got = reach(stroke, ground, off);
    if (!got) return undefined;
    let { w } = got;
    if (stroke.mask) { let m = masks.get(stroke); if (!m) masks.set(stroke, m = ground.field(stroke.mask)); w = times(w, m); }
    return { out: got.out, w: w.map((x) => x * stroke.scale) as unknown as Slopes };
  };
  const upTo = (count: number, off: Vec3): Moved => {
    if (!count) return { h: hasPushes ? ground.pushes(off) : [0, 0, 0], d: NONE, a: NONE, b: NONE, still: true };
    const stroke = strokes[count - 1], before = upTo(count - 1, off), { brush, amount, shift, radius } = stroke, got = amount || shift ? strong(stroke, off) : undefined;
    if (!got || (got.w[0] === 0 && got.w[1] === 0 && got.w[2] === 0)) return before;
    const { w: [w, wa, wb], out: [way, wayA, wayB] } = got;
    if (brush !== 'smooth') {
      const { n, na, nb } = ground, by = shift ? 1 : brush === 'push' || (brush === 'inflate' && stroke.back) ? -amount : amount, [v, va, vb] = shift ? [shift, NONE, NONE] : brush === 'inflate' ? [n, na, nb] : [way, wayA, wayB];
      return { h: before.h, d: mad(before.d, v, by * w), a: mad(mad(before.a, v, by * wa), va, by * w), b: mad(mad(before.b, v, by * wb), vb, by * w), still: false };
    }
    const places = stroke.flat ? EVEN : BALL, k = 1 / places.length;
    let h: Slopes = [0, 0, 0], d = NONE, a = NONE, b = NONE;
    for (const p of places) { const x = upTo(count - 1, mad(off, p, radius)); h = [h[0] + k * x.h[0], h[1] + k * x.h[1], h[2] + k * x.h[2]]; d = mad(d, x.d, k); a = mad(a, x.a, k); b = mad(b, x.b, k); }
    // Mixed by its strength: x + w (mean - x).
    const mixed = (x: Vec3, xs: Vec3, y: Vec3, ys: Vec3, slope: number): Vec3 => add(mad(xs, sub(ys, xs), amount * w), mul(sub(y, x), amount * slope));
    let even = before.h;
    if (hasPushes) { const at = times([amount * w, amount * wa, amount * wb], ground.ends()), more = times(at, [h[0] - before.h[0], h[1] - before.h[1], h[2] - before.h[2]]); even = [before.h[0] + more[0], before.h[1] + more[1], before.h[2] + more[2]]; }
    return { h: even, d: mad(before.d, sub(d, before.d), amount * w), a: mixed(before.d, before.a, d, a, wa), b: mixed(before.d, before.b, d, b, wb), still: false };
  };
  return upTo(strokes.length, HERE);
}

/** How short the edges of a mesh have to be at a place so that it shows the strokes, mm; Infinity where there are none. */
export function edgeAt(strokes: readonly Stroke[], ground: Pick<Ground, 'q' | 'n' | 's'>): number {
  let least = Infinity;
  for (const s of strokes) if (s.falloff / ACROSS < least && reach(s, { ...ground, qa: NONE, qb: NONE, na: NONE, nb: NONE }, HERE)) least = s.falloff / ACROSS;
  return least;
}
/** Whether a place in space lies so near a stroke that it may have been moved. */
export const nearStroke = (strokes: readonly Stroke[], at: Vec3, reachTo: number): boolean => strokes.some((s) => s.touches.some((p) => len(sub(p.at, at)) < s.radius + reachTo + Math.max(s.brush === 'smooth' ? 0 : s.amount, s.shift ? len(s.shift) : 0)));

/** What a shape says about the strokes on it. */
export interface Stroked<C> { strokes: readonly Stroke[]; /** The same shape without them. */ from(): C; /** Edge length wanted at an address, mm. */ edgeAt(chart: string, u: number, v: number): number }
