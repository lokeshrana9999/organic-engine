// The smooth strip that takes the place of the crease: a grid laid along the seam.
//
// Each column starts on the seam and walks straight out over both exact surfaces. Where it has gone
// `reach` mm the blend begins, and a curve of degree five runs from there to the same place on the other
// side. It leaves each surface with that surface's own direction and bend, so neither the slope nor
// the curvature jumps where the blend ends. A few more rows follow on the surfaces themselves, wider and
// wider, until they are about as coarse as the mesh they have to meet.
import type { Vec3 } from '../contract/types.ts';
import { principal } from '../math/curvature.ts';
import { add, angle, combine, cross, dist, dot, len, mad, mul, reject, sub, unit } from '../math/vec.ts';
import type { Seam } from './seam.ts';
import type { Shape, Spot } from './shape.ts';

export interface Node {
  p: Vec3;
  normal: Vec3;
  /** Set on the surface of a part: its address, or both where two charts meet. None on the blend. */
  spots: Spot[];
  bend: number;
}

export interface Strip {
  /** Rows from the outermost on side a to the outermost on side b, each once round the seam. */
  rows: Node[][];
  /** The row where side a ends and side b begins. */
  middle: number;
}

/** Most the seam may turn, or either surface along it, from one column to the next. */
const COLUMN_TURN = (12 * Math.PI) / 180;
/** Columns are at most this share of the mesh's edge apart. */
const COLUMN_STEP = 0.6;
/** Most the blend may turn from one row to the next, and the longest row in shares of the reach. */
const ROW_TURN = (7 * Math.PI) / 180, ROW_STEP = 0.25;
/** Steps of a walk, in shares of the reach. */
const WALK = 1 / 12;
/** How much wider each row beyond the blend is than the one before, and how many there are. */
const GROWTH = 1.6, FEWEST = 2, MOST = 5;
/** Handles of the curve in shares of the reach, for a blend that hardly turns. Close to the least possible peak of curvature. */
const HANDLE = 0.36;
/** Columns over which a shift is spread that lays a column on the border of a chart. */
const SPREAD = 5;
const SAMPLES = 48;

/** A side of the blend's curve: where it starts, where to and how it bends there. */
interface End {
  spot: Spot;
  way: Vec3;
  bend: Vec3;
}

/** Where one row of a side runs: a distance along the seam per column, and the columns that lie on a border. */
interface Line {
  t: number[];
  pins: Map<number, [Spot, Spot]>;
}

