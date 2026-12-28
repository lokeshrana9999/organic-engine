// The smooth strip that takes the place of the crease: a grid laid along the seam.
//
// Each column starts on the seam at C and has two legs: walks of `reach` mm straight out over the exact
// surfaces, A(s) and B(s). The blend between their far ends is the sum of both legs,
//
//   X = A(reach f(q)) + B(reach f(1 - q)) - C,   q from 0 to 1,   f falling from 1 to 0,
//
// where f is a curve of degree five whose first two derivatives vanish with it. So near either end one leg stands
// still and the blend is that surface itself: slope and curvature run on without a jump. Between columns it is as
// smooth as the legs are, also where a shape changes its bend at once, as the flat of a leaf does at its rim;
// a curve drawn from the ends of the legs alone would be creased there. A few more rows follow on the surfaces
// themselves, wider and wider, until they are about as coarse as the mesh they have to meet.
import type { SurfacePoint, Vec3 } from '../contract/types.ts';
import { principal } from '../math/curvature.ts';
import { add, angle, combine, cross, dist, dot, len, mad, mul, reject, sub, unit } from '../math/vec.ts';
import type { Limit, Seam } from './seam.ts';
import type { Shape, Spot } from './shape.ts';

export interface Node {
  p: Vec3;
  normal: Vec3;
  /** Set on the surface of a part: its address, or both where two charts meet. None on the blend. */
  spots: Spot[];
  bend: number;
  /** How it bends towards its back, at least 0. On the blend only. */
  back?: number;
}

export interface Strip {
  /** Rows from the outermost on side a to the outermost on side b, each once round the seam. */
  rows: Node[][];
  /** The row where side a ends and side b begins. */
  middle: number;
  /** The last row on the surface of side a, and the first on that of side b. What lies between is blended. */
  blend: readonly [number, number];
  /** For an even round: any place of it, by shares of the way along the seam and across. */
  place?: (u: number, v: number) => SurfacePoint;
}

/** Most the surface may turn from one column to the next, and how often the strip is laid at most to get there. */
const COLUMN_TURN = (12 * Math.PI) / 180, ROUNDS = 4;
/** Columns are at most this share of the mesh's edge apart. */
const COLUMN_STEP = 0.6;
/** Most the blend may turn from one row to the next, and the longest row in shares of the reach. */
const ROW_TURN = (7 * Math.PI) / 180, EVEN_TURN = (10 * Math.PI) / 180, ROW_STEP = 0.25;
/** Steps of a leg. */
const STEPS = 12;
/**
 * How much wider each row beyond the blend is than the one before, how far they go at least, in shares of the seam's radius, and
 * how many there are at most. Next to the join the mesh stays regular: irregular facets cannot be told from a crease.
 * An even round has addresses and is no join, so there the rows need only grow to the size of the mesh.
 */
const GROWTH = 1.6, REGULAR = 0.6, MOST = 12;
/** How fast f sets out, for a blend that hardly turns. Close to the least possible peak of curvature. */
const HANDLE = 0.36;
/** Columns over which a shift is spread that lays a column on the border of a chart. */
const SPREAD = 5;
const SAMPLES = 48;
/** How far along the seam to either side the ways out are evened out, in shares of the reach. */
const EVEN = 0.4;
/** Length of the mean way out below which a side counts as a hole in something large, and above which as slender. */
const SPOKES = 0.3, SLENDER = 0.6;
/** From this mean cosine between that way and the normals on, a wall is a funnel. */
const FUNNEL = 0.3;
/** Least a column sets out away from the seam, as a cosine. */
const LEAST_OUT = 0.4;

/** A walk out over one surface in even steps from the seam: places, and the direction of travel there. */
interface Leg {
  end: Spot;
  p: Vec3[];
  way: Vec3[];
}

/** Where one row of a side runs: a distance along the seam per column, and the columns that lie on a border. */
interface Line {
  t: readonly number[];
  pins: Map<number, [Spot, Spot]>;
}

type Ways = readonly [(t: number) => Vec3, (t: number) => Vec3];

/** What does not depend on where the columns are: the legs by side, and how fast f sets out. */
interface Plan {
  legAt(side: number, t: number): Leg | undefined;
  handle(t: number): readonly number[];
  /** The exact surface of an even round. Then it has addresses, in the chart of this number. */
  round?: { chart: number; place(u: number, v: number): SurfacePoint };
}

