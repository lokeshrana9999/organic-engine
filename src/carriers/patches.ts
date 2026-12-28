// One surface made of several patches with three or four sides. Two patches meet because both name the same curve, never because
// their points happen to lie together.
//
//   curve    a cubic spline through its places. Where a smooth curve ends, the ways out of that point are laid into one plane.
//   side     along a side a patch knows the curve and the way it leaves it. On a smooth curve both patches leave within one plane,
//            which stands square to the mean of the two normals they would have had by themselves.
//   patch    four sides: a Coons patch with cubic blending. Three sides: Gregory's blend of three corners. In both, the two ways a
//            corner may twist are mixed by how close each side is, so sides that disagree there are still met exactly.
//   closed   a curve may end where it starts, and a patch may have one curve on two sides across from each other. Everything about
//            a point therefore goes by the ends of curves, and everything about an edge by its two uses, not by patch.
//   shell    with a thickness each patch has a front and a back, half of it to each side. Along a crease both faces run to the
//            places where the two walls meet, and that shift fades towards the far side of the patch. A round bead closes each outline.
//
// Points and slopes are exact. Curvature is too, but for shells with creases and patches that are displaced, where it comes from differences.
import type { Carrier, Chart, Issue, Jet2, Mesh, RestShape, SharedEdge, SurfacePoint, Vec2, Vec3 } from '../contract/types.ts';
import type { Field, Spot } from '../fields/index.ts';
import { PartBuilder } from '../mesh/builder.ts';
import { principal } from '../math/curvature.ts';
import { hermite, naturalSlopes, roundSlopes, type Fn, type Jet } from '../math/interpolate.ts';
import { inverse, plus, root, scaled, still, through, times } from '../math/jet.ts';
import { TurningSpine, type Frame } from '../math/spine.ts';
import { DEG, add, cross, dist, dot, leastAligned, len, mad, mul, reject, sub, unit } from '../math/vec.ts';
import { fade } from '../fields/regions.ts';
import { blame, turningOf, type Effect, type Turn } from './effects.ts';
import { IssueError, type Made } from './input.ts';
import { finestOf, LEAST_LEFT } from './reshape.ts';
import { edgeAt, struck, type Stroke, type Stroked } from './strokes.ts';

export interface CurveSpec { from: string; to: string; through?: readonly Vec3[]; /** The way it runs at its start and at its end. Left out, the shape decides. */ start?: Vec3; end?: Vec3; join?: 'smooth' | 'crease' }
export interface PatchSpec { /** Names of curves in order round it, with '-' in front of one that is run through backwards. */ sides: readonly string[]; /** Divisions of each of its sides. */ rows?: number }
/** Cuts a patch, or a piece of one, where `along` or `across` has a value: `at` is the share of the way, `into` the names below and above it. */
export interface CutSpec { patch: string; by: 'along' | 'across'; at: number; into: readonly [string, string] }
/** A patch or a piece of one: a window of the chart of that patch. */
export interface Piece { patch: number; u: Vec2; v: Vec2 }
export interface PatchesSpec {
  part: string;
  points: Readonly<Record<string, Vec3>>;
  curves: Readonly<Record<string, CurveSpec>>;
  patches: Readonly<Record<string, PatchSpec>>;
  /** Makes a shell of an open surface. */
  thickness?: number;
  /** The line that the effects turn the whole about, and what its front faces. */
  axis?: { from: Vec3; to: Vec3; facing?: Vec3 };
  effects?: readonly Effect[];
  /** Pieces of patches under names of their own: the surface stays what it is, and so does every address on it. In order, as a piece can be cut again. */
  cuts?: Readonly<Record<string, CutSpec>>;
  /** By patch: how far its surface is moved along its normal, mm. It has to be 0 and level at the edges. */
  pushes?: Readonly<Record<string, (rest: RestOfPatch) => Field>>;
  /** Brush strokes on the surface that the curves give. The effects take them along. */
  strokes?(on: PatchesCarrier): readonly Stroke[];
}
/** Its faces go by 'front' and 'back' there; a full solid has the front alone. */
export type RestOfPatch = RestShape;

// ---------------------------------------------------------------- vectors with derivatives

type JV = readonly [Jet2, Jet2, Jet2];
const each = (f: (d: 0 | 1 | 2) => Jet2): JV => [f(0), f(1), f(2)];
// Written out: a mesh and its joins ask for millions of places.
const plusV = (a: JV, b: JV): JV => [plus(a[0], b[0]), plus(a[1], b[1]), plus(a[2], b[2])];
const minusV = (a: JV, b: JV): JV => each((d) => plus(a[d], scaled(b[d], -1)));
const timesV = (a: JV, k: Jet2): JV => [times(a[0], k), times(a[1], k), times(a[2], k)];
/** `timesV` of a vector that stays. */
const timesS = (a: Vec3, k: Jet2): JV => [scaled(k, a[0]), scaled(k, a[1]), scaled(k, a[2])];
const scaledV = (a: JV, k: number): JV => [scaled(a[0], k), scaled(a[1], k), scaled(a[2], k)];
const stillV = (a: Vec3): JV => [still(a[0]), still(a[1]), still(a[2])];
const dotV = (a: JV, b: JV): Jet2 => plus(plus(times(a[0], b[0]), times(a[1], b[1])), times(a[2], b[2]));
const crossV = (a: JV, b: JV): JV => each((d) => { const e = ((d + 1) % 3) as 0, f = ((d + 2) % 3) as 0; return plus(times(a[e], b[f]), scaled(times(a[f], b[e]), -1)); });
const powered = (x: Jet2, f: (x: number) => Jet): Jet2 => through(f(x[0]), x);
const unitV = (a: JV): JV => timesV(a, powered(powered(dotV(a, a), root), inverse));
/** One of the six numbers of each coordinate: 0 the value, 1 the slope by u, 2 by v and so on. */
const read = (a: JV, i: number): Vec3 => [a[0][i], a[1][i], a[2][i]];
/** A place on a line, given with its derivatives there, as a function of the surface's coordinates. */
const along = ([f, g, h]: readonly Vec3[], x: Jet2): JV => [through([f[0], g[0], h[0]], x), through([f[1], g[1], h[1]], x), through([f[2], g[2], h[2]], x)];
/** A function of one coordinate alone, worked out once for each place: a mesh asks for the same rows again and again. */
function kept<T extends Record<string, JV>>(f: (t: Jet2) => T): { (t: Jet2, key: keyof T): JV; raw(t: number): Record<keyof T, readonly Vec3[]> } {
  const known = new Map<number, Record<string, readonly Vec3[]>>();
  const raw = (t: number): Record<string, readonly Vec3[]> => {
    let got = known.get(t);
    if (!got) {
      if (known.size >= KEPT) known.clear();
      got = Object.fromEntries(Object.entries(f([t, 1, 0, 0, 0, 0])).map(([k, a]) => [k, [read(a, 0), read(a, 1), read(a, 3)]]));
      known.set(t, got);
    }
    return got;
  };
  return Object.assign((t: Jet2, key: keyof T): JV => along(raw(t[0])[key as string], t), { raw: raw as (t: number) => Record<keyof T, readonly Vec3[]> });
}
/** Most places kept for each side of a patch. */
const KEPT = 4096;
const one = still(1), less = (x: Jet2): Jet2 => plus(one, scaled(x, -1));
/** Cubic blends: 1 to 0 with level ends, and 0 to 0 with slope 1 at the start. */
const nearAt = (t: number): Jet => [(1 - t) * (1 - t) * (1 + 2 * t), -6 * t * (1 - t), 12 * t - 6];
const near = (x: Jet2): Jet2 => powered(x, nearAt);
const liftAt = (t: number): Jet => [t * (1 - t) * (1 - t), (1 - t) * (1 - 3 * t), 6 * t - 4];
/** One coordinate of a line along u, or along 1 - u with `way` -1, times a blend along v; and the other way round. */
const byOne = ([f, g, h]: readonly Vec3[], d: 0 | 1 | 2, way: 1 | -1, b: Jet): Jet2 => [f[d] * b[0], g[d] * way * b[0], f[d] * b[1], h[d] * b[0], g[d] * way * b[1], f[d] * b[2]];
const byOther = ([f, g, h]: readonly Vec3[], d: 0 | 1 | 2, way: 1 | -1, b: Jet): Jet2 => [f[d] * b[0], f[d] * b[1], g[d] * way * b[0], f[d] * b[2], g[d] * way * b[1], h[d] * b[0]];
/** A blend along u times one along v, or `swapped`. */
const byBoth = (a: Jet, b: Jet, swapped: boolean): Jet2 => (swapped ? byBoth(b, a, false) : [a[0] * b[0], a[1] * b[0], a[0] * b[1], a[2] * b[0], a[1] * b[1], a[0] * b[2]]);
/** A value with its first derivatives alone, as normals need. */
type J3 = readonly number[];
const times3 = (a: J3, b: J3): J3 => [a[0] * b[0], a[1] * b[0] + a[0] * b[1], a[2] * b[0] + a[0] * b[2]], plus3 = (a: J3, b: J3): J3 => [a[0] + b[0], a[1] + b[1], a[2] + b[2]], minus3 = (a: J3, b: J3): J3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];

// ---------------------------------------------------------------- the net of curves

interface Curve { name: string; from: string; to: string; smooth: boolean; ends: [Vec3 | undefined, Vec3 | undefined]; points: Vec3[]; at: number[]; long: number; fn: Fn[]; uses: { patch: number; side: number; back: boolean }[] }
/** The third derivative of a curve between its stations i - 1 and i, where it is a cubic. */
const thirds = new WeakMap<Curve, (readonly number[])[]>();
const thirdOf = (c: Curve, i: number): readonly number[] => {
  let own = thirds.get(c);
  if (!own) thirds.set(c, (own = []));
  const a = c.at[i - 1], b = c.at[i];
  return (own[i] ??= c.fn.map((f) => (f(b - 1e-9 * (b - a))[2] - f(a + 1e-9 * (b - a))[2]) / ((b - a) * (1 - 2e-9))));
};
interface Side { curve: Curve; back: boolean }
interface Patch { name: string; sides: Side[]; corners: string[]; rows?: number; /** 1 where its normal by the order of its sides points out, -1 where in. */ sign: 1 | -1 }
interface Edge { patch: number; side: number }

/** Least sine of the angle between two sides at a corner, and least cosine between the normals on both sides of a crease in a shell. */
const LEAST_CORNER = 0.08, SHARPEST = -0.8;
/** Sides whose ways at a corner differ less than this, as a sine, run straight on there. */
const STRAIGHT_ON = 1e-6;
/** How far inside a chart differences are taken, and their step. */
const STEP = 1e-4;
/** Places along a crease from which the nearest one of it is looked for. */
const LOOKS = 32;
/** Most the surface may turn over one mesh edge, degrees, and the least rows across the bead of a rim. */
const TURN = 18, BEAD = 6;

