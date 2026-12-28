// Where detail is kept to a named place or off some: `place`, `except` and `clear` of a relief or a displace.
import type { Issue, RestShape } from '../contract/types.ts';
import { SOFT } from '../carriers/index.ts';
import { band, constant, everywhere, face, product, skin, strength, stretch, sum, turn, type Field } from '../fields/index.ts';
import type { RuleSpec } from './rules.ts';
import type { PlaceSpec, TouchSpec } from './touch.ts';

/** What `where.place`, `where.except` and `clear` of one effect come to. */
export interface Zones {
  only?: PlaceSpec;
  off: readonly PlaceSpec[];
  /** Nothing in these places, and nothing yet at their border. Over `mm` it grows to at most `most` mm, and over as much again to its full height. */
  clear?: { mm: number; places: readonly PlaceSpec[]; most?: number };
}
type Effects = Readonly<Record<string, Record<string, any>>>;
type Named = { rules?: readonly RuleSpec[]; places?: Readonly<Record<string, PlaceSpec>>; touches?: readonly TouchSpec[] };
type Part = { name: string; f: Record<string, any> };

const asks = (e: Record<string, any>): boolean => e.where?.place !== undefined || e.where?.except !== undefined || e.clear !== undefined;
const own = (name: string): string => name.split('/')[0];
/** How much of the least gap that is asked for detail beside a clear place may take. */
const OF_GAP = 0.9;

/** What rules, seals and touches lay on a part: the sides that rest on something, and the least gap it has to keep. */
function laidOn(part: string, { rules = [], places = {}, touches = [] }: Named): { sides: string[]; gap?: number } {
  const on = (side: string): boolean => own(Object.hasOwn(places, side) ? places[side].part : side) === part;
  const sides = [...rules.filter((r) => r.is !== 'never').flatMap((r) => [r.a, r.b]), ...touches.flatMap((t) => [t.a, t.b])].filter(on), gaps = rules.filter((r) => r.is === 'never' && r.gap && (on(r.a) || on(r.b))).map((r) => r.gap!);
  return { sides: [...new Set(sides)], ...(gaps.length ? { gap: Math.min(...gaps) } : {}) };
}

export function zoneIssues({ name, f }: Part, named: Named): Issue[] {
  const issues: Issue[] = [], places = named.places ?? {}, known = Object.entries(places).filter(([, p]) => own(p.part) === name).map(([n]) => n);
  for (const [effect, e] of Object.entries((f.effects ?? {}) as Effects)) {
    if (!asks(e)) continue;
    const say = (code: string, message: string, hint: string): void => { issues.push({ code, message: `parts.${name}.effects.${effect}: ${message}`, parts: [name], hint }); };
    if (e.do !== 'relief' && e.do !== 'displace') { say('wrong-setting', `where.place, where.except and clear are for relief and displace, and this is a ${e.do}.`, 'Leave them out.'); continue; }
    for (const place of [...(e.where?.place === undefined ? [] : [e.where.place]), ...(e.where?.except ?? [])] as string[]) if (!known.includes(place)) say('unknown-place', `it names '${place}', which is no place on '${name}'.`, `Its places: ${known.join(', ') || 'none; add one to `places`'}.`);
    if (e.clear === undefined) continue;
    const { sides, gap } = laidOn(name, named), whole = sides.find((s) => !Object.hasOwn(places, s));
    if (!sides.length && gap === undefined) say('nothing-to-clear', `clear keeps it off the places where '${name}' rests on something, and no rule, seal or touch names one.`, 'Add the rule first, or name places in where.except.');
    if (whole) say('nothing-left', `clear keeps it off all that rests on something, and a rule names the whole of '${whole}'.`, 'Name a place in that rule instead of the part.');
  }
  return issues;
}