/**
 * Undefined where a place on the surfaces cannot be found or the strip folds. `reach` is how far the blend goes, `edge` the
 * mesh's. Between two bends of the seam the blend can turn faster than the seam and both surfaces do, so the
 * strip is laid, looked at, and laid again with columns closer together where it turned too much.
 */
export function layStrip(seam: Seam, shapes: readonly [Shape, Shape], reach: number, edge: number, /** How far the rows on side b may go. */ room = Infinity, /** An even round in place of the blend whose bend sets in gently: tighter nowhere, so that it needs the least room. It is a surface with addresses, in the chart of this number. */ chart?: number): Strip | undefined {
  if (reach > room) return undefined;
  const ways = waysOut(seam, EVEN * reach, chart !== undefined);
  if (!ways) return undefined;
  const stops = Array.from({ length: STEPS }, (_, i) => ((i + 1) * reach) / STEPS);
  const legs = new Map<string, Leg>();
  const legAt = (side: number, t: number): Leg | undefined => {
    const key = `${side},${t}`, known = legs.get(key);
    if (known) return known;
    const c = seam.at(t), from = c && (side ? c.b : c.a), way = ways[side](t), w = from && shapes[side].walk(from, way, stops, reach / STEPS);
    const leg = w && { end: w[STEPS - 1].spot, p: [from.s.point, ...w.map((x) => x.spot.s.point)], way: [unit(reject(way, from.s.normal)), ...w.map((x) => x.way)] };
    if (leg) legs.set(key, leg);
    return leg;
  };
  // The sharper the blend turns, the slower f sets out, or its middle would come to a point.
  const handle = evenedOut(seam, EVEN * reach, (t) => {
    const a = legAt(0, t), b = legAt(1, t);
    return a && b && [HANDLE * Math.sqrt(Math.max(1e-4, Math.sin(angle(a.way[STEPS], b.way[STEPS]) / 2)))];
  });
  if (!handle) return undefined;
  const even = chart === undefined ? undefined : { chart, place: roundOf(seam, legAt, reach) };
  let limits: Limit[] = [];
  for (let round = 1; ; round++) {
    const base = seam.columns(COLUMN_STEP * edge, COLUMN_TURN, limits), strip = layColumns(base, seam, shapes, { legAt, handle, ...(even ? { round: even } : {}) }, reach, edge, room);
    if (!strip || round === ROUNDS) return strip;
    const turns = base.map((_, i) => strip.rows.reduce((m, row) => Math.max(m, angle(row[i].normal, row[(i + 1) % row.length].normal)), 0));
    if (Math.max(...turns) <= 1.1 * COLUMN_TURN) return strip;
    limits = [...limits, ...base.map((from, i) => {
      const wide = wrapped(base[(i + 1) % base.length] - from, seam.length);
      return { from, to: from + wide, step: (wide * COLUMN_TURN) / Math.max(turns[i], 1e-9) };
    })];
  }
}

