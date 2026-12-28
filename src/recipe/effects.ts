// Named effects as a recipe writes them. Those that turn a shape are part of it; those that raise relief go on its finished surface.
import type { Issue, Vec3 } from '../contract/types.ts';
import { IssueError, LEAST_SOFT, SOFT, type Effect, type Turn } from '../carriers/index.ts';
import type { Field, Fields } from './schema.ts';
import type { Zones } from './zones.ts';

const TURN_WORDS: Record<Turn, string> = {
  bend: 'bend turns it along its length towards its front', sway: 'sway turns it along its length sideways', twist: 'twist turns it about its own middle line',
  cup: 'cup turns up the sides evenly from the middle line, or one of them', curl: 'curl gathers a turn at the edges, or at one',
};
/** How far one effect may turn a shape, degrees. The shapes themselves hold each kind to its own limit. */
const MOST = 1080;
/** The highest and deepest relief of one effect, and the farthest one may move a surface, mm. */
const TALLEST = 50, FARTHEST = 1000;

/** What makes the pattern of a relief or displace effect, with the settings each one takes. */
const MAKES = {
  even: { takes: [], help: 'even: the same everywhere, for a raised or sunk place' },
  ribs: { takes: ['count', 'spacing', 'direction', 'phase', 'share', 'uneven', 'seed'], help: 'ribs: raised lines that run along the length' },
  rings: { takes: ['count', 'spacing', 'direction', 'phase', 'share', 'uneven', 'seed'], help: 'rings: raised lines that run across or around' },
  waves: { takes: ['count', 'spacing', 'direction', 'phase', 'uneven', 'seed'], help: 'waves: up and down evenly, half above and half below the surface' },
  bumps: { takes: ['count', 'spacing', 'direction', 'phase', 'share', 'uneven', 'seed'], help: 'bumps: separate round bumps in staggered rows' },
  noise: { takes: ['count', 'spacing', 'direction', 'stretch', 'layers', 'seed'], help: 'noise: seeded, irregular and wrinkled, above and below the surface; with `stretch` it becomes streaks, as in bark or hair' },
  network: { takes: ['of'], help: 'network: the lines or stamps of one of the `networks` of this part, named by `of`; full height on their crest' },
} as const satisfies Record<string, { takes: readonly string[]; help: string }>;
export type Make = keyof typeof MAKES;
/** Which way a pattern repeats, degrees, when the recipe does not say. */
export const REPEATS: Record<Make, number> = { even: 0, ribs: 90, rings: 0, waves: 0, bumps: 0, noise: 0, network: 0 };
export const COUNT = 8;

const optional = (help: string, min: number, max: number, unit?: 'mm' | 'deg' | 'ratio' | 'count', whole?: true): Field => ({ is: 'number', help, min, max, optional: true, ...(unit ? { unit } : {}), ...(whole ? { whole } : {}) });
const pair = (help: string, min: number, max: number): Field => ({ is: 'list', optional: true, least: 2, most: 2, help, of: { is: 'number', help: 'Limit.', min, max } });

const FIELD: Field = {
  is: 'group', optional: true, help: 'For relief and displace: the pattern. Left out: even.', fields: {
    make: { is: 'choice', values: Object.keys(MAKES), help: `${Object.values(MAKES).map((m) => m.help).join('; ')}.` },
    of: { is: 'name', optional: true, help: 'For network: which one.' },
    count: optional(`How many over the whole extent the way it repeats: around or across the widest place for ribs, along the length for the others. Around a closed shape it is rounded to a whole number. Left out, without \`spacing\`: ${COUNT}.`, 0.1, 2000),
    spacing: optional('Or the distance from one to the next, mm. For noise about that, across the way it is stretched.', 0.01, 5000, 'mm'),
    direction: { is: 'profile', optional: true, min: -360, max: 360, unit: 'deg', help: 'The way it repeats: 0 along the length, 90 across or around it, anything between slanting. Noise is stretched that way. Rows [place along, degrees] let it change along the length. Left out: 90 for ribs, 0 for the others.' },
    phase: optional('Shifts the pattern the way it repeats: 360 is one whole step. At 0 a crest lies on the middle line or the front, and rings start with half a step.', -3600, 3600, 'deg'),
    share: optional('For ribs, rings and bumps: how much of the spacing each takes up at its foot. Left out: 0.5, for bumps 0.9.', 0.02, 1, 'ratio'),
    stretch: optional('For noise: how many times longer than wide. Left out: 1.', 0.05, 100, 'ratio'),
    uneven: optional('For ribs, rings, waves and bumps: 0 evenly spaced to 1 the most uneven. Each is moved by up to a quarter of the spacing.', 0, 1, 'ratio'),
    layers: { is: 'group', optional: true, help: 'For noise: finer noise on top.', fields: {
      count: { is: 'number', whole: true, min: 1, max: 6, help: 'In all.', unit: 'count', fallback: 3 }, finer: { is: 'number', min: 1.2, max: 5, unit: 'ratio', fallback: 2, help: 'Times finer than the one before.' }, weaker: { is: 'number', min: 0.05, max: 1, unit: 'ratio', fallback: 0.5, help: 'Height as a share of the one before.' },
    } },
    seed: optional('For noise and `uneven`: another seed than that of the recipe.', 0, 2147483647, undefined, true),
  },
};

