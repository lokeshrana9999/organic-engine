// How far does the surface normal jump across an edge, once curvature is taken out?
//
// The angle between two neighbouring triangles mixes a crease with plain curvature: a round stem of
// 12 sides turns 30 degrees per side without any crease. Two ways to take curvature out:
//
//   lines   Where a line of mesh edges runs straight across the edge, as in any grid, the tangent on
//           each side comes from the points of that side alone. Exact on round shapes, however coarse.
//   patch   Otherwise one curved patch is fitted to the points on both sides together, and the side
//           beyond the edge may in addition be tipped about it. The tip that fits best is the crease.
//
// Both allow curvature to change at the edge, as where a stem runs into a bend, and both say how
// far off they may be, so a mesh too coarse to tell is not taken for smooth or for creased.
//
// A patch needs so many points that it can reach past the end of a narrow fillet, which it does not notice. So
// each verdict is held against a third reading, from the triangles right beside the edge alone:
//
//   beside  How much more the surface turns at the edge than it does at the next edges on both sides of it.
import type { Vec3 } from '../contract/types.ts';
import { centroidOf, normalOf, type Prepared } from './prepare.ts';
import { add, angleDeg, cross, distance, dot, length, scale, sub, unit } from './vec.ts';

export interface Edge { from: number; to: number; p: number; q: number }
export type Zone = (start: number) => (t: number) => boolean;
export interface Crease {
  /** Degrees the tangent jumps. */
  angle: number;
  /** How far off that may be, judged by how badly the patch fits. 0 when read straight from the triangles. */
  error: number;
  /** True where it was read off a line that is no smooth curve, which cannot convict by itself. */
  loose?: boolean;
  /** True where it was read off a line of a grid, which no chance arrangement of triangles upsets. */
  grid?: boolean;
  /** True where a crease is certain by itself: read off a grid, or in a surface that turns little around it. */
  alone?: boolean;
  /**
   * Set where it reads smooth, but the triangles right beside the edge say otherwise: 'rows' where the next edges on both
   * sides truly run alongside. One such edge is chance, a line of them is not.
   */
  doubted?: 'rows' | 'loose';
}

/** Triangles that turn more than this against the edge's own are around a corner, not on this face. */
const SAME_FACE = Math.cos((75 * Math.PI) / 180);
/** Points wanted on each side, and how many rings of triangles to walk for them at most. */
const ENOUGH = 7;
const MOST_RINGS = 40;

/**
 * Degrees the tangent jumps across an edge. Points nearer to it than `blur` are passed over, so a
 * crease broken into many small steps still shows as one. The plain angle between the two triangles is
 * an upper limit where both are wider than that: when it is small the drawn surface is smooth, whatever
 * the fit says. `zonesAt` tells which triangles the side of a given one may be judged by at each end; the later, wider
 * ones are only used where the earlier leave the answer open.
 */