function layColumns(base: readonly number[], seam: Seam, shapes: readonly [Shape, Shape], plan: Plan, reach: number, edge: number, room: number): Strip | undefined {
  const n = base.length, step = reach / STEPS, { legAt, handle, round } = plan, even = !!round, rowTurn = even ? EVEN_TURN : ROW_TURN;
  const next = (i: number): number => (i + 1) % n, previous = (i: number): number => (i + n - 1) % n;

  /** Where each column has got to. Rows are laid from the blend outwards, so a walk mostly goes on where it stopped. */
  const walked = new Map<string, { spot: Spot; way: Vec3; far: number }>();
  const placeAt = (side: number, t: number, far: number): Spot | undefined => {
    const key = `${side},${t}`, leg = walked.has(key) ? undefined : legAt(side, t);
    const from = walked.get(key) ?? (leg && { spot: leg.end, way: leg.way[STEPS], far: reach });
    if (!from) return undefined;
    const to = far > from.far ? shapes[side].walk(from.spot, from.way, [far - from.far], step)?.[0] : from;
    if (to) walked.set(key, { ...to, far });
    return to?.spot;
  };

  /** The places of one row, with a column shifted onto every border the row crosses, so that no triangle spans two charts. */
  const lineUp = (side: number, far: number, like?: Line): { line: Line; spots: Spot[] } | undefined => {
    const shape = shapes[side], plain = base.map((t) => placeAt(side, t, far));
    if (plain.includes(undefined)) return undefined;
    const spots = plain as Spot[], pins = new Map<number, { t: number; at: [Spot, Spot] }>();
    for (let i = 0; i < n; i++) {
      const j = next(i), span = wrapped(base[j] - base[i], seam.length);
      if (shape.sameSheet(spots[i], spots[j])) continue;
      const rough = shape.leaving(spots[i], spots[j], (k) => placeAt(side, base[i] + k * span, far), 16);
      const at = rough && shape.border(rough.before, rough.after);
      if (!at) return undefined;
      // The column nearest to it, or the one the border already follows further in.
      let k = rough.share < 0.5 ? i : j;
      if (like) for (const c of like.pins.keys()) if (Math.min((c - k + n) % n, (k - c + n) % n) <= 2) k = c;
      if (pins.has(k)) k = k === i ? j : i;
      if (!pins.has(k)) pins.set(k, { t: wrapped(base[i] + rough.share * span - base[k], seam.length), at: [at.before, at.after] });
    }
    const keys = [...pins.keys()].sort((x, y) => x - y), shift = (k: number): number => (pins.get(k) as { t: number }).t;
    const t = base.map((own, i) => {
      if (!keys.length) return own;
      if (pins.has(i)) return own + shift(i);
      const after = keys.find((k) => k > i) ?? keys[0], before = keys.findLast((k) => k < i) ?? keys[keys.length - 1];
      const wide = Math.min(SPREAD, (after - before + n) % n || n);
      const share = (d: number): number => (d >= wide ? 0 : Math.cos((Math.PI * d) / (2 * wide)) ** 2);
      return own + share((i - before + n) % n) * shift(before) + share((after - i + n) % n) * shift(after);
    });
    const even = t.every((x, i) => wrapped(t[next(i)] - x, seam.length) > 0.3 * wrapped(base[next(i)] - base[i], seam.length));
    // Where a border runs across the columns there is no lining up; the triangles are split along it later.
    const line: Line = even ? { t, pins: new Map([...pins].map(([k, p]) => [k, p.at])) } : { t: base, pins: new Map() };
    const placed = line.t.map((x, i) => line.pins.get(i)?.[0] ?? (x === base[i] ? spots[i] : placeAt(side, x, far)));
    return placed.includes(undefined) ? undefined : { line, spots: placed as Spot[] };
  };
  const nodes = ({ line, spots }: { line: Line; spots: Spot[] }): Node[] => spots.map((s, i) => ({
    p: s.s.point, normal: s.s.normal, spots: line.pins.get(i) ?? [s], bend: Math.max(0, s.s.curvature[0]),
  }));

  const edgeA = lineUp(0, reach), edgeB = lineUp(1, reach);
  if (!edgeA || !edgeB) return undefined;

  // The curves, and beside each one two more a little to either side, for slope and bend along the seam.
  const lines = [edgeA.line, edgeB.line], aside = 2e-3 * seam.length;
  const curves: { own: Curve; back: Curve; ahead: Curve }[] = [];
  for (let i = 0; i < n; i++) {
    // Where the columns are shifted differently on the two sides, a step aside is not equally long on both.
    const pace = lines.map(({ t }) => wrapped(t[next(i)] - t[previous(i)], seam.length)), mean = (pace[0] + pace[1]) / 2;
    const made = [0, -1, 1].map((k): Curve | undefined => {
      const [ta, tb] = even ? [base[i] + k * aside, base[i] + k * aside] : lines.map(({ t }, side) => t[i] + (k * aside * pace[side]) / mean), a = legAt(0, ta), b = legAt(1, tb);
      if (!a || !b) return undefined;
      const apart = wrapped(ta - tb, seam.length);
      // What comes off the sum is the foot of the leg that stands still, changing over in between.
      const between = Math.abs(apart) < 1e-12 ? undefined : arcOf(seam, tb, apart);
      const foot = (q: number): Vec3 => between?.(q * q * q * (10 - 15 * q + 6 * q * q)) ?? a.p[0];
      return { a, b, reach, foot, handle: handle(tb + apart / 2)[0], even };
    });
    if (made.includes(undefined)) return undefined;
    const [own, back, ahead] = made as Curve[];
    curves.push({ own, back, ahead });
  }
  // Rows by how far each curve and the surface under it have turned and gone, as many for all as the most demanding one needs.
  const measures = curves.map(({ own, back, ahead }) => {
    const at = (q: number) => {
      const c = curveAt(own, q);
      return { ...c, normal: unit(cross(c.d1, sub(curveAt(ahead, q).p, curveAt(back, q).p))) };
    };
    const sum = [0];
    let last = at(0);
    for (let k = 1; k <= SAMPLES; k++) {
      const here = at(k / SAMPLES), turn = Math.max(angle(last.d1, here.d1), angle(last.normal, here.normal));
      sum.push(sum[k - 1] + Math.hypot(turn / rowTurn, dist(last.p, here.p) / (ROW_STEP * reach)));
      last = here;
    }
    return sum;
  });
  const count = Math.max(6, Math.ceil(Math.max(...measures.map((m) => m[SAMPLES]))));
  const inner: Node[][] = Array.from({ length: count - 1 }, () => []);
  let first = 0;
  for (let i = 0; i < n; i++) {
    const { own, back, ahead } = curves[i], sum = measures[i];
    for (let r = 1, k = 0; r < count; r++) {
      const want = (sum[SAMPLES] * r) / count;
      while (sum[k + 1] <= want) k++;
      const at = (k + (want - sum[k]) / (sum[k + 1] - sum[k])) / SAMPLES;
      if (round) {
        const u = Math.min(1, Math.max(0, base[i] / seam.length)), s = round.place(u, at);
        if (!(dot(s.normal, add(own.a.end.s.normal, own.b.end.s.normal)) > 0)) return undefined;
        inner[r - 1].push({ p: s.point, normal: s.normal, spots: [{ chart: round.chart, u, v: at, s }], bend: Math.max(0, s.curvature[0]) });
        if (r === 1) first += dist(s.point, own.a.end.s.point) / n;
        continue;
      }
      const c = curveAt(own, at), x = curveAt(back, at), y = curveAt(ahead, at);
      const along = mul(sub(y.p, x.p), 1 / (2 * aside)), normal = unit(cross(c.d1, along));
      // Turned over: the reach is too long for how the seam bends.
      if (!(dot(normal, add(own.a.end.s.normal, own.b.end.s.normal)) > 0)) return undefined;
      const mixed = mul(sub(y.d1, x.d1), 1 / (2 * aside)), second = mul(combine(1, x.p, -2, c.p, 1, y.p), 1 / (aside * aside));
      const [lo, hi] = [Math.max(0, at - 1e-3), Math.min(1, at + 1e-3)], across = mul(sub(curveAt(own, hi).d1, curveAt(own, lo).d1), 1 / (hi - lo));
      const [most, least] = principal(c.d1, along, dot(across, normal), dot(mixed, normal), dot(second, normal));
      inner[r - 1].push({ p: c.p, normal, spots: [], bend: Math.max(0, most), back: Math.max(0, -least) });
      if (r === 1) first += dist(c.p, own.a.end.s.point) / n;
    }
  }

  // The rows beyond the blend, starting as wide as its last ones.
  const beyond: number[] = [];
  for (let far = reach, wide = first; beyond.length < MOST && (far < reach + (even ? 0 : REGULAR * seam.radius) || wide < COLUMN_STEP * edge); wide = Math.min(wide * GROWTH, Math.max(first, COLUMN_STEP * edge))) beyond.push(far += wide);
  const [outerA, outerB] = lines.map((line, side) => {
    const out: Node[][] = [];
    let like = line;
    for (const far of beyond) {
      if (side && far > room) break;
      const row = lineUp(side, far, like);
      if (!row) return undefined;
      out.push(nodes(row));
      like = row.line;
    }
    return out;
  });
  if (!outerA || !outerB) return undefined;
  return { rows: [...outerA.reverse(), nodes(edgeA), ...inner, nodes(edgeB), ...outerB], middle: beyond.length + (even ? 0 : Math.round(count / 2)), blend: [beyond.length, beyond.length + count], ...(round ? { place: round.place } : {}) };
}

