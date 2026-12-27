// A strip that lies on another part: what a recipe asks for, handed to the solver and placed. The solver's limits are written
// for strips of 40 to 400 mm. Shorter and longer ones are solved at that size and brought back.
import type { Carrier, Issue, Vec3 } from '../contract/types.ts';
import { DEG, combine, dist, mad, mul } from '../math/vec.ts';
import { makeStrip, supportOf, type StripResult, type StripSpec, type Support } from '../solvers/strip/index.ts';
import { raisedMost } from './effects.ts';
import { outlineOf } from './packed.ts';
import type { ShapeResult } from './parts.ts';
import { Placed, type Frame } from './place.ts';
import type { Filled } from './types.ts';

/** Lengths the solver works at, mm. */
const LEAST = 40, MOST = 400;
/** Gap between the support and the line that the root sets off along, as a share of the length. */
const OVER = 0.003;
/** Shares of the way to the support that stay straight, and over which the strip turns towards it. */
const STRAIGHT = 0.2, TURNS = 14 / 30;
/** Edges across the strip, and least edges on the way from the middle of the support to its side. */
const ACROSS = 8, ROUND = 4;
/** Most that the flat triangles of the support may lie below its surface, in the solver's mm. The strip keeps that much off it. */
const SAG = 0.02;

/** How far a corner of the strip may reach into the support, in the solver's mm. */
const CUT = 0.02;

/** The same support for something that has to stay `room` further off, with all of it `scale` times smaller. */
const seen = (o: Support, room: number, scale: number): Support => ({
  part: o.part, facetError: (o.facetError + room) / scale,
  clearance: (p) => o.clearance(mul(p, scale)) / scale,
  foot(p) { const f = o.foot(mul(p, scale)); return { point: mul(f.point, 1 / scale), normal: f.normal, get curvature() { const [a, b] = f.curvature; return [a * scale, b * scale] as const; } }; },
  ...(o.axis ? { axis: (p: Vec3) => o.axis!(mul(p, scale)) } : {}), ...(o.elsewhere ? { elsewhere: (p: Vec3, within: number) => o.elsewhere!(mul(p, scale), within * scale) / scale } : {}),
});

/** How far the strip has to stay off for relief on the two faces that meet, mm. */
export const roomFor = (p: Filled, under: number, face: 'front' | 'back'): number =>
  under + raisedMost({ ...p, f: { effects: Object.fromEntries(Object.entries((p.f.effects ?? {}) as Record<string, any>).filter(([, e]) => e.where?.face !== (face === 'back' ? 'front' : 'back'))) } });

/** Direction the strip sets off in, and the place above the support that it heads for. The heights are added up from the surface, one by one. */
export const comingIn = (frame: Frame, heading: number, above: readonly number[]): { across: Vec3; top: Vec3 } =>
  ({ across: combine(Math.cos(heading * DEG), frame.side, Math.sin(heading * DEG), frame.along, 0, frame.out), top: mad(frame.origin, frame.out, above.reduce((sum, h) => sum + h, frame.depth)) });