/** A closed curve that nobody told its way at its point and that is no crease there runs through it without a corner. */
const roundOn = (c: Curve): boolean => c.from === c.to && c.smooth && !c.ends[0] && !c.ends[1];
const spline = (c: Curve, start?: Vec3, end?: Vec3): Fn[] => [0, 1, 2].map((d) => {
  const y = c.points.map((p) => p[d]);
  if (!start && !end && roundOn(c)) return hermite(c.at, y, roundSlopes(c.at, y));
  return hermite(c.at, y, clamped(c.at, y, start?.[d], end?.[d]));
});
/** Slopes of a cubic spline whose second derivative doesn't jump, with the slope given at none, one or both ends. */
function clamped(x: readonly number[], y: readonly number[], start?: number, end?: number): number[] {
  if (start === undefined && end === undefined) return naturalSlopes(x, y);
  const n = x.length, d = (k: number): number => (y[k + 1] - y[k]) / (x[k + 1] - x[k]), c: number[] = [], r: number[] = [];
  c.push(start === undefined ? 0.5 : 0); r.push(start ?? 1.5 * d(0));
  for (let k = 1; k < n; k++) {
    const last = k === n - 1;
    if (last && end !== undefined) { c.push(0); r.push(end); continue; }
    const a = last ? 1 : 1 / (x[k] - x[k - 1]), b = last ? 0 : 1 / (x[k + 1] - x[k]), rhs = 3 * a * d(k - 1) + (last ? 0 : 3 * b * d(k)), pivot = 2 * (a + b) - a * c[k - 1];
    c.push(b / pivot); r.push((rhs - a * r[k - 1]) / pivot);
  }
  for (let k = n - 2; k >= 0; k--) r[k] -= c[k] * r[k + 1];
  return r;
}
const pointOf = (c: Curve, t: number): Vec3 => c.fn.map((f) => f(t)[0]) as unknown as Vec3;
const wayOf = (c: Curve, t: number): Vec3 => c.fn.map((f) => f(t)[1]) as unknown as Vec3;

/** A list of names in a message. */
const listed = (names: readonly string[]): string => names.map((n) => `'${n}'`).join(', ');

interface Net { points: Map<string, Vec3>; curves: Curve[]; patches: Patch[]; loops: Edge[][] }

/** Names, order, and which patch lies on which side of each curve. Everything here is found from the names alone. */
function netOf(spec: PatchesSpec, refuse: (code: string, message: string, more?: Partial<Issue>) => void, failed: () => boolean): Net | undefined {
  const { part } = spec, points = new Map(Object.entries(spec.points)), curves = new Map<string, Curve>();
  for (const [name, c] of Object.entries(spec.curves)) {
    const ends = [c.from, c.to].map((p) => points.get(p));
    for (const [i, p] of [c.from, c.to].entries()) if (!ends[i]) refuse('unknown-point', `Curve '${name}' of '${part}' ${i ? 'ends' : 'starts'} at '${p}', which is none of its points.`, { hint: `Its points: ${[...points.keys()].slice(0, 30).join(', ')}.` });
    if (c.from === c.to && (c.through?.length ?? 0) < 2) { refuse('closed-curve', `Curve '${name}' of '${part}' starts and ends at '${c.from}', and ${c.through?.length ? 'one place' : 'nothing'} in \`through\` says which way round it goes.`, { observed: c.through?.length ?? 0, limit: 2, unit: 'count', hint: 'Give at least two places in `through`; about seven make a good circle.' }); continue; }
    if (!ends[0] || !ends[1]) continue;
    const through = [ends[0], ...(c.through ?? []), ends[1]], at = [0];
    for (let i = 1; i < through.length; i++) at.push(at[i - 1] + dist(through[i - 1], through[i]));
    const long = at.at(-1)!;
    if (at.some((x, i) => i > 0 && !(x - at[i - 1] > 1e-6))) { refuse('points-coincide', `Curve '${name}' of '${part}' passes through one place twice in a row.`, { at: through[at.findIndex((x, i) => i > 0 && !(x - at[i - 1] > 1e-6))] }); continue; }
    const given = (v?: Vec3): Vec3 | undefined => (v && len(v) > 0 ? unit(v) : undefined);
    curves.set(name, { name, from: c.from, to: c.to, smooth: (c.join ?? 'smooth') === 'smooth', ends: [given(c.start), given(c.end)], points: through, at: at.map((x) => x / long), long, fn: [], uses: [] });
  }
  if (failed()) return undefined;
  const patches: Patch[] = [];
  for (const [name, p] of Object.entries(spec.patches)) {
    if (p.sides.length < 3 || p.sides.length > 4) { refuse('bad-patch', `Patch '${name}' of '${part}' has ${p.sides.length} sides, and takes three or four.`, { observed: p.sides.length, limit: 4, unit: 'count' }); continue; }
    const sides = p.sides.map((s): Side | undefined => { const back = s.startsWith('-'), curve = curves.get(back ? s.slice(1) : s); if (!curve) refuse('unknown-curve', `Patch '${name}' of '${part}' names '${s}', which is none of its curves.`, { hint: `Its curves: ${[...curves.keys()].slice(0, 30).join(', ')}.` }); return curve && { curve, back }; });
    if (sides.some((s) => !s)) continue;
    const start = ({ curve, back }: Side): string => (back ? curve.to : curve.from), end = ({ curve, back }: Side): string => (back ? curve.from : curve.to), all = sides as Side[];
    const gap = all.findIndex((s, i) => end(s) !== start(all[(i + 1) % all.length]));
    if (gap >= 0) { const a = p.sides[gap], b = p.sides[(gap + 1) % all.length]; refuse('sides-apart', `Patch '${name}' of '${part}': '${a}' ends at '${end(all[gap])}' and the next side '${b}' starts at '${start(all[(gap + 1) % all.length])}'.`, { hint: `List the curves in order round the patch, each from where the last one ended. '-name' runs through one backwards.` }); continue; }
    // One curve may be two sides across from each other: there the patch closes on itself.
    const twin = all.findIndex((s, i) => all.some((q, j) => j > i && q.curve === s.curve)), twins = twin < 0 ? [] : all.flatMap((s, i) => (s.curve === all[twin].curve ? [i] : []));
    if (twins.length && (all.length < 4 || twins.length > 2 || twins[1] - twins[0] !== 2 || all[1 - (twins[0] % 2)].curve === all[3 - (twins[0] % 2)].curve)) { refuse('closed-patch', `Patch '${name}' of '${part}' has the curve '${all[twin].curve.name}' on sides where it can't close on itself.`, { hint: "One curve can be two sides across from each other, as in ['ring', 'seam', '-other', '-seam']. Otherwise cut it into two patches." }); continue; }
    all.forEach((s, side) => s.curve.uses.push({ patch: patches.length, side, back: s.back }));
    patches.push({ name, sides: all, corners: all.map(start), rows: p.rows, sign: 1 });
  }
  if (failed()) return undefined;
  if (!patches.length) { refuse('no-patches', `'${part}' has no patches.`); return undefined; }
  const list = [...curves.values()].filter((c) => c.uses.length), often = list.filter((c) => c.uses.length > 2), open = list.filter((c) => c.uses.length === 1), idle = [...curves.values()].filter((c) => !c.uses.length);
  if (idle.length) refuse('unused-curve', `'${part}' has curves that belong to no patch: ${listed(idle.map((c) => c.name))}.`, { hint: 'Leave them out, or name them in a patch.' });
  for (const c of often) refuse('branching', `Curve '${c.name}' of '${part}' is a side of ${c.uses.length} patches: ${listed(c.uses.map((u) => patches[u.patch].name))}. At most two can meet along a curve.`, { observed: c.uses.length, limit: 2, unit: 'count' });
  if (!spec.thickness && open.length) refuse('open-surface', `'${part}' has no thickness, so its patches have to close all round, and ${listed(open.map((c) => c.name))} ${open.length > 1 ? 'are sides' : 'is a side'} of one patch only.`, { hint: 'Give it `thickness`, or add the patches that are missing.' });
  if (spec.thickness && !open.length) refuse('closed-shell', `'${part}' closes all round, so with a thickness its inside would be cut off from the outside.`, { hint: 'Leave out `thickness` for a full solid, or leave out a patch.' });
  if (failed()) return undefined;
  // Neighbours run through their curve in opposite ways, or one of them counts the other way round.
  const known = new Set([0]), queue = [0];
  for (const p of queue) for (const { curve } of patches[p].sides) {
    const [mine, other] = curve.uses[0].patch === p ? curve.uses : [curve.uses[1], curve.uses[0]];
    if (!other) continue;
    const sign = (patches[p].sign * (mine.back === other.back ? -1 : 1)) as 1 | -1;
    if (!known.has(other.patch)) { known.add(other.patch); patches[other.patch].sign = sign; queue.push(other.patch); }
    else if (patches[other.patch].sign !== sign) { refuse('one-sided', `The patches of '${part}' join up with a half turn at '${curve.name}', so the surface has no front and back.`); return undefined; }
  }
  if (known.size < patches.length) { refuse('two-pieces', `The patches of '${part}' don't hang together: ${listed(patches.filter((_, i) => !known.has(i)).map((p) => p.name))} ${patches.length - known.size > 1 ? 'share' : 'shares'} no curve with the others.`, { hint: 'Make a part of its own for each piece.' }); return undefined; }
  // Outlines, each run through with the surface on its left as seen from the front.
  const starts = new Map<string, Edge[]>(), loops: Edge[][] = [];
  const from = ({ patch, side }: Edge): string => { const p = patches[patch], n = p.corners.length; return p.corners[(side + (p.sign > 0 ? 0 : 1)) % n]; }, to = ({ patch, side }: Edge): string => { const p = patches[patch], n = p.corners.length; return p.corners[(side + (p.sign > 0 ? 1 : 0)) % n]; };
  for (const c of open) { const e = c.uses[0], at = from(e); starts.set(at, [...(starts.get(at) ?? []), e]); }
  for (const [at, list] of starts) if (list.length > 1) refuse('pinched', `Two outlines of '${part}' meet in the point '${at}' alone.`, { at: points.get(at) });
  if (failed()) return undefined;
  for (const c of open) {
    if (loops.some((l) => l.some((e) => e.patch === c.uses[0].patch && e.side === c.uses[0].side))) continue;
    const loop: Edge[] = [], first = c.uses[0];
    for (let e: Edge = first; ;) { loop.push({ patch: e.patch, side: e.side }); e = starts.get(to(e))![0]; if (e === first) break; }
    loops.push(loop);
  }
  return { points, curves: list, patches, loops };
}

/** One end of a curve: 0 its start, 1 its end. A closed curve has both at one point. */
interface End { curve: Curve; e: 0 | 1 }
/** The way out of a point along a side. */
const outAt = (s: Side, start: boolean): Vec3 => { const first = s.back !== start, w = unit(wayOf(s.curve, first ? 0 : 1)); return first ? w : mul(w, -1); };