export function creaseAt(m: Prepared, edge: Edge, mark: number, blur: number, zonesAt: (p: number) => readonly Zone[]): Crease {
  if (m.degenerate[edge.from] || m.degenerate[edge.to]) return { angle: 0, error: 0 }; // topology has failed already
  const nf = normalOf(m, edge.from), nt = normalOf(m, edge.to);
  const along = unit(sub(m.P[edge.q], m.P[edge.p]));
  const width = (t: number): number => Math.max(...[0, 1, 2].map((k) => length(cross(sub(m.P[m.tp[3 * t + k]], m.P[edge.p]), along))));
  const wide = width(edge.from) > blur && width(edge.to) > blur;
  const plain = angleDeg(nf, nt);
  if (wide && plain <= mark) return { angle: plain, error: 0 };
  const turned = turnAcross(m, edge, blur);
  if (turned <= mark) return { angle: turned, error: 0 };

  // The plane that stands on the surface along the edge parts the two sides.
  const up = unit(add(nf, nt)), square = unit(cross(along, up));
  const lone = [0, 1, 2].map((k) => m.tp[3 * edge.to + k]).find((x) => x !== edge.p && x !== edge.q) as number;
  const outward = dot(sub(m.P[lone], m.P[edge.p]), square) < 0 ? scale(square, -1) : square; // from `from` to `to`
  let worst: Crease = { angle: 0, error: 0 };
  const settled = (x: Crease): boolean => x.angle + x.error <= mark || x.angle - x.error > mark;
  let sharpest: number | undefined, smoothEnd = false;
  for (const p of [edge.p, edge.q]) {
    const side = (zone: Zone, start: number, sign: number): Side => {
      const seed = normalOf(m, start), belongs = zone(start);
      return gather(m, p, start, blur, along, scale(outward, sign), (t) => !m.degenerate[t] && belongs(t) && dot(normalOf(m, t), seed) > SAME_FACE);
    };
    /** The fit, which may only convict where the surface it covers turns little against the crease it claims. */
    const patch = (zone: Zone): Crease => {
      const a = side(zone, edge.from, -1), b = side(zone, edge.to, 1);
      const fit = kinkAt(m.P[p], a.points.map((i) => m.P[i]), b.points.map((i) => m.P[i]), up, along, outward);
      if (fit.angle - fit.error <= mark || Math.max(sweep(m, a.triangles, along, blur), sweep(m, b.triangles, along, blur)) <= Math.max(ROUND, fit.angle)) return fit;
      return { angle: fit.angle, error: fit.angle - mark };
    };
    let here: Crease = { angle: 0, error: 180 };
    const zones = zonesAt(p);
    const ways = [
      ...zones.map((zone) => () => byLines(m, edge, p, blur, up, outward, zone)),
      ...zones.map((zone) => () => patch(zone)),
    ];
    // A way that leaves it open also says how small the crease may be; one that comes after it cannot
    // convict alone.
    let least = Infinity;
    for (const way of ways) {
      const found = way();
      if (!found || (found.angle - found.error > mark && found.angle - found.error > (sharpest ??= ASTRAY * turnWithin(m, [edge.p, edge.q], blur)))) continue;
      least = Math.min(least, found.angle - found.error);
      const smooth = found.angle + found.error <= mark;
      if (settled(found) || found.error < here.error) here = { angle: found.angle, error: smooth ? found.error : Math.max(found.error, found.angle - least), loose: found.loose, grid: found.grid };
      if (settled(found) && !(found.loose && !smooth)) break;
    }
    if (here.loose) here = { angle: here.angle, error: Math.max(here.error, here.angle - mark) };
    if (here.angle + here.error <= mark) smoothEnd = true;
    if (here.angle - here.error > worst.angle - worst.error || (worst.angle <= mark && here.angle + here.error > worst.angle + worst.error)) worst = here;
  }
  // Capped by the plain angle below, a certain crease would come to look like an uncertain one.
  const certain = worst.angle - worst.error > mark;
  if (wide && worst.angle > plain) worst = { ...worst, angle: plain };
  const smooth = worst.angle + worst.error <= mark;
  // A line of a grid shows smoothness by itself. A patch may have taken the crease for curvature.
  if (smooth && (worst.grid || !wide)) return worst;
  /** Neither smooth nor creased. */
  const open = (angle: number): Crease => ({ angle, error: Math.abs(angle - mark) + 1 });
  const calm = (most = CALM): boolean => [edge.from, edge.to].every((t, i) => {
    const seed = normalOf(m, t), { triangles } = gather(m, edge.p, t, blur, along, scale(outward, i ? 1 : -1), (x) => !m.degenerate[x] && dot(normalOf(m, x), seed) > SAME_FACE);
    return sweep(m, triangles, along, blur) <= most;
  });
  if (!wide) {
    // Narrow triangles tip any way at the least shift of a corner. The wide ones they lie between bound the crease.
    if (worst.angle - worst.error <= mark) return worst;
    const between = acrossNarrow(m, edge, along, outward, blur);
    if (between === undefined || worst.angle <= between) return smoothEnd ? open(worst.angle) : { ...worst, alone: !!worst.grid || calm() };
    // They also turn by plain curvature, so twice the mark is asked of them, and that the narrow ones hide no more.
    return !smoothEnd && between > 2 * mark && between > turned / 2 ? { angle: between, error: 0, alone: calm() } : open(between);
  }
  const seen = beside(m, edge, along, outward, blur), agrees = !!seen && seen.angle + seen.error <= mark;
  if (smooth) {
    const [a, b] = [width(edge.from), width(edge.to)];
    // Otherwise the bend close by has to explain the turn, on triangles of about one size.
    const explained = Math.max(a, b) < ALIKE * Math.min(a, b) && plain - usualTurn(m, edge, along, blur) <= mark;
    const against = !agrees && !explained && !!seen && seen.angle - seen.error > mark;
    if (against && seen.rows && Math.max(a, b) > UNLIKE * Math.min(a, b)) return open(worst.angle);
    return against ? { ...worst, doubted: seen.rows ? 'rows' : 'loose' } : worst;
  }
  if (worst.angle - worst.error <= mark) return certain ? open(worst.angle) : agrees ? seen : worst;
  // A crease does not stop half way along an edge: where one end reads smooth the other reading is in doubt.
  const more = plain - usualTurn(m, edge, along, blur), long = plain - more > STEP;
  const usual = smoothEnd || more <= STANDS_OUT * mark || (long && worst.angle - worst.error > more + ROUGHLY * mark) || (seen && (seen.angle <= mark || seen.coarse) && !calm());
  return usual ? open(worst.angle) : { ...worst, alone: (worst.grid && plain <= DRAWN) || calm() || (worst.angle - worst.error > 1.5 * mark && plain - more <= mark / 2 && calm(2 * CALM)) };
}

/**
 * A surface that turns no more than this to each side of an edge, in degrees, as far as a patch reaches, is calm. Twice
 * as much will do for a crease well over the mark between two flat strips.
 */
const CALM = 18;
/** Steps longer than this, in degrees, draw no round surface, not even in a grid. */
const DRAWN = 45;
/** The patch on one side may turn this much about the direction of the edge, in degrees, or as much as the crease it finds. */
const ROUND = 30;

/** How far the surface turns over these triangles about the direction `along`, in degrees. Narrow ones do not count. */
function sweep(m: Prepared, triangles: readonly number[], along: Vec3, blur: number): number {
  const normals = triangles.filter((t) => slimness(m, t) > blur).map((t) => normalOf(m, t));
  return turnAbout(normals, along, normals.length ? unit(normals.reduce(add)) : along);
}

