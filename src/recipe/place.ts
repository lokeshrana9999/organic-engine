// Where parts sit: the frame a part grows in, and a carrier moved, turned and resized as a whole.
import type { Carrier, Chart, FineZone, Issue, Mesh, RestShape, SurfacePoint, Vec2, Vec3 } from '../contract/types.ts';
import { HollowCarrier, INNER, IssueError, PatchesCarrier } from '../carriers/index.ts';
import { scaled } from '../math/jet.ts';
import { DEG, add, combine, cross, dist, dot, leastAligned, len, mad, mul, reject, sub, unit } from '../math/vec.ts';

/** A right-handed frame on a parent: `along` is the way it grows, `out` points away from its middle. */
export interface Frame {
  /** On the parent's middle line. */
  origin: Vec3;
  along: Vec3;
  out: Vec3;
  side: Vec3;
  /** From the middle line to the surface, along `out`. 0 at the tip and without a parent. */
  depth: number;
  /** Rough radius of the parent there, also at its tip. On a sheet the room up to its outline. Infinity without a parent. */
  girth: number;
  /** On a sheet: whether it leaves through a face or through the edge. What reaches through a face to the other side is cut away there. */
  from?: 'face' | 'edge';
  /** On a wall that bends: the radius it bends with there, mm. */
  round?: number;
  /** What grows here goes on through the wall, so it starts past its other face. */
  through?: boolean;
  /** What it grows out of is a line: places on it, mm, closed for the loop of a tube and open for the root of a sheet. */
  line?: { points: readonly Vec3[]; closed: boolean };
  /** At an edge: which way the front of the sheet faces, for what goes on in its plane. */
  front?: Vec3;
}

/** Where on its parent a part starts, as a recipe says it. */
export interface Spot { at: number; around: number; aside: number; face?: Face; across?: number; /** On a part made of patches one of these three. */ patch?: string; curve?: readonly string[]; loop?: readonly string[]; over?: number }
export type Face = 'front' | 'back' | 'left' | 'right' | 'outer' | 'inner';

export function frameAt(position: Vec3, direction: Vec3): Frame {
  const along = unit(direction), out = unit(reject(leastAligned(along), along));
  return { origin: position, along, out, side: cross(along, out), depth: 0, girth: Infinity };
}

const middle = (c: Carrier, v: number): Vec3 => {
  const id = c.charts[0].id, p = [0, 0.25, 0.5, 0.75].map((u) => c.evaluate(id, u, v).point);
  return mul(p.reduce(add), 1 / 4);
};

/** The frame at a place on a swept part. At the tip the frame points straight on. */
export function frameOn(parent: Carrier, at: number, around: number, aside = 0): Frame {
  if (parent.rest?.round) return frameOnRing(parent, at, around, aside);
  const u = ((around / 360) % 1 + 1) % 1, id = parent.charts[0].id, tip = at > 1 - 1e-6, foot = at < 1e-6;
  // Close to an end the rings shrink to a point, so the direction is read a little further in.
  const v = Math.min(0.97, Math.max(0.03, at)), a = middle(parent, v - 0.01), b = middle(parent, v + 0.01);
  const along = unit(sub(b, a)), here = tip || foot ? parent.evaluate(id, 0, tip ? 1 : 0).point : middle(parent, at);
  const spoke = reject(sub(parent.evaluate(id, u, v).point, middle(parent, v)), along), out = unit(spoke);
  const way = foot ? mul(along, -1) : along;
  const frame: Frame = { origin: here, along: way, out, side: cross(way, out), depth: tip || foot ? 0 : len(reject(sub(parent.evaluate(id, u, at).point, here), along)), girth: len(reject(sub(parent.evaluate(id, u, Math.min(0.9, Math.max(0.1, at))).point, middle(parent, Math.min(0.9, Math.max(0.1, at)))), along)) };
  if (!aside || tip || foot) return frame;
  // Moved to the side, the way out is the far crossing of a straight line with the section there.
  const ring = Array.from({ length: 129 }, (_, i) => { const p = reject(sub(parent.evaluate(id, (i % 128) / 128, at).point, here), along); return { out: dot(p, out), side: dot(p, frame.side) - aside }; });
  let depth = -Infinity, reach = 0;
  for (let i = 0; i < 128; i++) {
    const [a1, b1] = [ring[i], ring[i + 1]];
    reach = Math.max(reach, Math.sign(aside) * (a1.side + aside));
    if ((a1.side > 0) !== (b1.side > 0)) depth = Math.max(depth, a1.out + ((b1.out - a1.out) * a1.side) / (a1.side - b1.side));
  }
  if (!(depth > 0)) throw new IssueError({ code: 'beside-the-part', message: `A shift of ${aside} mm to the side misses '${parent.part}', which reaches ${reach.toFixed(1)} mm there.`, parts: [parent.part], observed: Math.abs(aside), limit: reach, unit: 'mm' });
  return { ...frame, origin: mad(here, frame.side, aside), depth };
}