/** Gives every curve its shape. Around a point, what is smooth has to lie in one plane: the ways of creases, outlines and curves that were told their way say which. */
function shapeCurves({ part }: PatchesSpec, { points, curves, patches }: Net, refuse: (code: string, message: string, more?: Partial<Issue>) => void): void {
  for (const c of curves) c.fn = spline(c, c.ends[0] && mul(c.ends[0], c.long), c.ends[1] && mul(c.ends[1], c.long));
  const wanted = new Map<Curve, [Vec3?, Vec3?]>(), endsOf = new Map(curves.map((c) => [c, [{ curve: c, e: 0 }, { curve: c, e: 1 }] as readonly [End, End]]));
  for (const [name, at] of points) {
    const corners = patches.flatMap((p, patch) => p.corners.flatMap((q, k) => (q === name ? [{ patch, k }] : []))), sectors: (typeof corners)[] = corners.map((c) => [c]);
    const sidesAt = ({ patch, k }: { patch: number; k: number }): [Side, Side] => { const { sides } = patches[patch]; return [sides[k], sides[(k + sides.length - 1) % sides.length]]; };
    /** The ends of the two curves there: of the one that leaves the corner, and of the one that arrives. */
    const cornerAt = (x: { patch: number; k: number }): [End, End] => { const [leave, arrive] = sidesAt(x); return [endsOf.get(leave.curve)![leave.back ? 1 : 0], endsOf.get(arrive.curve)![arrive.back ? 0 : 1]]; };
    for (const c of curves) if (c.smooth && c.uses.length === 2) for (const end of endsOf.get(c)!) if ((end.e ? c.to : c.from) === name) {
      const mine = sectors.filter((s) => s.some((x) => cornerAt(x).includes(end)));
      if (mine.length === 2) { mine[0].push(...mine[1]); sectors.splice(sectors.indexOf(mine[1]), 1); }
    }
    for (const sector of sectors) {
      const ways = new Map<End, Vec3>();
      let mean: Vec3 = [0, 0, 0];
      for (const x of sector) {
        const [leave, arrive] = sidesAt(x), a = outAt(leave, true), b = outAt(arrive, false), n = cross(a, b), { sign, name: patch } = patches[x.patch];
        if (!(len(n) > LEAST_CORNER)) refuse('corner-too-flat', `The sides '${arrive.curve.name}' and '${leave.curve.name}' of patch '${patch}' of '${part}' run ${dot(a, b) > 0 ? 'the same way' : 'straight on'} at '${name}', so the patch has no corner there.`, { at, observed: Math.asin(Math.min(1, len(n))) / DEG, limit: Math.asin(LEAST_CORNER) / DEG, unit: 'deg', hint: 'Give one of them another way with `start` or `end`, or a place in `through`.' });
        else mean = mad(mean, n, sign / len(n));
        const [one, two] = cornerAt(x);
        ways.set(one, a); ways.set(two, b);
      }
      if (sector.length === 1 || !(len(mean) > 0)) continue;
      const told = ({ curve, e }: End): boolean => !!curve.ends[e], plane = (fixed: readonly [End, Vec3][]): { n: Vec3 } | { why: string; more: Partial<Issue> } => {
        if (!fixed.length) return { n: unit(mean) };
        const [first, way] = fixed[0], second = fixed.slice(1).map((f) => ({ f, n: cross(way, f[1]) })).sort((x, y) => len(y.n) - len(x.n))[0];
        if (second && len(second.n) > STRAIGHT_ON) {
          const n = mul(unit(second.n), dot(second.n, mean) < 0 ? -1 : 1), off = fixed.find(([, w]) => Math.abs(dot(w, n)) > 1e-6);
          if (off || dot(n, unit(mean)) < 0.3) return { why: `'${part}' is to be smooth at '${name}' between ${listed([first.curve.name, second.f[0].curve.name])}, and these ${off ? `and '${off[0].curve.name}' ` : ''}don't run in one plane with the patches between them.`, more: { at, hint: 'Give the curves another way there with `start` or `end`, or let one of those between them be a crease.' } };
          return { n };
        }
        const n = reject(unit(mean), way);
        return len(n) > 0.05 ? { n: unit(n) } : { why: `'${part}' is to be smooth at '${name}', and '${first.curve.name}' runs square to its patches there.`, more: { at } };
      };
      // An outline that nobody told its way gives way as well, but only where the surface could not be smooth otherwise.
      const strict = (x: End): boolean => x.curve.smooth && x.curve.uses.length === 2 && !told(x), soft = (x: End): boolean => strict(x) || (x.curve.uses.length === 1 && x.curve.smooth && !told(x)), held = (free: (x: End) => boolean) => [...ways].filter(([c]) => !free(c));
      let free = strict, fixed = held(free), found = plane(fixed);
      if ('why' in found && held(soft).length < fixed.length) { free = soft; fixed = held(free); found = plane(fixed); }
      if ('why' in found) { refuse('no-common-plane', found.why, found.more); continue; }
      const { n } = found;
      if (!fixed.length && !spread(ways, n)) { refuse('corner-too-flat', `Only two curves meet at '${name}' of '${part}', and both are smooth, so the patches between them have no corner there.`, { at, hint: "Make one of them a crease, or lead another curve there." }); continue; }
      for (const [x, w] of ways) if (free(x)) {
        const { curve: c, e } = x, flat = reject(w, n);
        if (!(len(flat) > 0.05)) { refuse('no-common-plane', `Curve '${c.name}' of '${part}' sets off from '${name}' square to the smooth surface around it.`, { at, hint: "Set its join to 'crease', or give it another way with `start` or `end`." }); continue; }
        const own = wanted.get(c) ?? [];
        own[e] = mul(unit(flat), e ? -1 : 1);
        ways.set(x, unit(flat));
        wanted.set(c, own);
      }
      for (const x of sector) {
        const [leave, arrive] = cornerAt(x), { sign, name: patch } = patches[x.patch];
        if (!(sign * dot(cross(ways.get(leave)!, ways.get(arrive)!), n) > LEAST_CORNER)) refuse('corner-too-flat', `Patch '${patch}' of '${part}' has no corner left at '${name}', where the surface is to be smooth: '${arrive.curve.name}' runs straight on into '${leave.curve.name}' there.`, { at, hint: "Make one of the two a crease, lead them there at a sharper angle, or give them another way with `start` or `end`." });
      }
    }
  }
  for (const [c, [start, end]] of wanted) {
    // As long as for an arc that turns this far from its chord.
    const reach = (w: Vec3, a: Vec3, b: Vec3): Vec3 => mul(w, (c.long * 2) / (1 + Math.max(-0.5, dot(w, unit(sub(b, a)))))), n = c.points.length, s = start ?? c.ends[0], e = end ?? c.ends[1];
    // A closed one goes through its own point at the pace it has there by itself.
    if (roundOn(c)) { const pace = len(wayOf(c, 0)); c.fn = spline(c, mul(s ?? unit(wayOf(c, 0)), pace), mul(e ?? unit(wayOf(c, 1)), pace)); continue; }
    c.fn = spline(c, s && reach(s, c.points[0], c.points[1]), e && reach(e, c.points[n - 2], c.points[n - 1]));
  }
}

/** Widest angle a corner of a patch may get where a point is smooth all round, degrees. */
const WIDEST = 140;
/** Lays the ways out of a point into its plane. Where that leaves one corner almost straight, all of them give way evenly. False where there are only two. */
function spread(ways: Map<End, Vec3>, n: Vec3): boolean {
  if (ways.size < 3) return false;
  const x = unit(reject([...ways.values()].find((w) => len(reject(w, n)) > 0.05) ?? leastAligned(n), n)), y = cross(n, x), list = [...ways].map(([c, w]) => ({ c, a: Math.atan2(dot(w, y), dot(w, x)) })).sort((p, q) => p.a - q.a), k = list.length;
  const gaps = list.map(({ a }, i) => (i + 1 < k ? list[i + 1].a : list[0].a + 2 * Math.PI) - a), wide = Math.max(...gaps), most = WIDEST * DEG, even = (2 * Math.PI) / k;
  if (wide <= most) return true;
  const share = (wide - most) / (wide - even), next = [0];
  for (let i = 0; i + 1 < k; i++) next.push(next[i] + gaps[i] * (1 - share) + even * share);
  const turn = list.reduce((s, p, i) => s + p.a - next[i], 0) / k;
  list.forEach(({ c }, i) => ways.set(c, add(mul(x, Math.cos(next[i] + turn)), mul(y, Math.sin(next[i] + turn)))));
  return true;
}

// ---------------------------------------------------------------- bending the whole

/** A map of space that turns everything about a line, and how much room it leaves there: 1 far away, 0 where it would fold over. */
interface Bending { to(p: JV): JV; room(p: Vec3): number }
function bendingOf(part: string, axis: NonNullable<PatchesSpec['axis']>, effects: readonly Effect[]): Bending {
  const way = sub(axis.to, axis.from), long = len(way), T = unit(way), steep = Math.abs(T[2]) > 0.95, asked = axis.facing && len(reject(axis.facing, T)) > 1e-6 ? axis.facing : steep ? [-1, 0, 0] as const : [0, 0, 1] as const, N = unit(reject(asked, T)), B = cross(N, T);
  const none = { x: [0, 1], y: [0, 0] }, [bend, sway, twist] = (['bend', 'sway', 'twist'] as const satisfies Turn[]).map((w) => turningOf(part, w, none, effects)), k = DEG / long;
  const rate = ({ at }: typeof bend): Fn => (s) => { if (s < 0 || s > long) return [0, 0, 0]; const [r, r1, r2] = at(s / long); return [r * k, (r1 * k) / long, (r2 * k) / long / long]; };
  const rates = { bend: rate(bend), sway: rate(sway), twist: rate(twist) }, spine = new TurningSpine(long, { P: axis.from, T, B, N }, rates, [bend, sway, twist].flatMap((r) => r.stations.map((x) => x * long))), start = spine.at(0), end = spine.at(long);
  const frame = (s: number): Frame => (s < 0 ? { ...start, P: mad(start.P, start.T, s) } : s > long ? { ...end, P: mad(end.P, end.T, s - long) } : spine.at(s));
  const mixed = (a: number, f: Vec3, b: number, g: Vec3): Vec3 => add(mul(f, a), mul(g, b));
  return {
    to(p) {
      const from = minusV(p, stillV(axis.from)), [s, x, y] = [T, N, B].map((d) => dotV(from, stillV(d))), f = frame(s[0]), [b, b1] = rates.bend(s[0]), [w, w1] = rates.sway(s[0]), [t, t1] = rates.twist(s[0]);
      const T1 = mixed(b, f.N, w, f.B), B1 = mixed(t, f.N, -w, f.T), N1 = mixed(-b, f.T, -t, f.B);
      const B2 = add(mixed(t1, f.N, -w1, f.T), mixed(t, N1, -w, T1)), N2 = add(mixed(-b1, f.T, -t1, f.B), mixed(-b, T1, -t, B1));
      return plusV(along([f.P, f.T, T1], s), plusV(timesV(along([f.N, N1, N2], s), x), timesV(along([f.B, B1, B2], s), y)));
    },
    room(p) { const d = sub(p, axis.from), s = dot(d, T); return 1 - rates.bend(s)[0] * dot(d, N) - rates.sway(s)[0] * dot(d, B); },
  };
}

// ---------------------------------------------------------------- the carrier

/** What a side gives a patch: the curve, the way along it and the way in, as functions of the way along. */
interface Ribbon { p(t: Jet2): JV; way(t: Jet2): JV; into(t: Jet2): JV; /** The place and the way in with two derivatives each by the way along the side alone. */ raw(t: number): Record<'p' | 'into', readonly Vec3[]> }
interface Bead { edges: { patch: number; side: number; from: number; to: number; /** What the way out needs at both ends to meet the next curve. */ off: [Vec3, Vec3] }[] }
type Where = { kind: 'full' | 'front' | 'back'; patch: number } | { kind: 'rim'; loop: number };