/** The field of a part that takes effects that turn it in these ways, and relief. */
export function effectsField(ways: readonly Turn[], surface: 'sheet' | 'closed' | 'patches', folds = false): Field {
  const across = ways.some((w) => w === 'cup' || w === 'curl'), sheet = surface === 'sheet', patch = surface === 'patches';
  const where: Fields = {
    ...(patch ? { patch: { is: 'name', optional: true, help: 'For relief and displace: the patch it is on. It fades out before the edges of that patch.' } as Field } : {}),
    along: { is: 'list', optional: true, least: 2, most: 2, help: patch ? 'Stretch of `axis`, [from, to] in shares of it. On a patch: of its first side. Left out: all of it.' : 'Stretch of the length, [from, to] in shares of the middle line. Left out: all of it.', of: { is: 'number', help: 'Place.', min: 0, max: 1 } },
    ...(patch ? {
      across: pair('For relief and displace: a band across the patch, [from, to]. 1 is its first side, -1 the side across from it.', -1, 1),
      face: { is: 'choice', optional: true, values: ['front', 'back', 'both'], help: 'For relief on a part with `thickness`: the face it is on. Left out: both.' } as Field,
    } : sheet ? {
      side: { is: 'choice', values: ['both', 'left', 'right'], fallback: 'both', help: `For ${across ? 'a cup, a curl, ' : ''}relief and displace: the side it is on.` } as Field,
      across: pair('For relief and displace: a band across, [from, to] in shares of the widest half width. 0 is the middle line, 1 the left side, -1 the right.', -1, 1),
      face: { is: 'choice', optional: true, values: ['front', 'back', 'both'], help: 'For relief: the face it is on. On one face it fades out towards the rim. Left out: both, and the rim with them.' } as Field,
    } : {
      face: { is: 'choice', optional: true, values: ['outer', 'inner'], help: 'For relief on a part with `hollow`: the face it is on. It fades out before an open end. Left out: outer.' } as Field,
       around: pair('For relief and displace: a stretch of the way around, [from, to] in degrees. 0 is its front and 90 its left; it may run across 0.', -360, 720) }),
    fromEdge: optional(patch ? 'For relief and displace: only within this distance of the edges of the patch, a share of half its width.' : sheet ? 'For relief and displace: only within this distance of the outline, a share of the widest half width.' : 'For relief and displace: only within this distance of either end, a share of the length.', 0.001, sheet || patch ? 1 : 0.5, 'ratio'),
    soft: { is: 'number', min: LEAST_SOFT, max: 1, unit: 'ratio', optional: true, help: `Share of the length over which it fades in and out at the ends of its stretch. The ends of the part itself don't fade. Left out: ${SOFT}, or what fits.` },
    softEnd: { is: 'number', min: LEAST_SOFT, max: 1, unit: 'ratio', optional: true, help: 'The same for the far end alone, which otherwise fades like the near one. Give `soft` as well.' },
    place: { is: 'name', optional: true, help: 'For relief and displace: only in this place of `places`.' },
    except: { is: 'list', optional: true, least: 1, most: 8, of: { is: 'name', help: 'A place.' }, help: 'For relief and displace: not in these places.' },
    softAcross: optional(`For relief and displace: the same for the other limits, a share of ${patch ? 'half the width of the patch' : sheet ? 'the widest half width' : 'the way around, or for fromEdge of the length'}. Left out: ${SOFT}, or what fits; for displace with fromEdge all of that, so that it grows towards the edge.`, LEAST_SOFT, 1, 'ratio'),
  };
  return {
    is: 'named', most: 24, help: 'What changes the shape or its surface in a place. Name each as you like. Those of one kind add up.', of: {
      is: 'group', help: 'One effect.', fields: {
        do: { is: 'choice', values: [...ways, ...(folds ? ['fold'] : []), 'relief', 'displace', ...(patch ? [] : ['move'])], help: `${[...ways.map((w) => TURN_WORDS[w]), ...(folds ? ['fold bends it over at one place, `at`, round a set `radius`'] : []), 'relief raises the finished surface, or sinks it', `displace moves the surface itself by a pattern${sheet || patch ? ', its whole thickness with it' : ''}`, ...(patch ? [] : ['move shifts, turns or widens one end as a whole and falls to nothing towards the rest'])].join('; ')}.` },
        amount: { is: 'number', optional: true, min: -MOST, max: MOST, help: `${ways.length ? `For bend, sway and twist the total turn in degrees${across ? ', for cup and curl the turn where it is at full strength' : ''}. ` : ''}For relief the height in mm where it is at full strength, up to ${TALLEST}; below 0 it is sunk in. For displace the way in mm along the normal, up to ${FARTHEST}; below 0 the other way. For move how much of it is carried out, 1 when left out; write it down for a slider or clip to move it. It is taken as it is, whatever \`look\` says.` },
        ...(folds ? {
          at: optional('Only for fold: the place of its middle, a share of the length.', 0, 1, 'ratio'),
          radius: optional('Only for fold: radius of the curve on its inside, mm. It takes up as much of the length as that needs, about 1.25 x the turn x (radius + half the thickness).', 0.001, 2500, 'mm'),
          crease: { is: 'flag', optional: true, help: 'Only for fold, instead of radius. true: as tight as the material goes, a tenth of the thickness inside, with a line of mesh points along both sides that stays there however fine the mesh is.' } as Field,
        } : {}),
        ...(sheet ? { longer: optional('Only for displace, instead of amount: how many times longer the edge gets over the stretch it is on, such as 1.3 for a ruffle. The height of the waves is worked out from it.', 1.001, 4, 'ratio') } : {}),
        ...(patch ? {} : {
          shift: { is: 'vector', optional: true, help: 'Only for move: how far the end goes, mm, in the axes of the world, or [out, sideways, along the parent] for a part that grows on another.' },
          turn: { is: 'vector', optional: true, help: 'Only for move: how far the end turns about its own middle, as a vector in the same axes: its direction is the axis and its length the angle in degrees. [0, 0, 30] is 30 degrees about the third; more than one number makes one turn about a slanting axis.' },
          widen: optional('Only for move: size of the end across its middle line, 1 as it was.', 0.1, 10, 'ratio'),
          fall: optional('Only for move: how it falls off. 1 evenly, above 1 it stays closer to the end, below 1 it reaches further. Left out: 1.', 0.2, 5, 'ratio'),
        } as Fields),
        where: { is: 'group', optional: true, help: 'The place it is limited to.', fields: where },
        profile: { is: 'profile', min: 0, max: 1, unit: 'ratio', fallback: 1, help: `How strong it is along the length.${ways.length ? ' A bend that grows towards the end: [[0, 0], [1, 1]]. The total turn stays the amount.' : ''}` },
        field: FIELD,
        clear: optional('For relief and displace: over how many mm it fades to nothing before the places where rules, seals and touches let this part rest on something: describe(\'effects\').', 0.05, 1000, 'mm'),
        mode: { is: 'choice', optional: true, values: ['add', 'larger', 'replace'], help: 'Only for relief: how it goes with the relief effects before it. add: on top of them; larger: whichever is higher; replace: instead of them, inside its place. Left out: add.' },
        order: optional('Only for relief: effects are laid on by this number, lowest first, and those of one number by their names. Left out: 0.', -1000, 1000, undefined, true),
      },
    },
  };
}