/** Least height of a triangle. */
function slimness(m: Prepared, t: number): number {
  const [a, b, c] = [0, 1, 2].map((k) => m.P[m.tp[3 * t + k]]);
  return (2 * m.area[t]) / Math.max(distance(a, b), distance(b, c), distance(c, a));
}

/** Largest turn about the edge between the nearest triangles on both sides that are wider than `blur`. */
function acrossNarrow(m: Prepared, edge: Edge, along: Vec3, outward: Vec3, blur: number): number | undefined {
  const o = m.P[edge.p];
  const side = (start: number, other: number, way: number): Vec3[] => {
    const list = [start], seen = new Set([start, other]), found: Vec3[] = [];
    for (const t of list) {
      if (slimness(m, t) > blur) { const n = normalOf(m, t); found.push(sub(n, scale(along, dot(n, along)))); continue; }
      if (list.length > MOST_RINGS) break;
      for (let k = 0; k < 3; k++) {
        const u = m.neighbour[3 * t + k];
        if (u < 0 || seen.has(u) || m.degenerate[u] || way * dot(sub(centroidOf(m, u), o), outward) <= 0) continue;
        seen.add(u);
        list.push(u);
      }
    }
    return found;
  };
  const a = side(edge.from, edge.to, -1), b = side(edge.to, edge.from, 1);
  return a.length && b.length ? Math.max(...a.flatMap((x) => b.map((y) => angleOf(x, y)))) * (180 / Math.PI) : undefined;
}

/** More than this from one mesh edge to the next, in degrees, may be curvature or a corner: a neighbour that turns so much proves nothing. */
const STEP = 20;
/** A round of fewer than six steps cannot be told from a bar with corners. */
const SQUARED = 60 + 1e-6;
/** A bend no tighter than this, in degrees per `blur`, may be a fillet. Tighter ones count as a crease in steps. */
const TIGHT = 15;
/** Share of the turn explained by the neighbours that is left as doubt, and the same where both turn alike. */
const UNEVEN = 0.25;
const EVEN = 0.05;
/** Edges this close to parallel, as a cosine, belong to the next row rather than to its diagonals. */
const ALONGSIDE = Math.cos((10 * Math.PI) / 180);
/** Fine triangles beside wide ones make a patch take a crease for curvature. Widths within this factor are alike. */
const ALIKE = 1.5;
/** Widths further apart than this make a patch worth nothing against what the rows beside the edge show. */
const UNLIKE = 3;

/**
 * The turn at an edge beyond what the surface bends by over its two triangles. The bend on each side is taken from the
 * nearest edge there that runs beside this one. Half of the triangle on each side belongs to this edge, so on
 * an even round nothing is left over, and at the end of a fillet, where one side is straight, nothing either.
 * `rows` where the next edges on both sides truly run alongside, as in a mesh laid in rows.
 * `coarse` where a neighbour turns so much that it could be a corner itself, and the other one does not turn alike.
 * Undefined where a side has no neighbour. The angle is the least that explains the turn.
 */
function beside(m: Prepared, edge: Edge, along: Vec3, outward: Vec3, blur: number): (Crease & { coarse: boolean; rows: boolean }) | undefined {
  const o = m.P[edge.p], width = (t: number, p: number, q: number): number => (2 * m.area[t]) / distance(m.P[p], m.P[q]);
  const here = turnAt(m, edge.from, edge.to, edge.p), sign = here < 0 ? -1 : 1;
  const side = (start: number, way: number): { rate: number; turn: number; straight: boolean } | undefined => {
    let best: { rate: number; turn: number; straight: boolean } | undefined, nearest = Infinity, straight = false;
    const done = new Set<number>();
    for (let c = 0; c < 3; c++) {
      const x = m.tp[3 * start + c];
      for (let i = m.fanStart[x]; i < m.fanStart[x + 1]; i++) {
        const a = m.fan[i];
        if (done.has(a) || m.degenerate[a]) continue;
        done.add(a);
        for (let k = 0; k < 3; k++) {
          const b = m.neighbour[3 * a + k], p = m.tp[3 * a + k], q = m.tp[3 * a + ((k + 1) % 3)];
          if (b < 0 || m.degenerate[b] || Math.abs(dot(unit(sub(m.P[q], m.P[p])), along)) < PARALLEL) continue;
          // One that starts at an end of this edge is the diagonal of the row between, not the next row.
          if (p === edge.p || p === edge.q || q === edge.p || q === edge.q) continue;
          const aside = way * dot(sub(scale(add(m.P[p], m.P[q]), 0.5), o), outward);
          // The next row may also show as the slanted edges within it: those only count where none runs truly alongside.
          const alongside = Math.abs(dot(unit(sub(m.P[q], m.P[p])), along)) >= ALONGSIDE;
          if (aside <= Math.max(blur, distance(m.P[p], m.P[q]) / 4) || (alongside === straight ? aside >= nearest : straight)) continue;
          [nearest, straight] = [aside, alongside];
          const turn = sign * turnAt(m, a, b, p);
          best = { turn, straight, rate: turn / (width(a, p, q) + width(b, p, q)) };
        }
      }
    }
    return best;
  };
  const a = side(edge.from, -1), b = side(edge.to, 1);
  if (!a || !b) return undefined;
  const wa = width(edge.from, edge.p, edge.q), wb = width(edge.to, edge.p, edge.q), long = Math.max(Math.abs(a.turn), Math.abs(b.turn)) > STEP;
  // Steps this long still show a round where both neighbours turn alike. Then the lesser of them counts for both.
  const least = Math.min(a.rate, b.rate), usual = (long ? least : a.rate) * wa + (long ? least : b.rate) * wb;
  const rest = Math.abs(Math.abs(here) - usual), doubt = (long ? EVEN : UNEVEN) * Math.abs(usual), angle = Math.max(0, rest - doubt);
  const tight = Math.max(Math.abs(a.rate), Math.abs(b.rate)) * 2 * blur > TIGHT || Math.max(Math.abs(a.turn), Math.abs(b.turn)) > SQUARED;
  return { angle, error: tight ? 180 : rest + doubt - angle, coarse: long && Math.abs(a.turn - b.turn) > STEP / 2, rows: a.straight && b.straight };
}

