// Does one part go right through the other, or only rest on it?
//
// Where one of the parts is thin, depth cannot tell: no point of a 0.03 mm leaf is ever more than
// 0.015 mm from its surface, however far something sticks out behind it. So this looks at the way the
// two surfaces take through each other. From a place where they cross, follow each of them on into
// the other body until it comes out again:
//
//   resting   A tip, an edge or a flat patch dips in and comes back out the way it went in. If the
//             other surface runs from one side of the dip to the opposite one, the dip is closed below:
//             its two sides hang together inside the other body.
//   through   Seen from a crossing, the other surface runs from one side of the part to the opposite
//             side, and those two sides do not hang together in there; or both surfaces run between
//             opposite sides of each other over more than they could have sunk in, like crossed blades.
//
// Every crossing is looked at on its own, so an honest contact elsewhere cannot outvote it.
import { MARKS } from '../contract/types.ts';
import type { Vec3 } from '../contract/types.ts';
import { castRay } from '../../vendor/study/gasket/inspect/bvh.js';
import { HIT } from './crossings.ts';
import { NEAR_MM, corner, normalOf, type Prepared } from './prepare.ts';
import { add, cross, distance, dot, length, mid, scale, sub } from './vec.ts';

/** Faces further apart in direction than this cosine count as opposite sides. */
const OPPOSITE = -0.1;
/** Two sharp edges laid across each other are opposed everywhere, if only by a little; crossed blades are not. */
const CROSSED = -0.01;
/** Two bars laid across each other also run between each other's sides, over the height they sink in. */
const OVERLAP = 2 * MARKS.restingDepth;
/** Triangles that may be walked over per pair of parts before giving up. */
const STEPS = 400_000;
/** Looks at every one of the first steps, then at a spacing that does not go evenly into a round trip. */
const LOOK_FIRST = 8;
const LOOK_EVERY = 61;
/** Triangles one way may lead over. */
const WAY = 20_000;
/** A way that runs into a corner goes round it without getting on. After this many such steps it is lost. */
const STUCK = 24;
/** Where along the common line to set out, as shares of its length from the middle, until a way is found. */
const STARTS = [0.0371, -0.1913, 0.3127, -0.4139];

/** One of the two surfaces, and how to find the other body from it. */
export interface Side {
  part: number;
  /** Triangles of the other body are those with this bit set in the group array. */
  mask: number;
  /** The other body has an inside. */
  closed: boolean;
}

export interface Crossing {
  /** Middle of the line the two triangles share, its direction, and the line's length. */
  start: Vec3;
  along: Vec3;
  width: number;
}

/** The line along which two triangles cross or touch; null when they are parallel or share only a point. */
export function commonLine(m: Prepared, t: number, u: number): Crossing | null {
  if (m.degenerate[t] || m.degenerate[u]) return null;
  const nt = normalOf(m, t), nu = normalOf(m, u);
  const line = cross(nt, nu);
  const l = length(line);
  if (l < 1e-6) return null;
  const along = scale(line, 1 / l);
  // Interval of the line inside each triangle.
  const span = (x: number, n: Vec3, plane: number): [number, number, Vec3] | null => {
    const o = corner(m, plane, 0);
    let lo = Infinity, hi = -Infinity;
    let at: Vec3 | null = null;
    for (let k = 0; k < 3; k++) {
      const p = corner(m, x, k), q = corner(m, x, (k + 1) % 3);
      const hp = dot(sub(p, o), n), hq = dot(sub(q, o), n);
      if (hp * hq > 0 || hp === hq) continue;
      const c = add(p, scale(sub(q, p), hp / (hp - hq)));
      const s = dot(c, along);
      if (s < lo) {
        lo = s;
        at = c;
      }
      hi = Math.max(hi, s);
    }
    return at ? [lo, hi, at] : null;
  };
  const one = span(t, nu, u), two = span(u, nt, t);
  if (!one || !two) return null;
  const lo = Math.max(one[0], two[0]), hi = Math.min(one[1], two[1]);
  if (!(hi > lo)) return null;
  return { start: add(one[2], scale(along, (lo + hi) / 2 - one[0])), along, width: hi - lo };
}

/** Direction in t's plane, square to the common line, that leads under u. */
export function headingUnder(m: Prepared, t: number, u: number, along: Vec3): Vec3 {
  const d = cross(along, normalOf(m, t));
  return dot(d, normalOf(m, u)) > 0 ? scale(d, -1) : d;
}

