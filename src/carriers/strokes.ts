// What brush strokes do to a finished exact shape: how far each moves a place, and which way, with exact slopes.
//
// How near a place is to a stroke is measured on the shape before any stroke: on the flat pattern of a sheet, and on closed shapes
// by the straight way between places that face the same way and lie near each other along the length. So a stroke never reaches a
// layer that only lies close by. Beyond its radius a stroke moves nothing at all, not even by rounding.
import type { Vec3 } from '../contract/types.ts';
import { fade } from '../fields/regions.ts';
import type { Field } from '../fields/field.ts';
import { add, cross, dot, len, mad, mul, sub } from '../math/vec.ts';

export type Brush = 'push' | 'pull' | 'inflate' | 'grab' | 'smooth' | 'pinch' | 'crease' | 'flatten' | 'twist';
/** The brushes whose amount is a share of the way, up to 1. */
export const SHARES: readonly Brush[] = ['smooth', 'flatten'];
/** One of the places that the brush is set down at. */
export interface Touch { /** Where distances are measured: mm along and across a flat pattern, or in space on a closed shape. */ q: Vec3; /** In space. */ at: Vec3; /** The same halfway through a sheet, which is what strokes move. */ mid: Vec3; /** Out of the face it is on. */ out: Vec3; /** mm along the length. */ s: number }
export interface Stroke {
  name: string; brush: Brush;
  /** On the back of a sheet, whose normals are those of its front. */
  back?: boolean;
  /** mm, for a crease below 0 where it goes in; for smooth and flatten the share of the way there; for twist radians. */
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
  /** Goes on over creases, where places next to each other face different ways: so nothing goes by the way they face. */
  over?: boolean;
  /** For crease: its line, by places evenly `apart` where distances are measured, mm, and how round it is. */
  line?: { line: readonly Vec3[]; apart: number; round: number };
  /** For pinch and crease: so that the way the material moves comes to the amount where it is most. */
  steep?: number;
  /** Everything it reaches lies in this ball, where distances are measured. */
  ball: { at: Vec3; radius: number };
  /** For flatten: a plane by one of its places and its normal. */
  plane?: { at: Vec3; out: Vec3 };
  /** The same stroke at other places. Where some overlap they don't add up. */
  copies?: readonly Stroke[];
  /** On patches: those that it reaches, and what keeps it off the creases between them. */
  on?: { patches: ReadonlySet<number>; fade(at: Vec3): { w: number; way: Vec3 } | undefined };
}

