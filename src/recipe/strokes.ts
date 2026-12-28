// Brush strokes as a recipe writes them, and what they are on the shape they are drawn on. Strokes lie in layers: each layer goes
// on top of the ones before it, and can be made weaker or switched off as a whole.
import type { Carrier, Issue, Vec3 } from '../contract/types.ts';
import { APART, ballOf, drawnBy, IssueError, scaleOf, SHARES, type Made, type Brush, type PatchesCarrier, type Stroke, type Touch } from '../carriers/index.ts';
import { product, stretch, type Field as Pattern } from '../fields/index.ts';
import { add, cross, dist, dot, len, mad, mul, reject, unit } from '../math/vec.ts';
import type { Relief } from './effects.ts';
import { addressOn } from './place.ts';
import type { Field, Fields } from './schema.ts';
import { placeOf, type Kept } from './surface.ts';

const BRUSHES: readonly Brush[] = ['push', 'pull', 'inflate', 'grab', 'smooth', 'pinch', 'crease', 'flatten', 'twist'];
const SIGNED: readonly Brush[] = ['crease', 'twist'];
const share = (help: string): Field => ({ is: 'number', optional: true, min: 0.01, max: 1, unit: 'ratio', help }), pair = (help: string, min: number, max: number): Field => ({ is: 'list', optional: true, least: 2, most: 2, help, of: { is: 'number', help: 'Limit.', min, max } });
/** The fields of a part that can be drawn on. */
export function strokeFields(on: 'sheet' | 'closed' | 'patches'): Fields { const sheet = on === 'sheet', patches = on === 'patches'; return {
  strokes: {
    is: 'named', most: 200, help: "Brush strokes on its surface: describe('strokes').", of: { is: 'group', help: 'One stroke.', fields: {
      brush: { is: 'choice', values: BRUSHES, help: 'push presses the surface in along the path, pull draws it out, both the one way the face looks there. inflate moves each place along its own normal, out of the face it is on. grab takes it along by `shift`. smooth evens out the strokes and displaces under it. pinch draws the material towards the path. crease does that a little and raises a sharp line along the path, or presses one in. flatten brings what is under it to the plane that fits it best. twist turns what is under it about the way it faces there.' },
      ...(patches ? { patch: { is: 'name', help: 'The patch, or the piece of one, that the path runs on. The radius reaches over smooth edges onto the patches beside it.' } as Field } : {}),
      ...(sheet || patches ? { face: { is: 'choice', values: ['front', 'back'], fallback: 'front', help: 'The face the brush is on. The whole thickness goes with it.' } as Field } : {}),
      path: { is: 'list', least: 1, most: 200, help: patches ? 'Places the brush goes through, in straight lines on the patch: [along, across], where across goes from 1, its left side, to -1 as for `on`. One place is a single dab.' : sheet ? 'Places the brush goes through, in straight lines on the flat pattern: [along, across], a share of the length and mm from the middle line, above 0 to its left. One place is a single dab.' : 'Places the brush goes through: [along, around], a share of the length and degrees from its front. It goes the way the numbers run, so 350 to 370 crosses the front. One place is a single dab.', of: { is: 'list', least: 2, most: 2, help: 'A place.', of: { is: 'number', min: -5000, max: 5000, help: 'Along, then across or around.' } } },
      radius: { is: 'number', min: 0.05, max: 2500, unit: 'mm', help: 'How far it reaches to all sides, measured along the material and not through the air. Beyond it nothing moves.' },
      falloff: { is: 'number', optional: true, min: 0.05, max: 2500, unit: 'mm', help: 'The outer part of the radius over which it fades. Left out: all of it.' },
      amount: { is: 'number', optional: true, min: -1000, max: 1000, help: 'How far it moves the surface where it is strongest, mm. For a crease the height of its line, below 0 to press it in. For smooth and flatten how much of the way there, up to 1. For twist degrees to the left as seen from outside, below 0 to the right.' },
      shift: { is: 'vector', optional: true, help: 'Only for grab, instead of amount: the way it takes the surface along, mm, in the axes of the world, or [out, sideways, along the parent] for a part that grows on another.' },
      mirror: { is: 'choice', optional: true, values: ['across', 'along'], help: `Draws it a second time as in a mirror, by the places on the material. across: at the other side of the ${sheet || patches ? 'middle line' : 'front'}. along: as far from the other end.` },
      ...(sheet || patches ? {} : { turns: { is: 'number', optional: true, whole: true, min: 2, max: 60, help: 'Draws it so many times, evenly around.' } as Field }),
      ...(patches ? { overCreases: { is: 'flag', optional: true, help: 'true: it goes on over the creases that it reaches, and takes both sides along. Left out: it fades out before them.' } as Field } : {}),
      ...(patches ? {} : { mask: { is: 'group', optional: true, help: 'The place it is limited to, whatever its path.', fields: {
        along: pair('Stretch of the length, [from, to] in shares of it.', 0, 1),
        ...(sheet ? { across: pair('A band across, [from, to] in shares of the widest half width: 1 the left side, -1 the right.', -1, 1) } : { around: pair('A stretch of the way around, [from, to] in degrees; it may run across 0.', -360, 720) }),
        soft: share('Share of the length over which it fades at the ends of its stretch.'), softAcross: share(`The same for the other limit, a share of the ${sheet ? 'widest half width' : 'way around'}.`),
      } } as Field }),
      layer: { is: 'name', optional: true, help: 'The layer it is in, one of `layers`. Left out: the ground, under all layers.' },
    } },
  },
  layers: {
    is: 'named', most: 24, help: 'Layers of strokes, laid on one after the other.', of: { is: 'group', help: 'One layer.', fields: {
      order: { is: 'number', min: -1000, max: 1000, fallback: 0, help: 'Lowest first; the ground has 0. Those of one number go by their names.' },
      on: { is: 'flag', fallback: true, help: 'false: the shape is as if its strokes were not there. They stay in the recipe.' },
      strength: { is: 'number', min: 0, max: 1, unit: 'ratio', fallback: 1, help: 'All its strokes by that much.' },
    } },
  },
}; }