/** How far apart these directions lie about `along`, in degrees. All are within a right angle of `up`. */
function turnAbout(normals: readonly Vec3[], along: Vec3, up: Vec3): number {
  const aside = cross(along, up);
  let low = 0, high = 0;
  normals.forEach((n, i) => {
    const angle = Math.atan2(dot(n, aside), dot(n, up));
    low = i ? Math.min(low, angle) : angle;
    high = i ? Math.max(high, angle) : angle;
  });
  return (high - low) * (180 / Math.PI);
}

/** Largest angle, in degrees, between two triangles at these points or at others within `blur` mm of them. */
const turnWithin = (m: Prepared, from: readonly number[], blur: number): number =>
  widest(trianglesWithin(m, from, blur).map((t) => normalOf(m, t))) * (180 / Math.PI);

/**
 * The same for the turn about the direction of an edge alone: what many steps across it add up to. Leaves out what
 * is around a corner from the edge, such as the underside of a leaf whose rim it crosses.
 */
export function turnAcross(m: Prepared, { from, to, p, q }: Edge, blur: number): number {
  const along = unit(sub(m.P[q], m.P[p])), up = unit(add(normalOf(m, from), normalOf(m, to)));
  const normals = trianglesWithin(m, [p, q], blur).map((t) => normalOf(m, t)).filter((n) => dot(n, up) > SAME_FACE);
  return Math.max(angleDeg(normalOf(m, from), normalOf(m, to)), turnAbout(normals, along, up));
}

function trianglesWithin(m: Prepared, from: readonly number[], blur: number): number[] {
  const points = [...from], seen = new Set(points), triangles = new Set<number>();
  for (const x of points) for (let i = m.fanStart[x]; i < m.fanStart[x + 1]; i++) {
    const t = m.fan[i];
    if (!m.degenerate[t]) triangles.add(t);
    for (let k = 0; k < 3; k++) {
      const y = m.tp[3 * t + k];
      if (seen.has(y) || !from.some((p) => distance(m.P[p], m.P[y]) <= blur)) continue;
      seen.add(y);
      points.push(y); // and what lies around that one
    }
  }
  return [...triangles];
}

/**
 * Share of the mark by which an edge must turn more than the surface around it. Irregular triangles make that a rough
 * figure. Beside steps longer than STEP a reading that finds more than that was led astray by the end of a fillet.
 */
const STANDS_OUT = 0.5;
const ROUGHLY = 0.25;
/** A fit that finds a crease so many times as sharp as anything the triangles there show has gone astray. */
const ASTRAY = 1.1;
/** Edges this close to parallel, as a cosine, turn the surface the same way. */
const PARALLEL = Math.cos((30 * Math.PI) / 180);

/**
 * Degrees the surface would turn across an edge if it bent there as it does close by: the sharpest bend across
 * the edges around that run beside this one, over the width of this one. A crease stands out from what is
 * around it. Where the neighbours turn as fast it may as well be a tight round, whatever a fit makes of it.
 */
function usualTurn(m: Prepared, edge: Edge, along: Vec3, blur: number): number {
  const width = (t: number, p: number, q: number): number => (2 * m.area[t]) / distance(m.P[p], m.P[q]);
  const o = m.P[edge.p], done = new Set<number>(), way = turnAt(m, edge.from, edge.to, edge.p);
  let most = 0;
  for (const t of [edge.from, edge.to]) for (let c = 0; c < 3; c++) {
    const x = m.tp[3 * t + c];
    for (let i = m.fanStart[x]; i < m.fanStart[x + 1]; i++) {
      const a = m.fan[i];
      if (done.has(a) || m.degenerate[a]) continue;
      done.add(a);
      for (let k = 0; k < 3; k++) {
        const b = m.neighbour[3 * a + k], p = m.tp[3 * a + k], q = m.tp[3 * a + ((k + 1) % 3)];
        if (b < 0 || m.degenerate[b] || Math.abs(dot(unit(sub(m.P[q], m.P[p])), along)) < PARALLEL) continue;
        // The next edge along the same line belongs to the same crease.
        const aside = Math.max(...[p, q].map((v) => length(cross(sub(m.P[v], o), along))));
        if (aside <= Math.max(blur, distance(m.P[p], m.P[q]) / 2)) continue;
        const turn = turnAt(m, a, b, p);
        if (turn * way > 0) most = Math.max(most, Math.abs(turn) / (width(a, p, q) + width(b, p, q)));
      }
    }
  }
  return most * (width(edge.from, edge.p, edge.q) + width(edge.to, edge.p, edge.q));
}

