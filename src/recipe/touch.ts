// Named places on the surface of a part, and the pairs of them that may rest on each other. The checker gets each place as
// outlines in u and v of the part's charts, taken from its exact shape.
import type { Carrier, Issue, PlaceArea, RestShape, TouchDeclaration, Vec2 } from '../contract/types.ts';
import { BandCarrier } from '../solvers/band/index.ts';
import { PatchesCarrier } from '../carriers/index.ts';
import type { Field, Fields } from './schema.ts';

/** Limits as in `where` of an effect, without soft edges. */
export interface PlaceSpec {
  part: string;
  patch?: string;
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
      patch: { is: 'name', optional: true, help: 'On a part made of patches: the patch, or a piece of one. `along` and `across` are then shares of that patch, and the rim of a shell belongs to no place on a patch. Left out: every patch, whole, and with face left out as well the rims.' },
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
    if (type && type !== 'patches' && p.patch !== undefined) say('bad-place', `The place '${name}' names a patch, and '${p.part}' is a ${type}.`, [p.part], 'Leave out patch.');
    if (type === 'patches' && p.patch === undefined && (p.along || p.across)) say('bad-place', `The place '${name}' on '${p.part}' has along or across without a patch.`, [p.part], 'Name the patch that they are shares of.');
    for (const k of LIMITS) if (p[k] && !(p[k][0] < p[k][1])) say('bad-place', `The place '${name}': ${k} has to run from a lower to a higher number, got ${p[k][0]} to ${p[k][1]}.`, [p.part]);
  }
  for (const { a, b } of touches) {
    const [p, q] = [a, b].map((name) => (Object.hasOwn(places, name) ? places[name] : undefined));
    for (const [name, place] of [[a, p], [b, q]] as const) if (!place) say('unknown-place', `A touch names the place '${name}', which is not in the recipe.`, [], `Places: ${Object.keys(places).join(', ') || 'none'}.`);
    if (!p || !q) continue;
    if (a === b) say('bad-touch', `A touch names two different places, not '${a}' twice.`, [p.part]);
    else if (p.part !== q.part) say('bad-touch', `The places '${a}' and '${b}' are on '${p.part}' and '${q.part}'. A touch is between two places of one part.`, [p.part, q.part], 'Two parts may rest on each other in named places with a rule (may or must) between those, or anywhere with the operation contact.');
    else if (!(p.face && q.face && p.face !== q.face) && !(p.patch !== undefined && q.patch !== undefined && p.patch !== q.patch) && !apart(p.along, q.along) && !apart(p.across, q.across) && !apart(p.around, q.around, 360)) say('places-overlap', `The places '${a}' and '${b}' of '${p.part}' overlap, so they cannot be told apart.`, [p.part], 'Give them limits that keep them apart, or different faces.');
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

/** The same on patches: a window of the patch on each of its faces, or what is wrong with the place. */
function areasOnPatches(on: PatchesCarrier, { patch, face, along = [0, 1], across = [-1, 1], around }: PlaceSpec): PlaceArea['areas'] | string {
  if (around) return '`around` is for tubes and solids.';
  if (face && (!on.wall || face === 'outer' || face === 'inner')) return on.wall ? `it has the faces front and back, and no '${face}'.` : 'it is full and has only its outside: leave out face.';
  const names = patch === undefined ? [...on.pieces].filter(([, q]) => q.u[0] === 0 && q.u[1] === 1 && q.v[0] === 0 && q.v[1] === 1).map(([n]) => n) : [patch];
  if (!names.every((n) => on.pieces.has(n))) return `there is no patch '${patch}'.`;
  const out = names.flatMap((n) => {
    const { patch: k, u: [a, b], v: [c, d] } = on.pieces.get(n)!, u = along.map((x) => a + x * (b - a)), v = [across[1], across[0]].map((x) => c + ((1 - x) / 2) * (d - c)), three = on.addressIn({ patch: k, u: [0, 1], v: [0, 1] }, 1, -1) === undefined;
    const corners: Vec2[] = [[u[0], v[0]], [u[1], v[0]], [u[1], v[1]], [u[0], v[1]]], outline = three ? cutOff(corners) : corners;
    return outline.length < 3 ? [] : (on.wall ? (['front', 'back'] as const).filter((f) => !face || f === face) : ['front' as const]).map((f) => ({ chart: on.chartOf(k, f), outline }));
  });
  // The whole surface takes in its rims, which lie on no patch.
  if (patch === undefined && !face && on.wall) for (const { id } of on.charts) if (id.startsWith('rim.')) out.push({ chart: id, outline: [[0, 0], [1, 0], [1, 1], [0, 1]] });
  return out.length ? out : 'nothing of the patch lies within these limits. Widen them.';
}
/** What of an outline lies on a patch with three sides, where u and v add up to 1 at most. */
const cutOff = (outline: readonly Vec2[]): Vec2[] => outline.flatMap((p, i) => {
  const q = outline[(i + 1) % outline.length], [a, b] = [p, q].map(([u, v]) => 1 - u - v), t = a / (a - b);
  return [...(a >= 0 ? [p] : []), ...((a > 0 && b < 0) || (a < 0 && b > 0) ? [[p[0] + t * (q[0] - p[0]), p[1] + t * (q[1] - p[1])] as Vec2] : [])];
});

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
      if (on instanceof PatchesCarrier) {
        const got = areasOnPatches(on, p);
        if (typeof got === 'string') { say(got, `Its patches: ${[...on.pieces.keys()].slice(0, 40).join(', ')}.`); break; }
        out.push({ id: idOf(name, p.part, piece), part: piece, areas: got });
        continue;
      }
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
