// Named effects as a recipe writes them. Those that turn a shape are part of it; those that raise relief go on its finished surface.
import type { Issue } from '../contract/types.ts';
import { LEAST_SOFT, SOFT, type Effect, type Turn } from '../carriers/index.ts';
import type { Field, Fields } from './schema.ts';

const TURN_WORDS: Record<Turn, string> = {
  bend: 'bend turns it along its length towards its front', sway: 'sway turns it along its length sideways', twist: 'twist turns it about its own middle line',
  cup: 'cup turns up the sides evenly from the middle line, or one of them', curl: 'curl gathers a turn at the edges, or at one',
};
/** How far one effect may turn a shape, degrees. The shapes themselves hold each kind to its own limit. */
const MOST = 1080;
/** The highest and deepest relief of one effect, mm. */
const TALLEST = 50;

/** What makes the pattern of a relief effect, with the settings each one takes. */
const MAKES = {
  even: { takes: [], help: 'even: the same everywhere, for a raised or sunk place' },
  ribs: { takes: ['count', 'spacing', 'direction', 'phase', 'share'], help: 'ribs: raised lines that run along the length' },
  rings: { takes: ['count', 'spacing', 'direction', 'phase', 'share'], help: 'rings: raised lines that run across or around' },
  waves: { takes: ['count', 'spacing', 'direction', 'phase'], help: 'waves: up and down evenly, half above and half below the surface' },
  bumps: { takes: ['count', 'spacing', 'direction', 'phase', 'share'], help: 'bumps: separate round bumps in staggered rows' },
  noise: { takes: ['count', 'spacing', 'direction', 'stretch'], help: 'noise: seeded, irregular and wrinkled, above and below the surface; with `stretch` it becomes streaks, as in bark or hair' },
  network: { takes: ['of'], help: 'network: the lines or stamps of one of the `networks` of this part, named by `of`; full height on their crest' },
} as const satisfies Record<string, { takes: readonly string[]; help: string }>;
export type Make = keyof typeof MAKES;
/** Which way a pattern repeats, degrees, when the recipe does not say. */
export const REPEATS: Record<Make, number> = { even: 0, ribs: 90, rings: 0, waves: 0, bumps: 0, noise: 0, network: 0 };
export const COUNT = 8;

const optional = (help: string, min: number, max: number, unit?: 'mm' | 'deg' | 'ratio' | 'count', whole?: true): Field => ({ is: 'number', help, min, max, optional: true, ...(unit ? { unit } : {}), ...(whole ? { whole } : {}) });
const pair = (help: string, min: number, max: number): Field => ({ is: 'list', optional: true, least: 2, most: 2, help, of: { is: 'number', help: 'Limit.', min, max } });

const FIELD: Field = {
  is: 'group', optional: true, help: 'Only for relief: its pattern. Left out: even.', fields: {
    make: { is: 'choice', values: Object.keys(MAKES), help: `${Object.values(MAKES).map((m) => m.help).join('; ')}.` },
    of: { is: 'name', optional: true, help: 'For network: which one.' },
    count: optional(`How many over the whole extent the way it repeats: around or across the widest place for ribs, along the length for the others. Around a closed shape it is rounded to a whole number. Left out, without \`spacing\`: ${COUNT}.`, 0.1, 2000),
    spacing: optional('Or the distance from one to the next, mm. For noise about that, across the way it is stretched.', 0.01, 5000, 'mm'),
    direction: optional('The way it repeats: 0 along the length, 90 across or around it, anything between slanting. Noise is stretched that way. Left out: 90 for ribs, 0 for the others.', -360, 360, 'deg'),
    phase: optional('Shifts the pattern the way it repeats: 360 is one whole step. At 0 a crest lies on the middle line or the front, and rings start with half a step.', -3600, 3600, 'deg'),
    share: optional('For ribs, rings and bumps: how much of the spacing each takes up at its foot. Left out: 0.5, for bumps 0.9.', 0.02, 1, 'ratio'),
    stretch: optional('For noise: how many times longer than wide. Left out: 1.', 0.05, 100, 'ratio'),
  },
};