/** Angle between two neighbouring triangles, in degrees: positive for a ridge, negative for a hollow. p is a corner of both. */
export function turnAt(m: Prepared, a: number, b: number, p: number): number {
  const angle = angleDeg(normalOf(m, a), normalOf(m, b));
  return dot(sub(centroidOf(m, b), m.P[p]), normalOf(m, a)) > 0 ? -angle : angle;
}

/** Most a mesh line may turn sideways from point to point: where shape alone picks the way on, and in a grid. */
export const STRAIGHT = Math.cos((25 * Math.PI) / 180);
const BENT = Math.cos((50 * Math.PI) / 180);
/** Least it may slant against the edge, as a sine. */
const SQUARE = 0.35;
/** Share of the turn between neighbouring points that is always left as doubt. */
const DOUBT = 0.02;
/** The same where a line has only two points on a side, so that a change of curvature could not show. */
const ONLY_TWO = 0.1;
/** Share of the correction for changing curvature that is always left as doubt. */
const CORRECTED = 0.3;
/** A line that turns sideways by less than this at the edge, in radians, is a line of a grid. */
const SMOOTH_LINE = (5 * Math.PI) / 180;
/** So little in a grid made row by row, where the reading cannot be off by chance. */
const EVEN_LINE = (1 * Math.PI) / 180;
/** A turn from one mesh edge to the next, in radians, that can be a rim. */
const CORNER = (40 * Math.PI) / 180;

/** The crease at p from the straightest line of mesh edges that crosses the edge there. */
function byLines(m: Prepared, edge: Edge, p: number, blur: number, up: Vec3, outward: Vec3, zone: Zone): Crease | undefined {
  const o = m.P[p];
  const flat = (v: Vec3): Vec3 => unit(sub(v, scale(up, dot(v, up))));
  /** Neighbours of point x over triangles of one side. */
  const next = (x: number, ok: (t: number) => boolean): number[] => {
    const out = new Set<number>();
    for (let i = m.fanStart[x]; i < m.fanStart[x + 1]; i++) if (ok(m.fan[i]) && !m.degenerate[m.fan[i]]) for (let k = 0; k < 3; k++) out.add(m.tp[3 * m.fan[i] + k]);
    out.delete(x);
    return [...out];
  };
  /** Tangent at p, pointing away from it, of the line that starts towards x. `before` is how much the line turns at p. */
  const follow = (x: number, ok: (t: number) => boolean, before: number): Tangent | undefined => {
    const line: Vec3[] = [];
    let at = x, from = p, bent = before, grid = true;
    for (let i = 0; i < 4 * MOST_RINGS && line.length < 4; i++) {
      if (distance(m.P[at], o) >= blur) line.push(m.P[at]);
      const d = unit(sub(m.P[at], m.P[from]));
      // Straight on as seen from above: the turn towards or away from the surface is curvature.
      const n = pointNormal(m, at), over = (v: Vec3): Vec3 => unit(sub(v, scale(n, dot(v, n))));
      const allowed = next(at, ok), facing = opposite(m, at, from);
      let best = facing !== undefined && allowed.includes(facing) && dot(over(d), over(sub(m.P[facing], m.P[at]))) > BENT ? facing : -1, straight = STRAIGHT;
      if (facing === undefined && line.length < 2) grid = false;
      if (facing === undefined) for (const y of allowed) {
        const c = dot(over(d), over(sub(m.P[y], m.P[at])));
        if (y !== from && c > straight) {
          straight = c;
          best = y;
        }
      }
      if (best < 0) break;
      // Over a rim, as where a stem ends in a flat cap: that is another face.
      const turn = Math.acos(Math.max(-1, Math.min(1, dot(d, unit(sub(m.P[best], m.P[at]))))));
      if (turn > CORNER && turn > 1.3 * bent) break;
      bent = turn;
      from = at;
      at = best;
    }
    if (line.length < 2) return undefined;
    // Turned inside out about p, a circle through p is a straight line along its tangent there.
    const flipped = line.map((q) => { const d = sub(q, o); return scale(d, 1 / dot(d, d)); });
    const lift = (t: Vec3): number => Math.asin(Math.max(-1, Math.min(1, dot(t, up))));
    // The tangent of the circle through p, the first point and each later one. Where curvature changes
    // along the line these slip in step with the distance of the later point, so carry them on to distance 0.
    const reach = line.slice(1).map((q) => distance(q, o)), found = flipped.slice(1).map((q) => lift(unit(sub(flipped[0], q))));
    const turn = Math.abs(lift(unit(sub(line[0], o))) - found[0]);
    const levels = carry(found, reach);
    // Stop where it settles best: a last point on another face would only spoil it.
    let best = { lift: levels[0], error: ONLY_TWO * turn, level: 0 };
    for (let k = 1; k < levels.length; k++) {
      const error = Math.max(Math.abs(levels[k] - levels[k - 1]), CORRECTED * Math.abs(levels[k] - levels[0]));
      if (k === 1 || error < best.error) best = { lift: levels[k], error, level: k };
    }
    return { ...best, turn, line, o, grid };
  };
  const [okA, okB] = [edge.from, edge.to].map(zone);
  const around = Math.max(spread(m, p, okA), spread(m, p, okB));
  const list = (ok: (t: number) => boolean, sign: number) => next(p, ok).map((x) => ({ x, d: flat(sub(m.P[x], o)) })).filter(({ d }) => sign * dot(d, outward) > SQUARE);
  let best: Crease | undefined;
  const beyond = list(okB, 1);
  for (const a of list(okA, -1)) for (const b of beyond) {
    const facing = opposite(m, p, a.x);
    if (facing === undefined ? -dot(a.d, b.d) < STRAIGHT : facing !== b.x || -dot(a.d, b.d) < BENT) continue;
    const before = angleOf(sub(o, m.P[a.x]), sub(m.P[b.x], o)), A = follow(a.x, okA, before), B = follow(b.x, okB, before);
    if (!A || !B) continue;
    const slant = Math.min(Math.abs(dot(a.d, outward)), Math.abs(dot(b.d, outward)));
    const deg = 180 / Math.PI / slant;
    // On a curved surface the height of a line depends on where it runs. Through an irregular mesh there
    // is no one smooth curve from side to side, and the two halves bend differently without any crease.
    const wander = wandering(A, B, [up, pointNormal(m, p)]);
    const found = { angle: Math.abs(A.lift + B.lift) * deg, error: (Math.hypot(A.error, B.error) + DOUBT * (A.turn + B.turn) + around * Math.sin(wander)) * deg, loose: wander > SMOOTH_LINE, grid: facing !== undefined && A.grid && B.grid && wander < EVEN_LINE };
    if (!best || found.error < best.error) best = found;
  }
  return best;
}

