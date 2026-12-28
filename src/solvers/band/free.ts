// A band pulled tight over supports that don't lie in one plane. Its middle runs straight in space between them and on each along
// the straightest line of the surface, and the whole is the shortest way for the order and the sides that are asked for.
//
// A line of beads is laid past every support on its side and pulled tight, which says roughly where it lands and leaves. Then the
// places where it lands, the ways it sets off on there and how far it runs are solved together until every straight stretch leaves and
// lands without a corner. Across its middle the band is straight. On a support it faces the surface; between two it turns about its middle.
import type { Carrier, Vec3 } from '../../contract/types.ts';
import { add, combine, cross, dist, dot, len, mad, mul, reject, sub, unit } from '../../math/vec.ts';
import type { Support } from '../strip/obstacle.ts';

/** A support that is passed at `gap` mm by the middle of the band. */
export interface Passed { shape: Carrier; support: Support; side: 'left' | 'right'; gap: number; /** How far it goes round, degrees. */ around?: number }
/** A place of the middle line: the way on, the way across, and by mm how the way turns towards the front, and how the front turns towards the way across. */
export interface Rail { point: Vec3; way: Vec3; across: Vec3; bend: number; twist: number }
export interface Run { length: number; on?: number; /** On a stretch between supports: how far it turns about its middle, radians, and over how many mm. */ turned?: { by: number; over: number }; at(share: number): Rail }

const DEG = Math.PI / 180;
/** Beads of the first line, at least and at most, and rounds of pulling. */
const BEADS = [40, 240] as const, ROUNDS = 600;
/** Steps along a support while its ends are sought, and once they are known. */
const COARSE = 24, FINE = 96;
/** Step of a difference, and how small the corners have to get, radians. */
const NUDGE = 1e-5, STRAIGHT = 1e-9;
/** How far round it goes at first where nothing is said, degrees. */
const AROUND = 90;

interface On { p: Vec3; way: Vec3; out: Vec3 }
/** The place as far off the surface as the band runs, and the way out there. */
const lift = ({ support, gap }: Passed, q: Vec3): { p: Vec3; out: Vec3 } => { const { point, normal } = support.foot(q); return { p: mad(point, normal, gap), out: normal }; };
const onto = (b: Passed, q: Vec3, way: Vec3): On => { const { p, out } = lift(b, q); return { p, way: unit(reject(way, out)), out }; };

/** The straightest line from a place on, as `steps` + 1 places. */
function shoot(b: Passed, from: On, length: number, steps: number): On[] {
  const h = length / steps, e = Math.max(1e-3, 0.02 * b.gap), out = [from];
  const pull = (x: Vec3, t: Vec3): Vec3 => { const n = b.support.foot(x).normal, turn = mul(sub(b.support.foot(mad(x, t, e)).normal, b.support.foot(mad(x, t, -e)).normal), 1 / (2 * e)); return mul(n, -dot(turn, t)); };
  for (let i = 0, { p, way: t } = from; i < steps; i++) {
    const k1 = pull(p, t), t2 = mad(t, k1, h / 2), k2 = pull(mad(p, t, h / 2), t2), t3 = mad(t, k2, h / 2), k3 = pull(mad(p, t2, h / 2), t3), t4 = mad(t, k3, h), k4 = pull(mad(p, t3, h), t4);
    const next = onto(b, mad(p, add(add(t, t4), mul(add(t2, t3), 2)), h / 6), mad(t, add(add(k1, k4), mul(add(k2, k3), 2)), h / 6));
    out.push(next); p = next.p; t = next.way;
  }
  return out;
}

const middleOf = (shape: Carrier): { middle: Vec3; points: Vec3[] } => {
  const { positions: P } = shape.tessellate(Math.max(...shape.charts.flatMap((c) => c.restSize)) / 12), points = Array.from({ length: P.length / 3 }, (_, i): Vec3 => [P[3 * i], P[3 * i + 1], P[3 * i + 2]]);
  return { points, middle: [0, 1, 2].map((k) => (Math.min(...points.map((p) => p[k])) + Math.max(...points.map((p) => p[k]))) / 2) as unknown as Vec3 };
};