/** The same on a ring, whose length runs on from its end into its start. */
function frameOnRing(ring: Carrier, at: number, around: number, aside: number): Frame {
  if (aside) throw new IssueError({ code: 'wrong-place', message: `aside is for parts with ends, and '${ring.part}' is a ring.`, parts: [ring.part], hint: 'Use on.around to go round it.' });
  const u = ((around / 360) % 1 + 1) % 1, id = ring.charts[0].id, held = (v: number): number => v - Math.floor(v), v = held(at), origin = middle(ring, v), along = unit(sub(middle(ring, held(v + 0.01)), middle(ring, held(v - 0.01))));
  const spoke = reject(sub(ring.evaluate(id, u, v).point, origin), along), out = unit(spoke);
  return { origin, along, out, side: cross(along, out), depth: len(spoke), girth: len(spoke) };
}

// ---------------------------------------------------------------- on a sheet

const NARROW = 1e-3;
/** The address on a sheet's face of a place on its flat pattern: a share of the length, and mm across. Undefined beside the outline. */
export function addressOn(c: Carrier, along: number, across: number): [number, number] | undefined {
  if (!c.rest) return [0.5, along];
  let u = Math.min(1 - NARROW, Math.max(NARROW, 0.5 - across / (2 * c.rest.wide))), v = Math.min(1 - NARROW, Math.max(NARROW, along));
  const { length } = c.rest, look = (x: number, y: number) => { const p = c.rest!.at('front', x, y); return { p, dx: (along - p.along[0]) * length, dy: across - p.across[0] }; }, inside = (x: number): number => Math.min(1, Math.max(0, x));
  let { p, dx, dy } = look(u, v);
  for (let i = 0; i < 60 && Math.hypot(dx, dy) > 1e-10; i++) {
    const [a, b, d, e] = [p.along[1] * length, p.along[2] * length, p.across[1], p.across[2]], det = a * e - b * d;
    if (!det) break;
    const su = (e * dx - b * dy) / det, sv = (a * dy - d * dx) / det;
    let k = 1, better = false;
    for (; k > 1e-4 && !better; k /= 2) {
      const x = inside(u + k * su), y = inside(v + k * sv), next = look(x, y);
      if (Math.hypot(next.dx, next.dy) >= Math.hypot(dx, dy)) continue;
      better = true;
      [u, v] = [x, y];
      ({ p, dx, dy } = next);
    }
    if (!better) break;
  }
  return Math.hypot(dx, dy) < 1e-6 ? [u, v] : undefined;
}

/** The way of the length and the way out turned about it: 0 towards the tip, 90 to the left as seen on the front. */
const turnedTo = (along: Vec3, side: Vec3, degrees: number): Vec3 => combine(Math.cos(degrees * DEG), along, Math.sin(degrees * DEG), side, 0, along);