type Given = Readonly<Record<string, any>>;
const isRelief = (e: Given): boolean => e.do === 'relief', isChange = (e: Given): boolean => e.do === 'displace' || e.do === 'move';
const whereOf = (w: Given): Pick<NonNullable<Effect['where']>, 'along' | 'soft'> => ({ ...(w.along ? { along: w.along } : {}), ...(w.soft ? { soft: w.softEnd ? [w.soft, w.softEnd] : w.soft } : {}) });

/** The effects that turn the shape, as read from a recipe, in the form the shapes take. */
export const effectsOf = (given: Given | undefined): Effect[] => Object.entries(given ?? {}).filter(([, e]) => !isRelief(e) && !isChange(e) && e.do !== 'fold').map(([name, e]) => ({
  name, do: e.do, amount: e.amount,
  ...(e.where ? { where: { ...whereOf(e.where), ...(e.where.side && e.where.side !== 'both' ? { side: e.where.side } : {}) } } : {}),
  // One number says the same strength everywhere, whatever it is.
  ...(Array.isArray(e.profile) ? { profile: e.profile } : {}),
}));

/** Share of a fold's turn that lies in both fades together: its curve comes in and goes out evenly instead of all at once. */
const EASED = 0.25;
/** Inside radius of a sharp crease, in thicknesses. Much less, and nothing would be left on the inside of the curve. */
const SHARP = 0.1;
/** Folds as bends over exactly the length that their radius needs. `thickness` by the share of the length; `free`: the first place that no join reaches. */
export function foldsOf(part: string, given: Given | undefined, length: number, thickness: (t: number) => number, free = 0): Effect[] {
  return Object.entries(given ?? {}).filter(([, e]) => e.do === 'fold' && e.amount !== 0).map(([name, e]) => {
    const refuse = (code: string, message: string, more: Partial<Issue>): never => { throw new IssueError({ code, message: `Effect '${name}': ${message}`, parts: [part], ...more }); };
    const turn = (Math.abs(e.amount) * Math.PI) / 180, share = (t: number): number => { const inside = e.crease ? SHARP * t : e.radius; return (turn * (inside + t / 2)) / length; };
    // As thick as it is anywhere in the fold, which in turn makes the fold longer.
    let thick = thickness(e.at), arc = share(thick);
    for (let i = 0; i < 4; i++) { const half = ((1 + EASED) * arc) / 2; thick = Math.max(...Array.from({ length: 17 }, (_, k) => thickness(Math.min(1, Math.max(0, e.at + (half * (k - 8)) / 8))))); arc = share(thick); }
    const soft = EASED * arc, half = (arc + soft) / 2, radius = e.crease ? SHARP * thick : e.radius, mm = (x: number): string => `${+(x * length).toFixed(2)} mm`;
    if (e.at - half < free) refuse(free ? 'fold-in-the-join' : 'fold-past-the-end', `it takes ${mm(2 * half)} of the length and would start ${free ? `inside the join, which reaches to ${+free.toFixed(3)} of it` : 'before the part does'}.`, { observed: e.at, limit: free + half, unit: 'ratio', hint: `The first place for it is at ${Math.ceil(1000 * (free + half)) / 1000}.${free ? ' Or make on.blend smaller.' : ''}` });
    if (e.at + half > 1) refuse('fold-past-the-end', `it takes ${mm(2 * half)} of the length and would run past the end of the part.`, { observed: e.at, limit: 1 - half, unit: 'ratio', hint: `The last place for it is at ${Math.floor(1000 * (1 - half)) / 1000}, or give it less turn or radius.` });
    return { name, do: 'bend', amount: e.amount, where: { along: [e.at - half, e.at + half], soft }, fold: { crease: !!e.crease, radius } };
  });
}

