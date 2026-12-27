// Named effects as a recipe writes them.
import { LEAST_SOFT, SOFT, type Effect, type Turn } from '../carriers/index.ts';
import type { Field, Fields } from './schema.ts';

const TURN_WORDS: Record<Turn, string> = {
  bend: 'bend turns it along its length towards its front', sway: 'sway turns it along its length sideways', twist: 'twist turns it about its own middle line',
  cup: 'cup turns up the sides evenly from the middle line, or one of them', curl: 'curl gathers a turn at the edges, or at one',
};
/** How far one effect may turn a shape, degrees. The shapes themselves hold each kind to its own limit. */
const MOST = 1080;

/** The field of a part that takes effects of these kinds. */
export function effectsField(ways: readonly Turn[]): Field {
  const across = ways.some((w) => w === 'cup' || w === 'curl');
  const where: Fields = {
    along: { is: 'list', optional: true, least: 2, most: 2, help: 'Stretch of the length, [from, to] in shares of the middle line. Left out: all of it.', of: { is: 'number', help: 'Place.', min: 0, max: 1 } },
    ...(across ? { side: { is: 'choice', values: ['both', 'left', 'right'], fallback: 'both', help: 'For a cup or a curl: the side it is on.' } as Field } : {}),
    soft: { is: 'number', min: LEAST_SOFT, max: 1, unit: 'ratio', optional: true, help: `Share of the length over which it fades in and out at the ends of its stretch. The ends of the part itself don't fade. Left out: ${SOFT}, or what fits.` },
    softEnd: { is: 'number', min: LEAST_SOFT, max: 1, unit: 'ratio', optional: true, help: 'The same for the far end alone, which otherwise fades like the near one. Give `soft` as well.' },
  };
  return {
    is: 'named', most: 24, help: 'What changes the shape in a place. Name each as you like. Those of one kind add up.', of: {
      is: 'group', help: 'One effect.', fields: {
        do: { is: 'choice', values: ways, help: `${ways.map((w) => TURN_WORDS[w]).join('; ')}.` },
        amount: { is: 'number', min: -MOST, max: MOST, unit: 'deg', help: `For bend, sway and twist the total turn${across ? ', for cup and curl the turn where it is at full strength' : ''}.` },
        where: { is: 'group', optional: true, help: 'The place it is limited to.', fields: where },
        profile: { is: 'profile', min: 0, max: 1, unit: 'ratio', fallback: 1, help: 'How strong it is along the length. A bend that grows towards the end: [[0, 0], [1, 1]]. The total turn stays the amount.' },
      },
    },
  };
}

/** Effects as read from a recipe, in the form the shapes take. */
export const effectsOf = (given: Readonly<Record<string, any>> | undefined): Effect[] => Object.entries(given ?? {}).map(([name, e]) => ({
  name, do: e.do, amount: e.amount,
  ...(e.where ? { where: { ...(e.where.along ? { along: e.where.along } : {}), ...(e.where.side && e.where.side !== 'both' ? { side: e.where.side } : {}), ...(e.where.soft ? { soft: e.where.softEnd ? [e.where.soft, e.where.softEnd] : e.where.soft } : {}) } } : {}),
  // One number says the same strength everywhere, whatever it is.
  ...(Array.isArray(e.profile) ? { profile: e.profile } : {}),
}));

/** The other way round. */
export const writtenEffects = (effects: readonly Effect[]): Record<string, unknown> => Object.fromEntries(effects.map(({ name, where, ...e }) => {
  const { soft, ...rest } = where ?? {}, two = Array.isArray(soft) ? { soft: soft[0], softEnd: soft[1] } : soft === undefined ? {} : { soft };
  return [name, { ...e, ...(where ? { where: { ...rest, ...two } } : {}) }];
}));