/** A line of places that passes every support on its side, not yet tight. */
function around(from: Vec3, to: Vec3, across: Vec3, over: readonly Passed[]): Vec3[] {
  const known = over.map(({ shape }) => middleOf(shape)), stops = [from, ...known.map((k) => k.middle), to], out: Vec3[] = [from];
  let wide = across;
  over.forEach(({ side, gap, around = AROUND }, i) => {
    const m = stops[i + 1], ahead = unit(sub(stops[i + 2], stops[i])), kept = reject(wide, ahead);
    if (len(kept) > 1e-6) wide = unit(kept);
    const past = mul(cross(ahead, wide), side === 'left' ? -1 : 1), reach = 1.1 * gap + Math.max(...known[i].points.map((q) => { const d = sub(q, m), a = dot(d, wide); return Math.hypot(dot(d, ahead), dot(d, past)) * (Math.abs(a) < 2 * gap + 1 ? 1 : 0); }), gap);
    // It comes from behind and goes on ahead, so all it can do beyond passing by is go round whole times.
    const far = AROUND + 360 * Math.floor((around + 120) / 360), steps = Math.max(4, Math.ceil(far / 15));
    for (let k = 0; k <= steps; k++) { const a = (k / steps) * far * DEG - (AROUND / 2) * DEG; out.push(add(m, combine(reach * Math.sin(a), ahead, reach * Math.cos(a), past, 0, wide))); }
  });
  return [...out, to];
}
/** The same line with its places evenly apart. */
function spaced(line: readonly Vec3[], count: number): Vec3[] {
  const at = [0]; for (let i = 1; i < line.length; i++) at.push(at[i - 1] + dist(line[i - 1], line[i]));
  let i = 1;
  return Array.from({ length: count + 1 }, (_, k) => { const s = (k / count) * at.at(-1)!; while (i < line.length - 1 && at[i] < s) i++; const t = (s - at[i - 1]) / Math.max(1e-12, at[i] - at[i - 1]); return mad(line[i - 1], sub(line[i], line[i - 1]), Math.min(1, Math.max(0, t))); });
}

/** Pulls the line tight, and says which places of it lie on which support. */
function tight(start: Vec3[], over: readonly Passed[]): { line: Vec3[]; on: number[] } {
  const total = start.reduce((s, p, i) => (i ? s + dist(p, start[i - 1]) : 0), 0), least = Math.min(...over.map((b) => 2 * b.gap + dist(b.support.foot(start[0]).point, b.support.foot(start.at(-1)!).point)), total / 8);
  let line = spaced(start, Math.min(BEADS[1], Math.max(BEADS[0], Math.ceil((8 * total) / least)))), on = line.map(() => -1);
  const settle = (p: Vec3): { p: Vec3; on: number } => { let held = -1; for (const [k, b] of over.entries()) { const c = b.support.clearance(p); if (c < b.gap) { p = lift(b, p).p; held = k; } } return { p, on: held }; };
  for (let round = 0; round < ROUNDS; round++) {
    let moved = 0;
    for (let j = 1; j + 1 < line.length; j++) { const next = settle(mul(add(line[j - 1], line[j + 1]), 0.5)); moved = Math.max(moved, dist(next.p, line[j])); line[j] = next.p; on[j] = next.on; }
    // What hangs free between two places that are held goes straight there at once.
    for (let j = 1; j + 1 < line.length; j++) if (on[j] < 0) {
      let k = j; while (k + 1 < line.length && on[k] < 0) k++;
      const a = line[j - 1], b = line[k], n = k - j + 1, way = Array.from({ length: n - 1 }, (_, i) => mad(a, sub(b, a), (i + 1) / n));
      if (way.every((p) => over.every((o) => o.support.clearance(p) >= o.gap))) way.forEach((p, i) => { line[j + i] = p; });
      j = k;
    }
    if (round % 40 === 39) line = spaced(line, line.length - 1);
    if (moved < 1e-4 * least) break;
  }
  on = line.map((p) => over.findIndex((b) => b.support.clearance(p) < b.gap + 1e-3 * least));
  return { line, on };
}

