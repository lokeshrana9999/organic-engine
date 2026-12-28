// `soft` on a full solid or tube: what presses it, what it stands on and how much it gives.
import type { Carrier, Issue, RestShape } from '../contract/types.ts';
import type { SweepCarrier } from '../carriers/sweep.ts';
import type { Pressing } from '../solvers/soft/index.ts';
import { isRecord, type Field } from './schema.ts';
import type { Filled } from './types.ts';

const pair = (help: string, min: number, max: number): Field => ({ is: 'list', optional: true, least: 2, most: 2, help, of: { is: 'number', help: 'Limit.', min, max } }), names = (help: string, least: number): Field => ({ is: 'list', least, most: 8, help, of: { is: 'name', of: 'part', help: 'A part, or one piece of it.' } });
export const SOFTNESS: Field = {
  is: 'group', optional: true, help: "It gives way to other parts, bulges where it can and keeps its volume: describe('soft').", fields: {
    by: names('Parts that press it, of any shape. They stay as they are, unless they have `soft` too; how deep follows from where they stand.', 1), on: names('Parts it stands on or leans against. They stay as they are too.', 0),
    stiffness: { is: 'profile', min: 0.01, max: 100, fallback: 1, help: 'How stiff it is, along its length. Only the ratios matter: 2 at one end and 1 at the other gives half as much at the first.' },
    where: { is: 'group', optional: true, help: 'The place that `stiffness` is for. Elsewhere it is 1.', fields: { along: pair('A stretch of the length, [from, to].', 0, 1), around: pair('A stretch of the way around, [from, to] in degrees, all the way in to the middle. 0 is its front and 90 its left; it may run across 0.', -360, 720) } },
    limit: { is: 'number', min: 0.02, max: 0.9, fallback: 0.6, unit: 'ratio', help: 'Most that the material may be squeezed in any place inside, as a share.' },
    depth: { is: 'number', min: 0, max: 0.015, fallback: 0, unit: 'mm', help: 'How deep it overlaps with what it lies against. At 0 a hair stays between them; a seal needs about 0.01.' },
  },
};

/** The parts that a soft one names, those that press it first. */
export const yieldsTo = (p: { f?: Record<string, any>; soft?: unknown }): string[] => { const s = p.f?.soft ?? p.soft; return isRecord(s) ? [s.by, s.on].flatMap((l) => (Array.isArray(l) ? l.filter((x): x is string => typeof x === 'string') : [])) : []; };

const partOf = (name: string): string => name.split('/')[0];
/** Soft parts that press each other, by the names in `soft`: each list is worked out as one. The order is that of the parts. */
export function softGroups(parts: readonly Filled[]): Filled[][] {
  const soft = new Map(parts.filter((p) => p.f.soft).map((p) => [p.name, p])), group = new Map([...soft.keys()].map((name) => [name, name])), top = (name: string): string => { while (group.get(name) !== name) name = group.get(name)!; return name; };
  for (const p of soft.values()) for (const name of yieldsTo(p)) if (soft.has(partOf(name))) group.set(top(partOf(name)), top(p.name));
  const lists = new Map<string, Filled[]>();
  for (const p of soft.values()) lists.set(top(p.name), [...(lists.get(top(p.name)) ?? []), p]);
  return [...lists.values()].filter((l) => l.length > 1);
}

/** `rigid` holds the parts it names by their names. What is missing there is soft itself. */
export function pressingOf({ f }: Filled, plain: SweepCarrier, rigid: ReadonlyMap<string, Carrier>): Pressing {
  const { by, on = [], stiffness, where, limit, depth } = f.soft as { by: string[]; on?: string[]; stiffness: number | [number, number][]; where?: { along?: [number, number]; around?: [number, number] }; limit: number; depth: number }, rest = plain.rest as RestShape, { id } = plain.charts[0];
  const stiff = (x: number): number => {
    if (typeof stiffness === 'number') return stiffness;
    const i = Math.max(1, stiffness.findIndex(([at]) => at >= x)), [[a, p], [b, q]] = [stiffness[i - 1], stiffness[i]];
    return p + ((q - p) * (x - a)) / (b - a);
  };
  return {
    by: by.flatMap((name) => rigid.get(name) ?? []), on: on.flatMap((name) => rigid.get(name) ?? []), mates: [...by, ...on].filter((name) => !rigid.has(name)), limit, depth,
    stiffness: (u, v) => {
      const s = rest.at(id, u, v), along = Math.min(1, Math.max(0, s.along[0])), { along: [from, to] = [0, 1], around } = where ?? {}, turned = around && 360 * s.across[0] - around[0];
      return along >= from && along <= to && (!around || turned! - 360 * Math.floor(turned! / 360) <= around[1] - around[0]) ? stiff(along) : 1;
    },
  };
}

export function softIssues(p: Filled, all: ReadonlyMap<string, Filled>, given: Record<string, unknown>): Issue[] {
  const rigid = yieldsTo(p), out: Issue[] = [], say = (code: string, message: string, parts: string[], hint: string): void => { out.push({ code, message, parts, hint }); };
  if (!rigid.length) return out;
  const raises = !!p.relief?.length || Object.values((p.f.effects ?? {}) as Record<string, { do: string }>).some((e) => e.do === 'relief'), grown = [...all.values()].filter((q) => q.on?.part.split('/')[0] === p.name).map((q) => q.name);
  const why = p.on ? 'grows on another part' : p.f.hollow ? 'is hollow' : p.f.press ? 'has `press` as well' : p.repeat ? 'is repeated' : raises ? 'has relief on it' : grown.length ? `carries ${grown.join(', ')}` : undefined;
  if (why) say('soft-not-alone', `'${p.name}' is soft and ${why}. Only a full, plain solid or tube at a base of its own can be soft.`, [p.name, ...grown], 'Leave that out, or leave out `soft`.');
  if (new Set(rigid).size < rigid.length) say('bad-name', `'${p.name}' names a part twice in soft.by and soft.on.`, [p.name], 'Name each once.');
  const stretch = p.f.soft.where?.along;
  if (stretch && !(stretch[1] > stretch[0])) say('bad-region', `soft.where.along of '${p.name}' ends before it begins.`, [p.name], 'Give [from, to].');
  for (const full of new Set(rigid)) {
    const [name, piece] = full.split('/'), q = all.get(name);
    // That it rests on itself is said where the parts are put in order.
    if (name === p.name) continue;
    if (!q) { if (!Object.hasOwn(given, name)) say('unknown-part', `'${p.name}' gives way to '${full}', which is not in the recipe.`, [p.name, full], `Parts: ${Object.keys(given).slice(0, 30).join(', ')}.`); continue; }
    const wrong = q.type === 'hole' ? 'is a hole' : q.repeat && !piece ? 'stands for a row of copies' : undefined;
    if (wrong) say('soft-not-solved', `'${p.name}' gives way to '${full}', which ${wrong}.`, [p.name, name], 'Name another part, or one copy.');
  }
  return out;
}