interface Given { name: string; brush: Brush; patch?: string; overCreases?: boolean; mirror?: 'across' | 'along'; turns?: number; face?: 'front' | 'back'; path: [number, number][]; radius: number; falloff?: number; amount?: number; shift?: Vec3; mask?: Relief['where'] & { soft?: number }; layer?: string }
type F = Readonly<Record<string, any>>;
/** The strokes that count, in the order they are laid on: by their layers, in one layer by name, and those that even out last. */
export function strokesOf({ strokes = {}, layers = {} }: F): Given[] {
  const layerOf = (name?: string): { order: number; on: boolean; strength: number } => (name === undefined ? { order: 0, on: true, strength: 1 } : layers[name]);
  const all = Object.entries(strokes as Record<string, Omit<Given, 'name'>>).flatMap(([name, s]) => {
    const { order, on, strength } = layerOf(s.layer);
    return on && strength ? [{ order, stroke: { ...s, name, ...(s.amount === undefined ? {} : { amount: s.amount * strength }), ...(s.shift ? { shift: mul(s.shift, strength) } : {}) } }] : [];
  });
  const text = (a = '', b = ''): number => (a < b ? -1 : +(a > b));
  return all.sort((a, b) => a.order - b.order || text(a.stroke.layer, b.stroke.layer) || +(a.stroke.brush === 'smooth') - +(b.stroke.brush === 'smooth') || text(a.stroke.name, b.stroke.name)).map((x) => x.stroke);
}
/** What of it changes the shape: two recipes with the same answer have the same one. */
export const strokeKey = (f: F): object => { const list = strokesOf(f); return list.length ? { strokes: list } : {}; };