/** The frame at a place on a sheet, `hidden` being the share of its length that lies inside its own parent. */
export function frameOnSheet(c: Carrier, { at, around, aside, face = 'front', across = 0 }: Spot, hidden: number): Frame {
  const refuse = (code: string, message: string, more: Partial<Issue> = {}): never => { throw new IssueError({ code, message, parts: [c.part], ...more }); };
  if (aside) refuse('wrong-place', `aside is for round parts, and '${c.part}' is a sheet.`, { hint: 'Use on.across to go to the side.' });
  const { length, wide } = c.rest ?? { length: c.charts[0].restSize[1], wide: c.charts[0].restSize[0] / 2 }, along = at === 1 ? 1 : hidden + at * (1 - hidden);
  const faces = (u: number, v: number): [Vec3, Vec3] => [c.evaluate('front', u, v).point, c.evaluate('back', u, v).point];
  if (face === 'front' || face === 'back') {
    const found = addressOn(c, along, across * wide), edge = found && (c.rest?.at('front', ...found).edge[0] ?? wide);
    const half = found ? dist(...faces(...found)) / 2 : 0;
    if (!found || !(edge! > half)) return refuse('beside-the-part', `at ${at}, across ${across} lies ${found ? 'on the edge of' : 'beside'} '${c.part}'.`, { hint: "Across is a share of the widest half width, not of the width at that place. To grow out of the edge, set on.face to 'left' or 'right'." });
    const s = c.evaluate(face, ...found), other = c.evaluate(face === 'front' ? 'back' : 'front', ...found).point, out = s.normal, up = unit(reject(s.dv, out)), left = mul(unit(reject(reject(s.du, up), out)), -1);
    const way = turnedTo(up, left, around);
    return { origin: mul(add(s.point, other), 0.5), along: way, out, side: cross(way, out), depth: half, girth: edge!, from: 'face' };
  }
  if (across) refuse('wrong-place', `across is for the faces of a sheet, and '${face}' is an edge of '${c.part}'.`, { hint: 'Leave it out, or grow from the front or back.' });
  if (around) refuse('wrong-place', `around turns what grows on a face, and '${face}' is an edge of '${c.part}'.`, { hint: 'Lean it with angle: below 90 towards the tip, above towards the base.' });
  const strip = !c.charts.some((q) => q.id === 'rim'), left = face === 'left';
  // Once around the rim goes from the base up the left side to the tip and down the right one.
  const place = (t: number): { s: SurfacePoint; along: number } => { const q: [string, number, number] = strip ? [face, 0.5, t] : ['rim', left ? t / 2 : 1 - t / 2, 0.5]; return { s: c.evaluate(...q), along: c.rest ? c.rest.at(...q).along[0] : t }; };
  let lo = 0, hi = 1;
  for (let i = 0; i < 52; i++) { const m = (lo + hi) / 2; if (place(m).along < along) lo = m; else hi = m; }
  const { s } = place(at === 0 && !hidden ? 0 : at === 1 ? 1 : (lo + hi) / 2), out = s.normal, up = unit(reject(strip ? s.dv : mul(s.du, left ? 1 : -1), out));
  const half = strip ? 0 : 1 / -Math.min(...s.curvature), side = cross(up, out);
  return { origin: mad(s.point, out, -half), along: up, out, side, front: mul(side, left ? 1 : -1), depth: half || 1e-3, girth: Math.min(wide, length / 4), from: 'edge' };
}

/** The frame at a place on the wall of a hollow part, on either face of it. */
function frameOnWall(c: HollowCarrier, { at, around, aside, face = 'outer', across }: Spot): Frame {
  const wrong = (message: string, hint: string): never => { throw new IssueError({ code: 'wrong-place', message, parts: [c.part], hint }); };
  if (across !== undefined) wrong(`across is for sheets, and '${c.part}' is a hollow part.`, 'Use on.around to go round it.');
  if (aside) wrong(`aside is for parts that are solid all through, and '${c.part}' is hollow.`, 'Use on.around to go round it.');
  if (face !== 'outer' && face !== 'inner') wrong(`'${c.part}' is hollow, and its faces are outer and inner, not ${face}.`, "Set on.face to 'outer' or 'inner', or leave it out.");
  const id = c.charts[0].id, u = ((around / 360) % 1 + 1) % 1;
  let lo = 0, hi = 1;
  for (let i = 0; i < 52; i++) { const m = (lo + hi) / 2; if (c.rest.at(id, u, m).along[0] < at) lo = m; else hi = m; }
  const v = at === 0 ? 0 : at === 1 ? 1 : (lo + hi) / 2, s = c.evaluate(id, u, v), other = c.evaluate(INNER, u, c.behind(v)), out = face === 'outer' ? s.normal : mul(s.normal, -1), along = unit(reject(s.dv, out));
  const { start, end } = c.hollow, room = Math.min(start === 'closed' ? Infinity : at * c.rest.length, end === 'closed' ? Infinity : (1 - at) * c.rest.length);
  const half = dist(s.point, other.point) / 2, round = 1 / Math.max(1e-9, ...s.curvature.map(Math.abs)) - 2 * half;
  if (!(room > half)) throw new IssueError({ code: 'at-an-opening', message: `at ${at} lies on the open end of '${c.part}', and nothing can grow there.`, parts: [c.part], hint: 'Move it further in with on.at.' });
  return { origin: mul(add(s.point, other.point), 0.5), along, out, side: cross(along, out), depth: half, girth: Math.min(room, round), from: 'face', round };
}

