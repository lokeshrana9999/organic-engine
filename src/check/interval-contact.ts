// Declared resting contacts over time.
//
// Certificate: move every vertex of the two parts by a vector no longer than dA (first
// part) and dB (second part), with dA + dB just under the resting mark, and show that the
// moved surfaces stay strictly clear for the whole interval. Then
//  - every triangle pair can be pulled apart by less than the mark at every instant, and
//  - a point of one closed body deeper than the mark inside the other would still be inside
//    after the move, so the moved surfaces would have to cross or be nested. Crossing is what
//    the pair test excludes, nesting is excluded by the body test in interval.ts.
// The vectors at both ends are interpolated like the vertices, so they never get longer
// than the longer end.
//
// Neither says that the faces oppose each other, which D31 asks for as well. So the move is kept
// below the distance at which it could undo more than a rest (interval-facing.ts): thin sheets get
// a shorter one, tried in steps. (Where a part is joined to a third one, only the first statement
// holds along the seam: the move may open a gap there, no wider than the mark.) Which vectors
// are tried is only a guess and cannot affect soundness. First every vertex goes its own way, away from
// the faces it meets, which suits broad contact. Where two ridges cross, neighbouring vertices then pull
// against each other, so each part is also tried in one piece, along the ways out that lift.ts finds.
//
// Such a move in one piece can only undo a passage if it is longer than one of the parts is thick there: to
// come clear, whatever sticks out on the far side has to travel through all of the part. So it is honest where
// both parts are thick enough at every triangle near the contact, whichever way single faces look. Thick enough is
// twice the move: what has sunk in past the middle of a sheet is a fault to the still check as well.
// Every part thins out to nothing at its rims and ridges, which does not count: two faces whose planes meet at
// 30 degrees or more only come that close right beside the line where they meet.
//
// Refutation: at one instant, a surface point deeper than the mark inside the other closed
// body, or a fault the still check finds there (interval-still.ts).

import { MARKS } from '../contract/types.ts';
import type { Issue } from '../contract/types.ts';
import { closestOnTriangle } from '../../vendor/study/gasket/inspect/distance.js';
import { pointAt, winding } from './interval-body.ts';
import type { MovingMesh, Point } from './interval-body.ts';
import { firstClose, looksTowards } from './interval-facing.ts';
import { PairTimeline, commonDirections, before, floorOf, onGrid } from './interval-pair.ts';
import type { StillFault } from './interval-still.ts';
import { liftsApart, type Corners } from './lift.ts';
import { distance } from './vec.ts';

const SPLITS = [[0.5, 0.5], [0, 1], [1, 0]] as const;
/** Lengths of the move that are tried, as shares of the resting mark. */
const LEVELS = [1, 0.9, 0.75, 0.5, 0.25, 0.1];
/** How many times as thick as a move in one piece is long the parts must be where they touch. */
const THICK = 2;
/** Triangles of one body further apart than this, mm, never matter to a contact. */
export const PARTNER_REACH = THICK * MARKS.restingDepth;
const MAX_DEPTH_POINTS = 48;
const MAX_DEPTH_PAIRS = 2000;

export interface ContactGroup {
  /** Part indices, partA < partB. Two places of one part have the same index twice. */
  partA: number;
  partB: number;
  /** Welded triangle ids: [of partA, of partB, of partA, ...]. No triangle is on both sides. */
  pairs: number[];
}

export interface MovedContact {
  /** Moved positions at the start, for each side, by welded vertex id. */
  startA: Map<number, Point>;
  startB: Map<number, Point>;
}

/** When and at which two triangles an attempt stopped. */
export interface Stop {
  u: number;
  pair: [number, number];
  /** It stopped over which way the faces look, so the depth says nothing about it. */
  facing?: boolean;
}

export interface ContactResult {
  /** Set when some choice of vectors certifies the whole of [0, end]. */
  moved?: MovedContact;
  /** Otherwise: when and where the best attempt stopped. */
  stopped?: Stop;
}