/** Undefined where a place on the surfaces cannot be found or the strip folds. `reach` is how far the blend goes, `edge` the mesh's. */
export function layStrip(seam: Seam, shapes: readonly [Shape, Shape], reach: number, edge: number): Strip | undefined {
  const base = seam.columns(COLUMN_STEP * edge, COLUMN_TURN), n = base.length, step = WALK * reach;
  const next = (i: number): number => (i + 1) % n, previous = (i: number): number => (i + n - 1) % n;

  const start = (side: number, t: number): { from: Spot; way: Vec3 } | undefined => {
    const c = seam.at(t);
    if (!c) return undefined;
    const [own, other] = side ? [c.b, c.a] : [c.a, c.b];
    return { from: own, way: reject(other.s.normal, own.s.normal) };
  };
  const placeAt = (side: number, t: number, far: number): Spot | undefined => {
    const s = start(side, t);
    return s && shapes[side].walk(s.from, s.way, [far], step)?.[0].spot;
  };
  const endAt = (side: number, t: number): End | undefined => {
    const s = start(side, t), d = reach / 20, w = s && shapes[side].walk(s.from, s.way, [reach - d, reach, reach + d], step);
    if (!w) return undefined;
    const [x, y, z] = w.map((q) => q.spot.s.point);
    return { spot: w[1].spot, way: mul(w[1].way, -1), bend: mul(combine(1, x, -2, y, 1, z), 1 / (d * d)) };
  };

  /** The places of one row, with a column shifted onto every border the row crosses, so that no triangle spans two charts. */
  const lineUp = (side: number, far: number, like?: Line): { line: Line; spots: Spot[] } | undefined => {
    const shape = shapes[side], plain = base.map((t) => placeAt(side, t, far));
    if (plain.includes(undefined)) return undefined;
    const spots = plain as Spot[], pins = new Map<number, { t: number; at: [Spot, Spot] }>();
    for (let i = 0; i < n; i++) {
      const j = next(i), span = (base[j] - base[i] + seam.length) % seam.length;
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
    const keys = [...pins.keys()].sort((x, y) => x - y);
    const t = base.map((own, i) => {
      if (!keys.length) return own;
      const after = keys.find((k) => k >= i) ?? keys[0], before = keys.findLast((k) => k <= i) ?? keys[keys.length - 1];
      const gap = (after - before + n) % n || n, wide = Math.min(SPREAD, gap);
      const share = (d: number): number => (d >= wide ? 0 : Math.cos((Math.PI * d) / (2 * wide)) ** 2);
      const from = share((i - before + n) % n) * (pins.get(before) as { t: number }).t, to = share((after - i + n) % n) * (pins.get(after) as { t: number }).t;
      return own + (after === before && i === after ? from : from + to);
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

  // The curves, and beside each one two more a little to either side, for slope and bend along the seam.
  const edges = [lineUp(0, reach), lineUp(1, reach)];
  if (!edges[0] || !edges[1]) return undefined;
  const lines = edges.map((e) => (e as { line: Line }).line), aside = 2e-3 * seam.length;
  const curves: { own: Curve; back: Curve; ahead: Curve }[] = [];
  for (let i = 0; i < n; i++) {
    // Where the columns are shifted differently on the two sides, a step aside is not equally long on both.
    const pace = lines.map(({ t }) => wrapped(t[next(i)] - t[previous(i)], seam.length)), mean = (pace[0] + pace[1]) / 2;
    const made = [0, -1, 1].map((k) => {
      const [a, b] = [0, 1].map((side) => endAt(side, lines[side].t[i] + (k * aside * pace[side]) / mean));
      return a && b && curveOf(a, b, reach);
    });
    if (made.includes(undefined)) return undefined;
    const [own, back, ahead] = made as Curve[];
    curves.push({ own, back, ahead });
  }
  // Rows by how far each curve has turned and gone, as many for all as the most demanding one needs.
  const measures = curves.map(({ own }) => {
    const sum = [0];
    let last = curveAt(own, 0);
    for (let k = 1; k <= SAMPLES; k++) {
      const here = curveAt(own, k / SAMPLES);
      sum.push(sum[k - 1] + Math.hypot(angle(last.d1, here.d1) / ROW_TURN, dist(last.p, here.p) / (ROW_STEP * reach)));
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
      const c = curveAt(own, at), x = curveAt(back, at), y = curveAt(ahead, at);
      const along = mul(sub(y.p, x.p), 1 / (2 * aside)), normal = unit(cross(c.d1, along));
      // Turned over: the reach is too long for how the seam bends.
      if (!(dot(normal, add(own.a.spot.s.normal, own.b.spot.s.normal)) > 0)) return undefined;
      const mixed = mul(sub(y.d1, x.d1), 1 / (2 * aside)), round = mul(combine(1, x.p, -2, c.p, 1, y.p), 1 / (aside * aside));
      inner[r - 1].push({ p: c.p, normal, spots: [], bend: Math.max(0, principal(c.d1, along, dot(c.d2, normal), dot(mixed, normal), dot(round, normal))[0]) });
      if (r === 1) first += dist(c.p, own.a.spot.s.point) / n;
    }
  }

  // The rows beyond the blend, starting as wide as its last ones.
  const beyond: number[] = [];
  for (let far = reach, wide = first; beyond.length < MOST && (beyond.length < FEWEST || wide < COLUMN_STEP * edge); wide *= GROWTH) beyond.push(far += wide);
  const [outerA, outerB] = [0, 1].map((side) => {
    const out: Node[][] = [];
    let like = lines[side];
    for (const far of beyond) {
      const row = lineUp(side, far, like);
      if (!row) return undefined;
      out.push(nodes(row));
      like = row.line;
    }
    return out;
  });
  if (!outerA || !outerB) return undefined;
  const rows = [...outerA.reverse(), nodes(edges[0]), ...inner, nodes(edges[1]), ...outerB];
  return { rows, middle: beyond.length + Math.round(count / 2) };
}

/** Distance x along a closed curve as the shortest way there, forwards or backwards. */
const wrapped = (x: number, length: number): number => x - length * Math.round(x / length);

interface Curve {
  a: End;
  b: End;
  control: readonly Vec3[];
}

function curveOf(a: End, b: End, reach: number): Curve {
  // The sharper the blend turns, the shorter the handles, or its middle would come to a point.
  const h = HANDLE * reach * Math.sqrt(Math.max(1e-4, Math.cos(angle(a.way, mul(b.way, -1)) / 2)));
  const second = (e: End): Vec3 => mad(mad(e.spot.s.point, e.way, 2 * h), e.bend, 1.25 * h * h);
  return { a, b, control: [a.spot.s.point, mad(a.spot.s.point, a.way, h), second(a), second(b), mad(b.spot.s.point, b.way, h), b.spot.s.point] };
}

/** Place and first two derivatives, by repeated halving of the control polygon. */
function curveAt({ control }: Curve, t: number): { p: Vec3; d1: Vec3; d2: Vec3 } {
  let q = control.slice();
  while (q.length > 3) q = q.slice(1).map((x, i) => mad(q[i], sub(x, q[i]), t));
  const d2 = mul(combine(1, q[0], -2, q[1], 1, q[2]), 20), x = mad(q[0], sub(q[1], q[0]), t), y = mad(q[1], sub(q[2], q[1]), t);
  return { p: mad(x, sub(y, x), t), d1: mul(sub(y, x), 5), d2 };
}

/** Least distance between two neighbouring rows, over all columns. */
export const thinnest = (rows: readonly Node[][]): number => rows.slice(1).reduce((m, row, r) => row.reduce((x, v, i) => Math.min(x, len(sub(v.p, rows[r][i].p))), m), Infinity);