interface Tangent {
  /** Angle in radians over the plane square to `up`, how far off it may be, and how much curvature was taken out. */
  lift: number;
  error: number;
  turn: number;
  /** The points it was found from, nearest first, how many of them took part, and the point it belongs to. */
  line: readonly Vec3[];
  level: number;
  o: Vec3;
  /** Whether it runs over points where six edges meet. */
  grid: boolean;
}

/**
 * How far two halves of a line are from being one smooth curve as seen from above, in radians. What counts
 * as above is one of `views`: a curve that is smooth from any of them is smooth. Halves folded sharply against
 * each other are also seen along the middle between them, where the fold itself does not show.
 */
function wandering(A: Tangent, B: Tangent, views: readonly Vec3[]): number {
  const between = add(unit(sub(A.line[0], A.o)), unit(sub(B.line[0], B.o)));
  let least = Math.PI / 2;
  for (const above of length(between) > 1 ? [...views, unit(between)] : views) {
    const [a, b] = [A, B].map(({ line, level, o }) => {
      const d = sub(line[0], o), ahead = unit(sub(d, scale(above, dot(d, above)))), aside = cross(above, ahead);
      const [first, ...later] = line.map((q) => { const x = sub(q, o); return scale(x, 1 / dot(x, x)); });
      const swing = carry(later.map((q) => { const t = sub(first, q); return Math.atan2(dot(t, aside), dot(t, ahead)); }), line.slice(1).map((q) => distance(q, o)));
      const sway = swing[level], shaken = level ? Math.abs(sway - swing[level - 1]) : Math.abs(sway);
      return { way: add(scale(ahead, Math.cos(sway)), scale(aside, Math.sin(sway))), shaken };
    });
    least = Math.min(least, angleOf(a.way, scale(b.way, -1)) + a.shaken + b.shaken);
  }
  return least;
}

const angleOf = (a: Vec3, b: Vec3): number => Math.atan2(length(cross(a, b)), dot(a, b));

/**
 * Values found with points at these distances, carried on to distance 0: first as they are, then with one
 * more point taken in each time, as long as the points keep getting further away.
 */
function carry(found: readonly number[], reach: readonly number[]): number[] {
  const levels = [found[0]], table = found.slice();
  for (let level = 1; level < found.length; level++) {
    if (!(reach[level] > reach[level - 1] * 1.1)) break;
    for (let k = 0; k + level < found.length; k++) table[k] += ((table[k] - table[k + 1]) * reach[k]) / (reach[k + level] - reach[k]);
    levels.push(table[0]);
  }
  return levels;
}

/** Largest angle between two triangles of one side that meet at point p, in radians. */
function spread(m: Prepared, p: number, ok: (t: number) => boolean): number {
  const normals: Vec3[] = [];
  for (let i = m.fanStart[p]; i < m.fanStart[p + 1]; i++) if (ok(m.fan[i]) && !m.degenerate[m.fan[i]]) normals.push(normalOf(m, m.fan[i]));
  return widest(normals);
}

/** Largest angle between two of these unit vectors, in radians. */
function widest(normals: readonly Vec3[]): number {
  let least = 2, a = 0, b = 0;
  for (let i = 0; i < normals.length; i++) {
    const [x, y, z] = normals[i];
    for (let j = 0; j < i; j++) {
      const n = normals[j], cos = x * n[0] + y * n[1] + z * n[2];
      if (cos < least) [least, a, b] = [cos, i, j];
    }
  }
  return least > 1 ? 0 : angleOf(normals[a], normals[b]);
}