/** The general part. */
export function strip(p: Filled, frame: Frame, parent: Carrier, under: number): ShapeResult {
  const { name, f } = p, { widest, widths } = outlineOf(f.width), scale = f.length < LEAST ? f.length / LEAST : f.length > MOST ? f.length / MOST : 1, own = (mm: number): number => mm / scale;
  const sharp = supportOf(parent, { edge: 1 }).facetError, tight = Math.min(widest / ACROSS, frame.girth / ROUND, Math.sqrt((SAG * scale) / sharp));
  // Cuts that pass at the solver's size grow with the strip and would show on a long one: that much further off, they stay as small as they were.
  const room = roomFor(p, under, f.face) + CUT * Math.max(0, scale - 1), { across, top } = comingIn(frame, f.heading, [OVER * f.length, f.thickness / 2, room]), on = seen(supportOf(parent, { edge: tight }), room, scale);
  const approach = f.approach ?? Math.min(30 * scale, 0.25 * f.length), loose = f.loose ?? Math.min(30 * scale, 0.2 * f.length), { release } = f, bends = (g: Record<string, number>) => ({ rootBend: g.rootBend, middleBend: g.middleBend, tipBend: g.tipBend, roll: g.roll, curlLeft: g.curlLeft, curlRight: g.curlRight, cup: g.cup });
  const spec: StripSpec = {
    part: name, blade: { length: own(f.length), maxWidth: own(widest), thickness: own(f.thickness), widths, pinned: STRAIGHT * own(approach) },
    base: { position: mul(mad(top, across, -approach), 1 / scale), direction: across, facing: f.face === 'back' ? frame.out : mul(frame.out, -1) },
    controls: { ...bends(f), looseTip: own(loose) }, route: { wrap: f.wrap, face: f.face, minExit: own(f.freeEnd), approachWindow: TURNS * own(approach) },
    limits: { minBendRadius: Math.max(0.03, 0.75 * own(f.thickness)), penetration: CUT },
    ...(release ? { release: { by: release.by, keep: release.keep, controls: bends(release) } } : {}),
  };
  const got = makeStrip(spec, on);
  if (got.status !== 'ok' || !got.carrier) return { issues: got.issues.map((i) => inOwnWords(i, scale, name)) };
  const main = scale === 1 ? got.carrier : new Placed(name, got.carrier, { origin: [0, 0, 0], x: [1, 0, 0], y: [0, 1, 0], z: [0, 0, 1], scale }), { start, end } = got.readings!.contact;
  const reach = Math.max(...[0, 0.5, 1].flatMap((t) => [0, 1].map((u) => dist(main.evaluate('front', u, Math.min(1, (start + t * (end - start)) / own(f.length))).point, top))));
  return { shape: { main, joined: false, loose: [], layers: [], contacts: [{ a: parent.part, b: name }], stalk: 0, hidden: 0, frame, root: 0, tight, touch: { at: top, reach: reach + widest, edge: tight }, notes: [...(release?.by ? [] : heldBends(name, parent.part, got.readings!.bends)), ...elsewhere(name, parent.part, start * scale, approach)] }, issues: [] };
}

/** Bends of which the support took a part, as notes. */
const heldBends = (name: string, on: string, bends: NonNullable<StripResult['readings']>['bends']): Issue[] => Object.entries(bends).filter(([, { asked, got }]) => Math.abs(asked - got) > 0.05).map(([field, { asked, got }]) => ({
  code: 'bend-held', parts: [name, on], observed: Number(got.toFixed(1)), limit: asked, unit: 'deg', message: `${field} of '${name}' comes to ${got.toFixed(1)} of its ${asked} degrees: where the strip lies on '${on}', that alone sets its bend.`,
}));

/** Where the way to the support does not end near the place it was laid at, that is worth knowing. */
const elsewhere = (name: string, on: string, start: number, approach: number): Issue[] => (Math.abs(start - approach) <= approach ? [] : [{
  code: 'touches-elsewhere', parts: [name, on], observed: Number(start.toPrecision(3)), limit: Number(approach.toPrecision(3)), unit: 'mm', message: `'${name}' first touches '${on}' after ${start.toFixed(1)} mm and not near its place at ${approach.toFixed(1)} mm: there the other part does not curve away from it.`,
}]);

const FIELDS: [RegExp, string][] = [[/^blade\.length/, 'length'], [/^blade\.maxWidth/, 'width'], [/^blade\.thickness/, 'thickness'], [/^(blade\.pinned|route\.approachWindow)/, 'approach'], [/^controls\.looseTip/, 'loose'], [/^route\.minExit/, 'freeEnd'], [/^(controls|route)\./, '']];
/** What the solver says, in the fields and mm of the recipe. */
function inOwnWords(issue: Issue, scale: number, name: string): Issue {
  const called = FIELDS.find(([at]) => at.test(issue.message));
  if (issue.code !== 'out-of-range' || !called) return scale === 1 ? issue : { ...issue, ...(issue.at ? { at: mul(issue.at, scale) } : {}), message: issue.message.replace(/(\d+(?:\.\d+)?) mm/g, (_, x) => `${Number((Number(x) * scale).toPrecision(3))} mm`), ...(issue.unit === 'mm' ? { observed: issue.observed! * scale, limit: issue.limit! * scale } : {}) };
  const { observed = NaN, limit = NaN } = issue, share = called[1] === 'approach' ? (/pinned/.test(issue.message) ? STRAIGHT : TURNS) : 1, mm = (x: number): number => Number(((x * scale) / share).toPrecision(3));
  return { ...issue, parts: [name], message: `'${name}': ${called[1] || issue.message.split(' ')[0].split('.')[1]} can be ${observed < limit ? 'no less' : 'no more'} than ${mm(limit)} mm for a strip of this length, got ${mm(observed)}.`, observed: mm(observed), limit: mm(limit) };
}