/** The field of a part that takes effects that turn it in these ways, and relief. */
export function effectsField(ways: readonly Turn[], surface: 'sheet' | 'closed'): Field {
  const across = ways.some((w) => w === 'cup' || w === 'curl'), sheet = surface === 'sheet';
  const where: Fields = {
    along: { is: 'list', optional: true, least: 2, most: 2, help: 'Stretch of the length, [from, to] in shares of the middle line. Left out: all of it.', of: { is: 'number', help: 'Place.', min: 0, max: 1 } },
    ...(sheet ? {
      side: { is: 'choice', values: ['both', 'left', 'right'], fallback: 'both', help: `For ${across ? 'a cup, a curl or ' : ''}relief: the side it is on.` } as Field,
      across: pair('For relief: a band across, [from, to] in shares of the widest half width. 0 is the middle line, 1 the left side, -1 the right.', -1, 1),
      face: { is: 'choice', optional: true, values: ['front', 'back', 'both'], help: 'For relief: the face it is on. On one face it fades out towards the rim. Left out: both, and the rim with them.' } as Field,
    } : { around: pair('For relief: a stretch of the way around, [from, to] in degrees. 0 is its front and 90 its left; it may run across 0.', -360, 720) }),
    fromEdge: optional(sheet ? 'For relief: only within this distance of the outline, a share of the widest half width.' : 'For relief: only within this distance of either end, a share of the length.', 0.001, sheet ? 1 : 0.5, 'ratio'),
    soft: { is: 'number', min: LEAST_SOFT, max: 1, unit: 'ratio', optional: true, help: `Share of the length over which it fades in and out at the ends of its stretch. The ends of the part itself don't fade. Left out: ${SOFT}, or what fits.` },
    softEnd: { is: 'number', min: LEAST_SOFT, max: 1, unit: 'ratio', optional: true, help: 'The same for the far end alone, which otherwise fades like the near one. Give `soft` as well.' },
    softAcross: optional(`For relief: the same for the other limits, a share of ${sheet ? 'the widest half width' : 'the way around, or for fromEdge of the length'}. Left out: ${SOFT}, or what fits.`, LEAST_SOFT, 1, 'ratio'),
  };
  return {
    is: 'named', most: 24, help: 'What changes the shape or its surface in a place. Name each as you like. Those of one kind add up.', of: {
      is: 'group', help: 'One effect.', fields: {
        do: { is: 'choice', values: [...ways, 'relief'], help: `${[...ways.map((w) => TURN_WORDS[w]), 'relief raises the surface, or sinks it'].join('; ')}.` },
        amount: { is: 'number', min: -MOST, max: MOST, help: `${ways.length ? `For bend, sway and twist the total turn in degrees${across ? ', for cup and curl the turn where it is at full strength' : ''}. ` : ''}For relief the height in mm where it is at full strength, up to ${TALLEST}; below 0 it is sunk in. It is taken as it is, whatever \`look\` says.` },
        where: { is: 'group', optional: true, help: 'The place it is limited to.', fields: where },
        profile: { is: 'profile', min: 0, max: 1, unit: 'ratio', fallback: 1, help: `How strong it is along the length.${ways.length ? ' A bend that grows towards the end: [[0, 0], [1, 1]]. The total turn stays the amount.' : ''}` },
        field: FIELD,
        mode: { is: 'choice', optional: true, values: ['add', 'larger', 'replace'], help: 'Only for relief: how it goes with the relief effects before it. add: on top of them; larger: whichever is higher; replace: instead of them, inside its place. Left out: add.' },
        order: optional('Only for relief: effects are laid on by this number, lowest first, and those of one number by their names. Left out: 0.', -1000, 1000, undefined, true),
      },
    },
  };
}

type Given = Readonly<Record<string, any>>;
const isRelief = (e: Given): boolean => e.do === 'relief';
const whereOf = (w: Given): Pick<NonNullable<Effect['where']>, 'along' | 'soft'> => ({ ...(w.along ? { along: w.along } : {}), ...(w.soft ? { soft: w.softEnd ? [w.soft, w.softEnd] : w.soft } : {}) });

/** The effects that turn the shape, as read from a recipe, in the form the shapes take. */
export const effectsOf = (given: Given | undefined): Effect[] => Object.entries(given ?? {}).filter(([, e]) => !isRelief(e)).map(([name, e]) => ({
  name, do: e.do, amount: e.amount,
  ...(e.where ? { where: { ...whereOf(e.where), ...(e.where.side && e.where.side !== 'both' ? { side: e.where.side } : {}) } } : {}),
  // One number says the same strength everywhere, whatever it is.
  ...(Array.isArray(e.profile) ? { profile: e.profile } : {}),
}));

/** The other way round. */
export const writtenEffects = (effects: readonly Effect[]): Record<string, unknown> => Object.fromEntries(effects.map(({ name, where, ...e }) => {
  const { soft, ...rest } = where ?? {}, two = Array.isArray(soft) ? { soft: soft[0], softEnd: soft[1] } : soft === undefined ? {} : { soft };
  return [name, { ...e, ...(where ? { where: { ...rest, ...two } } : {}) }];
}));

export interface Pattern { make: Make; count?: number; spacing?: number; direction?: number; phase?: number; share?: number; stretch?: number; /** For a network: its name. */ of?: string }
/** One relief effect. Places along are shares of the length, as with the other effects. */
export interface Relief {
  name: string;
  /** Height in mm at full strength. */
  amount: number;
  mode: 'add' | 'larger' | 'replace';
  field: Pattern;
  where: { along?: readonly [number, number]; soft?: number | readonly [number, number]; side?: 'left' | 'right'; across?: readonly [number, number]; around?: readonly [number, number]; face?: 'front' | 'back'; fromEdge?: number; softAcross?: number };
  profile?: readonly (readonly [number, number])[];
}