/** Where six edges meet, as inside any grid, the line that comes from `from` goes on along the opposite one. */
export function opposite(m: Prepared, x: number, from: number): number | undefined {
  if (m.fanStart[x + 1] - m.fanStart[x] !== 6) return undefined;
  const after = new Map<number, number>();
  for (let i = m.fanStart[x]; i < m.fanStart[x + 1]; i++) {
    const t = m.fan[i], k = [0, 1, 2].findIndex((c) => m.tp[3 * t + c] === x);
    after.set(m.tp[3 * t + ((k + 1) % 3)], m.tp[3 * t + ((k + 2) % 3)]);
  }
  let y: number | undefined = from;
  for (let i = 0; i < 3 && y !== undefined; i++) y = after.get(y);
  return after.size === 6 ? y : undefined;
}

export function pointNormal(m: Prepared, p: number): Vec3 {
  let n: Vec3 = [0, 0, 0];
  for (let i = m.fanStart[p]; i < m.fanStart[p + 1]; i++) n = add(n, normalOf(m, m.fan[i]));
  return unit(n);
}

/**
 * Points around p on one side of the edge: rings of triangles, walking only over allowed ones, until
 * there are enough beyond `blur`.
 */
interface Side { points: number[]; triangles: number[] }

function gather(m: Prepared, p: number, start: number, blur: number, along: Vec3, outward: Vec3, ok: (t: number) => boolean): Side {
  const o = m.P[p];
  const height = (x: number): number => dot(sub(m.P[x], o), outward);
  const seen = new Set<number>([start]), points = new Set<number>([p]);
  for (let k = 0; k < 3; k++) points.add(m.tp[3 * start + k]);
  const own = (x: number): boolean => height(x) >= -1e-7 * (1 + distance(m.P[x], o));
  // Counted by how far a point lies from the line of the edge, not by how far from p: points strung out along
  // the edge itself, as beside narrow triangles, say nothing about the slope on this side.
  const beyond = (x: number): boolean => own(x) && length(cross(sub(m.P[x], o), along)) >= blur;
  const useful = (): number[] => [...points].filter((x) => x !== p && beyond(x));
  let front: number[] = [p], good = 0;
  for (let ring = 0; ring < MOST_RINGS; ring++) {
    if (good >= 2 && useful().length >= ENOUGH) break;
    const added = new Set<number>();
    for (let grew = true; grew;) {
      grew = false;
      for (const x of front) for (let i = m.fanStart[x]; i < m.fanStart[x + 1]; i++) {
        const t = m.fan[i];
        if (seen.has(t) || !ok(t)) continue;
        if (![0, 1, 2].some((k) => seen.has(m.neighbour[3 * t + k]))) continue;
        if (![0, 1, 2].some((k) => height(m.tp[3 * t + k]) > 1e-7)) continue; // wholly on the other side
        seen.add(t);
        grew = true;
        for (let k = 0; k < 3; k++) if (!points.has(m.tp[3 * t + k])) added.add(m.tp[3 * t + k]);
      }
    }
    if (!added.size && ring > 0) break;
    for (const x of added) points.add(x);
    front = ring === 0 ? [...points] : [...added];
    if ([...added].some(beyond)) good++;
  }
  return { points: useful(), triangles: [...seen] };
}

/** Height of a circle of curvature k over its tangent, at x along it. */
const rise = (k: number, x: number): number => (k * x * x) / (1 + Math.sqrt(Math.max(0, 1 - k * k * x * x)));

// What is taken as likely beforehand, in units of the stronger bend: what the fourth power of the
// distance may still do to the height, how fast curvature changes along the surface, and how much it
// may jump at the edge. They only matter where the points leave room for doubt.
const HIGHER = 0.05;
const CHANGE = 0.5;
const JUMP = 1;
const UNKNOWNS = 12;
/** A row of the system: the unknowns and the right side. */
const WIDE = UNKNOWNS + 1;
/** Share of the bend over the patch that is always left as doubt. */
const PATCH_DOUBT = 0.1;

/**
 * The tip of the points `beyond` against the points `before`, about the line through o along `along`.
 * In the frame of the tangent plane, turned to the main bends, each bend is a circle, zx and zy high,
 * and z = zx + zy + G zx zy to the order that matters here. With G free this holds for spheres, round
 * cylinders and rings (a torus, inside or outside), so coarse meshes of round shapes and smooth
 * saddles give no false crease. The small terms and the tip itself are taken from the previous round,
 * which keeps every round a linear fit.
 */
