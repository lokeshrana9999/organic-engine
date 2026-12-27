// What a recipe may say about a network: a set of lines or stamps on the surface of a part, each with a name that lasts.
import type { Issue } from '../contract/types.ts';
import { NAME, type Field, type Fields } from '../recipe/schema.ts';

export type Path = readonly (readonly [number, number])[];
/** What may be changed about one line or stamp without touching the others. */
export interface Change { hide?: boolean; shift?: number; angle?: number; curve?: number; reach?: number; width?: number; height?: number }
interface Common { edges: number; width: number; change?: Readonly<Record<string, Change>> }
export interface Branches extends Common {
  make: 'branches'; along?: readonly [number, number]; around: number; count?: number; spacing?: number; starts?: readonly [number, number]; sides: 'both' | 'left' | 'right';
  angle: number | readonly (readonly [number, number])[]; curve: number; reach: number; vary: number; taper: number; height: number; mainWidth?: number; mainHeight: number;
}
export interface Line { points: Path; onward?: Path; closed: boolean; ends: 'soft' | 'full'; width?: number; height: number; taper: number; hide?: boolean }
export interface Lines extends Common { make: 'lines'; lines: Readonly<Record<string, Line>> }
export interface Stamps extends Common { make: 'stamps'; points: Path; closed: boolean; count?: number; spacing?: number; shape: 'dot' | 'ring'; band: number }
export type NetworkSpec = Branches | Lines | Stamps;

const KINDS = {
  branches: ['along', 'around', 'count', 'spacing', 'starts', 'sides', 'angle', 'curve', 'reach', 'vary', 'taper', 'height', 'mainWidth', 'mainHeight', 'change'],
  lines: ['lines'],
  stamps: ['points', 'closed', 'count', 'spacing', 'shape', 'band', 'change'],
} as const;
const SHARED = ['make', 'width', 'edges'];
const COUNT = 6;

const n = (help: string, min: number, max: number, unit?: 'mm' | 'deg' | 'ratio' | 'count', whole?: true): Field => ({ is: 'number', help, min, max, optional: true, ...(unit ? { unit } : {}), ...(whole ? { whole } : {}) });
const pair = (help: string): Field => ({ is: 'list', optional: true, least: 2, most: 2, help, of: { is: 'number', help: 'Limit.', min: 0, max: 1 } });