export class PatchesCarrier implements Carrier {
  readonly part: string;
  readonly kind: Carrier['kind'];
  readonly charts: readonly Chart[];
  readonly rest: undefined = undefined;
  /** Its mesh is made finer near a place afterwards. */
  readonly even = true as const;
  /** Every patch and every piece of one by name, a patch that was cut included. */
  readonly pieces: ReadonlyMap<string, Piece>;
  /** Names of patches and pieces that were cut, each with those of its halves. */
  readonly halves: ReadonlyMap<string, readonly [string, string]>;
  private readonly cuts: NonNullable<PatchesSpec['cuts']>;
  /** Which charts share which edges, for the checker. */
  readonly edges: readonly SharedEdge[];
  private readonly net: Net;
  private readonly half: number;
  private readonly bending?: Bending;
  private readonly where: Where[];
  private readonly ribbons: Ribbon[][] = [];
  private readonly corners: { P: Vec3; A: Vec3; B: Vec3; X: Vec3; Y: Vec3 }[][] = [];
  private readonly sizes: Vec2[];
  private readonly turns: number[];
  /** Offset of the front at each point where it isn't the normal, for each mm of half the thickness. */
  private readonly shifts = new Map<string, Vec3>();
  private readonly shifted: boolean[] = [];
  /** Where the front runs at both ends of a side before the points have their say. */
  private readonly ends: [Vec3, Vec3][][] = [];
  private readonly beads: Bead[] = [];
  private readonly pushes: (Field | undefined)[];
  private readonly strokes: readonly Stroke[] = [];
  private readonly spec: PatchesSpec;

  constructor(spec: PatchesSpec, net: Net) {
    this.spec = spec; this.part = spec.part; this.net = net; this.half = (spec.thickness ?? 0) / 2; this.kind = this.half ? 'sheet' : 'bulk';
    this.cuts = spec.cuts ?? {};
    const pieces = new Map(net.patches.map((p, patch): [string, Piece] => [p.name, { patch, u: [0, 1], v: [0, 1] }])), halves = new Map<string, readonly [string, string]>();
    for (const { patch, by, at, into } of inOrder(this.cuts, pieces.keys())) {
      const p = pieces.get(patch)!, key = by === 'along' ? 'u' : 'v', [a, b] = p[key], x = a + at * (b - a);
      pieces.set(into[0], { ...p, [key]: [a, x] }); pieces.set(into[1], { ...p, [key]: [x, b] });
      halves.set(patch, into);
    }
    this.pieces = pieces; this.halves = halves;
    if (spec.effects?.length) this.bending = bendingOf(spec.part, spec.axis!, spec.effects);
    for (const p of net.patches) this.ribbons.push(p.sides.map((_, k) => { const { p: at, way, into } = this.ribbon(p, k), all = kept((t) => ({ p: at(t), into: into(t) })); return { p: (t) => all(t, 'p'), way, into: (t) => all(t, 'into'), raw: all.raw }; }));
    net.patches.forEach((p, i) => this.corners.push(this.cornersOf(p, this.ribbons[i])));
    this.sizes = net.patches.map((p) => { const l = p.sides.map((s) => s.curve.long); return l.length === 4 ? [(l[0] + l[2]) / 2, (l[1] + l[3]) / 2] : [(l[0] + l[1] / 2), (l[2] + l[1] / 2)].map((x) => x / 1.25) as unknown as Vec2; });
    this.pushes = net.patches.map((p, i) => spec.pushes?.[p.name]?.(this.restOf(i)));
    if (!this.half && this.volume() < 0) for (const p of net.patches) p.sign = -p.sign as 1 | -1;
    // Which side is outside is known from here on.
    if (spec.strokes) this.strokes = spec.strokes(this);
    this.turns = net.patches.map((_, i) => this.turnOf(i));
    const names = net.patches.map((p) => p.name), chart = (id: string, restSize: Vec2, round = false): Chart => ({ id, periodic: [round, false], restSize });
    if (this.half) {
      this.findShifts();
      this.where = [...names.flatMap((_, patch): Where[] => [{ kind: 'front', patch }, { kind: 'back', patch }]), ...net.loops.map((_, loop): Where => ({ kind: 'rim', loop }))];
      this.charts = [...names.flatMap((n, i) => [chart(`${n}.front`, this.sizes[i]), chart(`${n}.back`, this.sizes[i])]), ...net.loops.map((l, i) => chart(`rim.${i}`, [l.reduce((s, e) => s + net.patches[e.patch].sides[e.side].curve.long, 0), Math.PI * this.half], true))];
    } else {
      this.where = names.map((_, patch) => ({ kind: 'full', patch }));
      this.charts = names.map((n, i) => chart(n, this.sizes[i]));
    }
    this.edges = net.curves.filter((c) => c.uses.length === 2).flatMap((c) => (this.half ? ['.front', '.back'] : ['']).map((face): SharedEdge => {
      const [a, b] = c.uses.map(({ patch, side, back }) => { const n = net.patches[patch].sides.length, ends = [corner(n, side), corner(n, side + 1)]; return { chart: `${names[patch]}${face}`, from: ends[back ? 1 : 0], to: ends[back ? 0 : 1] }; });
      return { part: spec.part, name: c.name, a, b, smooth: c.smooth };
    }));
  }

  /** A patch at rest, for patterns on it: along is u, across runs from v = 0 to v = 1, and the edge is that of the patch. */
  restOf(patch: number): RestOfPatch {
    const [length, across] = this.sizes[patch], wide = across / 2, three = this.net.patches[patch].sides.length === 3;
    // Nothing can be raised or moved across its edges, where the neighbour would not follow.
    return { part: this.part, sheet: true, sharp: true, length, wide, at: (_, a, b) => {
      const [u, v] = this.within(patch, a, b), x: Jet2 = [u, 1, 0, 0, 0, 0], y: Jet2 = [v, 0, 1, 0, 0, 0], from = three ? [scaled(x, length), scaled(y, across), scaled(plus(less(x), scaled(y, -1)), Math.min(length, across))] : [scaled(x, length), scaled(less(x), length), scaled(y, across), scaled(less(y), across)];
      const edge = from.some((d) => d[0] < 1e-9 * length) ? still(0) : powered(from.map((d) => powered(d, (q) => [q ** -4, -4 * q ** -5, 20 * q ** -6])).reduce(plus), (q) => [q ** -0.25, -0.25 * q ** -1.25, 0.3125 * q ** -2.25]);
      return { along: x, across: plus(still(wide), scaled(y, -across)), edge };
    } };
  }
  /** The patch and face that a chart shows, with the address there. Nothing on a rim. `folded`: it lay past the third side. */
  placeIn(chart: string, u: number, v: number): { patch: string; face: 'front' | 'back'; u: number; v: number; folded: boolean } | undefined {
    const at = this.where[this.charts.findIndex((c) => c.id === chart)];
    if (!at || at.kind === 'rim') return undefined;
    const [x, y] = this.within(at.patch, u, v);
    return { patch: this.net.patches[at.patch].name, face: at.kind === 'back' ? 'back' : 'front', u: x, v: y, folded: x !== u };
  }
  patchNamed(name: string): number { return this.net.patches.findIndex((p) => p.name === name); }

  /** The address of a place on a patch or a piece: `at` along it and `across` from 1 to -1. Undefined beside a patch with three sides. */
  addressIn({ patch, u: [a, b], v: [c, d] }: Piece, at: number, across: number): Vec2 | undefined {
    const u = a + at * (b - a), v = c + ((1 - across) / 2) * (d - c);
    return this.net.patches[patch].sides.length === 3 && u + v > 1 + 1e-9 ? undefined : [u, v];
  }
  /** Charts of a patch, by face. */
  chartOf(patch: number, face: 'front' | 'back'): string { const { name } = this.net.patches[patch]; return this.half ? `${name}.${face}` : name; }
  get wall(): number { return 2 * this.half; }
  /** The addresses along a curve of the net, or along the line of a cut, as a function of the way along it. Undefined for a name it doesn't have. */
  lineOf(name: string): ((t: number) => { patch: number; u: number; v: number }) | undefined {
    const curve = this.net.curves.find((c) => c.name === name), cut = Object.hasOwn(this.cuts, name) ? this.cuts[name] : undefined;
    if (curve) { const { patch, side, back } = curve.uses[0], n = this.net.patches[patch].sides.length; return (t) => { const [u, v] = onSide(n, side, back ? 1 - t : t); return { patch, u, v }; }; }
    if (!cut) return undefined;
    const { patch, u, v } = this.pieces.get(cut.into[0])!, three = this.net.patches[patch].sides.length === 3;
    return cut.by === 'along' ? (t) => ({ patch, u: u[1], v: v[0] + t * (Math.min(v[1], three ? 1 - u[1] : 1) - v[0]) }) : (t) => ({ patch, u: u[0] + t * (Math.min(u[1], three ? 1 - v[1] : 1) - u[0]), v: v[1] });
  }
  get lines(): string[] { return [...this.net.curves.map((c) => c.name), ...Object.keys(this.cuts)]; }
  /** Room from a place on the surface to the nearest outline or crease, where a rounding would have to stop. */
  roomAt(at: Vec3): number {
    let least = Infinity;
    for (const c of this.net.curves) if (c.uses.length === 1 || !c.smooth) { const line = this.lineOf(c.name)!; for (let i = 0; i <= 48; i++) { const { patch, u, v } = line(i / 48); least = Math.min(least, dist(at, read(this.middle(patch, u, v).S, 0))); } }
    return least;
  }

  evaluate(chart: string, u: number, v: number): SurfacePoint {
    const at = this.where[this.charts.findIndex((c) => c.id === chart)];
    if (!at || !(u >= 0 && u <= 1 && v >= 0 && v <= 1)) throw new IssueError({ code: 'bad-address', message: `'${this.part}' has no place ${chart} (${u}, ${v}).`, parts: [this.part], hint: `Its charts: ${this.charts.map((c) => c.id).slice(0, 40).join(', ')}.` });
    if (at.kind === 'rim') return this.rimAt(at.loop, u, v);
    const [x, y] = this.within(at.patch, u, v), folded = x !== u;
    const s = this.face(at.kind, at.patch, x, y);
    // Past the third side of a patch with three, addresses run back in.
    return folded ? { ...s, du: mul(s.dv, -1), dv: mul(s.du, -1), get curvature() { return s.curvature; } } : s;
  }
  held(): number { return 0; }

  private within(patch: number, u: number, v: number): [number, number] { return this.net.patches[patch].sides.length === 3 && u + v > 1 + 1e-12 ? [1 - v, 1 - u] : [u, v]; }

  // ---- one patch