/** Any place of an even round between two legs that set out at the same place of the seam. */
function roundOf(seam: Seam, legAt: Plan['legAt'], reach: number): (u: number, v: number) => SurfacePoint {
  const curve = (t: number): Curve => {
    const at = t - seam.length * Math.floor(t / seam.length), a = legAt(0, at), b = legAt(1, at);
    if (!a || !b) throw new Error('A place on a rounding was asked for that the rounding does not have.');
    return { a, b, reach, foot: () => a.p[0], handle: 0, even: true };
  };
  return (u, v) => {
    const t = u * seam.length, aside = 2e-3 * seam.length, own = curve(t), back = curve(t - aside), ahead = curve(t + aside), c = curveAt(own, v), x = curveAt(back, v), y = curveAt(ahead, v);
    const along = mul(sub(y.p, x.p), 1 / (2 * aside)), normal = unit(cross(c.d1, along)), [lo, hi] = [Math.max(0, v - 1e-3), Math.min(1, v + 1e-3)];
    const across = mul(sub(curveAt(own, hi).d1, curveAt(own, lo).d1), 1 / (hi - lo)), mixed = mul(sub(y.d1, x.d1), 1 / (2 * aside)), second = mul(combine(1, x.p, -2, c.p, 1, y.p), 1 / (aside * aside));
    return { point: c.p, normal, du: mul(along, seam.length), dv: c.d1, curvature: principal(c.d1, along, dot(across, normal), dot(mixed, normal), dot(second, normal)) };
  };
}

