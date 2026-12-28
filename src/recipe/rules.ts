// Rules of a recipe: what two named places, or whole parts, may, must and must not do. The checker gets each as sides of the
// mesh, together with the contacts and touches that it allows.
import type { CheckSubject, ContactDeclaration, During, Issue, RuleDeclaration, RuleSide, TouchDeclaration, Vec3 } from '../contract/types.ts';
import type { Fields } from './schema.ts';
import { apart, type PlaceSpec, type TouchSpec } from './touch.ts';

/** Two places in free space, mm, that the contact of a rule has to keep apart. */
export interface SealSpec { rule: string; from: Vec3; to: Vec3; during?: During }
export interface RuleSpec { name: string; a: string; b: string; is: 'never' | 'may' | 'must'; gap?: number; width?: number; area?: number; facing?: number; during?: During }

const SIDE = "A place of `places`, or a part with all its pieces; one piece goes by its full name, such as 'row/3'.";
const DURING = (help: string) => ({
  is: 'group', optional: true, help, fields: {
    clip: { is: 'name', help: 'Id of the clip.' }, from: { is: 'number', min: 0, max: 60, help: 'From when on, s.' }, to: { is: 'number', min: 0, max: 60, help: 'Until when, s. Both ends count.' },
  },
}) as const;
export const RULE_FIELDS = {
  rules: {
    is: 'list', optional: true, most: 100, help: 'What two places, or whole parts, may, must and must not do. The checker judges each one, in stills and at every moment of a clip.', of: {
      is: 'group', help: 'One rule.', fields: {
        name: { is: 'name', help: 'A name of its own; findings use it.' },
        a: { is: 'name', of: 'part', help: SIDE }, b: { is: 'name', of: 'part', help: 'The other.' },
        is: { is: 'choice', values: ['never', 'may', 'must'], help: 'never: they stay apart. may: they may rest on each other, at most 0.02 mm deep and face to face. must: `b` rests on `a`, within 0.02 mm of it.' },
        gap: { is: 'number', optional: true, min: 0, max: 5000, unit: 'mm', help: 'never: the least room between them. must: how far off `b` may lie and still cover `a`.' },
        width: { is: 'number', optional: true, min: 0.001, max: 5000, unit: 'mm', help: 'must: least width of the covered strip, everywhere along the length of `a`.' },
        area: { is: 'number', optional: true, min: 0.0001, max: 1e8, help: 'must: least covered area of `a`, mm2.' },
        facing: { is: 'number', optional: true, min: 1, max: 80, unit: 'deg', help: 'must: how far the two faces may be from facing each other squarely. Left out: 15.' },
        during: DURING('must and never: the stretch of a clip in which it is asked for. At all other times, and in the still design, a must counts as may and a never as nothing.'),
      },
    },
  },
  seals: {
    is: 'named', most: 50, help: 'Contacts that have to close a space off all the way round. Any gap counts as open, however small.', of: {
      is: 'group', help: 'One seal.', fields: {
        rule: { is: 'name', help: 'The rule that says `must` for its two sides.' },
        from: { is: 'vector', help: 'A place in the air on one side of it, mm, such as in the middle of the space inside.' },
        to: { is: 'vector', help: 'One on the other side. No way through the air may lead there.' },
        during: DURING('The stretch of a clip in which it has to be closed. Left out: whenever its rule is asked for.'),
      },
    },
  },
} as const satisfies Fields;

interface Known { type: string; on?: { part: string }; repeat?: unknown }
type Rules = { rules?: readonly RuleSpec[]; places?: Readonly<Record<string, PlaceSpec>>; touches?: readonly TouchSpec[]; contacts: readonly ContactDeclaration[] };