export interface Work { spend(pieces: number): void }

const normalOf = (a: Point, b: Point, c: Point): Point => {
  const ux = b[0] - a[0], uy = b[1] - a[1], uz = b[2] - a[2], vx = c[0] - a[0], vy = c[1] - a[1], vz = c[2] - a[2];
  const x = uy * vz - uz * vy, y = uz * vx - ux * vz, z = ux * vy - uy * vx;
  const l = Math.hypot(x, y, z);
  return l > 0 ? [x / l, y / l, z / l] : [0, 0, 0];
};

/** Unit vectors that take the second part of a contact away from the first in one piece, at both ends of the motion. */
type Push = readonly [Point, Point];

/** Ways to pull the parts apart in one piece, as the frames at both ends of [0, end] suggest them. */
function pushes(m: MovingMesh, group: ContactGroup, end: number): Push[] {
  const at = (u: number): Point[] => {
    const corners = (t: number): Corners => [0, 1, 2].map((k) => pointAt(m.p0, m.p1, m.indices[3 * t + k], u)) as unknown as Corners;
    const pairs: [Corners, Corners][] = [];
    for (let i = 0; i < group.pairs.length; i += 2) pairs.push([corners(group.pairs[i]), corners(group.pairs[i + 1])]);
    return liftsApart(pairs, MARKS.restingDepth).map((x) => x.direction as unknown as Point);
  };
  const firsts = at(0), lasts = end > 0 ? at(end) : [], out: Push[] = [];
  for (let i = 0; i < Math.max(firsts.length, lasts.length); i++) {
    const first = firsts[i], last = lasts[i];
    // The vectors belong to times 0 and 1, so two different ones only fit when the end is 1.
    if (first && last && end === 1 && distance(first, last) > 1e-9) out.push([first, last]);
    if (last) out.push([last, last]);
    if (first && !(last && distance(first, last) <= 1e-9)) out.push([first, first]);
  }
  return out;
}

/** Unit directions that take each vertex of each side away from the other part. */
function directionsAt(m: MovingMesh, group: ContactGroup, u: 0 | 1): [Map<number, Point>, Map<number, Point>] {
  const facing: [Map<number, Point>, Map<number, Point>] = [new Map(), new Map()];
  const inward: [Map<number, Point>, Map<number, Point>] = [new Map(), new Map()];
  const reach = MARKS.restingDepth;
  const add = (map: Map<number, Point>, v: number, n: Point, k: number) => {
    const s = map.get(v);
    if (s) { s[0] += k * n[0]; s[1] += k * n[1]; s[2] += k * n[2]; } else map.set(v, [k * n[0], k * n[1], k * n[2]]);
  };
  const cache = new Map<number, { p: Point[]; n: Point; side: number }>();
  const load = (t: number, side: number) => {
    let r = cache.get(t);
    if (!r) {
      const p = [0, 1, 2].map((k) => pointAt(m.p0, m.p1, m.indices[3 * t + k], u));
      r = { p, n: normalOf(p[0], p[1], p[2]), side };
      cache.set(t, r);
    }
    return r;
  };
  for (let i = 0; i < group.pairs.length; i += 2) {
    const A = load(group.pairs[i], 0), B = load(group.pairs[i + 1], 1);
    const opposed = -(A.n[0] * B.n[0] + A.n[1] * B.n[1] + A.n[2] * B.n[2]);
    if (opposed <= 0) continue;
    const away: Point = [B.n[0] - A.n[0], B.n[1] - A.n[1], B.n[2] - A.n[2]];
    [[A, B], [B, A]].forEach(([own, other], side) => {
      for (let k = 0; k < 3; k++) {
        const q = closestOnTriangle(own.p[k], other.p[0], other.p[1], other.p[2]);
        // Close, squarely opposed faces decide; the others only break ties.
        const d = distance(own.p[k], q) / reach;
        add(facing[side], m.indices[3 * group.pairs[i + side] + k], away, (side ? -1 : 1) * opposed * opposed / (1 + d * d));
      }
    });
  }
  // Fallback for vertices that nothing faces at this end: straight into the own body.
  for (const [t, r] of cache) {
    for (let k = 0; k < 3; k++) add(inward[r.side], m.indices[3 * t + k], r.n, -1);
  }
  return [0, 1].map((side) => {
    const out = new Map<number, Point>();
    for (const [v, back] of inward[side]) {
      const f = facing[side].get(v);
      const w = f && Math.hypot(...f) > 0 ? f : back;
      const l = Math.hypot(...w);
      out.set(v, l > 0 ? [w[0] / l, w[1] / l, w[2] / l] : [0, 0, 0]);
    }
    return out;
  }) as [Map<number, Point>, Map<number, Point>];
}