export function kinkAt(o: Vec3, before: readonly Vec3[], beyond: readonly Vec3[], up: Vec3, along: Vec3, outward: Vec3): Crease {
  const near = before.map((q) => sub(q, o)), far = beyond.map((q) => sub(q, o));
  const size = [...near, ...far].reduce((s, d) => s + length(d), 0) / (near.length + far.length || 1);
  const hopeless: Crease = { angle: 0, error: 180 };
  if (!(size > 0) || !near.length || !far.length) return hopeless;
  let n = up, a = 0, c = 0, tip = 0;
  let t1 = outward;
  for (let round = 0; ; round++) {
    t1 = unit(sub(t1, scale(n, dot(t1, n))));
    const t2 = cross(n, t1), strong = Math.max(Math.abs(a), Math.abs(c), 1e-3);
    const cs = Math.cos(tip), sn = Math.sin(tip);
    const A = new Float64Array(UNKNOWNS * WIDE);
    const kept: { row: number[]; w: number }[] = [];
    const put = (d: Vec3, isFar: boolean): void => {
      const x = dot(d, t1) / size, y = dot(d, t2) / size, z = dot(d, n) / size, flat = x * x + y * y;
      if (flat < 1e-9) return;
      const zx = rise(a, x), zy = rise(c, y), s = isFar ? Math.max(0, dot(d, outward) / size) : 0;
      const row = [
        x, y, (x * x) / 2, x * y, (y * y) / 2, (x * x * x) / 6, (x * x * y) / 2, (x * y * y) / 2, (y * y * y) / 6,
        zx * zy, s, (s * s) / 2, z - (zx - (a * x * x) / 2) - (zy - (c * y * y) / 2),
      ];
      const off = HIGHER * strong ** 3 * flat * flat + 1e-7 * Math.sqrt(flat);
      const w = 1 / (off * off);
      kept.push({ row, w });
      for (let i = 0, k = 0; i < UNKNOWNS; i++) { const f = w * row[i]; for (let j = 0; j < WIDE; j++, k++) A[k] += f * row[j]; }
    };
    for (const d of near) put(d, false);
    // Undo the tip found so far; what the fit still finds is added to it.
    for (const d of far) {
      const w = cross(along, d), e = dot(along, d);
      put([0, 1, 2].map((k) => d[k] * cs - w[k] * sn + along[k] * e * (1 - cs)) as unknown as Vec3, true);
    }
    const change = CHANGE * strong * strong;
    const spread = [1e3, 1e3, 10, 10, 10, change, change, change, change, strong, 1e3, JUMP * strong];
    for (let i = 0; i < UNKNOWNS; i++) A[i * WIDE + i] += 1 / spread[i] ** 2;
    const weaker = Math.abs(a) < Math.abs(c) ? a : c;
    A[9 * WIDE + UNKNOWNS] += weaker / strong ** 2;
    const s = solve(A);
    if (!s) return hopeless;

    // Height grows towards `outward` when the far side is turned up; the axis `along` may point either way.
    const sense = dot(cross(along, outward), up) < 0 ? -1 : 1;
    const step = sense * Math.atan(s[10]);
    n = unit(sub(n, add(scale(t1, s[0]), scale(t2, s[1]))));
    // Turn to the main bends for the next round.
    const turn = Math.atan2(2 * s[3], s[2] - s[4]) / 2, ct = Math.cos(turn), st = Math.sin(turn);
    const middle = (s[2] + s[4]) / 2, wide = Math.hypot((s[2] - s[4]) / 2, s[3]);
    const moved = Math.abs(s[0]) + Math.abs(s[1]) + Math.abs(step) + Math.abs(middle + wide - a) + Math.abs(middle - wide - c);
    t1 = add(scale(t1, ct), scale(t2, st));
    // Damped once it circles, which it can on shapes far from any of the above.
    const keep = round < 15 ? 0 : 0.5;
    tip += step * (1 - keep);
    a = (middle + wide) * (1 - keep) + a * keep;
    c = (middle - wide) * (1 - keep) + c * keep;
    if (moved > 1e-9 && round < 50) continue;
    if (!(moved < 1e-3) || Math.abs(tip) > 2) return hopeless; // it never settled

    for (let i = 0; i < UNKNOWNS; i++) A[i * WIDE + UNKNOWNS] = i === 10 ? 1 : 0;
    const v = solve(A);
    let misfit = 0;
    for (const { row, w } of kept) misfit += w * (row.slice(0, UNKNOWNS).reduce((x, y, i) => x + y * s[i], 0) - row[UNKNOWNS]) ** 2;
    for (const i of [5, 6, 7, 8, 11]) misfit += (s[i] / spread[i]) ** 2;
    misfit /= Math.max(1, kept.length + 5 - UNKNOWNS); // the five limits just added count as points
    // How much the surface bends over the patch, in degrees: the more, the less a fit can promise.
    const bend = (Math.max(Math.abs(a), Math.abs(c)) * 180) / Math.PI;
    return { angle: (Math.abs(tip) * 180) / Math.PI, error: v ? (2 * Math.sqrt(Math.max(0, v[10]) * misfit) * 180) / Math.PI + PATCH_DOUBT * bend : 180 };
  }
}

/** Gaussian elimination with pivoting on UNKNOWNS rows of WIDE numbers. The input is left as it is. */
function solve(system: Float64Array): number[] | null {
  const A = system.slice(), n = UNKNOWNS, at = Array.from({ length: n }, (_, i) => i * WIDE);
  for (let c = 0; c < n; c++) {
    let best = c;
    for (let r = c + 1; r < n; r++) if (Math.abs(A[at[r] + c]) > Math.abs(A[at[best] + c])) best = r;
    const top = at[best];
    at[best] = at[c];
    at[c] = top;
    if (!(Math.abs(A[top + c]) > 1e-300)) return null;
    for (let r = c + 1; r < n; r++) {
      const row = at[r], f = A[row + c] / A[top + c];
      for (let j = c; j <= n; j++) A[row + j] -= f * A[top + j];
    }
  }
  const x = new Array<number>(n).fill(0);
  for (let r = n - 1; r >= 0; r--) {
    let s = A[at[r] + n];
    for (let j = r + 1; j < n; j++) s -= A[at[r] + j] * x[j];
    x[r] = s / A[at[r] + r];
  }
  return x.every(Number.isFinite) ? x : null;
}
