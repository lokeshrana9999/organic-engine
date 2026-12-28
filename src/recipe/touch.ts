// Named places on the surface of a part, and the pairs of them that may rest on each other. The checker gets each place as
// outlines in u and v of the part's charts, taken from its exact shape.
import type { Carrier, Issue, PlaceArea, RestShape, TouchDeclaration, Vec2 } from '../contract/types.ts';
import { BandCarrier } from '../solvers/band/index.ts';
import type { Field, Fields } from './schema.ts';

/** Limits as in `where` of an effect, without soft edges. */
export interface PlaceSpec {
  part: string;
  face?: 'front' | 'back' | 'outer' | 'inner';
  along?: readonly [number, number];
  across?: readonly [number, number];
  around?: readonly [number, number];
}
export interface TouchSpec { a: string; b: string }

const pair = (help: string, min: number, max: number): Field => ({ is: 'list', optional: true, least: 2, most: 2, help, of: { is: 'number', help: 'Limit.', min, max } });
export const PLACE_FIELDS = {
  places: {
    is: 'named', most: 100, help: 'Named places on the surface of a part, for `touches`. The limits mean what they mean in `where` of an effect and hold together; left out: all of it.', of: { is: 'group', help: 'One place.', fields: {
      part: { is: 'name', of: 'part', help: "The part it is on. One of several pieces goes by its full name, such as 'row/3'; the name of a row stands for the same place on every copy." },
      face: { is: 'choice', optional: true, values: ['front', 'back', 'outer', 'inner'], help: 'On a sheet: front or back. With `hollow`: outer or inner. The rim belongs to it wherever the place reaches that. Left out: every face.' },
      along: pair('[from, to] in shares of the length. The rounded ends belong to a place that reaches 0 or 1.', 0, 1),
      across: pair('On a sheet: [from, to] in shares of the widest half width, 1 the left edge and -1 the right.', -1, 1),
      around: pair('On tubes and solids: [from, to] in degrees, 0 the front and 90 the left; it may run across 0.', -360, 720),
    } },
  },
  touches: {
    is: 'list', optional: true, most: 50, help: 'Pairs of places on one part that may rest on each other, at most 0.02 mm deep. Anywhere else a part still may not touch itself. The operation `close` finds the number at which they meet.', of: {
      is: 'group', help: 'One pair.', fields: { a: { is: 'name', help: 'A place.' }, b: { is: 'name', help: 'Another on the same part.' } },
    },
  },
} as const satisfies Fields;

const LIMITS = ['along', 'across', 'around'] as const;
export const apart = (a: readonly [number, number] | undefined, b: readonly [number, number] | undefined, whole?: number): boolean => !!a && !!b && (whole ? [-2, -1, 0, 1, 2] : [0]).every((k) => a[1] + k * (whole ?? 0) <= b[0] || b[1] <= a[0] + k * (whole ?? 0));

/** What is wrong with places and touches as they are written. */
export function touchIssues(places: Readonly<Record<string, PlaceSpec>>, touches: readonly TouchSpec[], /** The type of a part, by its own name. */ typeOf: (part: string) => string | undefined): Issue[] {
  const issues: Issue[] = [], say = (code: string, message: string, parts: string[], hint?: string): void => { issues.push({ code, message, parts, ...(hint ? { hint } : {}) }); };
  for (const [name, p] of Object.entries(places)) {
    const type = typeOf(p.part.split('/')[0]);
    if (!type) say('unknown-part', `The place '${name}' is on '${p.part}', which is not in the recipe.`, [p.part]);
    if (type === 'hole') say('bad-place', `The place '${name}' is on '${p.part}', which is a hole. Its wall is in no place.`, [p.part], 'Name the part that the hole goes through.');
    for (const k of LIMITS) if (p[k] && !(p[k][0] < p[k][1])) say('bad-place', `The place '${name}': ${k} has to run from a lower to a higher number, got ${p[k][0]} to ${p[k][1]}.`, [p.part]);
  }
  for (const { a, b } of touches) {
    const [p, q] = [a, b].map((name) => (Object.hasOwn(places, name) ? places[name] : undefined));
    for (const [name, place] of [[a, p], [b, q]] as const) if (!place) say('unknown-place', `A touch names the place '${name}', which is not in the recipe.`, [], `Places: ${Object.keys(places).join(', ') || 'none'}.`);
    if (!p || !q) continue;
    if (a === b) say('bad-touch', `A touch names two different places, not '${a}' twice.`, [p.part]);
    else if (p.part !== q.part) say('bad-touch', `The places '${a}' and '${b}' are on '${p.part}' and '${q.part}'. A touch is between two places of one part.`, [p.part, q.part], 'Two parts may rest on each other with the operation contact.');
    else if (!(p.face && q.face && p.face !== q.face) && !apart(p.along, q.along) && !apart(p.across, q.across) && !apart(p.around, q.around, 360)) say('places-overlap', `The places '${a}' and '${b}' of '${p.part}' overlap, so they cannot be told apart.`, [p.part], 'Give them limits that keep them apart, or different faces.');
  }
  return issues;
}

/** Columns that a chart is looked at in, places looked at in each, and how closely a border is found. */
const COLUMNS = 256, ROWS = 128, HALVINGS = 34;
/** How far beyond a limit still counts as on it. */
const HAIR = 1e-9;

/** Where places of a shape lie along and across it. */
export const layOf = (on: Carrier): RestShape | undefined => on.rest ?? (on instanceof BandCarrier ? on.laid : undefined);