/** What is wrong with rules as they are written, before anything is built. */
export function ruleIssues({ rules = [], places = {}, touches = [], contacts }: Rules, partOf: (name: string) => Known | undefined): Issue[] {
  const issues: Issue[] = [], place = (name: string): PlaceSpec | undefined => (Object.hasOwn(places, name) ? places[name] : undefined), partIn = (name: string): string => place(name)?.part ?? name, own = (piece: string): string => piece.split('/')[0];
  const say = (code: string, message: string, parts: string[], hint?: string): void => { issues.push({ code, message, parts, ...(hint ? { hint } : {}) }); };
  const seen = new Set<string>();
  for (const r of rules) {
    const { name, a, b, is } = r, before = issues.length;
    if (seen.has(name)) say('bad-rule', `Two rules are called '${name}'.`, [], 'Give each a name of its own.');
    seen.add(name);
    for (const x of [a, b]) {
      const part = partOf(own(x));
      if (place(x) && part) say('bad-rule', `Rule '${name}' names '${x}', which is both a place and a part.`, [x], 'Give the place another name.');
      else if (!place(x) && !part) say('unknown-place', `Rule '${name}' names '${x}', which is neither a place nor a part of the recipe.`, [], `Places: ${Object.keys(places).join(', ') || 'none'}.`);
      else if (!place(x) && part?.type === 'hole') say('bad-rule', `Rule '${name}' names '${x}', which is a hole.`, [x], 'Name the part that the hole goes through.');
    }
    if (r.during && is === 'may') say('bad-rule', `Rule '${name}' says 'may', which takes no during.`, [], 'Say must or never, for what is asked for only then.');
    if (r.during && !(r.during.from < r.during.to)) say('bad-rule', `Rule '${name}': \`during\` must end after it starts.`, []);
    if (issues.length > before) continue;
    const [p, q] = [partIn(a), partIn(b)], parts = [...new Set([own(p), own(q)])];
    for (const [key, of] of [['gap', ['never', 'must']], ['width', ['must']], ['area', ['must']], ['facing', ['must']]] as const) if (r[key] !== undefined && !(of as readonly string[]).includes(is)) say('bad-rule', `Rule '${name}' says '${is}', which takes no ${key}.`, parts);
    if (a === b) say('bad-rule', `Rule '${name}' names '${a}' twice.`, parts);
    else if (p === q || own(p) === own(q) && (p === own(p) || q === own(q))) {
      const [one, two] = [place(a), place(b)];
      if (!one || !two || p !== q) say('bad-rule', `Rule '${name}': '${a}' and '${b}' share the part '${own(p)}', and one of them is all of it.`, parts, 'Name two places on it.');
      else if (is !== 'never' && !(one.face && two.face && one.face !== two.face) && !apart(one.along, two.along) && !apart(one.across, two.across) && !apart(one.around, two.around, 360)) say('places-overlap', `The places '${a}' and '${b}' of '${p}' overlap, so they cannot be told apart.`, parts, 'Give them limits that keep them apart along, across, around or by face.');
    }
  }
  if (issues.length) return issues;

  // Two that cannot both hold: what must never touch, and something in both of its sides that may or must.
  const holds = (whole: string, x: string): boolean => whole === x || (!place(whole) && (partIn(x) === whole || own(partIn(x)) === whole)), covers = (n: RuleSpec, a: string, b: string): boolean => (holds(n.a, a) && holds(n.b, b)) || (holds(n.a, b) && holds(n.b, a));
  for (const n of rules) if (n.is === 'never') {
    const against = (what: string, parts: string[]): void => say('rules-disagree', `Rule '${n.name}' keeps '${n.a}' and '${n.b}' apart, and ${what}.`, parts, 'Take one of the two away, or name smaller places.');
    for (const r of rules) if (r.is !== 'never' && covers(n, r.a, r.b)) {
      // A gap wide enough for the other is no contradiction: they are near and do not touch.
      if (r.is === 'must' && r.gap !== undefined && r.gap > (n.gap ?? 0)) continue;
      against(`rule '${r.name}' says that '${r.a}' and '${r.b}' ${r.is === 'must' ? 'must' : 'may'} rest on each other`, [...new Set([own(partIn(r.a)), own(partIn(r.b))])]);
    }
    for (const t of touches) if (covers(n, t.a, t.b)) against(`\`touches\` lets '${t.a}' and '${t.b}' rest on each other`, [own(partIn(t.a))]);
    for (const c of contacts) if (covers(n, c.a, c.b)) against(`a contact lets '${c.a}' and '${c.b}' rest on each other`, [c.a, c.b]);
    for (const [x, y] of [[n.a, n.b], [n.b, n.a]]) if (!place(x) && !place(y) && partOf(own(x))?.on?.part === y && ['stem', 'leaf', 'tube', 'solid', 'sheet', 'body', 'flower', 'hole'].includes(partOf(own(x))!.type)) against(`'${x}' starts at '${y}'`, [x, y]);
  }
  return issues;
}

/** What is wrong with seals as they are written. */
export function sealIssues({ seals = {}, rules = [], places = {} }: { seals?: Readonly<Record<string, SealSpec>>; rules?: readonly RuleSpec[]; places?: Readonly<Record<string, PlaceSpec>> }, partOf: (name: string) => Known | undefined): Issue[] {
  return Object.entries(seals).flatMap(([name, s]): Issue[] => {
    const rule = rules.find((r) => r.name === s.rule), fail = (message: string, parts: string[], hint: string): Issue[] => [{ code: 'bad-seal', message: `Seal '${name}' ${message}`, parts, hint }];
    if (!rule) return fail(`names the rule '${s.rule}', and there is none.`, [], `Rules: ${rules.map((r) => r.name).join(', ') || 'none'}.`);
    const parts = [rule.a, rule.b].map((x) => (Object.hasOwn(places, x) ? places[x].part : x).split('/')[0]);
    if (rule.is !== 'must') return fail(`rests on the rule '${s.rule}', which says '${rule.is}'.`, parts, 'Only what must touch can seal.');
    const [own, whole] = [s.during, rule.during];
    if (own && !(own.from < own.to)) return fail('has a `during` that does not end after it starts.', parts, 'Give from and to in seconds.');
    if (own && whole && !(own.clip === whole.clip && own.from >= whole.from && own.to <= whole.to)) return fail(`is asked for at times at which its rule '${s.rule}' is not.`, parts, 'Let `during` of the rule take in that of the seal.');
    const laid = parts.find((p) => ['band', 'strip', 'resting-leaf'].includes(partOf(p)?.type ?? ''));
    if (laid) return fail(`rests on '${laid}', which is laid over other parts and keeps a hair off them, so there is always a gap.`, [laid], 'Use a sheet, a tube or a solid, and let `close` bring them together.');
    return [];
  });
}