  private ribbon(patch: Patch, k: number): Omit<Ribbon, 'raw'> {
    const { sides } = patch, n = sides.length, side = sides[k];
    const jets = (s: Side, t: number, from: 0 | 1): Vec3[] => {
      // The curve is a cubic between stations, so its third derivative comes from the second.
      const x = s.back ? 1 - t : t, q = s.curve.fn.map((f) => f(x)), sign = s.back ? -1 : 1;
      if (from === 0) return [0, 1, 2].map((i) => mul([q[0][i], q[1][i], q[2][i]], i === 1 ? sign : 1));
      const { at } = s.curve, i = Math.max(1, at.findIndex((a, j) => j > 0 && x <= a)), third = thirdOf(s.curve, i);
      return [mul([q[0][1], q[1][1], q[2][1]], sign), [q[0][2], q[1][2], q[2][2]], mul(third as unknown as Vec3, sign)];
    };
    const end = (s: Side, t: 0 | 1): Vec3 => jets(s, t, 0)[1], before = mul(end(sides[(k + n - 1) % n], 1), -1), after = end(sides[(k + 1) % n], 0), last = n === 3 ? add(after, end(side, 1)) : after;
    const p = (t: Jet2): JV => along(jets(side, t[0], 0), t), way = (t: Jet2): JV => along(jets(side, t[0], 1), t);
    const plain = (t: Jet2): JV => plusV(timesV(stillV(before), less(t)), timesV(stillV(last), t));
    const { curve } = side;
    if (!curve.smooth || curve.uses.length < 2) return { p, way, into: plain };
    const here = this.net.patches.indexOf(patch), other = curve.uses.find((u) => u.patch !== here || u.side !== k)!;
    const normalOf = (q: Patch, at: number): ((t: Jet2) => JV) => {
      const m = q.sides.length, s = q.sides[at], b = mul(end(q.sides[(at + m - 1) % m], 1), -1), a = end(q.sides[(at + 1) % m], 0), l = m === 3 ? add(a, end(s, 1)) : a;
      return (t) => scaledV(unitV(crossV(along(jets(s, t[0], 1), t), plusV(timesS(b, less(t)), timesS(l, t)))), q.sign);
    };
    const others = this.net.patches[other.patch], same = side.back === others.sides[other.side].back, mine = normalOf(patch, k), theirs = normalOf(others, other.side);
    return { p, way, into: (t) => { const mean = unitV(plusV(mine(t), theirs(same ? t : less(t)))), own = plain(t); return minusV(own, timesV(mean, dotV(own, mean))); } };
  }

  /** What the corners need: the point, the ways along both sides, and the two ways the patch may twist there. */
  private cornersOf(p: Patch, ribbons: readonly Ribbon[]): { P: Vec3; A: Vec3; B: Vec3; X: Vec3; Y: Vec3 }[] {
    const n = p.sides.length, start: Jet2 = [0, 1, 0, 0, 0, 0], end: Jet2 = [1, 1, 0, 0, 0, 0];
    return ribbons.map((next, k) => {
      const last = ribbons[(k + n - 1) % n], into = next.into(start), way = last.way(end), back = last.into(end);
      // By the way along the side that leaves (A) and back along the one that arrives (B). X: how A changes along B; Y: how B changes along A.
      return { P: read(next.p(start), 0), A: read(next.way(start), 0), B: mul(read(way, 0), -1), X: mul(n === 3 ? sub(read(back, 1), read(way, 1)) : read(back, 1), -1), Y: read(into, 1) };
    });
  }

  /** The patch itself with first and second derivatives, before anything is bent. */
  private plain(i: number, u: number, v: number): JV {
    const r = this.ribbons[i], c = this.corners[i], x: Jet2 = [u, 1, 0, 0, 0, 0], y: Jet2 = [v, 0, 1, 0, 0, 0];
    /** The twist of a corner, by the distances along both of its sides. */
    const twist = (k: number, a: Jet2, b: Jet2): JV => {
      const all = plus(a, b), w = all[0] < 1e-9 ? still(0.5) : times(a, powered(all, inverse));
      return plusV(timesV(stillV(c[k].X), w), timesV(stillV(c[k].Y), less(w)));
    };
    if (r.length === 3) {
      const b = [plus(less(x), scaled(y, -1)), x, y];
      return [0, 1, 2].map((k): JV => {
        const s = b[(k + 1) % 3], t = b[(k + 2) % 3], back = less(t), a = r[k], z = r[(k + 2) % 3];
        const one = plusV(a.p(s), timesV(a.into(s), t)), two = plusV(z.p(back), timesV(minusV(z.into(back), z.way(back)), s));
        const both = plusV(plusV(stillV(c[k].P), timesV(stillV(c[k].B), t)), plusV(timesV(stillV(c[k].A), s), timesV(twist(k, s, t), times(s, t))));
        const weight = times(times(b[k], b[k]), plus(plus(still(3), scaled(b[k], -2)), scaled(times(s, t), 6)));
        return timesV(minusV(plusV(one, two), both), weight);
      }).reduce(plusV);
    }
    // Every term but the twists is a function of u times one of v, so its derivatives are products too.
    const X = 1 - u, Y = 1 - v, blends = ([u, v, X, Y] as const).map((t, i): [Jet, Jet] => { const [n, l] = [nearAt(t), liftAt(t)]; return i < 2 ? [n, l] : [[n[0], -n[1], n[2]], [l[0], -l[1], l[2]]]; }), [[nx, lx], [ny, ly], [nX, lX], [nY, lY]] = blends;
    const [a, z, d, e] = [r[0].raw(u), r[2].raw(X), r[3].raw(Y), r[1].raw(v)], corners = [[nx, ny, lx, ly, false], [ny, nX, ly, lX, true], [nX, nY, lX, lY, false], [nY, nx, lY, lx, true]] as const;
    const X2: Jet2 = [X, -1, 0, 0, 0, 0], Y2: Jet2 = [Y, 0, -1, 0, 0, 0], twists = ([[x, y], [y, X2], [X2, Y2], [Y2, x]] as const).map(([p, q], k) => timesV(twist(k, p, q), byBoth(corners[k][2], corners[k][3], corners[k][4])));
    const flats = corners.map(([na, nb, la, lb, swapped]) => [byBoth(na, nb, swapped), byBoth(la, nb, swapped), byBoth(na, lb, swapped)]);
    return each((k) => {
      const one = plus(plus(byOne(a.p, k, 1, ny), byOne(z.p, k, -1, nY)), plus(byOne(a.into, k, 1, ly), byOne(z.into, k, -1, lY)));
      const two = plus(plus(byOther(d.p, k, -1, nx), byOther(e.p, k, 1, nX)), plus(byOther(d.into, k, -1, lx), byOther(e.into, k, 1, lX)));
      const [p, q, s, t] = c.map((at, j) => plus(plus(scaled(flats[j][0], at.P[k]), scaled(flats[j][1], at.A[k])), plus(scaled(flats[j][2], at.B[k]), twists[j][k])));
      return plus(plus(one, two), scaled(plus(plus(plus(p, q), s), t), -1));
    });
  }
  // ---- brush strokes

  /** The surface as its curves give it, with nothing done to it: what strokes are drawn on. */
  drawnAt(patch: number, u: number, v: number): { point: Vec3; normal: Vec3; du: Vec3; dv: Vec3 } { const S = this.plain(patch, u, v), du = read(S, 1), dv = read(S, 2); return { point: read(S, 0), du, dv, normal: mul(unit(cross(du, dv)), this.net.patches[patch].sign) }; }
  /** The place of that patch that is nearest to one in space, looked for from an address. Undefined where that lies beyond its sides. */
  nearest(patch: number, [a, b]: Vec2, target: Vec3): Vec3 | undefined {
    const three = this.net.patches[patch].sides.length === 3;
    let [u, v] = [a, b];
    for (let i = 0; i < 12; i++) {
      const { point, du, dv } = this.drawnAt(patch, u, v), off = sub(target, point), x = dot(off, du), y = dot(off, dv), E = dot(du, du), F = dot(du, dv), G = dot(dv, dv), det = E * G - F * F;
      if (!(det > 0)) return undefined;
      const [p, q] = [u + (G * x - F * y) / det, v + (E * y - F * x) / det], done = Math.abs(p - u) + Math.abs(q - v) < 1e-9;
      if (!(p >= 0 && p <= 1 && q >= 0 && q <= 1) || (three && p + q > 1)) return undefined;
      [u, v] = [p, q];
      if (done) break;
    }
    return this.drawnAt(patch, u, v).point;
  }
  /** The same over the edges of that patch as well, but for creases unless told. */
  nearestAround(patch: number, from: Vec2, target: Vec3, overCreases: boolean): Vec3 | undefined {
    const own = this.nearest(patch, from, target);
    if (own) return own;
    const beside = new Set(this.net.curves.filter((c) => c.uses.length === 2 && (c.smooth || overCreases) && c.uses.some((u) => u.patch === patch)).flatMap((c) => c.uses.map((u) => u.patch)));
    const all = [...beside].flatMap((q) => { const p = this.nearest(q, this.net.patches[q].sides.length === 3 ? [0.33, 0.33] : [0.5, 0.5], target); return p ? [p] : []; });
    return all.length ? all.reduce((a, b) => (dist(b, target) < dist(a, target) ? b : a)) : undefined;
  }
  /** How much the surface that the curves give bends at a place, both ways. */
  bendAt(patch: number, u: number, v: number): Vec2 { const S = this.plain(patch, u, v), [a, b] = [read(S, 1), read(S, 2)], n = unit(cross(a, b)); return principal(a, b, dot(read(S, 3), n), dot(read(S, 4), n), dot(read(S, 5), n)); }
  /** The patches that a stroke on one of them runs on to, by the way there over the edges between them, and how it fades towards the creases at which it ends, over so many mm. */
  reachOf(patch: number, overCreases: boolean, touches: readonly Vec3[], radius: number, soft: number): NonNullable<Stroke['on']> {
    const { curves } = this.net, patches = new Set([patch]), ends = new Set<Curve>(), looks = (c: Curve): Vec3[] => Array.from({ length: LOOKS + 1 }, (_, i) => pointOf(c, i / LOOKS)), near = new Map<Curve, { p: Vec3; far: number }[]>();
    const next: { patch: number; from: { p: Vec3; far: number }[] }[] = [{ patch, from: touches.map((p) => ({ p, far: 0 })) }];
    for (let one; (one = next.shift());) for (const c of curves) if (c.uses.length === 2 && c.uses.some((u) => u.patch === one!.patch)) {
      const { from } = one, now = looks(c).map((p) => ({ p, far: Math.min(...from.map((f) => f.far + dist(f.p, p))) })), had = near.get(c);
      if (!now.some(({ far }) => far < radius)) continue;
      if (!c.smooth && !overCreases) { ends.add(c); continue; }
      // Gone over again only from a place that is nearer than before.
      if (had && !now.some((n, i) => n.far < had[i].far - 1e-9)) continue;
      const best = had ? now.map((n, i) => (n.far < had[i].far ? n : had[i])) : now;
      near.set(c, best);
      for (const { patch: q } of c.uses) if (q !== one.patch || had === undefined) { patches.add(q); if (q !== one.patch) next.push({ patch: q, from: best }); }
    }
    const lines = [...ends].map((c) => ({ c, some: looks(c) }));
    return { patches, fade: (at) => {
      let w = 1, way: Vec3 = [0, 0, 0];
      for (const { c, some } of lines) {
        const from = some.reduce((b, p, i) => (dist(p, at) < dist(some[b], at) ? i : b), 0);
        if (dist(some[from], at) > soft + c.long / LOOKS) continue;
        // The place on the curve itself, so that nothing at all is left on it.
        let t = from / LOOKS;
        for (let k = 0; k < 20; k++) { const j = c.fn.map((f) => f(t)), off = sub(at, [j[0][0], j[1][0], j[2][0]]), d: Vec3 = [j[0][1], j[1][1], j[2][1]], to = Math.min(1, Math.max(0, t + dot(off, d) / dot(d, d))), done = Math.abs(to - t) < 1e-15; t = to; if (done) break; }
        const off = sub(at, pointOf(c, t)), far = len(off), [f, f1] = fade(far / soft);
        way = far > 1e-12 ? mad(mul(way, f), off, (w * f1) / (soft * far)) : mul(way, f); w *= f;
      }
      return { w, way };
    } };
  }
  /** What strokes made of it, and the same without them. */
  get stroked(): Stroked<PatchesCarrier> | undefined {
    const { strokes, spec: { strokes: _, ...plain }, net } = this;
    if (!strokes.length) return undefined;
    return { strokes, from: () => new PatchesCarrier(plain, net), edgeAt: (chart, u, v) => {
      const at = this.placeIn(chart, u, v), all = at ? [{ patch: this.patchNamed(at.patch), u: at.u, v: at.v }] : this.onRim(chart, u);
      return Math.min(...all.map(({ patch, u: x, v: y }) => { const { point, normal } = this.drawnAt(patch, x, y); return edgeAt(strokes, { q: point, n: normal, s: [0, 0, 0], patch }); }));
    } };
  }
  /** The place on the middle surface that a place on a rim stands beside. */
  private onRim(chart: string, at: number): { patch: number; u: number; v: number }[] {
    const where = this.where[this.charts.findIndex((c) => c.id === chart)];
    if (where?.kind !== 'rim') return [];
    const { edges } = this.beads[where.loop], round = at === 1 ? 0 : at, e = edges.find((q) => round < q.to) ?? edges.at(-1)!, x = Math.min(1, Math.max(0, (round - e.from) / (e.to - e.from))), p = this.net.patches[e.patch], [u, v] = onSide(p.sides.length, e.side, p.sign > 0 ? x : 1 - x);
    return [{ patch: e.patch, u, v }];
  }
  /** The surface with its strokes and its first derivatives. `kept`: how much of its area is left, below 0 where it is turned over. */
  private struckAt(i: number, u: number, v: number, strokes = this.strokes): { S: JV; same: boolean; point: Vec3; a: Vec3; b: Vec3; kept: number } {
    const S = this.plain(i, u, v), p = read(S, 0), pa = read(S, 1), pb = read(S, 2), area = cross(pa, pb), size = len(area), { sign } = this.net.patches[i], n = mul(area, sign / size), plain = { S, same: true, point: p, a: pa, b: pb, kept: 1 };
    const turned = (d: Vec3): Vec3 => mul(reject(d, n), sign / size), na = turned(add(cross(read(S, 3), pb), cross(pa, read(S, 4)))), nb = turned(add(cross(read(S, 4), pb), cross(pa, read(S, 5))));
    const by = struck(strokes, { q: p, qa: pa, qb: pb, p, pa, pb, n, na, nb, s: [0, 0, 0], patch: i, field: () => [1, 0, 0], pushes: () => [0, 0, 0], ends: () => [1, 0, 0] }, false);
    if (by.still) return plain;
    const a = add(pa, by.a), b = add(pb, by.b);
    return { S, same: false, point: add(p, by.d), a, b, kept: dot(cross(a, b), area) / (size * size) };
  }
  /** The same with second derivatives, by differences, a hair inside the patch. */
  private drawnOn(i: number, u: number, v: number): JV {
    const { S, same, point, a, b } = this.struckAt(i, u, v);
    if (same) return S;
    const h = STEP * Math.min(1, finestOf({ pushes: [], moves: [], strokes: this.strokes }) / Math.max(...this.sizes[i])), inside = (x: number): number => Math.min(1 - 2 * h, Math.max(2 * h, x));
    let [x, y] = [inside(u), inside(v)];
    if (this.net.patches[i].sides.length === 3 && x + y > 1 - 3 * h) { const over = (x + y - 1 + 3 * h) / 2; x = Math.max(h, x - over); y = Math.max(h, y - over); }
    const [r, l, t, d] = [this.struckAt(i, x + h, y), this.struckAt(i, x - h, y), this.struckAt(i, x, y + h), this.struckAt(i, x, y - h)], k = 1 / (2 * h);
    return each((c) => [point[c], a[c], b[c], (r.a[c] - l.a[c]) * k, (t.a[c] - d.a[c]) * k, (t.b[c] - d.b[c]) * k]);
  }