/** The outlines of a place on one shape. `hidden` is the share of its length that its parent hides: places count over what shows. */
export function areasOf(on: Carrier, { face, along = [0, 1], across, around }: PlaceSpec, hidden: number): PlaceArea['areas'] {
  const rest = layOf(on)!, shown = (x: number): number => (x === 0 ? -Infinity : x === 1 ? Infinity : hidden + x * (1 - hidden)), [from, to] = along.map(shown);
  const holds = (chart: string, u: number, v: number): boolean => {
    const at = rest.at(chart, u, v), x = at.across[0], turn = 360 * u;
    if (at.along[0] < from - HAIR || at.along[0] > to + HAIR) return false;
    if (across && !((across[0] === -1 || x >= across[0] * rest.wide - HAIR) && (across[1] === 1 || x <= across[1] * rest.wide + HAIR))) return false;
    return !around || [-2, -1, 0, 1, 2].some((k) => turn + 360 * k >= around[0] - HAIR && turn + 360 * k <= around[1] + HAIR);
  };
  const other = face === 'front' ? 'back' : face === 'back' ? 'front' : face === 'outer' ? 'inner' : face === 'inner' ? 'side' : undefined;
  return on.charts.filter((c) => c.id !== other).flatMap(({ id }) => outlinesOf((u, v) => holds(id, u, v)).map((outline) => ({ chart: id, outline })));
}

/** Closed outlines round where something holds in the unit square, column by column. */
function outlinesOf(holds: (u: number, v: number) => boolean): Vec2[][] {
  /** Where `is` changes between two places, on the side of the first. */
  const border = (is: (x: number) => boolean, a: number, b: number): number => { for (let i = 0; i < HALVINGS; i++) { const c = (a + b) / 2; if (is(c)) a = c; else b = c; } return a; };
  const column = (u: number): Vec2[] => {
    const out: Vec2[] = [], is = (v: number): boolean => holds(u, v);
    let start: number | undefined;
    for (let i = 0, was = false; i <= ROWS; i++) {
      const v = i / ROWS, now = is(v);
      if (now && !was) start = i ? border(is, v, (i - 1) / ROWS) : 0;
      if (!now && was) out.push([start!, border(is, (i - 1) / ROWS, v)]);
      if (now && i === ROWS) out.push([start!, 1]);
      was = now;
    }
    return out;
  };
  const outlines: Vec2[][] = [];
  let run: { u: number; spans: Vec2[] }[] = [];
  const close = (): void => {
    if (run.length > 1) for (let k = 0; k < run[0].spans.length; k++) outlines.push([...run.map(({ u, spans }): Vec2 => [u, spans[k][0]]), ...run.toReversed().map(({ u, spans }): Vec2 => [u, spans[k][1]])]);
    run = [];
  };
  for (let i = 0; i <= COLUMNS; i++) {
    const u = i / COLUMNS, spans = column(u), last = run.at(-1);
    if (i && spans.length !== (last?.spans.length ?? 0)) {
      // The number of stretches changes in between: what was goes on to there, and what comes begins there.
      const before = (i - 1) / COLUMNS, many = last?.spans.length ?? 0;
      if (last) { const at = border((x) => column(x).length === many, before, u); if (at > before) run.push({ u: at, spans: column(at) }); }
      close();
      if (spans.length) { const at = border((x) => column(x).length === spans.length, u, before); if (at < u) run.push({ u: at, spans: column(at) }); }
    }
    if (spans.length) run.push({ u, spans });
  }
  close();
  return outlines;
}

/** Places and touches as the checker takes them: those on a row once for every copy, under the copy's name. */
export function declaredPlaces(places: Readonly<Record<string, PlaceSpec>>, touches: readonly TouchSpec[], carriers: ReadonlyMap<string, Carrier>, copies: (part: string) => readonly string[] | undefined, hidden: (piece: string) => number): { places: PlaceArea[]; touches: TouchDeclaration[]; issues: Issue[] } {
  const issues: Issue[] = [], out: PlaceArea[] = [], pieces = (part: string): readonly string[] => copies(part) ?? [part], idOf = (name: string, part: string, piece: string): string => (piece === part ? name : `${piece}:${name}`);
  for (const [name, p] of Object.entries(places)) {
    const say = (message: string, hint?: string): void => { issues.push({ code: 'bad-place', message: `The place '${name}' on '${p.part}': ${message}`, parts: [p.part], ...(hint ? { hint } : {}) }); };
    for (const piece of pieces(p.part)) {
      const on = carriers.get(piece);
      if (!on) { issues.push({ code: 'unknown-part', message: `The place '${name}' is on '${piece}', and there is no such piece.`, parts: [p.part] }); break; }
      const lay = layOf(on);
      if (!lay) { say('this kind of part cannot say where its places are.'); break; }
      const { sheet, open } = lay;
      if (sheet && p.around) say('`around` is for tubes and solids.', 'Use across on a sheet.');
      if (!sheet && p.across) say('`across` is for sheets.', 'Use around, in degrees.');
      if (p.face && (sheet ? p.face === 'outer' || p.face === 'inner' : !open || p.face === 'front' || p.face === 'back')) say(`it has no face '${p.face}'.`, sheet ? 'A sheet has front and back.' : open ? 'A hollow part has outer and inner.' : 'Leave out face on a part that is full.');
      if (issues.length) break;
      const areas = areasOf(on, p, hidden(piece));
      if (!areas.length) { say('nothing of the part lies within these limits.', 'Widen them.'); break; }
      out.push({ id: idOf(name, p.part, piece), part: piece, areas });
    }
  }
  return { places: out, touches: issues.length ? [] : touches.flatMap(({ a, b }) => pieces(places[a].part).map((piece) => ({ a: idOf(a, places[a].part, piece), b: idOf(b, places[b].part, piece) }))), issues };
}