type Slopes = readonly [number, number, number];
/** A place on the shape before any stroke, by two directions along it. */
export interface Ground {
  q: Vec3; qa: Vec3; qb: Vec3;
  /** In space. */
  p: Vec3; pa: Vec3; pb: Vec3;
  /** On patches: the one it is on. */
  patch?: number;
  /** Its normal, and how that turns. */
  n: Vec3; na: Vec3; nb: Vec3;
  /** mm along the length, and that of a whole turn where it closes on itself. */
  s: Slopes; loop?: number;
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
/** Edges beside the line of a crease, as a share of how round it is and of the way to it. */
const AT_LINE = 0.7, BESIDE_LINE = 0.4;
/** How far a crease draws the material together, as a share of its height. */
const DRAWN = 0.2;
const NONE: Vec3 = [0, 0, 0], HERE: Vec3 = [0, 0, 0];

/** How strong a stroke is at a place, and the way that its places face there together. */
type Reached = { w: Slopes; out: Turned; /** The middle of the places that count, by how much they do. */ mid: Turned };
type Turned = readonly [Vec3, Vec3, Vec3];
function reach(stroke: Pick<Stroke, 'touches' | 'radius' | 'falloff' | 'flat' | 'over' | 'on' | 'ball'>, { q, qa, qb, n, na, nb, s, loop, patch }: Pick<Ground, 'q' | 'qa' | 'qb' | 'n' | 'na' | 'nb' | 's' | 'loop' | 'patch'>, off: Vec3): Reached | undefined {
  const { touches, radius, falloff, on } = stroke, blind = stroke.flat || stroke.over;
  if (on && !on.patches.has(patch!)) return undefined;
  { const { at, radius } = stroke.ball, x = q[0] + off[0] - at[0], y = q[1] + off[1] - at[1], z = q[2] + off[2] - at[2]; if (x * x + y * y + z * z >= radius * radius) return undefined; }
  // The fourth powers added up and taken back: about the largest of them, without a kink between two.
  let S = 0, Sa = 0, Sb = 0, M = NONE, Ma = NONE, Mb = NONE, C = NONE, Ca = NONE, Cb = NONE;
  for (const p of touches) {
    const x = q[0] + off[0] - p.q[0], y = q[1] + off[1] - p.q[1], z = q[2] + off[2] - p.q[2], d = Math.sqrt(x * x + y * y + z * z);
    if (d >= radius) continue;
    const [f, f1] = fade((d - radius + falloff) / falloff), k = d > 1e-12 ? -f1 / falloff / d : 0;
    let w = 1 - f, a = k * (x * qa[0] + y * qa[1] + z * qa[2]), b = k * (x * qb[0] + y * qb[1] + z * qb[2]);
    if (!blind) {
      const on = s[0] - p.s, far = loop ? on - loop * Math.round(on / loop) : on, sign = Math.sign(far);
      for (const [[g, g1], ga, gb] of [[fade(dot(n, p.out) / FACING), dot(na, p.out) / FACING, dot(nb, p.out) / FACING], [fade((3 * radius - Math.abs(far)) / radius), (-sign * s[1]) / radius, (-sign * s[2]) / radius]] as const) { a = a * g + w * g1 * ga; b = b * g + w * g1 * gb; w *= g; }
    }
    const w3 = w * w * w, w4 = w3 * w;
    S += w4; Sa += 4 * w3 * a; Sb += 4 * w3 * b;
    C = mad(C, p.mid, w4); Ca = mad(Ca, p.mid, 4 * w3 * a); Cb = mad(Cb, p.mid, 4 * w3 * b);
    M = mad(M, p.out, w4); Ma = mad(Ma, p.out, 4 * w3 * a); Mb = mad(Mb, p.out, 4 * w3 * b);
  }
  if (!(S > 1e-60)) return undefined;
  const w = S ** 0.25, k = w / (4 * S), size = len(M) || 1, way = mul(M, 1 / size), turned = (d: Vec3): Vec3 => mul(mad(d, way, -dot(d, way)), 1 / size);
  const mid = mul(C, 1 / S), moves = (d: Vec3, by: number): Vec3 => mul(mad(d, mid, -by), 1 / S), kept = on?.fade(add(q, off));
  // Beside a crease it fades, on both sides by the place in space alone.
  const all: Slopes = kept ? [w * kept.w, k * Sa * kept.w + w * dot(kept.way, qa), k * Sb * kept.w + w * dot(kept.way, qb)] : [w, k * Sa, k * Sb];
  return { w: all, out: [way, turned(Ma), turned(Mb)], mid: [mid, moves(Ca, Sa), moves(Cb, Sb)] };
}

/**
 * How far a place is from the line of a crease, along the surface, and `round` more where it is on it. Not to the nearest place of the
 * line, as that jumps from one side of a corner to the other and would leave a sharp ridge there: all of the line counts, by the
 * fourth power of how near it is, and of a straight line that gives the distance itself.
 */
function besideLine({ line, apart, round }: NonNullable<Stroke['line']>, { q, qa, qb }: Pick<Ground, 'q' | 'qa' | 'qb'>, [n, na, nb]: Turned | [undefined, Vec3, Vec3], off: Vec3): Slopes {
  let S = 0, Sa = 0, Sb = 0;
  const r = round * round, last = line.length - 1, nqa = n ? dot(n, qa) : 0, nqb = n ? dot(n, qb) : 0;
  for (let i = 0; i <= last; i++) {
    const p = line[i], x = q[0] + off[0] - p[0], y = q[1] + off[1] - p[1], z = q[2] + off[2] - p[2];
    let d = x * x + y * y + z * z, a = x * qa[0] + y * qa[1] + z * qa[2], b = x * qb[0] + y * qb[1] + z * qb[2];
    // On a closed shape the way out doesn't count.
    if (n) { const deep = x * n[0] + y * n[1] + z * n[2]; d = Math.max(0, d - deep * deep); a -= deep * (x * na[0] + y * na[1] + z * na[2] + nqa); b -= deep * (x * nb[0] + y * nb[1] + z * nb[2] + nqb); }
    if (!last) { const far = Math.sqrt(d + r); return [far, a / far, b / far]; }
    const k = 1 / (d + r), w = i && i < last ? k * k : 0.5 * k * k, w1 = -4 * w * k;
    S += w; Sa += w1 * a; Sb += w1 * b;
  }
  const far = Math.cbrt(Math.PI / (2 * apart * S)), k = -far / (3 * S);
  return [far, k * Sa, k * Sb];
}

/** The ball around all that a brush reaches from its places, with a hair to spare. */
export function ballOf(touches: readonly Touch[], radius: number): Stroke['ball'] {
  const ends = [0, 1, 2].map((d) => [Math.min(...touches.map((t) => t.q[d])), Math.max(...touches.map((t) => t.q[d]))]), at = ends.map(([a, b]) => (a + b) / 2) as unknown as Vec3;
  return { at, radius: (Math.max(...touches.map((t) => len(sub(t.q, at)))) + radius) * (1 + 1e-9) };
}
/** What a stroke comes to at its own places when nothing is made of it yet: the greatest has to be its amount. */
export const scaleOf = (stroke: Omit<Stroke, 'scale'>): number => 1 / Math.max(...stroke.touches.map((p) => reach({ ...stroke, on: undefined }, { q: p.q, qa: NONE, qb: NONE, n: p.out, na: NONE, nb: NONE, s: [p.s, 0, 0], patch: undefined }, HERE)!.w[0]));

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
    return { ...got, w: w.map((x) => x * stroke.scale) as unknown as Slopes };
  };
  const upTo = (count: number, off: Vec3): Moved => {
    if (!count) return { h: hasPushes ? ground.pushes(off) : [0, 0, 0], d: NONE, a: NONE, b: NONE, still: true };
    const stroke = strokes[count - 1], before = upTo(count - 1, off);
    if (!stroke.copies) return laid(stroke, before, count, off);
    // Each on what was there before, and where they overlap by the share that each has there.
    const all = [stroke, ...stroke.copies].flatMap((one) => { const got = strong(one, off); return got && got.w[0] > 0 ? [{ w: got.w, made: laid(one, before, count, off, got) }] : []; });
    if (all.length < 2) return all[0]?.made ?? before;
    const S = all.reduce<Slopes>(([s, sa, sb], { w: [w, wa, wb] }) => [s + w ** 4, sa + 4 * w ** 3 * wa, sb + 4 * w ** 3 * wb], [0, 0, 0]);
    let { h, d, a, b } = before;
    for (const { w: [w, wa, wb], made } of all) {
      const k = w ** 4 / S[0], ka = (4 * w ** 3 * wa - k * S[1]) / S[0], kb = (4 * w ** 3 * wb - k * S[2]) / S[0], more = made.h.map((x, i) => x - before.h[i]), by = sub(made.d, before.d);
      h = [h[0] + k * more[0], h[1] + k * more[1] + ka * more[0], h[2] + k * more[2] + kb * more[0]];
      d = mad(d, by, k); a = mad(mad(a, sub(made.a, before.a), k), by, ka); b = mad(mad(b, sub(made.b, before.b), k), by, kb);
    }
    return { h, d, a, b, still: false };
  };
  /** One stroke on top of what came before it. */
  const laid = (stroke: Stroke, before: Moved, count: number, off: Vec3, known?: ReturnType<typeof strong>): Moved => {
    const { brush, amount, shift, radius } = stroke, got = amount || shift ? known ?? strong(stroke, off) : undefined;
    if (!got || (got.w[0] === 0 && got.w[1] === 0 && got.w[2] === 0)) return before;
    const { w: [w, wa, wb], out: [way, wayA, wayB] } = got, moved = (d: Vec3, a: Vec3, b: Vec3): Moved => ({ h: before.h, d: add(before.d, d), a: add(before.a, a), b: add(before.b, b), still: false });
    // Patches that meet smoothly face the same way there but bend differently, so nothing on them goes by how a place itself turns.
    const facing: Turned = stroke.on ? got.out : [ground.n, ground.na, ground.nb], here = (): Turned => { const { p, pa, pb } = ground; return [stroke.flat ? mad(mad(p, pa, off[0]), pb, off[1]) : add(p, off), pa, pb]; };
    if (brush === 'pinch' || brush === 'crease') {
      // Towards the line along the surface, and not at all on it.
      const [n, na, nb] = facing, [x, xa, xb] = here(), [m, ma, mb] = got.mid, e = sub(x, m), ea = sub(xa, ma), eb = sub(xb, mb), deep = dot(n, e), flat = mad(e, n, -deep), slope = (d: Vec3, k: Vec3): Vec3 => mad(mad(d, k, -deep), n, -(dot(k, e) + dot(n, d)));
      const by = (-Math.abs(amount) * (brush === 'crease' ? DRAWN : 1) * stroke.steep!) / radius, fa = slope(ea, na), fb = slope(eb, nb), pinched = [mul(flat, by * w), mad(mul(flat, by * wa), fa, by * w), mad(mul(flat, by * wb), fb, by * w)] as const;
      if (brush === 'pinch') return moved(...pinched);
      // On top a height that falls away from the line at once, but for how round that is.
      const { round } = stroke.line!, [far, ra, rb] = besideLine(stroke.line!, ground, stroke.flat ? [undefined, NONE, NONE] : [n, na, nb], off), t = Math.max(0, 1 - (far - round) / radius), fall = (d: number): number => (-2 * t * d) / radius;
      const h = amount * w * t * t, ha = amount * (wa * t * t + w * fall(ra)), hb = amount * (wb * t * t + w * fall(rb));
      return moved(mad(pinched[0], way, h), mad(mad(pinched[1], way, ha), wayA, h), mad(mad(pinched[2], way, hb), wayB, h));
    }
    if (brush === 'flatten' || brush === 'twist') {
      // Where the place is by now, with what pushes and earlier strokes have done to it.
      const { n, na, nb } = ground, [p, pa, pb] = here(), { h: [h, ha, hb], d, a, b } = before, x = add(mad(p, n, h), d), xa = add(mad(mad(pa, n, ha), na, h), a), xb = add(mad(mad(pb, n, hb), nb, h), b);
      if (brush === 'flatten') { const { at, out } = stroke.plane!, far = dot(out, sub(x, at)); return moved(mul(out, -amount * w * far), mul(out, -amount * (wa * far + w * dot(out, xa))), mul(out, -amount * (wb * far + w * dot(out, xb)))); }
      const [{ mid: at, out: m }] = stroke.touches, e = sub(x, at), side = (v: Vec3): Vec3 => mad(v, m, -dot(m, v)), turn = amount * w, c = Math.cos(turn) - 1, s = Math.sin(turn), E = side(e), F = cross(m, e);
      const slope = (d: Vec3, more: number): Vec3 => add(mad(mul(side(d), c), cross(m, d), s), mad(mul(E, -s * more), F, (c + 1) * more));
      return moved(mad(mul(E, c), F, s), slope(xa, amount * wa), slope(xb, amount * wb));
    }
    if (brush !== 'smooth') {
      const { n, na, nb } = ground, by = shift ? 1 : brush === 'push' || (brush === 'inflate' && stroke.back) ? -amount : amount, [v, va, vb] = shift ? [shift, NONE, NONE] : brush === 'inflate' && !stroke.on ? [n, na, nb] : [way, wayA, wayB];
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

/** So that a pinch comes to its amount where it is strongest: the way to the line, times how strong a brush is there that fades over such a share of its radius. */
export const steepOf = (fades: number): number => 1 / Math.max(...Array.from({ length: 1000 }, (_, i) => (i / 1000) * (1 - fade((i / 1000 - 1 + fades) / fades)[0])));
/** How much closer together the material beside the line of a crease gets, as a share. */
export const drawnBy = (amount: number, radius: number, steep: number): number => (DRAWN * steep * amount) / radius;

/** How short the edges of a mesh have to be at a place so that it shows the strokes, mm; Infinity where there are none. */
export function edgeAt(strokes: readonly Stroke[], ground: Pick<Ground, 'q' | 'n' | 's' | 'loop' | 'patch'>): number {
  let least = Infinity;
  const here = { ...ground, qa: NONE, qb: NONE, na: NONE, nb: NONE };
  for (const s of strokes.flatMap((x) => [x, ...(x.copies ?? [])])) {
    let edge = s.falloff / ACROSS;
    if (s.line) { const [far] = besideLine(s.line, here, s.flat ? [undefined, NONE, NONE] : [here.n, NONE, NONE], HERE); edge = Math.min(edge, Math.max(AT_LINE * s.line.round, BESIDE_LINE * far)); }
    if (edge < least && reach(s, here, HERE)) least = edge;
  }
  return least;
}
/** Whether a place in space lies so near a stroke that it may have been moved. */
export const nearStroke = (strokes: readonly Stroke[], at: Vec3, reachTo: number): boolean => strokes.some((s) => [s, ...(s.copies ?? [])].some((one) => one.touches.some((p) => len(sub(p.at, at)) < s.radius + reachTo + Math.max(s.brush === 'smooth' ? 0 : s.brush === 'twist' || s.brush === 'flatten' ? s.radius : Math.abs(s.amount), s.shift ? len(s.shift) : 0))));

/** What a shape says about the strokes on it. */
export interface Stroked<C> { strokes: readonly Stroke[]; /** The same shape without them. */ from(): C; /** Edge length wanted at an address, mm. */ edgeAt(chart: string, u: number, v: number): number }
