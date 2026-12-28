// Brush strokes as a recipe writes them, and what they are on the shape they are drawn on. Strokes lie in layers: each layer goes
// on top of the ones before it, and can be made weaker or switched off as a whole.
import type { Carrier, Issue, Vec3 } from '../contract/types.ts';
import { APART, IssueError, scaleOf, type Brush, type Stroke, type Touch } from '../carriers/index.ts';
import { product, stretch, type Field as Pattern } from '../fields/index.ts';
import { dist, mul } from '../math/vec.ts';
import type { Relief } from './effects.ts';
import { addressOn } from './place.ts';
import type { Field, Fields } from './schema.ts';
import { placeOf, type Kept } from './surface.ts';

const BRUSHES: readonly Brush[] = ['push', 'pull', 'inflate', 'grab', 'smooth'];
const share = (help: string): Field => ({ is: 'number', optional: true, min: 0.01, max: 1, unit: 'ratio', help }), pair = (help: string, min: number, max: number): Field => ({ is: 'list', optional: true, least: 2, most: 2, help, of: { is: 'number', help: 'Limit.', min, max } });
/** The fields of a part that can be drawn on. */
export const strokeFields = (sheet: boolean): Fields => ({
  strokes: {
    is: 'named', most: 200, help: "Brush strokes on its surface: describe('strokes').", of: { is: 'group', help: 'One stroke.', fields: {
      brush: { is: 'choice', values: BRUSHES, help: 'push presses the surface in along the path, pull draws it out, both the one way the face looks there. inflate moves each place along its own normal, out of the face it is on. grab takes it along by `shift`. smooth evens out the strokes and displaces under it.' },
      ...(sheet ? { face: { is: 'choice', values: ['front', 'back'], fallback: 'front', help: 'The face the brush is on. The whole thickness goes with it.' } as Field } : {}),
      path: { is: 'list', least: 1, most: 200, help: sheet ? 'Places the brush goes through, in straight lines on the flat pattern: [along, across], a share of the length and mm from the middle line, above 0 to its left. One place is a single dab.' : 'Places the brush goes through: [along, around], a share of the length and degrees from its front. It goes the way the numbers run, so 350 to 370 crosses the front. One place is a single dab.', of: { is: 'list', least: 2, most: 2, help: 'A place.', of: { is: 'number', min: -5000, max: 5000, help: 'Along, then across or around.' } } },
      radius: { is: 'number', min: 0.05, max: 2500, unit: 'mm', help: 'How far it reaches to all sides, measured along the material and not through the air. Beyond it nothing moves.' },
      falloff: { is: 'number', optional: true, min: 0.05, max: 2500, unit: 'mm', help: 'The outer part of the radius over which it fades. Left out: all of it.' },
      amount: { is: 'number', optional: true, min: 0, max: 1000, help: 'How far it moves the surface where it is strongest, mm. For smooth how much of the way to even, up to 1.' },
      shift: { is: 'vector', optional: true, help: 'Only for grab, instead of amount: the way it takes the surface along, mm, in the axes of the world, or [out, sideways, along the parent] for a part that grows on another.' },
      mask: { is: 'group', optional: true, help: 'The place it is limited to, whatever its path.', fields: {
        along: pair('Stretch of the length, [from, to] in shares of it.', 0, 1),
        ...(sheet ? { across: pair('A band across, [from, to] in shares of the widest half width: 1 the left side, -1 the right.', -1, 1) } : { around: pair('A stretch of the way around, [from, to] in degrees; it may run across 0.', -360, 720) }),
        soft: share('Share of the length over which it fades at the ends of its stretch.'), softAcross: share(`The same for the other limit, a share of the ${sheet ? 'widest half width' : 'way around'}.`),
      } },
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
});

interface Given { name: string; brush: Brush; face?: 'front' | 'back'; path: [number, number][]; radius: number; falloff?: number; amount?: number; shift?: Vec3; mask?: Relief['where'] & { soft?: number }; layer?: string }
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

export function strokeIssues(part: string, f: F, stands: string | undefined): Issue[] {
  const issues: Issue[] = [], all = Object.entries((f.strokes ?? {}) as Record<string, Given>);
  if (all.length && stands) return [{ code: 'packed', message: `parts.${part}.strokes: '${part}' ${stands}, so its surface cannot be drawn on.`, parts: [part], hint: 'Leave out one of the two.' }];
  for (const [name, s] of all) {
    const say = (code: string, message: string, more: Partial<Issue> = {}): void => { issues.push({ code, message: `parts.${part}.strokes.${name}: ${message}`, parts: [part], ...more }); };
    if (s.brush === 'grab') { if (!s.shift) say('missing', 'shift is missing: the way a grab takes the surface along, [x, y, z] in mm.'); if (s.amount !== undefined) say('wrong-setting', 'a grab takes `shift` and no amount.', { hint: 'Its length is how far it goes.' }); } else {
      if (s.amount === undefined) say('missing', `amount is missing: ${s.brush === 'smooth' ? 'how much of the way to even, up to 1' : 'how far it moves the surface, mm'}.`);
      if (s.shift) say('wrong-setting', `shift is for grab, and this is a ${s.brush}.`, { hint: 'Give an amount instead.' });
    }
    if (s.brush === 'smooth' && s.amount! > 1) say('out-of-range', `the amount of a smooth is a share up to 1, got ${s.amount}.`, { observed: s.amount, limit: 1, unit: 'ratio' });
    if (s.falloff !== undefined && s.falloff > s.radius) say('out-of-range', `falloff is ${s.falloff} mm and lies within the radius of ${s.radius} mm.`, { observed: s.falloff, limit: s.radius, unit: 'mm' });
    if (s.layer !== undefined && !Object.hasOwn(f.layers ?? {}, s.layer)) say('unknown-layer', `there is no layer '${s.layer}'.`, { hint: `Layers: ${Object.keys(f.layers ?? {}).join(', ') || 'none. Add it under `layers` with its order'}.` });
    s.path?.forEach(([along], i) => { if (along < 0 || along > 1) say('out-of-range', `path[${i}] lies at ${along} of the length, and places go from 0 to 1.`, { observed: along, limit: along < 0 ? 0 : 1, unit: 'ratio' }); });
    for (const [key, soft] of [['along', 'soft'], ['across', 'softAcross'], ['around', 'softAcross']] as const) { const at = s.mask?.[key]; if (at && !(at[1] > at[0])) say('bad-region', `mask.${key} ends before it begins.`, { hint: 'Give [from, to].' }); if (s.mask?.soft !== undefined && key === 'along' && !at) say('missing', `mask.${soft} softens a stretch along, and there is none.`); }
  }
  return issues;
}

/** Steps between two places of a path in which its length on a closed shape is worked out. */
const STEPS = 48;
/** The strokes on a finished shape. `kept`: what of it stays where it is, because it is joined or fixed there. */
export function drawn(on: Carrier, list: readonly Given[], { hidden, start, end }: Kept, turned: (v: Vec3) => Vec3): Stroke[] {
  const rest = on.rest!, { id } = on.charts[0], flat = rest.sheet, { length } = rest;
  return list.map(({ name, brush, face = 'front', path, radius, falloff = radius, amount = 0, shift, mask }) => {
    const refuse = (code: string, message: string, more: Partial<Issue> = {}): never => { throw new IssueError({ code, message: `Stroke '${name}': ${message}`, parts: [on.part], ...more }); };
    const whole = path.map(([a, b]) => [a === 1 ? 1 : hidden + a * (1 - hidden), b] as const);
    const least = Math.min(...whole.map((p) => p[0])), most = Math.max(...whole.map((p) => p[0])), shownAt = (x: number): number => +((x - hidden) / (1 - hidden)).toFixed(3);
    if (start && least < start + LEAST) refuse('stroke-held', `'${on.part}' is held where it is joined, up to ${shownAt(start)} of its length, and the path comes to ${shownAt(least)}.`, { observed: shownAt(least), limit: shownAt(start), unit: 'ratio', hint: 'Start the path further along.' });
    if (end && most > 1 - end - LEAST) refuse('stroke-held', `'${on.part}' is held at its fixed end, from ${shownAt(1 - end)} of its length on, and the path comes to ${shownAt(most)}.`, { observed: shownAt(most), limit: shownAt(1 - end), unit: 'ratio', hint: 'End the path before that.' });
    const touch = ([a, b]: readonly [number, number]): Touch => {
      if (flat) {
        const at = addressOn(on, a, b);
        if (!at) {
          let lo = 0, hi = 1;
          for (let k = 0; k < 20; k++) { const m = (lo + hi) / 2; if (addressOn(on, a, m * b)) lo = m; else hi = m; }
          return refuse('stroke-off-the-part', `the path goes through ${shownAt(a)} of the length and ${+b.toFixed(3)} mm across, and '${on.part}' ends at ${+(lo * b).toPrecision(4)} mm there.`, { observed: b, limit: +(lo * b).toPrecision(4), unit: 'mm', hint: 'Keep the path on the sheet. The radius may reach over the edge.' });
        }
        const { point, normal } = on.evaluate(id, ...at);
        return { q: [a * length, b, 0], at: point, out: face === 'back' ? mul(normal, -1) : normal, s: a * length };
      }
      const u = b / 360 - Math.floor(b / 360);
      let lo = 0, hi = 1;
      for (let i = 0; i < 50; i++) { const m = (lo + hi) / 2; if (rest.at(id, u, m).along[0] < a) lo = m; else hi = m; }
      const { point, normal } = on.evaluate(id, u, (lo + hi) / 2);
      return { q: point, at: point, out: normal, s: a * length };
    };
    // Even steps along the way, so that how the path is cut up makes no difference.
    const steps = flat ? 1 : STEPS, fine = whole.flatMap((p, i) => (i ? Array.from({ length: steps }, (_, k): readonly [number, number] => { const t = (k + 1) / steps, q = whole[i - 1]; return [q[0] + t * (p[0] - q[0]), q[1] + t * (p[1] - q[1])]; }) : [p])), marks = fine.map(touch);
    const far = [0]; for (let i = 1; i < marks.length; i++) far.push(far[i - 1] + dist(marks[i].q, marks[i - 1].q));
    const way = far.at(-1)!, count = Math.ceil(way / (APART * radius));
    if (count > MOST) refuse('stroke-too-long', `its path is ${+way.toPrecision(3)} mm long, and a radius of ${radius} mm goes ${+(MOST * APART * radius).toPrecision(3)} mm at most.`, { observed: way, limit: MOST * APART * radius, unit: 'mm', hint: 'Use a wider brush, or several strokes.' });
    let i = 0;
    const touches = count ? Array.from({ length: count + 1 }, (_, k) => {
      const at = (k / count) * way;
      while (i < fine.length - 2 && far[i + 1] < at) i++;
      const t = far[i + 1] > far[i] ? Math.min(1, (at - far[i]) / (far[i + 1] - far[i])) : 0;
      return touch([fine[i][0] + t * (fine[i + 1][0] - fine[i][0]), fine[i][1] + t * (fine[i + 1][1] - fine[i][1])]);
    }) : [marks[0]];
    const limits: Pattern[] = [];
    if (start || end) {
      const room = Math.min(SOFTEST, ...(start ? [least - start] : []), ...(end ? [1 - end - most] : []));
      if (start) limits.push(stretch(rest, [start, 1], room));
      if (end) limits.push(stretch(rest, [0, 1 - end], room));
    }
    if (mask) { const { along, soft, ...others } = mask as { along?: [number, number]; soft?: number }; limits.push(placeOf(rest, { name, amount: 1, mode: 'add', field: { make: 'even' }, where: { ...Object.fromEntries(Object.entries(others).filter(([, v]) => v !== undefined)), ...(along ? { along: along.map((x) => (x === 0 ? 0 : x === 1 ? 1 : hidden + x * (1 - hidden))) as unknown as readonly [number, number] } : {}), ...(soft === undefined ? {} : { soft: soft * (1 - hidden) }) } })); }
    const stroke = { name, brush, amount, ...(face === 'back' ? { back: true } : {}), ...(shift ? { shift: turned(shift) } : {}), radius, falloff, ...(limits.length ? { mask: product(...limits) } : {}), touches, flat };
    return { ...stroke, scale: scaleOf(stroke) };
  });
}
/** Least room between a held place and a path, shares of the length, and the widest fade there. */
const LEAST = 0.002, SOFTEST = 0.1;
/** Most places a brush is set down at in one stroke. */
const MOST = 2000;