const defined = <T extends object>(x: T): Partial<T> => Object.fromEntries(Object.entries(x).filter(([, v]) => v !== undefined)) as Partial<T>;
/** The effects that raise relief, in the order they are laid on: by their number, then by their name. */
export function reliefsOf(given: Given | undefined): Relief[] {
  const all = Object.entries(given ?? {}).filter(([, e]) => isRelief(e) && e.amount !== 0).sort(([a, x], [b, y]) => (x.order ?? 0) - (y.order ?? 0) || (a < b ? -1 : 1));
  return all.map(([name, e]) => {
    const { along, soft, softEnd, side, face, ...rest } = (e.where ?? {}) as Given;
    return {
      name, amount: e.amount, mode: e.mode ?? 'add', field: defined(e.field ?? { make: 'even' }) as Pattern,
      where: { ...whereOf({ along, soft, softEnd }), ...defined(rest), ...(side && side !== 'both' ? { side } : {}), ...(face && face !== 'both' ? { face } : {}) } as Relief['where'],
      ...(Array.isArray(e.profile) ? { profile: e.profile } : typeof e.profile === 'number' && e.profile !== 1 ? { profile: [[0, e.profile], [1, e.profile]] } : {}),
    };
  });
}

/** Only what turns the shape: what a shape that does not touch anything is kept under. */
export const withoutRelief = (given: Given | undefined): Given | undefined => given && Object.fromEntries(Object.entries(given).filter(([, e]) => !isRelief(e)));

/** Settings that an effect of its kind does not have, or that contradict each other. */
export function effectIssues(part: string, given: Given | undefined): Issue[] {
  const issues: Issue[] = [];
  for (const [name, e] of Object.entries(given ?? {})) {
    const at = `parts.${part}.effects.${name}`, w = (e.where ?? {}) as Given, say = (code: string, message: string, more: Partial<Issue> = {}): void => { issues.push({ code, message: `${at}: ${message}`, parts: [part], ...more }); };
    if (w.softEnd !== undefined && w.soft === undefined) issues.push({ code: 'missing', message: `${at}.where has softEnd and no soft. Give both, or soft alone for both ends.`, parts: [part] });
    if (!isRelief(e)) {
      const own = [...['field', 'mode', 'order'].filter((k) => e[k] !== undefined), ...['across', 'around', 'face', 'fromEdge', 'softAcross'].filter((k) => w[k] !== undefined).map((k) => `where.${k}`)];
      if (own.length) say('wrong-setting', `${own.join(', ')} ${own.length > 1 ? 'are' : 'is'} for relief, and this is a ${e.do}.`, { hint: 'Leave it out, or set do to relief.' });
      continue;
    }
    if (Math.abs(e.amount) > TALLEST) say('out-of-range', `a relief is at most ${TALLEST} mm high or deep, got ${e.amount}.`, { observed: Math.abs(e.amount), limit: TALLEST, unit: 'mm' });
    const f = (e.field ?? { make: 'even' }) as Given, { takes }: { takes: readonly string[] } = MAKES[f.make as Make];
    const extra = Object.keys(f).filter((k) => k !== 'make' && f[k] !== undefined && !takes.includes(k));
    if (extra.length) say('wrong-setting', `field.${extra.join(', field.')} ${extra.length > 1 ? 'mean' : 'means'} nothing for ${f.make}.`, { hint: takes.length ? `${f.make} takes ${takes.join(', ')}.` : `${f.make} takes no settings.` });
    if (f.count !== undefined && f.spacing !== undefined) say('two-sizes', 'field has both count and spacing, and each says how close the pattern is. Leave one out.');
    if (w.across && w.side && w.side !== 'both') say('two-places', 'where has both side and across, and each says where across it lies. Leave one out.');
    if (w.softAcross !== undefined && !w.across && !w.around && w.fromEdge === undefined && !(w.side && w.side !== 'both') && !(w.face && w.face !== 'both')) say('wrong-setting', 'where.softAcross softens a limit across, around or from the edge, and there is none.');
  }
  return issues;
}

/** Relief effects as a recipe writes them, numbered so that they are laid on in the order given. */
export const writtenReliefs = (reliefs: readonly Relief[]): Record<string, unknown> => Object.fromEntries(reliefs.map(({ name, where: { soft, ...where }, mode, ...e }, i) => {
  const two = Array.isArray(soft) ? { soft: soft[0], softEnd: soft[1] } : soft === undefined ? {} : { soft }, limits = { ...where, ...(where.along ? two : {}) };
  return [name, { do: 'relief', ...e, ...(Object.keys(limits).length ? { where: limits } : {}), mode, order: i }];
}));