/** Solves A x = b by elimination. */
function solve(A: number[][], b: number[]): number[] | undefined {
  const n = b.length;
  for (let c = 0; c < n; c++) {
    let best = c; for (let r = c + 1; r < n; r++) if (Math.abs(A[r][c]) > Math.abs(A[best][c])) best = r;
    if (!(Math.abs(A[best][c]) > 1e-13)) return undefined;
    [A[c], A[best]] = [A[best], A[c]]; [b[c], b[best]] = [b[best], b[c]];
    for (let r = c + 1; r < n; r++) { const f = A[r][c] / A[c][c]; if (f) { for (let k = c; k < n; k++) A[r][k] -= f * A[c][k]; b[r] -= f * b[c]; } }
  }
  for (let r = n - 1; r >= 0; r--) { for (let k = r + 1; k < n; k++) b[r] -= A[r][k] * b[k]; b[r] /= A[r][r]; }
  return b;
}

interface Lands { on: On; length: number }
/** Two ways square to a third. */
const beside = (t: Vec3): [Vec3, Vec3] => { const a = unit(cross(t, Math.abs(t[0]) < 0.6 ? [1, 0, 0] : [0, 1, 0])); return [a, cross(t, a)]; };

export type Way = { runs: Run[]; places: On[][] } | { missed: number; by: number } | { stuck: true };