/**
 * Try to certify one declared part pair on [0, end]. `timeline` tests the surfaces as they are, and
 * `partners` names, for each triangle, those of its own body that may come within PARTNER_REACH of it.
 */
export function certifyContact(m: MovingMesh, group: ContactGroup, end: number, work: Work, timeline: PairTimeline, partners: ReadonlyMap<number, number[]>): ContactResult {
  const spend = (n: number): void => work.spend(n);
  /** From when a triangle may lie closer than `level` to the far side of its own body. */
  const thinFrom = (t: number, level: number): number =>
    (partners.get(t) ?? []).reduce((least, x) => (least > 0 ? Math.min(least, firstClose(m, t, x, 'opposite', level, end, spend)) : 0), Infinity);
  /** The first instant from which a move of this length could undo more than a rest. */
  const honestUntil = (level: number, push?: Push): Stop | undefined => {
    if (push && [...new Set(group.pairs)].every((t) => (partners.get(t) ?? []).every((x) => firstClose(m, t, x, 'parallel', THICK * level, end, spend) === Infinity))) return undefined;
    const thin = new Map<number, number>();
    const thinSince = (t: number): number => {
      let from = thin.get(t);
      if (from === undefined) thin.set(t, from = thinFrom(t, level));
      return from;
    };
    // Faces that look alike are no danger to a push that both of them look towards.
    const looksOut = new Map<number, boolean>();
    const out = (t: number, sign: 1 | -1): boolean => {
      let known = looksOut.get(t);
      if (known === undefined) looksOut.set(t, known = push !== undefined && looksTowards(m, t, push, sign, end));
      return known;
    };
    let stop: Stop | undefined;
    for (let i = 0; i < group.pairs.length; i += 2) {
      const a = group.pairs[i], b = group.pairs[i + 1], limit = stop?.u ?? end;
      if (limit <= 0) break;
      const alike = push && out(a, 1) && out(b, -1) ? Infinity : firstClose(m, a, b, 'same', level, end, spend);
      if (alike < limit || (alike === limit && !stop)) stop = { u: alike, pair: [a, b], facing: true };
      const both = Math.max(thinSince(a), thinSince(b));
      if (!(both < (stop?.u ?? Infinity)) || both > end) continue;
      const done = timeline.pieces, crossing = timeline.solve(a, b, end)?.segments.find((x) => x.b >= both);
      spend(timeline.pieces - done);
      if (crossing) {
        const u = Math.max(both, crossing.a);
        if (!stop || u < stop.u) stop = { u, pair: [a, b], facing: true };
      }
    }
    return stop;
  };

  let best: Stop | undefined;
  const attempt = (push?: Push): ContactResult | undefined => {
    for (const level of LEVELS) {
      const length = level * MARKS.restingDepth, honest = honestUntil(length, push);
      if (honest && honest.u <= 0) { best ??= honest; continue; }
      // Up to the grid time before the doubt begins.
      const r = separate(m, group, honest ? before(honest.u) : end, length, work, push);
      if (r.moved && !honest) return r;
      const stop = r.stopped ?? honest!;
      if (!best || stop.u > best.u) best = stop;
      if (!honest) break; // a shorter move cannot do better than this
    }
    return undefined;
  };
  const done = attempt();
  if (done) return done;
  for (const push of pushes(m, group, end)) {
    const r = attempt(push);
    if (r) return r;
  }
  return { stopped: best };
}