export function strokeIssues(part: string, type: string, f: F, stands: string | undefined): Issue[] {
  const issues: Issue[] = [], all = Object.entries((f.strokes ?? {}) as Record<string, Given>);
  if (all.length && stands) return [{ code: 'packed', message: `parts.${part}.strokes: '${part}' ${stands}, so its surface cannot be drawn on.`, parts: [part], hint: 'Leave out one of the two.' }];
  for (const [name, s] of all) {
    const say = (code: string, message: string, more: Partial<Issue> = {}): void => { issues.push({ code, message: `parts.${part}.strokes.${name}: ${message}`, parts: [part], ...more }); };
    if (s.brush === 'grab') { if (!s.shift) say('missing', 'shift is missing: the way a grab takes the surface along, [x, y, z] in mm.'); if (s.amount !== undefined) say('wrong-setting', 'a grab takes `shift` and no amount.', { hint: 'Its length is how far it goes.' }); } else {
      if (s.amount === undefined) say('missing', `amount is missing: ${SHARES.includes(s.brush) ? 'how much of the way there, up to 1' : s.brush === 'twist' ? 'how far it turns, degrees' : 'how far it moves the surface, mm'}.`);
      if (s.shift) say('wrong-setting', `shift is for grab, and this is a ${s.brush}.`, { hint: 'Give an amount instead.' });
    }
    if (s.amount! < 0 && !SIGNED.includes(s.brush)) say('out-of-range', `the amount of a ${s.brush} is 0 or more, got ${s.amount}.`, { observed: s.amount, limit: 0, hint: 'Only a crease and a twist go both ways. Use push for the other way of pull.' });
    if (s.brush === 'twist' && s.path?.length > 1) say('wrong-setting', `a twist turns about one place, and its path has ${s.path.length}.`, { observed: s.path.length, limit: 1, unit: 'count', hint: 'Give the place in the middle.' });
    if (type === 'patches' && !(f.patches && Object.hasOwn(f.patches, s.patch!)) && !Object.values((f.cuts ?? {}) as Record<string, { into?: string[] }>).some((c) => c.into?.includes(s.patch!))) say('unknown-patch', `there is no patch '${s.patch}'.`, { hint: `Its patches: ${Object.keys(f.patches ?? {}).slice(0, 40).join(', ')}.` });
    if (type === 'patches' && s.face === 'back' && f.thickness === undefined) say('wrong-place', `'${part}' is full and has only its outside.`, { hint: 'Leave out face.' });
    if (SHARES.includes(s.brush) && s.amount! > 1) say('out-of-range', `the amount of a ${s.brush} is a share up to 1, got ${s.amount}.`, { observed: s.amount, limit: 1, unit: 'ratio' });
    if (s.falloff !== undefined && s.falloff > s.radius) say('out-of-range', `falloff is ${s.falloff} mm and lies within the radius of ${s.radius} mm.`, { observed: s.falloff, limit: s.radius, unit: 'mm' });
    if (s.layer !== undefined && !Object.hasOwn(f.layers ?? {}, s.layer)) say('unknown-layer', `there is no layer '${s.layer}'.`, { hint: `Layers: ${Object.keys(f.layers ?? {}).join(', ') || 'none. Add it under `layers` with its order'}.` });
    s.path?.forEach(([along], i) => { if (along < 0 || along > 1) say('out-of-range', `path[${i}] lies at ${along} of the length, and places go from 0 to 1.`, { observed: along, limit: along < 0 ? 0 : 1, unit: 'ratio' }); });
    for (const [key, soft] of [['along', 'soft'], ['across', 'softAcross'], ['around', 'softAcross']] as const) { const at = s.mask?.[key]; if (at && !(at[1] > at[0])) say('bad-region', `mask.${key} ends before it begins.`, { hint: 'Give [from, to].' }); if (s.mask?.soft !== undefined && key === 'along' && !at) say('missing', `mask.${soft} softens a stretch along, and there is none.`); }
  }
  return issues;
}

/** Steps between two places of a path in which its length on a closed shape is worked out. */
const STEPS = 48;
type Path = readonly (readonly [number, number])[];
/** Where a stroke is laid down, and what of it is as in a mirror there. */
interface Laid { path: Path; mask?: Given['mask']; across?: true; along?: true }
/** All the places of a stroke that is drawn several times. */
function placesOf({ path, mask, mirror, turns = 1 }: Given, closed: boolean): Laid[] {
  const flipped = (key: 'along' | 'across' | 'around'): Given['mask'] => { const at = mask?.[key]; return at ? { ...mask, [key]: key === 'along' ? [1 - at[1], 1 - at[0]] : [-at[1], -at[0]] } : mask; };
  const first: Laid[] = [{ path, mask }, ...(mirror === 'across' ? [{ path: path.map(([a, b]) => [a, -b] as const), mask: flipped(closed ? 'around' : 'across'), across: true as const }] : mirror ? [{ path: path.map(([a, b]) => [1 - a, b] as const), mask: flipped('along'), along: true as const }] : [])];
  return Array.from({ length: turns }, (_, k) => (k * 360) / turns).flatMap((by) => (by ? first.map((one) => ({ ...one, path: one.path.map(([a, b]) => [a, b + by] as const), ...(one.mask?.around ? { mask: { ...one.mask, around: [one.mask.around[0] + by, one.mask.around[1] + by] as [number, number] } } : {}) })) : first));
}