/** The part with the places its effects name looked up, for the shapes. */
export function withZones<P extends Part>(p: P, named: Named): P {
  const effects = p.f.effects as Effects | undefined, { places = {} } = named;
  if (!effects || !Object.values(effects).some(asks)) return p;
  return { ...p, f: { ...p.f, effects: Object.fromEntries(Object.entries(effects).map(([n, e]) => {
    if (!asks(e)) return [n, e];
    const { sides, gap } = laidOn(p.name, named), zones: Zones = {
      ...(e.where?.place === undefined ? {} : { only: places[e.where.place] }), off: ((e.where?.except ?? []) as string[]).map((q) => places[q]),
      ...(e.clear === undefined ? {} : { clear: { mm: e.clear, places: sides.map((s) => places[s]), ...(gap === undefined ? {} : { most: OF_GAP * gap }) } }),
    };
    return [n, { ...e, zones }];
  })) } };
}

/** The same with other places. One that is left out holds nowhere on this shape. */
export const inPlaces = ({ only, off, clear }: Zones, at: (p: PlaceSpec) => PlaceSpec | undefined): Zones | undefined => {
  const all = (list: readonly PlaceSpec[]): PlaceSpec[] => list.flatMap((p) => at(p) ?? []), its = only && at(only);
  return only && !its ? undefined : { ...(its ? { only: its } : {}), off: all(off), ...(clear ? { clear: { ...clear, places: all(clear.places) } } : {}) };
};

const less = (f: Field): Field => ({ ...sum(constant(1), strength(f, -1)), bound: 1 });
/** Nothing in a place, everything from as far outside its limits as the fades are wide. With `lead` it only starts to grow that far outside. */
function outside(on: RestShape, { face: which, along, across, around }: PlaceSpec, wide: { along: number; across: number }, lead = 0): Field {
  const out: Field[] = [], a = wide.along, b = wide.across, wider = ([x, y]: readonly [number, number], by: number): [number, number] => [x - (1 + lead) * by, y + (1 + lead) * by];
  if (along && (along[0] > 0 || along[1] < 1)) out.push(stretch(on, [along[0] > 0 ? along[0] - (1 + lead) * a : 0, along[1] < 1 ? along[1] + (1 + lead) * a : 1], a));
  if (across && on.sheet && (across[0] > -1 || across[1] < 1)) out.push(band(on, wider(across, b), b));
  if (around && !on.sheet && (around[1] - around[0]) / 360 + 2 * (1 + lead) * b < 1) out.push(turn(on, wider(around, 360 * b), b));
  // A place on one face takes in the rim beside it, so what is left starts to grow on the other face.
  if (which && on.sheet) out.push(less(face(on, which === 'front' ? 'back' : 'front', Math.min(1, b))));
  if (which && on.open) out.push(less(skin(on, which === 'inner' ? 'outer' : 'inner', Math.min(b * on.wide, on.length / 4))));
  return out.length ? less(product(...out)) : constant(0);
}

/** Where the places leave an effect, `amount` mm high, whole, weaker or nothing. `soft`: its own fades, in shares of the length and of the width. */
export function zoneOf(on: RestShape, zones: Zones, amount: number, soft: { along?: number; across?: number }): Field {
  const here = (p: PlaceSpec): boolean => p.part === on.part || !p.part.includes('/'), out: Field[] = zones.only && !here(zones.only) ? [constant(0)] : [];
  for (const p of zones.off) if (here(p)) out.push(outside(on, p, { along: soft.along ?? SOFT, across: soft.across ?? SOFT }));
  if (zones.clear) {
    const { mm, places, most } = zones.clear, wide = { along: mm / on.length, across: mm / on.wide }, low = most === undefined ? 1 : Math.min(1, most / Math.abs(amount));
    for (const p of places) if (here(p)) out.push(low < 1 ? sum(strength(outside(on, p, wide), low), strength(outside(on, p, wide, 1), 1 - low)) : outside(on, p, wide));
  }
  return out.length ? product(...out) : everywhere;
}