/** Try to pull the two surfaces clear of each other on [0, end] by a move no longer than `length`, in one piece along `push` if given. */
function separate(m: MovingMesh, group: ContactGroup, end: number, length: number, work: Work, push?: Push): ContactResult {
  const at0 = push ? undefined : directionsAt(m, group, 0), at1 = push ? undefined : directionsAt(m, group, 1);
  const wayOf = (own: typeof at0, side: 0 | 1, v: number, u: 0 | 1): Point => {
    if (own) return own[side].get(v)!;
    const d = push![u];
    return side ? d : [-d[0], -d[1], -d[2]];
  };
  // Compact copy of the triangles involved. The sides get their own vertices, because a
  // vertex of a joined seam moves one way for this part and the other way for that one.
  const slots: [Map<number, number>, Map<number, number>] = [new Map(), new Map()];
  const triangles = new Map<number, number>();
  const indices: number[] = [];
  let count = 0;
  const local = (t: number, side: 0 | 1): number => {
    let r = triangles.get(t);
    if (r !== undefined) return r;
    r = indices.length / 3;
    triangles.set(t, r);
    for (let k = 0; k < 3; k++) {
      const v = m.indices[3 * t + k];
      let s = slots[side].get(v);
      if (s === undefined) { s = count++; slots[side].set(v, s); }
      indices.push(s);
    }
    return r;
  };
  const pairs = group.pairs.map((t, i) => local(t, (i % 2) as 0 | 1));
  const idx = Uint32Array.from(indices);
  // Leave room for rounding when the vectors are added to the positions.
  const total = length * (1 - 1e-6) - 4 * floorOf(m.p0, m.p1);
  if (!(total > 0)) return { stopped: { u: 0, pair: [group.pairs[0], group.pairs[1]] } };

  let best: Stop | undefined;
  for (const split of SPLITS) {
    const q0 = new Float64Array(3 * count), q1 = new Float64Array(3 * count);
    for (const side of [0, 1] as const) for (const [v, s] of slots[side]) {
      const a = wayOf(at0, side, v, 0), b = wayOf(at1, side, v, 1);
      for (let k = 0; k < 3; k++) {
        q0[3 * s + k] = m.p0[3 * v + k] + total * split[side] * a[k];
        q1[3 * s + k] = m.p1[3 * v + k] + total * split[side] * b[k];
      }
    }
    const timeline = new PairTimeline(q0, q1, idx, commonDirections(q0, q1, idx), () => []);
    // Only the earliest stop matters, so later pairs are examined up to it and no further.
    let limit = end, stop: Stop | undefined;
    for (let i = 0; i < pairs.length; i += 2) {
      const done = timeline.pieces;
      const r = timeline.solve(pairs[i], pairs[i + 1], limit);
      work.spend(timeline.pieces - done);
      const s = r?.segments[0];
      if (s && (!stop || s.a < stop.u)) { stop = { u: s.a, pair: [group.pairs[i], group.pairs[i + 1]] }; limit = Math.min(limit, before(s.a)); }
      if (limit <= 0) break;
    }
    if (!stop) {
      const start = (side: 0 | 1) => new Map([...slots[side]].map(([v, s]): [number, Point] => [v, [q0[3 * s], q0[3 * s + 1], q0[3 * s + 2]]]));
      return { moved: { startA: start(0), startB: start(1) } };
    }
    if (!best || stop.u > best.u) best = stop;
  }
  return { stopped: best };
}