/** The rules as the checker takes them, with the contacts and touches they allow. A rule on a row of copies holds for each copy. */
export function declaredRules({ rules = [], places = {}, parts }: { rules?: readonly RuleSpec[]; places?: Readonly<Record<string, PlaceSpec>>; parts: readonly { name: string; copyOf?: string }[] }, { places: areas = [], touches: old = [], contacts: before, joins, mesh }: CheckSubject, owns: ReadonlyMap<string, readonly string[]>): { rules: RuleDeclaration[]; touches: TouchDeclaration[]; contacts: ContactDeclaration[]; issues: Issue[] } {
  const issues: Issue[] = [], out: RuleDeclaration[] = [], touches = [...old], contacts = [...before], names = mesh.parts.map((p) => p.name);
  const copies = (name: string): string[] => { const own = parts.filter((p) => p.copyOf === name).map((p) => p.name); return own.length ? own : [name]; };
  /** A side, once for every copy it stands for. */
  const sidesOf = (name: string): (RuleSide & { on: string })[] => {
    if (Object.hasOwn(places, name)) return areas.filter((p) => p.id === name || p.id.endsWith(`:${name}`)).map((p) => ({ name: p.id, on: p.part, places: [p.id] }));
    return copies(name).map((one) => ({ name: one, on: one, parts: (owns.get(name) ?? names).filter((p) => names.includes(p) && (p === one || p.startsWith(`${one}/`) || (one === name && owns.has(name)))) }));
  };
  const joinOf = (s: RuleSide & { on: string }): readonly string[] => s.parts ?? [s.on], same = (x: { a: string; b: string }, a: string, b: string): boolean => (x.a === a && x.b === b) || (x.a === b && x.b === a);
  for (const r of rules) {
    const [as, bs] = [sidesOf(r.a), sidesOf(r.b)], { gap, width, area, facing, during } = r, own = Object.fromEntries(Object.entries({ gap, width, area, facing, during }).filter(([, v]) => v !== undefined));
    for (const [name, sides] of [[r.a, as], [r.b, bs]] as const) if (!sides.length || sides.some((s) => s.parts && !s.parts.length)) issues.push({ code: 'unknown-part', message: `Rule '${r.name}' names '${name}', and there is no such piece.`, parts: [name.split('/')[0]] });
    if (issues.length) break;
    const inside = Object.hasOwn(places, r.a) && Object.hasOwn(places, r.b) && places[r.a].part === places[r.b].part;
    for (const a of as) {
      const facingIt = inside ? bs.filter((b) => b.on === a.on) : bs, b: RuleSide = { name: facingIt.length === 1 ? facingIt[0].name : r.b, ...(facingIt[0].places ? { places: facingIt.flatMap((x) => x.places!) } : { parts: facingIt.flatMap((x) => x.parts!) }) };
      let only = false;
      if (r.is !== 'never' && inside) { const t = { a: a.places![0], b: b.places![0] }; if (!touches.some((x) => same(x, t.a, t.b))) touches.push(t); }
      else if (r.is !== 'never') {
        const pairs = joinOf(a).flatMap((x) => facingIt.flatMap((s) => joinOf(s).map((y) => [x, y] as const)));
        const isGrown = ([x, y]: readonly [string, string]): boolean => joins.some((j) => same(j, x, y)), grown = pairs.find(isGrown);
        // What is one surface may rest on itself only where two places say so.
        const named = grown && a.places && facingIt.every((s) => s.places);
        if (named) for (const s of facingIt) if (isGrown([a.on, s.on]) && !touches.some((x) => same(x, a.places![0], s.places![0]))) touches.push({ a: a.places![0], b: s.places![0] });
        if (grown && !named) { issues.push({ code: 'grown-together', message: `Rule '${r.name}': '${grown[0]}' and '${grown[1]}' are grown together, so they are one surface, which may rest on itself only between two places.`, parts: [...grown], hint: "Name a place on each, clear of where they are joined, or set `join` in the part's `on` to false to have it stand there on its own." }); break; }
        const apartFrom = pairs.filter((p) => !isGrown(p));
        only = !!apartFrom.length && !apartFrom.some(([x, y]) => before.some((c) => same(c, x, y)));
        for (const [x, y] of apartFrom) if (!contacts.some((c) => same(c, x, y))) contacts.push({ a: x, b: y });
      }
      const { on: _, ...side } = a;
      out.push({ name: r.name, is: r.is, a: side, b, ...own, ...(only && (side.places || b.places) ? { only } : {}) });
    }
  }
  return { rules: out, touches, contacts, issues };
}