/** The other way round. */
export const writtenEffects = (effects: readonly Effect[]): Record<string, unknown> => Object.fromEntries(effects.map(({ name, where, fold: _, ...e }) => {
  const { soft, ...rest } = where ?? {}, two = Array.isArray(soft) ? { soft: soft[0], softEnd: soft[1] } : soft === undefined ? {} : { soft };
  return [name, { ...e, ...(where ? { where: { ...rest, ...two } } : {}) }];
}));

export interface Pattern { make: Make; count?: number; spacing?: number; direction?: number | [number, number][]; phase?: number; share?: number; stretch?: number; uneven?: number; layers?: { count: number; finer: number; weaker: number }; seed?: number; /** For a network: its name. */ of?: string }
/** One relief effect. Places along are shares of the length, as with the other effects. */
export interface Relief {
  name: string;
  /** Height in mm at full strength. */
  amount: number;
  mode: 'add' | 'larger' | 'replace';
  field: Pattern;
  where: { along?: readonly [number, number]; soft?: number | readonly [number, number]; side?: 'left' | 'right'; across?: readonly [number, number]; around?: readonly [number, number]; face?: 'front' | 'back' | 'outer' | 'inner'; fromEdge?: number; softAcross?: number };
  profile?: readonly (readonly [number, number])[];
  /** The places it is kept to or off. */
  zones?: Zones;
}