/** The field of a part that takes networks. */
export function networksField(surface: 'sheet' | 'closed'): Field {
  const sheet = surface === 'sheet', place = sheet ? '[along, across]: a share of the length, and a share of the widest half width, above 0 on the left' : '[along, around]: a share of the length, and degrees around, 0 its front and 90 its left. More than 360 winds on';
  const points = (help: string): Field => ({ is: 'list', optional: true, least: 1, most: 64, help: `${help} Each is ${place}. A smooth curve runs through them.`, of: { is: 'list', least: 2, most: 2, help: 'A place.', of: { is: 'number', help: 'Number.', min: -3600, max: 3600 } } });
  const change: Fields = {
    hide: { is: 'flag', fallback: false, help: 'Not drawn at all.' }, shift: n('Moves it on by this many mm: a side line along the main one, a stamp along its path.', -5000, 5000, 'mm'),
    angle: n('For a side line.', 1, 179, 'deg'), curve: n('For a side line.', -1, 1, 'ratio'), reach: n('For a side line, or how far the main one goes on its stretch.', 0.02, 1, 'ratio'), width: n('Its own width.', 0.02, 1000, 'mm'), height: n('Its own height, a share.', 0, 1, 'ratio'),
  };
  return {
    is: 'named', most: 8, help: 'Sets of lines or stamps. They show nothing until a relief effect uses one: { do: \'relief\', field: { make: \'network\', of: \'its name\' } }.', of: {
      is: 'group', help: 'One network.', fields: {
        make: { is: 'choice', values: Object.keys(KINDS), help: 'branches: a main line along the part, with side lines that branch off it. lines: lines you draw. stamps: a small round shape, once or repeated along a path.' },
        width: { is: 'number', min: 0.02, max: 1000, unit: 'mm', fallback: 1, help: 'Width of a line at its foot, or of a stamp from side to side.' },
        edges: { is: 'number', min: 0, max: 12, unit: 'count', fallback: 3, help: 'Mesh edges across each line. The mesh gets finer there, up to about 60% of the vertex count; when that is not enough the answer says so. 0 keeps the mesh as it is.' },
        along: pair('branches: the stretch of the length that the main line runs over. Left out: all of it.'),
        ...(sheet ? {} : { around: { is: 'number', min: -3600, max: 3600, unit: 'deg', fallback: 0, help: 'branches: where around the part the main line runs. 0 is its front, 90 its left.' } as Field }),
        count: n(`branches: side lines on each side. stamps: how many, from one end of the path to the other. Left out, without \`spacing\`: ${COUNT}, or one stamp at each point.`, 0, 400, 'count', true),
        spacing: n('Or from one to the next, mm.', 0.05, 5000, 'mm'),
        starts: pair('branches: the stretch of the main line that side lines start from, in shares of it. Left out: [0.02, 0.82].'),
        sides: { is: 'choice', values: ['both', 'left', 'right'], fallback: 'both', help: 'branches: on which sides of the main line.' },
        angle: { is: 'profile', min: 1, max: 179, unit: 'deg', fallback: 50, help: 'branches: angle between a side line and the way the main one runs. Stations go from the first side line to the last, so that lines can spread like a fan.' },
        curve: { is: 'number', min: -1, max: 1, unit: 'ratio', fallback: 0.4, help: 'branches: share of the angle that a side line has lost at the far edge, so that it turns towards the end of the part; below 0 it turns away.' },
        reach: { is: 'number', min: 0.02, max: 1, unit: 'ratio', fallback: 0.85, help: `branches: how far side lines go, as a share of the way ${sheet ? 'from the middle line to the outline' : 'round to the far side'}.` },
        vary: { is: 'number', min: 0, max: 1, unit: 'ratio', fallback: 0, help: 'branches: seeded irregularity of places, angles and curves.' },
        taper: { is: 'number', min: 0, max: 0.95, unit: 'ratio', fallback: 0.5, help: 'branches: share of its width that a line has lost at its end.' },
        height: { is: 'number', min: 0, max: 1, unit: 'ratio', fallback: 0.7, help: 'branches: height of the side lines as a share of the amount of the effect.' },
        mainWidth: n('branches: width of the main line. Left out: 1.6 times the others. 0 for none.', 0, 1000, 'mm'),
        mainHeight: { is: 'number', min: 0, max: 1, unit: 'ratio', fallback: 1, help: 'branches: the same for the main line.' },
        lines: {
          is: 'named', most: 200, help: 'lines: each line under a name of your own.', of: { is: 'group', help: 'One line.', fields: {
            points: points('Where it runs.'),
            ...(sheet ? { onward: points('Goes on from there on the other face: the line runs off the front over the nearest place of the rim and runs through these on the back.') } : {}),
            closed: { is: 'flag', fallback: false, help: 'Runs on from the last point to the first.' }, ends: { is: 'choice', values: ['soft', 'full'], fallback: 'soft', help: 'soft: it fades out at both ends. full: it stops round at its full height, for lines that meet another there.' },
            width: n('Left out: that of the network.', 0.02, 1000, 'mm'), height: { is: 'number', min: 0, max: 1, unit: 'ratio', fallback: 1, help: 'Share of the amount of the effect.' },
            taper: { is: 'number', min: 0, max: 0.95, unit: 'ratio', fallback: 0, help: 'Share of its width lost at its end.' }, hide: { is: 'flag', fallback: false, help: 'Not drawn at all.' },
          } },
        },
        points: points('stamps: one place, or the path they are repeated along.'), closed: { is: 'flag', fallback: false, help: 'stamps: the path runs on from the last point to the first.' },
        shape: { is: 'choice', values: ['dot', 'ring'], fallback: 'dot', help: 'stamps: dot is a round bump, or a dimple when the effect is below 0. ring is a raised circle.' }, band: { is: 'number', min: 0.05, max: 1, unit: 'ratio', fallback: 0.35, help: 'stamps: width of the line of a ring, as a share of half its size.' },
        change: { is: 'named', most: 400, help: 'Changes to single lines, under their names; the others stay exactly where they are. In branches: main, and L01, L02, ... and R01, R02, ... from the start. In stamps: S01, S02, ...', of: { is: 'group', help: 'What is different about it. Leave out what is not.', fields: change } },
      },
    },
  };
}