export interface Breach {
  u: number;
  triangles: number[];
  /** What was found: the still check's own words, or a point that is too deep. */
  issue: Pick<Issue, 'code' | 'message' | 'at' | 'observed' | 'limit' | 'unit'>;
}

/** Look for an instant from the stop to `end` at which the contact is certainly broken. */
export function findBreach(m: MovingMesh, group: ContactGroup, timeline: PairTimeline, stopped: Stop, end: number, faultAt: (u: number) => StillFault | undefined): Breach | undefined {
  const mark = MARKS.restingDepth + 4 * floorOf(m.p0, m.p1);
  const pairs = [stopped.pair];
  const step = 2 * Math.ceil(group.pairs.length / 2 / MAX_DEPTH_PAIRS);
  for (let i = 0; i < group.pairs.length; i += step) pairs.push([group.pairs[i], group.pairs[i + 1]]);
  // The push that separates two crossing triangles can be larger than the depth of any point, as
  // where two ridges cross. So it is no proof, only a sign that the still check is worth its time.
  const byStill = (u: number): Breach | undefined => {
    if (!stopped.facing && !pairs.some(([i, j]) => timeline.depthAt(i, j, u) > mark)) return undefined;
    const found = faultAt(u);
    return found && { u, issue: found.issue, triangles: found.triangles };
  };
  const test = (u: number) => byPoints(m, pairs, mark, u) ?? byStill(u);

  const span = end - stopped.u;
  const instants = [0, 2 ** -14, 2 ** -12, 2 ** -10, 2 ** -8, 2 ** -6, 1 / 32, 1 / 16, 1 / 8, 1 / 4, 3 / 8, 1 / 2, 3 / 4, 1];
  let clearUntil = stopped.u;
  for (const f of instants) {
    let found = test(onGrid(stopped.u + f * span));
    if (!found) { clearUntil = onGrid(stopped.u + f * span); continue; }
    // Close in on the moment it became too deep, for a useful time in the report.
    for (let k = 0; k < 8 && found.u - clearUntil > 2 ** -12; k++) {
      const mid = onGrid((clearUntil + found.u) / 2), earlier = test(mid);
      if (earlier) found = earlier; else clearUntil = mid;
    }
    return found;
  }
  return undefined;
}

// Cheap, and all it takes when a fine mesh sinks in. Finds only depths at vertices.
function byPoints(m: MovingMesh, pairs: [number, number][], mark: number, u: number): Breach | undefined {
  const tried = new Set<string>();
  const stride = Math.max(1, Math.floor((6 * pairs.length) / MAX_DEPTH_POINTS));
  const corner = (t: number, k: number) => pointAt(m.p0, m.p1, m.indices[3 * t + k], u);
  for (let n = 0; n < 6 * pairs.length; n += n < 6 ? 1 : stride) {
    const pair = pairs[Math.floor(n / 6)], side = n % 6 < 3 ? 0 : 1;
    const own = pair[side], other = pair[1 - side];
    const host = m.bodies[m.bodyOf[other]];
    if (m.bodyOf[own] === m.bodyOf[other] || !host.closed) continue;
    const v = m.indices[3 * own + n % 3], id = `${v} ${m.bodyOf[other]}`;
    if (tried.has(id)) continue;
    tried.add(id);
    const p = pointAt(m.p0, m.p1, v, u);
    let depth = Infinity;
    for (const t of host.triangles) {
      depth = Math.min(depth, distance(p, closestOnTriangle(p, corner(t, 0), corner(t, 1), corner(t, 2))));
      if (depth <= mark) break;
    }
    if (depth > mark && winding(p, host.triangles, corner) > 0.75) {
      return { u, triangles: [own, other], issue: { code: 'penetration', message: 'the parts overlap deeper than resting contact allows', at: p, observed: depth, limit: MARKS.restingDepth, unit: 'mm' } };
    }
  }
  return undefined;
}