/** Distance from `start` along d to the side of triangle t it leaves through, and which side that is. */
export function wayOut(m: Prepared, t: number, start: Vec3, d: Vec3): { end: number; edge: number } {
  const n = normalOf(m, t);
  let end = Infinity, edge = -1;
  for (let k = 0; k < 3; k++) {
    const e = corner(m, t, k), out = cross(sub(corner(m, t, (k + 1) % 3), e), n), speed = dot(d, out);
    if (!(speed > 0)) continue;
    const s = dot(sub(e, start), out) / speed;
    if (s < end) {
      end = s;
      edge = k;
    }
  }
  return { end: Math.max(0, end), edge };
}

/** The direction d carried from triangle t across its side `edge` into the next triangle, as if both lay flat. */
function unfold(m: Prepared, t: number, edge: number, d: Vec3): { t: number; d: Vec3 } | null {
  const next = m.neighbour[3 * t + edge];
  if (next < 0 || m.degenerate[next]) return null;
  const e = sub(corner(m, t, (edge + 1) % 3), corner(m, t, edge)), along = scale(e, 1 / length(e));
  const kept = dot(d, along), turned = dot(d, cross(along, normalOf(m, t))), size = Math.hypot(kept, turned);
  return { t: next, d: add(scale(along, kept / size), scale(cross(along, normalOf(m, next)), turned / size)) };
}

interface Walk {
  /** Triangle of the other body through which the surface comes out. */
  exit: number;
  /** A triangle on the way that has been seen to lie inside, and the point of it that was looked at. */
  on: number;
  seen: Vec3;
  /** Where it came out. */
  end: Vec3;
}

export interface Through {
  triangles: number[];
  at: Vec3;
  /** Both only run between each other's sides, as crossed blades do, and so do two ridges that rest on each other. */
  crossed: boolean;
  /** Straight distance through the pierced part, from where the other surface goes in to where it comes out, mm. */
  length: number;
}

/**
 * Looks for a place where the parts go through each other. `hits` holds triangle of side A, triangle of
 * side B, kind. `suspects` are the triangles that may lie in the other body, and `depth` says how deep a
 * point of a triangle lies in it. A place only counts when it `stands`; one that is excused does not end the search,
 * so an honest place cannot hide a bad one. `settled` counts the crossings whose way through was found;
 * `complete` is false when the work limit was reached first.
 */