  /** The middle surface with its normal, whose slopes are right and whose second derivatives are missing. */
  private middle(i: number, u: number, v: number): { S: JV; N: JV } {
    const flat = this.strokes.length ? this.drawnOn(i, u, v) : this.plain(i, u, v), S = this.bending ? this.bending.to(flat) : flat, [a, b] = [1, 2].map((d) => [0, 1, 2].map((k) => (d === 1 ? [S[k][1], S[k][3], S[k][4]] : [S[k][2], S[k][4], S[k][5]]))), { sign } = this.net.patches[i];
    const n = [0, 1, 2].map((k) => { const e = (k + 1) % 3, f = (k + 2) % 3; return minus3(times3(a[e], b[f]), times3(a[f], b[e])); }), q = plus3(plus3(times3(n[0], n[0]), times3(n[1], n[1])), times3(n[2], n[2]));
    const r = Math.sqrt(q[0]), g = 1 / (2 * r), h = -1 / (r * r), k: J3 = [1 / r, h * (g * q[1]), h * (g * q[2])];
    return { S, N: each((d) => { const m = times3(n[d], k); return [m[0] * sign, m[1] * sign, m[2] * sign, 0, 0, 0]; }) };
  }

  private face(kind: 'full' | 'front' | 'back', i: number, u: number, v: number): SurfacePoint {
    const { S, N } = this.middle(i, u, v), side = kind === 'back' ? -1 : 1, off = side * this.half, push = this.pushes[i], moved = push?.at({ chart: 'front', u, v, rest: this.restOf(i).at('', u, v) } as Spot);
    const shift = this.half && this.shifted[i] ? this.shiftIn(i, u, v) : undefined, far = moved ? plus(moved, still(off)) : still(off);
    let F = plusV(S, timesV(N, far));
    if (shift) F = plusV(F, scaledV(shift, off));
    const du = read(F, 1), dv = read(F, 2), { sign } = this.net.patches[i], n = mul(unit(cross(du, dv)), side * sign);
    // With strokes the bend by differences would take minutes, and beside a crease it is only a little off without the shift of the walls.
    const simple = !moved && (!shift || this.strokes.length > 0), own = this;
    return { point: read(F, 0), normal: n, du, dv, get curvature(): Vec2 {
      if (!simple) return own.bentAt((x, y) => own.face(kind, i, x, y), u, v, own.net.patches[i].sides.length === 3);
      const m = read(N, 0), [a, b] = principal(read(S, 1), read(S, 2), dot(read(S, 3), m), dot(read(S, 4), m), dot(read(S, 5), m)).map((k) => (side * k) / (1 - k * off)) as unknown as Vec2;
      return a >= b ? [a, b] : [b, a];
    } };
  }
  /** Principal curvatures by how the normal turns, a hair inside the chart. */
  private bentAt(at: (u: number, v: number) => { du: Vec3; dv: Vec3; normal: Vec3 }, u: number, v: number, three = false): Vec2 {
    const h = STEP, inside = (x: number): number => Math.min(1 - 2 * h, Math.max(2 * h, x));
    let [x, y] = [inside(u), inside(v)];
    if (three && x + y > 1 - 3 * h) { const over = (x + y - 1 + 3 * h) / 2; x = Math.max(h, x - over); y = Math.max(h, y - over); }
    const s = at(x, y), turn = (a: Vec3, b: Vec3): Vec3 => mul(sub(a, b), -1 / (2 * h)), nu = turn(at(x + h, y).normal, at(x - h, y).normal), nv = turn(at(x, y + h).normal, at(x, y - h).normal);
    return principal(s.du, s.dv, dot(nu, s.du), (dot(nu, s.dv) + dot(nv, s.du)) / 2, dot(nv, s.dv));
  }

  // ---- walls that meet along a crease

  private normalAt(i: number, u: number, v: number): Vec3 { return read(this.middle(i, u, v).N, 0); }
  /** Finds where the front of a shell runs at points where several walls meet. */
  private findShifts(): void {
    const { net } = this, n = (e: Edge): number => net.patches[e.patch].sides.length;
    for (const name of net.points.keys()) {
      const normals = net.patches.flatMap((p, i) => p.corners.flatMap((q, k) => (q === name ? [this.normalAt(i, ...corner(p.sides.length, k))] : [])));
      if (!normals.length || normals.every((x) => dot(x, normals[0]) > 1 - 1e-12)) continue;
      this.shifts.set(name, meeting(normals));
    }
    net.patches.forEach((p) => this.shifted.push(p.corners.some((c) => this.shifts.has(c)) || p.sides.some((s) => !s.curve.smooth && s.curve.uses.length === 2)));
    for (const loop of net.loops) {
      const total = loop.reduce((s, e) => s + net.patches[e.patch].sides[e.side].curve.long, 0);
      let from = 0;
      const outs = loop.map((e) => [0, 1].map((t) => { const { O } = this.border(e, t); return read(O, 0); }));
      this.beads.push({ edges: loop.map((e, j) => {
        const start = from, long = net.patches[e.patch].sides[e.side].curve.long, before = outs[(j + loop.length - 1) % loop.length][1], after = outs[(j + 1) % loop.length][0], to = j === loop.length - 1 ? 1 : (from * total + long) / total;
        const mitre = (a: Vec3, b: Vec3, at: string): Vec3 => {
          if (1 + dot(a, b) < 1 + SHARPEST) throw new IssueError({ code: 'corner-too-sharp', parts: [this.part], at: net.points.get(at), message: `The outline of '${this.part}' turns too sharply at '${at}' for a round rim.`, observed: Math.acos(Math.max(-1, dot(a, b))) / DEG, limit: Math.acos(SHARPEST) / DEG, unit: 'deg', hint: 'Cut the corner off with another curve.' });
          return mul(add(a, b), 1 / (1 + dot(a, b)));
        };
        const p = net.patches[e.patch], k = (s: 0 | 1): string => p.corners[(e.side + (p.sign > 0 ? s : 1 - s)) % n(e)];
        from = to;
        return { ...e, from: start, to, off: [sub(mitre(before, outs[j][0], k(0)), outs[j][0]), sub(mitre(outs[j][1], after, k(1)), outs[j][1])] };
      }) });
    }
  }
  /** Along a side, as functions of the way along it in the order of the patch: the normal of this patch, and where the front runs. */
  private walls(i: number, k: number, t: Jet2): { own: JV; front: JV } { const all = ((this.known[i] ??= [])[k] ??= kept((x) => this.wallsAt(i, k, x))); return { own: all(t, 'own'), front: all(t, 'front') }; }
  /** What the corners of each patch are shifted by. */
  private readonly spots: JV[][] = [];
  private readonly known: ReturnType<typeof kept<{ own: JV; front: JV }>>[][] = [];
  private wallsAt(i: number, k: number, t: Jet2): { own: JV; front: JV } {
    const { net } = this, p = net.patches[i], { curve, back } = p.sides[k], other = curve.uses.length === 2 && !curve.smooth ? curve.uses.find((u) => u.patch !== i || u.side !== k) : undefined;
    const normal = (patch: number, side: number, x: number, sign: number): JV => { const [u, v, du, dv] = onSide(net.patches[patch].sides.length, side, x), { N } = this.middle(patch, u, v); return each((d) => through([N[d][0], sign * (N[d][1] * du + N[d][2] * dv), 0], t)); };
    const meets = (x: number, jets: boolean): { own: JV; both: JV } => {
      const own = normal(i, k, x, jets ? 1 : 0);
      if (!other) return { own, both: own };
      const far = normal(other.patch, other.side, other.back === back ? x : 1 - x, jets ? (other.back === back ? 1 : -1) : 0);
      return { own, both: timesV(plusV(own, far), powered(plus(one, dotV(own, far)), inverse)) };
    };
    const ends = (this.ends[i] ??= [])[k] ??= [read(meets(0, false).both, 0), read(meets(1, false).both, 0)], { own, both } = meets(t[0], true), n = p.corners.length, [a, b] = [this.shifts.get(p.corners[k]), this.shifts.get(p.corners[(k + 1) % n])];
    let front = both;
    if (a) front = plusV(front, timesV(stillV(sub(a, ends[0])), near(t)));
    if (b) front = plusV(front, timesV(stillV(sub(b, ends[1])), near(less(t))));
    return { own, front };
  }
  /** What the front is shifted by beside the normal, fading in from the sides that need it. */
  private shiftIn(i: number, u: number, v: number): JV {
    const { corners, sides } = this.net.patches[i], x: Jet2 = [u, 1, 0, 0, 0, 0], y: Jet2 = [v, 0, 1, 0, 0, 0], off = (k: number, t: Jet2): JV => { const { own, front } = this.walls(i, k, t); return minusV(front, own); };
    const spot = (this.spots[i] ??= corners.map((c, k): JV => { const s = this.shifts.get(c); return s ? stillV(sub(s, this.normalAt(i, ...corner(sides.length, k)))) : stillV([0, 0, 0]); }));
    if (sides.length === 3) {
      const b = [plus(less(x), scaled(y, -1)), x, y];
      return [0, 1, 2].map((k) => { const s = b[(k + 1) % 3], t = b[(k + 2) % 3], weight = times(times(b[k], b[k]), plus(plus(still(3), scaled(b[k], -2)), scaled(times(s, t), 6))); return timesV(minusV(plusV(off(k, s), off((k + 2) % 3, less(t))), spot[k]), weight); }).reduce(plusV);
    }
    const X = less(x), Y = less(y);
    return minusV([timesV(off(0, x), near(y)), timesV(off(1, y), near(X)), timesV(off(2, X), near(Y)), timesV(off(3, Y), near(x))].reduce(plusV), ([[x, y], [y, X], [X, Y], [Y, x]] as const).map(([a, b], k) => timesV(spot[k], times(near(a), near(b)))).reduce(plusV));
  }