type Refuse = (code: string, message: string, more?: Partial<Issue>) => never;
/** A shape as strokes are drawn on it. */
interface Canvas {
  /** Whether distances on it are those of a flat pattern. */
  flat: boolean;
  /** A place by its two numbers, in shares of the whole length. */
  touch(at: readonly [number, number], refuse: Refuse): Touch;
  /** The way along at such a place. */
  way(at: readonly [number, number]): Vec3;
  /** Places so far beside one, for what lies under a brush: mm along and across. */
  beside(at: readonly [number, number], along: number, across: number): Vec3 | undefined;
  /** The wall that goes along with the surface, by how much of it lies on the inside of a line that is raised and of one that is pressed in, mm. */
  walls: readonly [number, number];
}
/** One stroke at one of its places. */
function strokeAt(on: Canvas, { name, brush, face, radius, falloff = radius, amount = 0, shift, overCreases }: Given, { path, across, along }: Laid, first: Path, refuse: Refuse): Omit<Stroke, 'scale'> {
  // Even steps along the way, so that how the path is cut up makes no difference.
  const steps = on.flat ? 1 : STEPS, fine = path.flatMap((p, i) => (i ? Array.from({ length: steps }, (_, k): readonly [number, number] => { const t = (k + 1) / steps, q = path[i - 1]; return [q[0] + t * (p[0] - q[0]), q[1] + t * (p[1] - q[1])]; }) : [p])), marks = fine.map((p) => on.touch(p, refuse));
  const far = [0]; for (let i = 1; i < marks.length; i++) far.push(far[i - 1] + dist(marks[i].q, marks[i - 1].q));
  const way = far.at(-1)!, count = Math.ceil(way / (APART * radius));
  if (count > MOST) refuse('stroke-too-long', `its path is ${+way.toPrecision(3)} mm long, and a radius of ${radius} mm goes ${+(MOST * APART * radius).toPrecision(3)} mm at most.`, { observed: way, limit: MOST * APART * radius, unit: 'mm', hint: 'Use a wider brush, or several strokes.' });
  const evenly = (count: number): Path => { let i = 0; return Array.from({ length: count + 1 }, (_, k): readonly [number, number] => {
    const at = (k / count) * way;
    while (i < fine.length - 2 && far[i + 1] < at) i++;
    const t = far[i + 1] > far[i] ? Math.min(1, (at - far[i]) / (far[i + 1] - far[i])) : 0;
    return [fine[i][0] + t * (fine[i + 1][0] - fine[i][0]), fine[i][1] + t * (fine[i + 1][1] - fine[i][1])];
  }); }, places = count ? evenly(count) : [fine[0]], touches = count ? places.map((p) => on.touch(p, refuse)) : [marks[0]];
  /** By the way along, to the side and out where it starts, so that a copy goes the way there that the first one does. */
  const frame = (at: readonly [number, number]): Vec3[] => { const { out } = on.touch(at, refuse), a = unit(reject(on.way(at), out)); return [a, cross(out, a), out]; }, turned = across || along || path[0] !== first[0];
  const taken = shift && turned ? ((from, to) => to.reduce<Vec3>((sum, w, k) => mad(sum, w, dot(shift, from[k]) * ((k === 0 && along) || (k === 1 && across) ? -1 : 1)), [0, 0, 0]))(frame(first[0]), frame(path[0])) : shift;
  return {
    name, brush, amount: brush === 'twist' ? (((across || along) ? -amount : amount) * Math.PI) / 180 : amount, ...(face === 'back' ? { back: true } : {}), ...(taken ? { shift: taken } : {}), radius, falloff, touches, flat: on.flat, ball: ballOf(touches, radius), ...(overCreases ? { over: true } : {}),
    // The line of a crease has to lie on the surface between two places too, and at the corners of its path.
    ...(brush === 'crease' ? { line: count ? (on.flat ? path : evenly(4 * count)).map((p) => on.touch(p, refuse).q) : [touches[0].q], round: roundOf(radius, Math.abs(amount), on.walls[amount > 0 ? 0 : 1]) } : {}),
    ...(brush === 'flatten' ? { plane: planeUnder(on, places, radius) } : {}),
  };
}
/** The plane that fits best to what lies under a brush. */
function planeUnder(on: Canvas, places: readonly (readonly [number, number])[], radius: number): { at: Vec3; out: Vec3 } {
  const every = Math.ceil(places.length / 24), seen: { p: Vec3; w: number }[] = [];
  for (const at of places.filter((_, i) => i % every === 0)) for (let i = -3; i <= 3; i++) for (let j = -3; j <= 3; j++) {
    const far = Math.hypot(i, j) / 3.5, p = far < 1 ? on.beside(at, (i / 3.5) * radius, (j / 3.5) * radius) : undefined;
    if (p) seen.push({ p, w: (1 - far * far) ** 2 });
  }
  const all = seen.reduce((s, { w }) => s + w, 0), at = seen.reduce<Vec3>((s, { p, w }) => mad(s, p, w / all), [0, 0, 0]);
  // The way in which they are spread least: what is left when the two widest ways are taken out.
  const spread = [0, 1, 2].map((r) => [0, 1, 2].map((c) => seen.reduce((s, { p, w }) => s + w * (p[r] - at[r]) * (p[c] - at[c]), 0))) as unknown as [Vec3, Vec3, Vec3];
  // By the rows of the matrix that belongs to turning them back: a few rounds of that leave the least spread one alone.
  const back: [Vec3, Vec3, Vec3] = [cross(spread[1], spread[2]), cross(spread[2], spread[0]), cross(spread[0], spread[1])], some = back.reduce((a, b) => (len(b) > len(a) ? b : a));
  let out = unit(some);
  for (let k = 0; k < 60; k++) { const next: Vec3 = [dot(back[0], out), dot(back[1], out), dot(back[2], out)]; if (!(len(next) > 0)) break; out = unit(next); }
  return { at, out };
}
const withScale = (stroke: Omit<Stroke, 'scale'>): Stroke => ({ ...stroke, scale: scaleOf(stroke) });
const joined = ([first, ...copies]: readonly Stroke[]): Stroke => (copies.length ? { ...first, copies } : first);