export function goesThrough(
  m: Prepared,
  sides: readonly [Side, Side],
  hits: readonly number[],
  suspects: ReadonlySet<number>,
  group: Uint8Array,
  depth: (t: number, p: Vec3) => number,
  stands: (found: Through) => boolean,
): { through: Through | null; settled: number; complete: boolean; pieceOf(side: 0 | 1): ReadonlyMap<number, number> } {
  let crossed: Through | null = null;
  let steps = 0, settled = 0;
  const hit = { tri: -1, distance: null as number | null };
  const surface = { P: m.P, idx: m.tp };

  /** Follows the surface from triangle t straight on inside the other body. Null when the way is lost. */
  const walk = (t: number, from: Vec3, heading: Vec3, mask: number): Walk | null => {
    let d = heading, p = from, on = -1, seen = from, gone = 0, stuck = 0;
    for (let i = 0; i < WAY && steps < STEPS; i++) {
      steps++;
      const { end, edge } = wayOut(m, t, p, d);
      if (edge < 0) return null;
      // Leave out the crossing it starts from.
      castRay(m.tree().bvh, surface, p, d, gone > NEAR_MM ? 0 : NEAR_MM, end, group, mask, hit);
      const far = hit.distance ?? end;
      gone += far;
      stuck = far > NEAR_MM ? 0 : stuck + 1;
      if (stuck > STUCK) return null;
      // Make sure early that this is inside at all: along two faces lying flush it is not. Look again
      // later, in case the way out was missed by rounding.
      if (far > NEAR_MM && (on < 0 || i < LOOK_FIRST || i % LOOK_EVERY === 0)) {
        const half = add(p, scale(d, far / 2));
        if (!(depth(t, half) > 0)) return null;
        if (on < 0) {
          on = t;
          seen = half;
        }
      }
      if (hit.tri >= 0) {
        // It must come out through a front face.
        return on < 0 || !(dot(d, normalOf(m, hit.tri)) > 0) ? null : { exit: hit.tri, on, seen, end: add(p, scale(d, far)) };
      }
      const next = unfold(m, t, edge, d);
      if (!next) return null;
      p = add(p, scale(d, end));
      ({ t, d } = next);
    }
    return null;
  };
  /** How far the surface goes on from there inside the other body, up to a corner of its own. */
  const reach = (t: number, from: Vec3, heading: Vec3, mask: number): number => {
    const n = normalOf(m, t);
    let d = heading, p = from, gone = 0;
    for (let i = 0; i < 1000 && steps < STEPS && gone <= OVERLAP; i++) {
      steps++;
      const { end, edge } = wayOut(m, t, p, d);
      if (edge < 0) return gone;
      castRay(m.tree().bvh, surface, p, d, gone > 0 ? 0 : NEAR_MM, end, group, mask, hit);
      gone += hit.distance ?? end;
      if (hit.tri >= 0) return gone;
      const next = unfold(m, t, edge, d);
      if (!next || dot(normalOf(m, next.t), n) < 0.5) return gone;
      p = add(p, scale(d, end));
      ({ t, d } = next);
    }
    return gone;
  };

  // Pieces of each surface that hang together inside the other body, by triangle. Made on first use.
  const pieces: (Map<number, number> | undefined)[] = [undefined, undefined];
  const pieceOf = (side: 0 | 1): Map<number, number> => {
    const known = pieces[side];
    if (known) return known;
    const { part, mask } = sides[side], label = new Map<number, number>();
    const inside = (t: number, k: number): boolean => {
      const p = corner(m, t, k), q = corner(m, t, (k + 1) % 3), l = distance(p, q);
      return castRay(m.tree().bvh, surface, p, scale(sub(q, p), 1 / l), 0, l, group, mask, hit) || depth(t, mid(p, q)) > 0;
    };
    for (const s of suspects) {
      if (m.part[s] !== part || label.has(s) || m.degenerate[s]) continue;
      const list = [s];
      label.set(s, s);
      for (let i = 0; i < list.length; i++) {
        for (let k = 0; k < 3; k++) {
          const u = m.neighbour[3 * list[i] + k];
          if (u < 0 || label.has(u) || !suspects.has(u) || m.part[u] !== part || m.degenerate[u] || !inside(list[i], k)) continue;
          label.set(u, s);
          list.push(u);
        }
      }
    }
    pieces[side] = label;
    return label;
  };
  /** Do the places x and y of one surface hang together inside the other body? */
  const together = (side: 0 | 1, x: number, y: number, at: Vec3): boolean => {
    const label = pieceOf(side), own = label.get(x);
    if (own === undefined) return true; // not known to be inside at all: no ground for a verdict
    if (label.get(y) === own) return true;
    // An exit that falls on an edge belongs to the triangles on both sides of it.
    return [0, 1, 2].some((k) => {
      const a = corner(m, y, k), e = sub(corner(m, y, (k + 1) % 3), a), r = sub(at, a);
      return length(cross(e, r)) <= NEAR_MM * length(e) && label.get(m.neighbour[3 * y + k]) === own;
    });
  };

  for (let i = 0; i < hits.length; i += 3) {
    const a = hits[i], b = hits[i + 1], kind = hits[i + 2];
    if (kind !== HIT.cross && kind !== HIT.touch) continue;
    const facing = dot(normalOf(m, a), normalOf(m, b));
    if (Math.abs(facing) > 1 - 1e-9) continue;
    if (steps >= STEPS) return { through: crossed, settled, complete: false, pieceOf };
    const line = commonLine(m, a, b);
    if (!line) continue;
    const follow = (side: 0 | 1, t: number, u: number): Walk | null => {
      if (!sides[side].closed) return null;
      const heading = headingUnder(m, t, u, line.along);
      for (const share of STARTS) {
        const found = walk(t, add(line.start, scale(line.along, share * line.width)), heading, sides[side].mask);
        if (found) return found;
      }
      return null;
    };
    const alongA = follow(0, a, b), alongB = follow(1, b, a);
    if (alongA || alongB) settled++;
    // Following A leads from one side of B to the opposite one, and the other way round.
    const acrossB = alongA !== null && dot(normalOf(m, b), normalOf(m, alongA.exit)) < OPPOSITE;
    const acrossA = alongB !== null && dot(normalOf(m, a), normalOf(m, alongB.exit)) < OPPOSITE;
    const found = (blades: boolean, length: number): Through => ({
      triangles: [a, b, ...(alongA ? [alongA.exit] : []), ...(alongB ? [alongB.exit] : [])], at: line.start, crossed: blades, length,
    });
    for (const length of [
      acrossA && alongA && !together(0, alongA.on, alongB.exit, alongB.end) ? distance(line.start, alongB.end) : -1,
      acrossB && alongB && !together(1, alongB.on, alongA.exit, alongA.end) ? distance(line.start, alongA.end) : -1,
    ]) {
      if (length < 0) continue;
      const passage = found(false, length);
      if (stands(passage)) return { through: passage, settled, complete: true, pieceOf };
    }
    if (!crossed && acrossA && acrossB && alongA && facing > CROSSED
        && reach(alongA.on, alongA.seen, line.along, sides[0].mask) + reach(alongA.on, alongA.seen, scale(line.along, -1), sides[0].mask) > OVERLAP) {
      const blades = found(true, 0);
      if (stands(blades)) crossed = blades;
    }
  }
  return { through: crossed, settled, complete: steps < STEPS, pieceOf };
}