  // ---- the bead at an outline

  /** An outline at a share of one of its curves: the middle, where the front runs and the way out, by the way along the outline. */
  private border(e: Edge, x: number): { S: JV; V: JV; O: JV } {
    const p = this.net.patches[e.patch], forth = p.sign > 0, t: Jet2 = [forth ? x : 1 - x, forth ? 1 : -1, 0, 0, 0, 0], [u, v, du, dv] = onSide(p.sides.length, e.side, t[0]), { S } = this.middle(e.patch, u, v), k = t[1];
    const at = each((d) => [S[d][0], k * (S[d][1] * du + S[d][2] * dv), 0, S[d][3] * du * du + 2 * S[d][4] * du * dv + S[d][5] * dv * dv, 0, 0]), way = each((d) => [at[d][1], at[d][3], 0, 0, 0, 0]);
    const { own, front } = this.walls(e.patch, e.side, t);
    return { S: at, V: front, O: unitV(crossV(way, own)) };
  }
  private rimAt(loop: number, u: number, v: number): SurfacePoint {
    const { edges } = this.beads[loop], round = u === 1 ? 0 : u, e = edges.find((q) => round < q.to) ?? edges.at(-1)!, wide = e.to - e.from, own = this;
    const at = (x: number, w: number): { point: Vec3; du: Vec3; dv: Vec3; normal: Vec3 } => {
      const { S, V, O } = this.border(e, x), t: Jet2 = [x, 1, 0, 0, 0, 0], out = plusV(O, plusV(timesV(stillV(e.off[0]), near(t)), timesV(stillV(e.off[1]), near(less(t)))));
      const c = this.half * (w === 0.5 ? 0 : Math.cos(Math.PI * w)), s = this.half * (w === 0 || w === 1 ? 0 : Math.sin(Math.PI * w)), P = plusV(S, plusV(scaledV(V, c), scaledV(out, s))), du = mul(read(P, 1), 1 / wide), dv = mul(add(mul(read(V, 0), -s), mul(read(out, 0), c)), Math.PI);
      return { point: read(P, 0), du, dv, normal: unit(cross(dv, du)) };
    };
    const x = Math.min(1, Math.max(0, (round - e.from) / wide)), s = at(x, v);
    return { ...s, get curvature() { return own.bentAt((a, w) => { const q = at(a, w); return { ...q, du: mul(q.du, wide) }; }, x, v); } };
  }

  // ---- looking at the whole

  private volume(): number {
    let all = 0;
    const n = 8;
    this.net.patches.forEach((p, i) => { for (let a = 0; a < n; a++) for (let b = 0; b < n; b++) { const u = (a + 0.5) / n, v = (b + 0.5) / n; if (p.sides.length === 3 && u + v >= 1) continue; const { S, N } = this.middle(i, u, v); all += dot(read(S, 0), read(N, 0)) * len(cross(read(S, 1), read(S, 2))); } });
    return all;
  }
  /** Most that a patch turns along one of its two ways, degrees. */
  private turnOf(i: number): number {
    const n = 6, three = this.net.patches[i].sides.length === 3, normals = Array.from({ length: n + 1 }, (_, a) => Array.from({ length: n + 1 }, (_, b) => (three && a + b > n ? undefined : this.normalAt(i, a / n, b / n))));
    let most = 0;
    for (let a = 0; a <= n; a++) for (const line of [normals[a], normals.map((r) => r[a])]) { let sum = 0; for (let b = 1; b <= n; b++) if (line[b] && line[b - 1]) sum += Math.acos(Math.min(1, Math.max(-1, dot(line[b]!, line[b - 1]!)))); most = Math.max(most, sum / DEG); }
    return most;
  }
  /** Where strokes have folded the surface over, or bent it more tightly than its walls allow. */
  private mostFolded(): Issue | undefined {
    const { half, part, strokes } = this, small = Math.min(...strokes.map((s) => s.falloff)), touched = new Set(strokes.flatMap((s) => [s, ...(s.copies ?? [])].flatMap((one) => [...one.on!.patches])));
    let least = Infinity, at: Vec3 = [0, 0, 0], place: [number, number, number] = [0, 0, 0], fill = 0, tight: Vec3 = at;
    for (const i of touched) {
      const three = this.net.patches[i].sides.length === 3, [n, m] = this.sizes[i].map((x) => Math.min(200, Math.max(12, Math.ceil((8 * x) / small))));
      for (let a = 0; a <= n; a++) for (let b = 0; b <= m; b++) {
        const [u, v] = [a / n, b / m];
        if (three && u + v > 1) continue;
        const { same, kept, point } = this.struckAt(i, u, v);
        if (same) continue;
        if (kept < least) { least = kept; at = point; place = [i, u, v]; }
        if (!half) continue;
        const { S, N } = this.middle(i, u, v), out = read(N, 0), k = half * Math.max(...principal(read(S, 1), read(S, 2), dot(read(S, 3), out), dot(read(S, 4), out), dot(read(S, 5), out)).map(Math.abs));
        if (k > fill) { fill = k; tight = read(S, 0); }
      }
    }
    const [i, u, v] = place, size = (s: Stroke): number => this.struckAt(i, u, v, strokes.filter((x) => x !== s)).kept - least;
    if (least < LEAST_LEFT) return blame({ code: 'surface-fold', parts: [part], at, observed: least, limit: LEAST_LEFT, unit: 'ratio', message: `'${part}' folds over itself where its surface is moved: ${least.toFixed(2)} of its area is left there.` }, strokes.map((s) => ({ name: s.name, size: Math.max(1e-12, size(s)) })));
    if (fill > 0.95) return blame({ code: 'too-thick-for-bend', parts: [part], at: tight, observed: half, limit: half / fill, unit: 'mm', message: `A stroke bends '${part}' with a radius of ${(half / fill).toFixed(3)} mm, and half its thickness is ${half} mm.`, hint: 'Lower its amount or widen it.' }, strokes.map((s) => ({ name: s.name, size: Math.abs(s.amount) })));
    return undefined;
  }
  /** Everything that would make a mesh of it fold over or cut into itself close by. */
  faults(): Issue[] {
    const { net, part, half } = this, out: Issue[] = [], n = 12, say = (code: string, message: string, more: Partial<Issue> = {}): void => { out.push({ code, message, parts: [part], ...more }); };
    if (half) for (const c of net.curves) if (!c.smooth && c.uses.length === 2) for (const t of [0, 0.25, 0.5, 0.75, 1]) {
      const [a, b] = c.uses.map(({ patch, side, back }) => { const [u, v] = onSide(net.patches[patch].sides.length, side, back ? 1 - t : t); return this.normalAt(patch, u, v); });
      if (dot(a, b) < SHARPEST) { say('crease-too-sharp', `The crease '${c.name}' of '${part}' folds back on itself by ${(Math.acos(Math.max(-1, dot(a, b))) / DEG).toFixed(0)} degrees, which its walls can't follow.`, { at: pointOf(c, t), observed: Math.acos(Math.max(-1, dot(a, b))) / DEG, limit: Math.acos(SHARPEST) / DEG, unit: 'deg', hint: 'Open it, or run a narrow patch along the fold.' }); break; }
    }
    if (this.strokes.length) { const worst = this.mostFolded(); if (worst) return [worst]; }
    net.patches.forEach((p, i) => {
      const three = p.sides.length === 3;
      let folded: Vec3 | undefined, tight: { at: Vec3; radius: number } | undefined, crossed: Vec3 | undefined, room = Infinity, there: Vec3 = [0, 0, 0];
      const grid = new Map<string, Vec3>();
      for (let a = 0; a <= n; a++) for (let b = 0; b <= (three ? n - a : n); b++) {
        const [u, v] = [a / n, b / n], { S, N } = this.middle(i, u, v), m = read(N, 0), at = read(S, 0);
        if (this.bending) { const r = this.bending.room(read(this.strokes.length ? this.drawnOn(i, u, v) : this.plain(i, u, v), 0)); if (r < room) { room = r; there = at; } }
        if (!m.every(Number.isFinite) || [`${a - 1} ${b}`, `${a} ${b - 1}`].some((k) => grid.has(k) && dot(grid.get(k)!, m) < 0)) folded ??= at;
        grid.set(`${a} ${b}`, m);
        if (!half || folded) continue;
        const k = Math.max(...principal(read(S, 1), read(S, 2), dot(read(S, 3), m), dot(read(S, 4), m), dot(read(S, 5), m)).map(Math.abs));
        if (k * half > 0.95 && 1 / k < (tight?.radius ?? Infinity)) tight = { at, radius: 1 / k };
        for (const [kind, sign] of [['front', 1], ['back', -1]] as const) if (this.shifted[i] && !(dot(this.face(kind, i, u, v).normal, m) * sign > 0.1)) crossed ??= at;
      }
      if (room < 0.05) say('too-tight-to-bend', `The effects of '${part}' bend it more tightly than patch '${p.name}' reaches from the axis.`, { at: there, hint: 'Lower their amounts, spread them over a longer stretch, or move `axis` closer to the inside of the bend.' });
      else if (folded) say('patch-folds', `Patch '${p.name}' of '${part}' folds over itself.`, { at: folded, hint: 'Its sides turn in too far, or its corners are not in order. Cut it into several patches.' });
      else if (tight) say('too-thick-for-bend', `Patch '${p.name}' of '${part}' bends with a radius of ${tight.radius.toFixed(3)} mm, and half its thickness is ${half} mm.`, { at: tight.at, observed: half, limit: tight.radius, unit: 'mm', hint: 'Make it thinner, or its curves flatter.' });
      else if (crossed) say('too-thick-for-crease', `The walls of patch '${p.name}' of '${part}' have no room between its creases.`, { at: crossed, hint: 'Make it thinner, or the patch wider.' });
    });
    return out;
  }