/** The strokes on a finished shape. `kept`: what of it stays where it is, because it is joined or fixed there. `wall`: of a hollow part whose inside follows its outside, mm. */
export function drawn(on: Carrier, list: readonly Given[], { hidden, start, end }: Kept, turned: (v: Vec3) => Vec3, wall = 0): Stroke[] {
  const rest = on.rest!, { id, restSize: [around, long] } = on.charts[0], flat = rest.sheet, { length } = rest, closed = !flat;
  const address = ([a, b]: readonly [number, number]): readonly [number, number] => {
    let lo = 0, hi = 1;
    const u = b / 360 - Math.floor(b / 360);
    for (let i = 0; i < 50; i++) { const m = (lo + hi) / 2; if (rest.at(id, u, m).along[0] < a) lo = m; else hi = m; }
    return [u, (lo + hi) / 2];
  };
  /** Halfway through a sheet, which is what its strokes move. */
  const middle = (at: readonly [number, number]): Vec3 => mul(add(on.evaluate('front', ...at).point, on.evaluate('back', ...at).point), 0.5);
  const canvas = (face: Given['face']): Canvas => {
    const thick = flat ? ((at: readonly [number, number]) => dist(on.evaluate('front', ...at).point, on.evaluate('back', ...at).point))(addressOn(on, 0.5, 0) ?? ([0.5, 0.5] as [number, number])) : 0;
    return {
      flat, walls: flat ? [thick / 2, thick / 2] : [wall, 0],
      touch([a, b], refuse) {
        if (flat) {
          const at = addressOn(on, a, b);
          if (!at) {
            let lo = 0, hi = 1;
            for (let k = 0; k < 20; k++) { const m = (lo + hi) / 2; if (addressOn(on, a, m * b)) lo = m; else hi = m; }
            return refuse('stroke-off-the-part', `the path goes through ${shownAt(a)} of the length and ${+b.toFixed(3)} mm across, and '${on.part}' ends at ${+(lo * b).toPrecision(4)} mm there.`, { observed: b, limit: +(lo * b).toPrecision(4), unit: 'mm', hint: 'Keep the path on the sheet. The radius may reach over the edge.' });
          }
          const { point, normal } = on.evaluate(id, ...at);
          return { q: [a * length, b, 0], at: point, mid: middle(at), out: face === 'back' ? mul(normal, -1) : normal, s: a * length };
        }
        const { point, normal } = on.evaluate(id, ...address([a, b]));
        return { q: point, at: point, mid: point, out: normal, s: a * length };
      },
      way: ([a, b]) => { const [u, v] = flat ? addressOn(on, a, b)! : address([a, b]); return on.evaluate(id, u, v).dv; },
      beside([a, b], x, y) {
        if (flat) { const at = addressOn(on, a + x / length, b + y); return at && middle(at); }
        const [u, v] = address([a, b]), p = u + y / around, q = v + x / long;
        return on.evaluate(id, p - Math.floor(p), rest.round ? q - Math.floor(q) : Math.min(1, Math.max(0, q))).point;
      },
    };
  };
  const shownAt = (x: number): number => +((x - hidden) / (1 - hidden)).toFixed(3);
  return list.map((given) => joined(placesOf(given, closed).map((laid, i, all) => {
    const refuse: Refuse = (code, message, more = {}) => { throw new IssueError({ code, message: `Stroke '${given.name}': ${message}`, parts: [on.part], ...more }); }, whole = (path: Path): Path => path.map(([a, b]) => [a === 1 ? 1 : hidden + a * (1 - hidden), b] as const);
    const path = whole(laid.path), first = i ? whole(all[0].path) : path, least = Math.min(...path.map((p) => p[0])), most = Math.max(...path.map((p) => p[0]));
    if (start && least < start + LEAST) refuse('stroke-held', `'${on.part}' is held where it is joined, up to ${shownAt(start)} of its length, and the path comes to ${shownAt(least)}.`, { observed: shownAt(least), limit: shownAt(start), unit: 'ratio', hint: 'Start the path further along.' });
    if (end && most > 1 - end - LEAST) refuse('stroke-held', `'${on.part}' is held at its fixed end, from ${shownAt(1 - end)} of its length on, and the path comes to ${shownAt(most)}.`, { observed: shownAt(most), limit: shownAt(1 - end), unit: 'ratio', hint: 'End the path before that.' });
    const made = strokeAt(canvas(given.face), { ...given, ...(given.shift ? { shift: turned(given.shift) } : {}) }, { ...laid, path }, first, refuse), limits: Pattern[] = [], { mask } = laid;
    if (start || end) {
      const room = Math.min(SOFTEST, ...(start ? [least - start] : []), ...(end ? [1 - end - most] : []));
      if (start) limits.push(stretch(rest, [start, 1], room));
      if (end) limits.push(stretch(rest, [0, 1 - end], room));
    }
    if (mask) { const { along, soft, ...others } = mask as { along?: [number, number]; soft?: number }; limits.push(placeOf(rest, { name: given.name, amount: 1, mode: 'add', field: { make: 'even' }, where: { ...Object.fromEntries(Object.entries(others).filter(([, v]) => v !== undefined)), ...(along ? { along: along.map((x) => (x === 0 ? 0 : x === 1 ? 1 : hidden + x * (1 - hidden))) as unknown as readonly [number, number] } : {}), ...(soft === undefined ? {} : { soft: soft * (1 - hidden) }) } })); }
    return withScale(limits.length ? { ...made, mask: product(...limits) } : made);
  })));
}