type Given = Readonly<Record<string, any>>;
/** Settings that do not go together, or that a network of its kind does not have. `written` is what the recipe says, before defaults. */
export function networkIssues(part: string, given: Given | undefined, written: Given | undefined, effects: Given | undefined): Issue[] {
  const issues: Issue[] = [], names = Object.keys(given ?? {});
  const say = (at: string, code: string, message: string, more: Partial<Issue> = {}): void => { issues.push({ code, message: `parts.${part}.${at}: ${message}`, parts: [part], ...more }); };
  for (const [name, net] of Object.entries(given ?? {})) {
    if (!net?.make) continue;
    const at = `networks.${name}`, takes: readonly string[] = [...SHARED, ...KINDS[net.make as keyof typeof KINDS]], extra = Object.keys(written?.[name] ?? {}).filter((k) => !takes.includes(k));
    if (extra.length) say(at, 'wrong-setting', `${extra.join(', ')} ${extra.length > 1 ? 'mean' : 'means'} nothing for ${net.make}.`, { hint: `${net.make} takes ${takes.join(', ')}.` });
    if (net.count !== undefined && net.spacing !== undefined) say(at, 'two-sizes', 'it has both count and spacing, and each says how close they are. Leave one out.');
    for (const key of ['along', 'starts']) if (net[key] && !(net[key][0] < net[key][1])) say(`${at}.${key}`, 'bad-region', `it must end after it starts, got ${net[key][0]} to ${net[key][1]}.`);
    if (net.make === 'lines') {
      if (!Object.keys(net.lines ?? {}).length) say(at, 'missing', 'it draws no lines. Give `lines`, each with points.');
      for (const [line, l] of Object.entries((net.lines ?? {}) as Given)) if (l && (l.points ?? []).length + (l.onward ?? []).length < 2) say(`${at}.lines.${line}`, 'missing', 'a line needs at least 2 points.');
      else if (l?.onward && (l.closed || !l.points)) say(`${at}.lines.${line}`, 'wrong-setting', l.closed ? 'a closed line stays on one face. Leave out closed or onward.' : 'it has onward points and none on the front.');
    }
    if (net.make === 'stamps' && !(net.points ?? []).length) say(at, 'missing', 'it has no points. Give one place, or a path.');
  }
  for (const [name, e] of Object.entries(effects ?? {})) if (e?.field?.make === 'network') {
    if (!e.field.of) say(`effects.${name}.field`, 'missing', 'make: \'network\' needs `of`, the name of a network of this part.');
    else if (!names.includes(e.field.of)) say(`effects.${name}.field`, 'no-such-network', `there is no network '${e.field.of}'.`, { hint: names.length ? `Networks here: ${names.join(', ')}.` : 'Add it to `networks` of this part.' });
  }
  return issues;
}

/** The same networks written for the whole length of a part whose first share `hidden` lies inside its parent. */
export function wholeNetworks(given: Given | undefined, hidden: number): Record<string, NetworkSpec> {
  const at = (x: number): number => (x === 1 ? 1 : hidden + x * (1 - hidden)), path = (p?: Path): Path | undefined => p?.map(([x, y]) => [at(x), y] as const);
  const told = (o: object): any => Object.fromEntries(Object.entries(o).filter(([, v]) => v !== undefined));
  return Object.fromEntries(Object.entries(given ?? {}).map(([name, net]) => {
    if (!hidden) return [name, told(net)];
    const lines = net.lines && Object.fromEntries(Object.entries(net.lines as Record<string, Line>).map(([k, l]) => [k, told({ ...l, points: path(l.points), onward: path(l.onward) })]));
    return [name, told({ ...net, ...(net.make === 'branches' ? { along: (net.along ?? [0, 1]).map(at) } : {}), points: path(net.points), lines })];
  }));
}

/** What a network of its kind really uses, for writing it down again. */
export const writtenNetworks = (given: Record<string, NetworkSpec>): Record<string, unknown> => Object.fromEntries(Object.entries(given).map(([name, net]) => {
  const takes: readonly string[] = [...SHARED, ...KINDS[net.make]], bare = (v: unknown): boolean => v !== undefined && !(typeof v === 'object' && v !== null && !Array.isArray(v) && !Object.keys(v).length);
  return [name, Object.fromEntries(Object.entries(net).filter(([k, v]) => takes.includes(k) && bare(v)))];
}));
export const DEFAULT_COUNT = COUNT;
export { NAME };