const PIECES = 97;
/** The frame at a place on a patch, along one of its lines, or in the middle of a closed row of them. */
export function frameOnPatches(c: PatchesCarrier, { at, around, aside, face = 'front', across = 0, patch, curve, loop, over }: Spot, on: { part: string; type: string }): Frame {
  const refuse = (code: string, message: string, more: Partial<Issue> = {}): never => { throw new IssueError({ code, message, parts: [on.part, c.part], ...more }); }, shell = c.wall > 0;
  const given = Object.entries({ patch, curve, loop }).filter(([, x]) => x !== undefined).map(([k]) => k), names = [...c.pieces.keys()].filter((n) => !c.halves.has(n)), listed = (all: readonly string[]): string => all.slice(0, 40).join(', ');
  if (given.length !== 1) refuse(given.length ? 'two-places' : 'missing', given.length ? `'${on.part}' has both on.${given[0]} and on.${given[1]}, and grows in one place.` : `'${c.part}' is made of patches, and '${on.part}' doesn't say on which one it grows.`, { hint: `Set on.patch to one of ${listed(names)}, or on.curve for a sheet along a line, or on.loop for a tube out of a closed row of curves.` });
  if (aside) refuse('wrong-place', `aside is for round parts, and '${c.part}' is made of patches.`, { hint: 'Use on.across to go to the side.' });
  if (over !== undefined && !loop) refuse('unused-field', `'${on.part}' has on.over without on.loop.`, { hint: 'Leave it out.' });
  if (face !== 'front' && (face !== 'back' || !shell)) refuse('wrong-place', shell ? `'${c.part}' has the faces front and back, and no '${face}'.` : `'${c.part}' is full and has only its outside, not a face '${face}'.`, { hint: shell ? 'Set on.face to front or back.' : 'Leave out on.face.' });
  const look = ({ patch: p, u, v }: { patch: number; u: number; v: number }): SurfacePoint => c.evaluate(c.chartOf(p, face as 'front' | 'back'), u, v);
  const made = (s: SurfacePoint, up: Vec3, reach: number, more: Partial<Frame> = {}): Frame => {
    const out = more.out ?? s.normal, depth = shell ? c.wall / 2 : 1e-3, bends = Math.max(1e-9, ...s.curvature.map(Math.abs));
    return { origin: mad(s.point, out, -depth), along: up, out, side: cross(up, out), depth, girth: reach, from: 'face', round: 1 / bends, ...more };
  };
  if (patch !== undefined) {
    // One that was cut still goes by its own name as well: that stands for both halves.
    const piece = c.pieces.get(patch);
    if (!piece) return refuse('unknown-patch', `'${c.part}' has no patch '${patch}'.`, { hint: `Its patches: ${listed(names)}.` });
    const place = c.addressIn(piece, at, across);
    if (!place) return refuse('beside-the-part', `at ${at}, across ${across} lies beside patch '${patch}' of '${c.part}', which has three sides.`, { hint: 'Its third side runs from at 1, across 1 to at 0, across -1. Lower at or raise across.' });
    const s = look({ patch: piece.patch, u: place[0], v: place[1] }), up = unit(reject(s.du, s.normal)), left = mul(unit(reject(reject(s.dv, up), s.normal)), -1);
    return made(s, turnedTo(up, left, around), c.roomAt(s.point));
  }
  const lines = (curve ?? loop!).map((name) => {
    const back = name.startsWith('-'), line = c.lineOf(back ? name.slice(1) : name);
    return { back, line: line ?? refuse('unknown-curve', `'${c.part}' has no curve '${name}'.`, { hint: `Its curves: ${listed(c.lines)}.` }) };
  }), spots = lines.flatMap(({ back, line }, i) => Array.from({ length: PIECES - (i < lines.length - 1 ? 1 : 0) }, (_, k) => look(line!(back ? 1 - k / (PIECES - 1) : k / (PIECES - 1)))));
  const points = spots.map((s) => s.point), gap = lines.findIndex(({ back, line }, i) => i + 1 < lines.length && dist(look(line!(back ? 0 : 1)).point, look(lines[i + 1].line!(lines[i + 1].back ? 1 : 0)).point) > 1e-6), closed = dist(points[0], points.at(-1)!) < 1e-6;
  if (gap >= 0) refuse('loop-open', `The curves '${(curve ?? loop!)[gap]}' and '${(curve ?? loop!)[gap + 1]}' of on.${curve ? 'curve' : 'loop'} don't follow each other.`, { hint: 'List them in order, with - in front of one that is run through backwards.' });
  if (curve !== undefined) {
    if (on.type !== 'sheet') refuse('wrong-place', `on.curve is for a sheet, whose root follows the line, and '${on.part}' is a ${on.type}.`, { hint: 'Use on.patch, or on.loop for a tube.' });
    if (closed) refuse('closed-curve', `The line of on.curve on '${c.part}' is closed, and the root of a sheet has two ends.`, { hint: 'Grow a tube on it with on.loop, or cut the patch where the sheet is to grow.' });
    if (around !== 0 && around !== 180) refuse('wrong-place', `around turns a sheet away from the curve it follows, so with on.curve it is 0 or 180.`, { observed: around, unit: 'deg' });
    // Its middle is halfway between the ends as seen from the front, so that both sides are as wide. A place that rounding puts a hair before it is the middle.
    const chord = unit(sub(points.at(-1)!, points[0])), way = points.map((p) => dot(sub(p, points[0]), chord)), k = way.findIndex((w) => w >= way.at(-1)! / 2 - 1e-9 * way.at(-1)!), s = spots[k], tangent = unit(reject(sub(points[k + 1], points[k - 1]), s.normal)), side = around ? mul(tangent, -1) : tangent;
    // Behind the lowest place of the line, so that the whole root comes out of the surface.
    const low = Math.max(0, ...points.map((p) => dot(sub(s.point, p), s.normal))), depth = (shell ? c.wall / 2 : 1e-3) + low;
    return made(s, cross(s.normal, side), dist(points[0], points.at(-1)!), { depth, origin: mad(s.point, s.normal, -depth), round: undefined, line: { points: around ? points.toReversed() : points, closed: false } });
  }
  if (on.type !== 'tube') refuse('wrong-place', `on.loop is for a tube, which grows out of all of it, and '${on.part}' is a ${on.type}.`, { hint: 'Use on.patch.' });
  if (!closed) refuse('loop-open', `The curves of on.loop don't lead back to where they start.`, { at: points.at(-1), hint: "List them in order round it, with - in front of one that is run through backwards." });
  const ring = points.slice(0, -1), [first] = ring, twice = ring.map((p, i) => cross(sub(p, first), sub(ring[(i + 1) % ring.length], first))).reduce(add), mean = spots.reduce<Vec3>((a, s) => add(a, s.normal), [0, 0, 0]);
  if (!(len(twice) > 1e-9)) refuse('loop-flat', `on.loop of '${on.part}' encloses nothing.`);
  const out = mul(unit(twice), dot(twice, mean) < 0 ? -1 : 1), middle = mul(ring.reduce(add), 1 / ring.length), high = ring.map((p) => dot(sub(p, middle), out)), top = Math.max(...high), low = Math.min(...high), up = unit(reject(sub(first, middle), out));
  // It starts below the lowest place of the loop, so that all of it comes out of the surface.
  const depth = (shell ? c.wall / 2 : 1e-3) + top - low;
  return { origin: mad(middle, out, top - depth), along: turnedTo(up, cross(out, up), around), out, side: cross(turnedTo(up, cross(out, up), around), out), depth, girth: 2 * Math.max(...ring.map((p) => dist(p, middle))), from: 'face', line: { points: ring, closed: true } };
}