const defined = <T extends object>(x: T): Partial<T> => Object.fromEntries(Object.entries(x).filter(([, v]) => v !== undefined)) as Partial<T>;
const patterned = ([name, e]: [string, Given]): Relief => {
  const { along, soft, softEnd, side, face, place: _, except: __, ...rest } = (e.where ?? {}) as Given;
  return {
    name, amount: e.amount, mode: e.mode ?? 'add', field: defined(e.field ?? { make: 'even' }) as Pattern,
    where: { ...whereOf({ along, soft, softEnd }), ...defined(rest), ...(side && side !== 'both' ? { side } : {}), ...(face && face !== 'both' ? { face } : {}) } as Relief['where'],
    ...(e.zones ? { zones: e.zones } : {}),
    ...(Array.isArray(e.profile) ? { profile: e.profile } : typeof e.profile === 'number' && e.profile !== 1 ? { profile: [[0, e.profile], [1, e.profile]] } : {}),
  };
};
/** An effect that moves the surface itself by a pattern: `amount` mm, or as far as makes the edge so many times longer. */
export interface Displace extends Relief { longer?: number }
/** An effect that moves one end as a whole. */
export interface MoveEnd { name: string; amount: number; shift: Vec3; turn: Vec3; widen: number; fall: number; along: readonly [number, number]; soft: number }
/** The effects that move the finished shape, by name. Those of 0 stay, as they may grow in a clip and the mesh has to be ready. */
export const displacesOf = (given: Given | undefined): Displace[] => Object.entries(given ?? {}).filter(([, e]) => e.do === 'displace').map(([name, e]) => {
  const own = patterned([name, e as Given]), { fromEdge, across } = own.where, ruffle = e.longer !== undefined && fromEdge === undefined && !across ? RUFFLE : fromEdge;
  return { ...own, amount: e.amount ?? 0, ...(e.longer === undefined ? {} : { longer: e.longer }), where: { ...own.where, ...(ruffle === undefined ? {} : { fromEdge: ruffle }) } };
});
/** How far in from the edge a ruffle reaches that does not say, a share of the widest half width. */
const RUFFLE = 0.8;
export const movesOf = (given: Given | undefined): MoveEnd[] => Object.entries(given ?? {}).filter(([, e]) => e.do === 'move').map(([name, e]) => {
  const along = (e.where?.along ?? [0, 1]) as [number, number];
  return { name, amount: e.amount ?? 1, shift: e.shift ?? [0, 0, 0], turn: e.turn ?? [0, 0, 0], widen: e.widen ?? 1, fall: e.fall ?? 1, along, soft: e.where?.soft ?? along[1] - along[0] };
});

/** The effects that raise relief, in the order they are laid on: by their number, then by their name. */
export function reliefsOf(given: Given | undefined): Relief[] {
  const all = Object.entries(given ?? {}).filter(([, e]) => isRelief(e) && e.amount !== 0).sort(([a, x], [b, y]) => (x.order ?? 0) - (y.order ?? 0) || (a < b ? -1 : 1));
  return all.map(([name, e]) => patterned([name, e as Given]));
}

/** Only what changes the shape itself: what a shape that does not touch anything is kept under. */
export const withoutRelief = (given: Given | undefined): Given | undefined => given && Object.fromEntries(Object.entries(given).filter(([, e]) => !isRelief(e)));