/** Where the places on the seam lie that stand for a short piece of it, in shares of the piece: dense at the ends, as such places have to. */
const KNOTS = Array.from({ length: 7 }, (_, i) => (1 - Math.cos((Math.PI * i) / 6)) / 2);
const WEIGHTS = KNOTS.map((x, i) => 1 / KNOTS.reduce((w, y, j) => (j === i ? w : w * (x - y)), 1));

/**
 * The piece of the seam from `from` over `wide` mm, by shares of it. It is asked for hundreds of times a column, and finding a
 * place on both surfaces is slow, so it is a polynomial through a few of them.
 */
function arcOf(seam: Seam, from: number, wide: number): ((share: number) => Vec3) | undefined {
  const places = KNOTS.map((k) => seam.at(from + k * wide)?.p);
  if (places.includes(undefined)) return undefined;
  return (share) => {
    let sum: Vec3 = [0, 0, 0], all = 0;
    for (let i = 0; i < KNOTS.length; i++) {
      const d = share - KNOTS[i], p = places[i] as Vec3;
      if (Math.abs(d) < 1e-15) return p;
      const w = WEIGHTS[i] / d;
      sum = mad(sum, p, w);
      all += w;
    }
    return mul(sum, 1 / all);
  };
}

/** Distance x along a closed curve as the shortest way there, forwards or backwards. */
const wrapped = (x: number, length: number): number => x - length * Math.round(x / length);

/** Numbers that belong to places along the seam, each the mean over `wide` mm to either side. Undefined where one is missing. */
function evenedOut<T extends readonly number[]>(seam: Seam, wide: number, at: (t: number) => T | undefined): ((t: number) => T) | undefined {
  const count = Math.max(8, Math.ceil((6 * seam.length) / wide)), gap = seam.length / count, known: T[] = [], far = Math.max(wide, 1.5 * gap);
  for (let i = 0; i < count; i++) {
    const x = at(i * gap);
    if (!x) return undefined;
    known.push(x);
  }
  return (t) => {
    const sum = known[0].map(() => 0);
    let all = 0;
    for (let i = Math.ceil((t - far) / gap); i * gap < t + far; i++) {
      const w = Math.cos((Math.PI * (i * gap - t)) / (2 * far)) ** 2;
      known[((i % count) + count) % count].forEach((x, d) => { sum[d] += w * x; });
      all += w;
    }
    return sum.map((x) => x / all) as unknown as T;
  };
}

/**
 * How the columns set out on each side. Round a hole in a large side they go straight out from the seam, like spokes. On
 * something slender, such as a branch or the root of a leaf, those ways would wind round it and cross; there they
 * all go the same way, along it. The mean of the straight ways tells the two apart: spokes cancel out. Along it means square
 * to all its normals, as nearly as that goes; the mean way itself leans to one side where the seam is slanted.
 */