/** How far a wall bends away beside a place, `reach` mm from it. */
export const sagOf = ({ round = Infinity }: Frame, reach: number): number => (round === Infinity ? 0 : round - Math.sqrt(Math.max(0, round * round - reach * reach)));

/** The frame at a place on any part. */
export const frameOf = (c: Carrier, spot: Spot, hidden: number, on: { part: string; type: string }): Frame => {
  if (c instanceof PatchesCarrier) return frameOnPatches(c, spot, on);
  for (const key of ['patch', 'curve', 'loop', 'over'] as const) if (spot[key] !== undefined) throw new IssueError({ code: 'wrong-place', message: `on.${key} is for growing on a part made of patches, and '${c.part}' is none.`, parts: [on.part, c.part], hint: 'Leave it out, and say where with on.at and the fields beside it.' });
  if (c instanceof HollowCarrier) return frameOnWall(c, spot);
  if (c.kind === 'sheet') return frameOnSheet(c, spot, hidden);
  for (const key of ['face', 'across'] as const) if (spot[key] !== undefined) throw new IssueError({ code: 'wrong-place', message: `${key} is for sheets, and '${c.part}' is none.`, parts: [c.part], hint: 'Use on.around for the way round it.' });
  return frameOn(c, spot.at, spot.around, spot.aside);
};