/** Settings that an effect of its kind does not have, or that contradict each other. */
export function effectIssues(part: string, given: Given | undefined, { packed, on }: { /** Its sheets lie against each other or against another part, which was worked out for them as they are. */ packed: boolean; on: boolean }): Issue[] {
  const issues: Issue[] = [];
  for (const [name, e] of Object.entries(given ?? {})) {
    const at = `parts.${part}.effects.${name}`, w = (e.where ?? {}) as Given, say = (code: string, message: string, more: Partial<Issue> = {}): void => { issues.push({ code, message: `${at}: ${message}`, parts: [part], ...more }); };
    if (w.softEnd !== undefined && w.soft === undefined) issues.push({ code: 'missing', message: `${at}.where has softEnd and no soft. Give both, or soft alone for both ends.`, parts: [part] });
    const only = (kind: string, keys: readonly string[]): void => { const own = keys.filter((k) => e[k] !== undefined); if (own.length) say('wrong-setting', `${own.join(', ')} ${own.length > 1 ? 'are' : 'is'} for ${kind}, and this is a ${e.do}.`, { hint: `Leave it out, or set do to ${kind}.` }); };
    if (e.do !== 'displace') only('displace', ['longer']);
    if (e.do !== 'fold') only('fold', ['at', 'radius', 'crease']);
    else {
      if (e.at === undefined) say('missing', 'at is missing: where along the length it folds.');
      if ((e.radius === undefined) !== !!e.crease) say(e.crease ? 'wrong-setting' : 'missing', 'a fold takes either radius or crease.', { hint: 'radius is that of the curve on its inside, mm.' });
      if (e.where !== undefined || Array.isArray(e.profile)) say('wrong-setting', 'a fold says where it is with `at`, and takes no where or profile.', { hint: 'For a turn over a stretch of your own use bend.' });
    }
    if (e.do !== 'move') only('move', ['shift', 'turn', 'widen', 'fall']);
    if (isChange(e) && packed) { say('packed', `'${part}' is packed against its neighbours or rests on another part as it is, so its surface cannot be moved afterwards.`, { hint: 'Use relief there, or a general sheet that stands free.' }); continue; }
    if (e.amount === undefined && e.do !== 'move' && e.longer === undefined) { say('missing', 'amount is missing: how strong the effect is.'); continue; }
    if (e.do === 'move') {
      const extra = [...['field', 'mode', 'order'].filter((k) => e[k] !== undefined), ...(Array.isArray(e.profile) || e.profile !== 1 ? ['profile'] : []), ...['across', 'around', 'face', 'fromEdge', 'softAcross', 'softEnd'].filter((k) => w[k] !== undefined).map((k) => `where.${k}`), ...(w.side && w.side !== 'both' ? ['where.side'] : [])];
      if (extra.length) say('wrong-setting', `${extra.join(', ')} ${extra.length > 1 ? 'mean' : 'means'} nothing for a move, which takes one end as a whole.`, { hint: 'It takes amount, shift, turn, widen, fall and where.along with soft.' });
      const [a, b] = w.along ?? [0, 1];
      if (a > 0 && b < 1) say('bad-region', `where.along has to reach one end, got ${a} to ${b}.`, { hint: 'For the far end [0.4, 1]: nothing moves up to 0.4. For the near one [0, 0.6].' });
      else if (a === 0 && b === 1 && !w.along) say('missing', 'where.along is missing: the stretch over which it falls to nothing, and which end moves.', { hint: 'For the far end [0.4, 1]: nothing moves up to 0.4.' });
      else if (on && a === 0 && b < 1) say('bad-region', 'its start is joined to another part and stays there.', { hint: 'Move the far end, or move the whole part with its `on`.' });
      if (w.soft !== undefined && w.soft > b - a) say('bad-region', `where.soft is wider than the stretch: ${w.soft} of the length, and at most ${+(b - a).toFixed(4)} fits.`, { observed: w.soft, limit: b - a, unit: 'ratio' });
      if (!(1 + (e.amount ?? 1) * ((e.widen ?? 1) - 1) >= 0.05)) say('out-of-range', 'amount and widen together leave nothing of the end.');
      if (!e.shift && !e.turn && e.widen === undefined) say('missing', 'it needs a shift, a turn or a widen.');
      continue;
    }
    if (e.do === 'displace') {
      const extra = [...['mode', 'order'].filter((k) => e[k] !== undefined), ...(w.face ? ['where.face'] : [])];
      if (extra.length) say('wrong-setting', `${extra.join(', ')} ${extra.length > 1 ? 'are' : 'is'} for relief. A displace moves the whole surface${w.face ? ', both faces of a sheet with it' : ''}, and several add up.`, { hint: 'Leave it out, or set do to relief.' });
      if (e.longer !== undefined && e.amount !== undefined) say('two-sizes', 'it has both amount and longer, and each says how high its waves are. Leave one out.');
      if (e.longer !== undefined && (e.field?.make ?? 'even') === 'even') say('missing', 'longer needs a field that goes up and down along the edge.', { hint: "Such as field: { make: 'waves', count: 6 }." });
    } else if (!isRelief(e)) {
      const own = [...['field', 'mode', 'order'].filter((k) => e[k] !== undefined), ...['across', 'around', 'face', 'fromEdge', 'softAcross'].filter((k) => w[k] !== undefined).map((k) => `where.${k}`)];
      if (own.length) say('wrong-setting', `${own.join(', ')} ${own.length > 1 ? 'are' : 'is'} for relief, and this is a ${e.do}.`, { hint: 'Leave it out, or set do to relief.' });
      continue;
    }
    const most = isRelief(e) ? TALLEST : FARTHEST;
    if (Math.abs(e.amount ?? 0) > most) say('out-of-range', `a ${e.do} is at most ${most} mm high or deep, got ${e.amount}.`, { observed: Math.abs(e.amount), limit: most, unit: 'mm' });
    const f = (e.field ?? { make: 'even' }) as Given, { takes }: { takes: readonly string[] } = MAKES[f.make as Make];
    const extra = Object.keys(f).filter((k) => k !== 'make' && f[k] !== undefined && !takes.includes(k));
    if (extra.length) say('wrong-setting', `field.${extra.join(', field.')} ${extra.length > 1 ? 'mean' : 'means'} nothing for ${f.make}.`, { hint: takes.length ? `${f.make} takes ${takes.join(', ')}.` : `${f.make} takes no settings.` });
    if (f.count !== undefined && f.spacing !== undefined) say('two-sizes', 'field has both count and spacing, and each says how close the pattern is. Leave one out.');
    if (w.across && w.side && w.side !== 'both') say('two-places', 'where has both side and across, and each says where across it lies. Leave one out.');
    if (w.softAcross !== undefined && !w.across && !w.around && w.fromEdge === undefined && w.place === undefined && w.except === undefined && !(w.side && w.side !== 'both') && !(w.face && w.face !== 'both')) say('wrong-setting', 'where.softAcross softens a limit across, around or from the edge, and there is none.');
  }
  return issues;
}