function waysOut(seam: Seam, wide: number, opening = false): Ways | undefined {
  const [a, b] = [0, 1].map((side) => {
    const straight = (t: number): Vec3 | undefined => {
      const c = seam.at(t);
      return c && unit(side ? reject(c.a.s.normal, c.b.s.normal) : reject(c.b.s.normal, c.a.s.normal));
    };
    const count = 64;
    let mean: Vec3 = [0, 0, 0];
    const normals: Vec3[] = [];
    for (let i = 0; i < count; i++) {
      const t = (i * seam.length) / count, c = seam.at(t);
      mean = mad(mean, straight(t) ?? [0, 0, 0], 1 / count);
      if (c) normals.push((side ? c.b : c.a).s.normal);
    }
    const x = Math.min(1, Math.max(0, (len(mean) - SPOKES) / (SLENDER - SPOKES))), slender = x * x * (3 - 2 * x), common = slender ? squareTo(normals, mean) : mean;
    // The wall of a funnel has no way along it that is square to all its normals. There the straight ways do not cross.
    const share = opening && side && slender && Math.sqrt(normals.reduce((s, n) => s + dot(n, common) ** 2, 0) / normals.length) > FUNNEL ? 0 : slender;
    return evenedOut(seam, wide, (t) => {
      const own = straight(t);
      if (!own) return undefined;
      const way = combine(1 - share, own, share, common, 0, own), out = dot(way, own);
      return unit(out >= LEAST_OUT ? way : mad(way, own, LEAST_OUT - out));
    });
  });
  return a && b && [a, b];
}

/** The direction most nearly square to all of these, on the side of `near`. */
function squareTo(normals: readonly Vec3[], near: Vec3): Vec3 {
  const row = (d: 0 | 1 | 2): Vec3 => {
    const sum = normals.reduce((s, n) => mad(s, n, n[d] / normals.length), [0, 0, 0] as Vec3);
    return [sum[0] + (d === 0 ? 1e-6 : 0), sum[1] + (d === 1 ? 1e-6 : 0), sum[2] + (d === 2 ? 1e-6 : 0)];
  };
  // Dividing by the matrix of their products again and again leaves the direction in which it is smallest.
  const [a, b, c] = [row(0), row(1), row(2)], x = cross(b, c), y = cross(c, a), z = cross(a, b);
  let way = unit(near);
  for (let i = 0; i < 50; i++) way = unit(combine(way[0], x, way[1], y, way[2], z));
  return dot(way, near) < 0 ? mul(way, -1) : way;
}

interface Curve {
  a: Leg;
  b: Leg;
  reach: number;
  handle: number;
  even: boolean;
  foot(q: number): Vec3;
}

/** Place on a leg at a share of its length, and its derivative by that share. Exact at every step of the walk. */
function legPlace({ p, way }: Leg, reach: number, share: number): { p: Vec3; d: Vec3 } {
  const x = Math.min(1, Math.max(0, share)) * STEPS, i = Math.min(STEPS - 1, Math.floor(x)), t = x - i, u = 1 - t;
  const a = p[i], b = p[i + 1], m = mul(way[i], reach / STEPS), n = mul(way[i + 1], reach / STEPS);
  const at = add(combine(u * u * (1 + 2 * t), a, t * t * (3 - 2 * t), b, 0, a), combine(u * u * t, m, -t * t * u, n, 0, a));
  return { p: at, d: mul(add(combine(-6 * t * u, a, 6 * t * u, b, 0, a), combine(u * (1 - 3 * t), m, t * (3 * t - 2), n, 0, a)), STEPS) };
}

/** Place and derivative of the blend. The control values of f are 1, 1 - k, 1 - 2k, 0, 0, 0. */
function curveAt({ a, b, reach, handle: k, foot, even }: Curve, q: number): { p: Vec3; d1: Vec3 } {
  const f = (t: number): [number, number] => {
    // Legs that go straight out and square to each other make it a quarter of a circle.
    if (even) return [1 - Math.sin((t * Math.PI) / 2), (-Math.PI / 2) * Math.cos((t * Math.PI) / 2)];
    const u = 1 - t;
    return [u ** 3 * (u * u + 5 * (1 - k) * t * u + 10 * (1 - 2 * k) * t * t), -5 * u * u * (k * u * u + 4 * k * t * u + 6 * (1 - 2 * k) * t * t)];
  };
  const [fa, da] = f(q), [fb, db] = f(1 - q), x = legPlace(a, reach, fa), y = legPlace(b, reach, fb);
  const [lo, hi] = [Math.max(0, q - 1e-4), Math.min(1, q + 1e-4)], drift = mul(sub(foot(hi), foot(lo)), 1 / (hi - lo));
  return { p: sub(add(x.p, y.p), foot(q)), d1: combine(da, x.d, -db, y.d, -1, drift) };
}