/** The same on a part made of patches, as its curves give it: what turns the part as a whole comes later and takes the strokes along. */
export function drawnOnPatches(on: PatchesCarrier, list: readonly Given[]): Stroke[] {
  return list.map((given) => {
    const { name, face, patch, overCreases = false } = given, piece = on.pieces.get(patch!)!, refuse: Refuse = (code, message, more = {}) => { throw new IssueError({ code, message: `Stroke '${name}': ${message}`, parts: [on.part], ...more }); };
    const address = ([a, b]: readonly [number, number]): readonly [number, number] => on.addressIn(piece, a, b) ?? refuse('stroke-off-the-part', `the path goes through ${a}, across ${b}, which lies beside patch '${patch}' of '${on.part}'. That has three sides.`, { hint: 'Its third side runs from at 1, across 1 to at 0, across -1. Lower at or raise across.' });
    const half = on.wall / 2, far = given.falloff ?? given.radius, canvas: Canvas = {
      flat: false, walls: [half, half],
      touch: (at) => { const { point, normal } = on.drawnAt(piece.patch, ...address(at)); return { q: point, at: point, mid: point, out: face === 'back' ? mul(normal, -1) : normal, s: 0 }; },
      way: (at) => on.drawnAt(piece.patch, ...address(at)).du,
      beside(at, x, y) { const { point, normal, du } = on.drawnAt(piece.patch, ...address(at)), a = unit(reject(du, normal)); return on.nearest(piece.patch, address(at), mad(mad(point, a, x), cross(normal, a), y)); },
    };
    const path = given.path;
    path.forEach(([, b]) => { if (Math.abs(b) > 1) refuse('stroke-off-the-part', `the path goes through ${b} across, and patch '${patch}' ends at ${Math.sign(b)}.`, { observed: b, limit: Math.sign(b), unit: 'ratio', hint: 'Across goes from 1, its left side, to -1.' }); });
    return joined(placesOf(given, false).map((laid) => withScale({ ...strokeAt(canvas, given, laid, path, refuse), on: on.reachOf(piece.patch, overCreases, far) })));
  });
}
/** Least room between a held place and a path, shares of the length, and the widest fade there. */
const LEAST = 0.002, SOFTEST = 0.1;
/** Most places a brush is set down at in one stroke. */
const MOST = 2000;
/** How round the line of a crease is: at least this share of the radius, and so many times what the walls inside it need. */
const ROUND = 0.04, WALL_ROUND = 1.4;
/** How round the line of a crease has to be, mm: by how steeply it falls away on both sides, more so for the material it draws together. */
const roundOf = (radius: number, amount: number, wall: number): number => Math.max(ROUND * radius, (((2 * amount) / radius) * wall * WALL_ROUND) / (1 - Math.min(0.8, drawnBy(amount, radius))) ** 2);