/** Relief effects as a recipe writes them, numbered so that they are laid on in the order given. */
export const writtenReliefs = (reliefs: readonly Relief[]): Record<string, unknown> => Object.fromEntries(reliefs.map(({ mode, ...e }, i) => { const [name, own] = asWritten(e); return [name, { do: 'relief', ...own, mode, order: i }]; }));
/** Effects that move the finished shape, as a recipe writes them. */
export const writtenChanges = (displaces: readonly Displace[], moves: readonly MoveEnd[]): Record<string, unknown> => Object.fromEntries([
  ...displaces.map(({ mode: _, amount, ...e }): [string, unknown] => { const [name, own] = asWritten(e); return [name, { do: 'displace', ...(e.longer === undefined ? { amount } : {}), ...own }]; }),
  ...moves.map(({ name, along, soft, ...e }): [string, unknown] => [name, { do: 'move', ...e, where: { along, soft } }]),
]);
function asWritten({ name, zones, where: { soft, ...where }, ...e }: Omit<Relief, 'mode' | 'amount'>): [string, Record<string, unknown>] {
  const two = Array.isArray(soft) ? { soft: soft[0], softEnd: soft[1] } : soft === undefined ? {} : { soft }, { place, except, clear } = zones?.written ?? {}, limits = { ...where, ...(where.along ? two : {}), ...defined({ place, except }) };
  return [name, { ...e, ...defined({ clear }), ...(Object.keys(limits).length ? { where: limits } : {}) }];
}

/** How much higher than one line a place gets where a few of them cross. */
const CROSSED = 1.25;
/** The highest that the relief effects of a part can stand out, mm. */
export const raisedMost = (p?: { f: Record<string, any> }): number => reliefsOf(p?.f.effects).reduce((h, e) => h + (e.amount > 0 || e.field.make === 'waves' || e.field.make === 'noise' ? Math.abs(e.amount) * (e.field.make === 'network' ? CROSSED : 1) : 0), 0);