  // ---- the mesh

  tessellate(edge: number): Mesh { return this.laid(edge, (chart, u, v) => this.evaluate(chart, u, v)).finish(); }
  /** Vertices of such a mesh, without working out where they are. */
  verticesAt(edge: number): number { let n = 0; this.laid(edge, () => { n++; return NOWHERE; }); return n; }
  private laid(edge: number, place: (chart: string, u: number, v: number) => SurfacePoint): PartBuilder {
    const { net, half, charts } = this, b = new PartBuilder(this.part, this.kind, charts), asks = net.patches.map((p) => p.rows ?? 0);
    // The points on a curve are made once, for what both patches ask for together.
    const steps = new Map<Curve, number[]>();
    const wished = (i: number, k: number): number => asks[i] || Math.max(2, Math.ceil(net.patches[i].sides[k].curve.long * this.stretch(i, k) / edge), Math.ceil(this.turns[i] / TURN));
    for (const c of net.curves) {
      const all = [0, 1];
      for (const { patch, side } of c.uses) { const n = wished(patch, side); for (let j = 1; j < n; j++) all.push(j / n); }
      steps.set(c, all.sort((x, y) => x - y).filter((x, j) => !j || x - all[j - 1] > 1e-9));
    }
    const faces = half ? [0, 1] as const : [0] as const, welds = faces.map(() => new Map<string, number>());
    const key = (c: Curve, t: number): string => (t === 0 ? c.from : t === 1 ? c.to : `${c.name} ${t}`);
    net.patches.forEach((p, i) => {
      const n = p.sides.length, chart = (f: number): number => (half ? 2 * i + f : i);
      for (const f of faces) {
        const put = (u: number, v: number, name?: string): number => { const at = name === undefined ? undefined : welds[f].get(name), id = b.vertex(chart(f), u, v, place(charts[chart(f)].id, u, v), at); if (name !== undefined && at === undefined) welds[f].set(name, id); return id; };
        const outward = (p.sign > 0) === (f === 0), three = (x: number, y: number, z: number): void => { if (outward) b.triangle(x, y, z); else b.triangle(x, z, y); };
        // Each side with its first point and without its last.
        const rim = p.sides.map(({ curve, back }, k) => { const list = steps.get(curve)!, own = back ? list.map((_, j) => list[list.length - 1 - j]) : list; return own.map((t) => ({ t: back ? 1 - t : t, name: key(curve, t) })).map(({ t, name }) => { const [u, v] = onSide(n, k, t); return { t, uv: [u, v] as Vec2, name }; }); });
        const ids = new Map<string, number>(), line = rim.map((side) => side.map(({ uv, name, t }) => { const key = `${name} ${uv[0]} ${uv[1]}`; if (!ids.has(key)) ids.set(key, put(uv[0], uv[1], name)); return { t, id: ids.get(key)! }; }));
        if (n === 4) {
          const nu = Math.max(2, wished(i, 0), wished(i, 2)), nv = Math.max(2, wished(i, 1), wished(i, 3)), inner = Array.from({ length: nu - 1 }, (_, a) => Array.from({ length: nv - 1 }, (_, c) => put((a + 1) / nu, (c + 1) / nv)));
          for (let a = 0; a + 1 < nu - 1; a++) for (let c = 0; c + 1 < nv - 1; c++) { const [q, r, s, t] = [inner[a][c], inner[a + 1][c], inner[a + 1][c + 1], inner[a][c + 1]]; if ((a + c) % 2) { three(q, r, s); three(q, s, t); } else { three(q, r, t); three(r, s, t); } }
          const near = [inner.map((r, a) => ({ t: (a + 1) / nu, id: r[0] })), inner.at(-1)!.map((id, c) => ({ t: (c + 1) / nv, id })), inner.map((r, a) => ({ t: 1 - (a + 1) / nu, id: r.at(-1)! })).reverse(), inner[0].map((id, c) => ({ t: 1 - (c + 1) / nv, id })).reverse()];
          line.forEach((side, k) => zip(side, near[k], three));
        } else {
          const m = Math.max(3, wished(i, 0), wished(i, 1), wished(i, 2)), id = new Map<string, number>(), at = (x: number, y: number): number => id.get(`${x} ${y}`)!;
          for (let x = 1; x < m; x++) for (let y = 1; x + y < m; y++) id.set(`${x} ${y}`, put(x / m, y / m));
          for (let x = 1; x < m; x++) for (let y = 1; x + y < m; y++) { if (x + y + 1 < m) three(at(x, y), at(x + 1, y), at(x, y + 1)); if (x + y + 2 < m) three(at(x + 1, y), at(x + 1, y + 1), at(x, y + 1)); }
          const count = m - 2, near = [Array.from({ length: count }, (_, j) => ({ t: (j + 1.5) / m, id: at(j + 1, 1) })), Array.from({ length: count }, (_, j) => ({ t: (j + 1.5) / m, id: at(m - 2 - j, j + 1) })), Array.from({ length: count }, (_, j) => ({ t: (j + 1.5) / m, id: at(1, m - 2 - j) }))];
          line.forEach((side, k) => zip(side, near[k], three));
        }
      }
    });
    net.loops.forEach((loop, l) => {
      const chart = 2 * net.patches.length + l, across = Math.max(BEAD, Math.ceil((Math.PI * half) / edge)), { edges } = this.beads[l], columns: number[][] = [];
      loop.forEach((e, j) => {
        const p = net.patches[e.patch], { curve, back } = p.sides[e.side], list = steps.get(curve)!, forth = (p.sign > 0) !== back;
        for (let q = 0; q < list.length - 1; q++) {
          const t = forth ? list[q] : list[list.length - 1 - q], x = forth ? t : 1 - t, u = edges[j].from + x * (edges[j].to - edges[j].from), name = key(curve, t);
          columns.push(Array.from({ length: across + 1 }, (_, w) => b.vertex(chart, u, w / across, place(charts[chart].id, u, w / across), w === 0 ? welds[0].get(name)! : w === across ? welds[1].get(name)! : -1)));
        }
      });
      // The seam has its own vertices at u = 1.
      columns.push(columns[0].map((id, w) => b.vertex(chart, 1, w / across, place(charts[chart].id, 1, w / across), id)));
      for (let q = 0; q + 1 < columns.length; q++) for (let w = 0; w < across; w++) { const [a, c, d, e] = [columns[q][w], columns[q + 1][w], columns[q + 1][w + 1], columns[q][w + 1]]; b.triangle(a, e, c); b.triangle(c, e, d); }
    });
    return b;
  }
  /** How much longer a side is than the sum of the straight ways between its places. */
  private readonly stretched = new Map<string, number>();
  private stretch(i: number, k: number): number {
    const p = this.net.patches[i], { curve } = p.sides[k];
    if (!this.stretched.has(curve.name)) { let sum = 0, last: Vec3 | undefined; for (let j = 0; j <= 24; j++) { const [u, v] = onSide(p.sides.length, k, j / 24), at = read(this.middle(i, u, v).S, 0); if (last) sum += dist(at, last); last = at; } this.stretched.set(curve.name, sum / curve.long); }
    return this.stretched.get(curve.name)!;
  }
}

const NOWHERE: SurfacePoint = { point: [0, 0, 0], normal: [0, 0, 1], du: [1, 0, 0], dv: [0, 1, 0], curvature: [0, 0] };
/** The address of a corner, and of a place on a side with how u and v change along it. */
const corner = (n: number, k: number): [number, number] => { const [u, v] = onSide(n, k % n, 0); return [u, v]; };
function onSide(n: number, k: number, t: number): [number, number, number, number] {
  if (n === 3) return k === 0 ? [t, 0, 1, 0] : k === 1 ? [1 - t, t, -1, 1] : [0, 1 - t, 0, -1];
  return k === 0 ? [t, 0, 1, 0] : k === 1 ? [1, t, 0, 1] : k === 2 ? [1 - t, 1, -1, 0] : [0, 1 - t, 0, -1];
}
/** The shortest way out of a point that is 1 along each of these normals, or as nearly as they allow. */
function meeting(normals: readonly Vec3[]): Vec3 {
  const e = 1e-7, rows = [0, 1, 2].map((r) => [0, 1, 2].map((c) => normals.reduce((s, n) => s + n[r] * n[c], r === c ? e : 0))) as unknown as [Vec3, Vec3, Vec3], b = normals.reduce(add), det = dot(rows[0], cross(rows[1], rows[2]));
  return mul(add(add(mul(cross(rows[1], rows[2]), b[0]), mul(cross(rows[2], rows[0]), b[1])), mul(cross(rows[0], rows[1]), b[2])), 1 / det);
}
/** Fills the strip between a side of a patch and the first row inside it, by how far along both are. The side lies to the right of its way. */
function zip(side: readonly { t: number; id: number }[], row: readonly { t: number; id: number }[], three: (a: number, b: number, c: number) => void): void {
  let i = 0, j = 0;
  while (i < side.length - 1 || j < row.length - 1) {
    const next = i < side.length - 1 ? (side[i].t + side[i + 1].t) / 2 : Infinity, over = j < row.length - 1 ? (row[j].t + row[j + 1].t) / 2 : Infinity;
    if (next <= over) { three(side[i].id, side[i + 1].id, row[j].id); i++; } else { three(side[i].id, row[j + 1].id, row[j].id); j++; }
  }
}

/** Cuts so that each comes after the one that made the piece it cuts. What no patch leads to is left out. */
export function inOrder<T extends CutSpec>(cuts: Readonly<Record<string, T>>, patches: Iterable<string>): T[] {
  const known = new Set(patches), left = Object.values(cuts), out: T[] = [];
  for (let i = 0; i >= 0;) { i = left.findIndex((c) => known.has(c.patch)); if (i >= 0) { const [c] = left.splice(i, 1); out.push(c); known.delete(c.patch); c.into.forEach((n) => known.add(n)); } }
  return out;
}

/** The shape, or every reason there is none. */
export function makePatches(spec: PatchesSpec): Made {
  const issues: Issue[] = [], refuse = (code: string, message: string, more: Partial<Issue> = {}): void => { if (issues.length < 24) issues.push({ code, message, parts: [spec.part], ...more }); }, failed = (): boolean => issues.length > 0;
  try {
    const net = netOf(spec, refuse, failed);
    if (net) shapeCurves(spec, net, refuse);
    if (spec.effects?.length && !(spec.axis && dist(spec.axis.from, spec.axis.to) > 1e-6)) refuse('missing', `'${spec.part}' has effects that turn it and no \`axis\` to turn about.`, { hint: 'Give axis: { from: [x, y, z], to: [x, y, z] }.' });
    if (!net || failed()) return { status: 'invalid-input', issues };
    const carrier = new PatchesCarrier(spec, net);
    issues.push(...carrier.faults());
    return failed() ? { status: 'infeasible', issues } : { status: 'ok', carrier, issues: [] };
  } catch (error) {
    if (!(error instanceof IssueError)) throw error;
    return { status: 'invalid-input', issues: [error.issue] };
  }
}