/** The direction at an angle away from the way the parent grows, and the one square to it, on the side of growth. */
export function heading(f: Frame, angle: number): { ahead: Vec3; above: Vec3 } {
  const c = Math.cos(angle * DEG), s = Math.sin(angle * DEG);
  return { ahead: combine(c, f.along, s, f.out, 0, f.side), above: combine(s, f.along, -c, f.out, 0, f.side) };
}

export interface Placement { origin: Vec3; x: Vec3; y: Vec3; z: Vec3; scale: number }

/** A shape at rest under a new name and resized evenly. */
export const restScaled = (inner: RestShape, part: string, k: number): RestShape => ({
  ...inner, part, length: inner.length * k, wide: inner.wide * k, at: (chart, u, v) => {
    const p = inner.at(chart, u, v);
    return { get along() { return p.along; }, get across() { return inner.sheet ? scaled(p.across, k) : p.across; }, get edge() { return scaled(p.edge, k); } };
  },
});

/** A carrier under a new name, moved as a rigid whole and resized evenly. Addresses stay the same. */
export class Placed implements Carrier {
  readonly part: string;
  readonly kind: Carrier['kind'];
  readonly charts: readonly Chart[];
  readonly even?: true;
  private readonly inner: Carrier;
  private readonly at: Placement;

  constructor(part: string, inner: Carrier, at: Placement) {
    this.part = part;
    this.kind = inner.kind;
    this.inner = inner;
    this.at = at;
    this.even = inner.even;
    this.charts = inner.charts.map((c) => ({ ...c, restSize: [c.restSize[0] * at.scale, c.restSize[1] * at.scale] as const }));
  }

  private turn(d: Vec3): Vec3 { return combine(d[0], this.at.x, d[1], this.at.y, d[2], this.at.z); }
  private move(p: Vec3): Vec3 { return mad(this.at.origin, this.turn(p), this.at.scale); }

  evaluate(chart: string, u: number, v: number): SurfacePoint {
    const s = this.inner.evaluate(chart, u, v), k = this.at.scale;
    return { point: this.move(s.point), normal: this.turn(s.normal), du: mul(this.turn(s.du), k), dv: mul(this.turn(s.dv), k), curvature: [s.curvature[0] / k, s.curvature[1] / k] as Vec2 };
  }

  held(chart: string, u: number, v: number): number { return this.inner.held(chart, u, v); }

  get rest(): RestShape | undefined { return this.inner.rest && restScaled(this.inner.rest, this.part, this.at.scale); }

  private back(p: Vec3): Vec3 {
    const d = mul(sub(p, this.at.origin), 1 / this.at.scale);
    return [dot(d, this.at.x), dot(d, this.at.y), dot(d, this.at.z)];
  }

  tessellate(edge: number, fine: readonly FineZone[] = []): Mesh {
    const k = this.at.scale, m = this.inner.tessellate(edge / k, fine.map((z) => ({ at: this.back(z.at), reach: z.reach / k, edge: z.edge / k }))), positions = new Float64Array(m.positions.length), surfaceNormals = new Float64Array(positions.length);
    for (let i = 0; i < positions.length; i += 3) {
      positions.set(this.move([m.positions[i], m.positions[i + 1], m.positions[i + 2]]), i);
      surfaceNormals.set(this.turn([m.surfaceNormals[i], m.surfaceNormals[i + 1], m.surfaceNormals[i + 2]]), i);
    }
    return { ...m, parts: m.parts.map((p) => ({ ...p, name: this.part, charts: this.charts })), positions, surfaceNormals, bend: m.bend.map((b) => b / this.at.scale) };
  }
}

/** Mean distance of a closed line from its middle: the local radius of a join, as the checker reads it (deferred file, row 4). */
export function meanRadius(loop: readonly Vec3[]): number {
  let total = 0, centre: Vec3 = [0, 0, 0];
  const step = loop.map((p, i) => dist(p, loop[(i + 1) % loop.length]));
  loop.forEach((p, i) => { centre = mad(centre, add(p, loop[(i + 1) % loop.length]), step[i] / 2); total += step[i]; });
  centre = mul(centre, 1 / total);
  return loop.reduce((s, p, i) => s + (step[i] * (dist(p, centre) + dist(loop[(i + 1) % loop.length], centre))) / 2, 0) / total;
}