/** Down to three digits, so that what is said is what was tried. */
const short = (x: number): number => { if (!x) return 0; const k = 10 ** (2 - Math.floor(Math.log10(Math.abs(x)))); return Number((Math.trunc(x * k) / k).toPrecision(3)); };
/** A shape that a stroke folds over, with the most of that stroke that fits. `make`: the shape with other strokes. */
export function fitting(made: Made, list: readonly Given[], make: (list: readonly Given[]) => Made): Made {
  const [issue] = made.issues, one = made.status === 'ok' ? undefined : list.find((s) => FOLDS.includes(issue?.code) && issue.message.includes(`'${s.name}' adds most`));
  if (!one) return made;
  const by = (share: number): Given => ({ ...one, ...(one.amount === undefined ? {} : { amount: short(one.amount * share) }), ...(one.shift ? { shift: one.shift.map((x) => short(x * share)) as unknown as Vec3 } : {}) }), fits = (share: number): boolean => make(list.map((s) => (s === one ? by(share) : s))).status === 'ok';
  if (!fits(0)) return made;
  let low = 0, high = 1;
  for (let i = 0; i < TRIES; i++) { const m = (low + high) / 2; if (fits(m)) low = m; else high = m; }
  const most = by(low), unit = SHARES.includes(one.brush) ? 'ratio' as const : one.brush === 'twist' ? 'deg' as const : 'mm' as const;
  return { ...made, issues: [{ ...issue, ...(one.shift ? {} : { observed: one.amount, limit: most.amount, unit }), hint: `The most that fits is ${one.shift ? `shift [${most.shift!.join(', ')}]` : `amount ${most.amount}`}. A wider radius lets it go further.` }] };
}
/** What a stroke that goes too far is refused with, and halvings on the way to the most that fits. */
const FOLDS: readonly string[] = ['surface-fold', 'too-thick-for-bend'], TRIES = 8;