/** The shortest way from one end to the other. `across` is the way its width runs at the start. */
export function freeWay(from: Vec3, to: Vec3, across: Vec3, over: readonly Passed[], flat: number): Way {
  const { line, on } = tight(around(from, to, across, over), over);
  let lands: Lands[] = [];
  for (let k = 0; k < over.length; k++) {
    const own = on.flatMap((x, j) => (x === k ? [j] : []));
    if (!own.length) return { missed: k, by: Math.min(...line.map((p) => over[k].support.clearance(p))) - over[k].gap };
    const [i, j] = [own[0], own.at(-1)!], length = line.slice(i, j).reduce((s, p, m) => s + dist(p, line[i + m + 1]), 0);
    lands.push({ on: onto(over[k], line[i], sub(line[i + 1] ?? line[i], line[i - 1])), length: Math.max(length, 1e-3) });
  }
  const ends = (list: readonly Lands[]): On[] => list.map(({ on, length }, k) => shoot(over[k], on, length, COARSE).at(-1)!);
  /** How far each straight stretch is off the way it leaves in and the way it lands in. */
  const corners = (list: readonly Lands[], last: readonly On[]): number[] => {
    const out: number[] = [], off = (d: Vec3, t: Vec3): void => { for (const s of beside(t)) out.push(dot(d, s)); };
    for (let k = 0; k <= list.length; k++) { const a = k ? last[k - 1] : undefined, b = list[k]?.on, d = unit(sub(b?.p ?? to, a?.p ?? from)); if (a) off(d, a.way); if (b) off(d, b.way); }
    return out;
  };
  const moved = ({ on: { p, way, out }, length }: Lands, k: number, [x, y, turn, more]: readonly number[]): Lands => { const side = cross(out, way); return { on: onto(over[k], add(p, combine(x, way, y, side, 0, out)), combine(Math.cos(turn), way, Math.sin(turn), side, 0, out)), length: length + more }; };
  let last = ends(lands), miss = corners(lands, last);
  const size = (v: readonly number[]): number => Math.max(...v.map(Math.abs));
  for (let round = 0; round < 40 && size(miss) > STRAIGHT; round++) {
    const n = miss.length, A = miss.map(() => new Array<number>(n).fill(0));
    for (let k = 0; k < lands.length; k++) for (let q = 0; q < 4; q++) {
      const step = q === 2 ? NUDGE : NUDGE * Math.max(1, over[k].gap), by = [0, 0, 0, 0]; by[q] = step;
      const one = [...lands], tip = [...last]; one[k] = moved(lands[k], k, by); tip[k] = shoot(over[k], one[k].on, one[k].length, COARSE).at(-1)!;
      // The same ways beside as in `miss`, so that only what moved counts.
      const got = corners(one, tip); for (let r = 0; r < n; r++) A[r][4 * k + q] = (got[r] - miss[r]) / step;
    }
    const step = solve(A, miss.map((x) => -x));
    if (!step) return { stuck: true };
    let share = 1, next = lands, tip = last, got = miss;
    for (; share > 1e-3; share /= 2) {
      next = lands.map((l, k) => moved(l, k, step.slice(4 * k, 4 * k + 4).map((x) => share * x)));
      if (next.some((l) => l.length < 0)) { if (share < 0.01) { const k = next.findIndex((l) => l.length < 0); return { missed: k, by: 0 }; } continue; }
      tip = ends(next); got = corners(next, tip);
      if (size(got) < size(miss)) break;
    }
    if (!(size(got) < size(miss))) { if (size(miss) < 1e-6) break; return { stuck: true }; }
    lands = next; last = tip; miss = got;
  }
  if (size(miss) > 1e-6) return { stuck: true };
  const places = lands.map(({ on, length }, k) => shoot(over[k], on, length, FINE)), runs: Run[] = [];
  /** The front looks to the left, so what lies there has the front on it. */
  const front = (k: number, n: Vec3): Vec3 => (over[k].side === 'left' ? mul(n, -1) : n);
  let wide = across, margin = 0;
  for (let k = 0; k <= lands.length; k++) {
    const a = k ? places[k - 1].at(-1)!.p : from, b = k < lands.length ? places[k][0] : undefined, end = b?.p ?? to, length = dist(a, end), way = unit(sub(end, a)), start = unit(reject(wide, way));
    const own = b && ribbon(places[k], lands[k].length, (n) => front(k, n)), target = own ? own(0).across : start, by = Math.atan2(dot(way, cross(start, target)), dot(start, target)), side = cross(way, start);
    // A band that crosses its support at a slant lies on it with one edge before its middle gets there.
    const lean = (r: Rail | undefined): number => (r && Math.abs(r.bend) > 1e-9 ? Math.min(0.35 * length, flat * Math.abs(r.twist / r.bend)) : 0), [before, after] = [margin, lean(own?.(0))], turns = length - before - after;
    runs.push({ length, turned: { by, over: turns }, at: (s) => { const x = Math.min(1, Math.max(0, (s * length - before) / turns)), inside = s * length > before && s * length < length - after, angle = x * by; return { point: mad(a, way, s * length), way, across: combine(Math.cos(angle), start, Math.sin(angle), side, 0, way), bend: 0, twist: inside ? -by / turns : 0 }; } });
    if (own) { runs.push({ length: lands[k].length, on: k, at: own }); const at = own(1); wide = at.across; margin = lean(at) ? Math.min(flat * Math.abs(at.twist / at.bend), 0.35 * dist(at.point, places[k + 1]?.[0].p ?? to)) : 0; }
  }
  return { runs, places };
}

/** The band along its places on a support, facing it. */
function ribbon(list: readonly On[], length: number, front: (n: Vec3) => Vec3): (share: number) => Rail {
  const n = list.length - 1, h = length / n, fronts = list.map((x) => front(x.out));
  return (share) => {
    const at = Math.min(1, Math.max(0, share)) * n, i = Math.min(n - 1, Math.floor(at)), t = at - i, [a, b] = [list[i], list[i + 1]], f = fronts[i], g = fronts[i + 1], q = t * t, c = q * t;
    // A smooth line through the places and their ways on.
    const point = add(combine(2 * c - 3 * q + 1, a.p, 3 * q - 2 * c, b.p, (c - 2 * q + t) * h, a.way), mul(b.way, (c - q) * h)), way = unit(add(combine((6 * q - 6 * t) / h, a.p, (6 * t - 6 * q) / h, b.p, 3 * q - 4 * t + 1, a.way), mul(b.way, 3 * q - 2 * t)));
    const out = unit(reject(combine(1 - t, f, t, g, 0, f), way)), across = cross(out, way), turn = mul(sub(g, f), 1 / h);
    return { point, way, across, bend: -dot(turn, way), twist: dot(turn, across) };
  };
}
