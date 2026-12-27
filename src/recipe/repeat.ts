// One part repeated along or around another: what a recipe may say about the row, and where each copy goes. Every copy has a number
// that lasts, and nothing about one depends on another.
import type { Carrier, Issue, Vec3 } from '../contract/types.ts';
import { IssueError } from '../carriers/index.ts';
import { DEG, dot, sub } from '../math/vec.ts';
import { makeNetwork, wholeNetworks, type Curve, type NetworkSpec, type Path } from '../networks/index.ts';
import type { Field } from './schema.ts';
import type { Face, Spot } from './place.ts';

/** Most copies of one part. */
export const COPIES = 500;

export interface Repeat {
  make: 'along' | 'line' | 'around';
  count?: number; spacing?: number; between: readonly [number, number];
  network?: string; line?: string; points?: Path;
  rows: number; gap?: number; stagger: number; radius?: number;
  turn: number;
  change?: { path: string; to?: Profile; times?: Profile; plus?: Profile; vary: number }[];
  each: Record<string, Record<string, unknown>>;
  without?: number[];
}
type Profile = number | readonly (readonly [number, number])[];

const n = (help: string, min: number, max: number, unit: 'mm' | 'deg' | 'ratio' | 'count', more: { fallback?: number; whole?: true } = {}): Field => ({ is: 'number', help, min, max, unit, ...more, ...(more.fallback === undefined ? { optional: true } : {}) });
const over = (help: string): Field => ({ is: 'profile', min: -1e6, max: 1e6, help });

/** The field that makes a row of copies out of a part. */
export const REPEAT: Field = {
  is: 'group', optional: true, help: 'Copies of this part on the part it grows from. They are called row/0, row/1 and so on, where row is the name of this part; a contact or on.part may name one, and a contact that names the row means every copy.', fields: {
    make: { is: 'choice', values: ['along', 'line', 'around'], help: 'along: from end to end, at on.around or on.across. line: along `points`, or along a line of a network of that part. around: a ring about the middle line at on.at; on the face of a sheet a circle of `radius` about the place that `on` gives, each copy turned outwards.' },
    count: n(`How many, spread evenly. With make: 'around' in each ring. At most ${COPIES} in all.`, 1, COPIES, 'count', { whole: true }),
    spacing: n('Or from one to the next, mm, measured along the middle or the line. With `count` as well the row stops after that many.', 0.05, 5000, 'mm'),
    between: { is: 'list', optional: true, least: 2, most: 2, help: 'along and line: where the row starts and ends, as shares of the length. Left out: [0.1, 0.9].', of: { is: 'number', help: 'Limit.', min: 0, max: 1 } },
    points: { is: 'list', optional: true, least: 2, most: 64, help: 'line: a smooth way through these places, each [along, across] on a sheet, with across a share of the widest half width and above 0 on the left, or [along, around] with degrees.', of: { is: 'list', least: 2, most: 2, help: 'A place.', of: { is: 'number', help: 'Number.', min: -3600, max: 3600 } } },
    network: { is: 'name', optional: true, help: 'line: instead of points, the name of a network of the part it grows from.' }, line: { is: 'name', optional: true, help: "line: which line of that network, such as main or L03. Left out: its first." },
    rows: n('around: how many rings, one behind the other, or circles, one outside the other.', 1, 100, 'count', { fallback: 1, whole: true }), gap: n('around: from one ring to the next, mm.', 0.05, 5000, 'mm'),
    stagger: n('around: turn of each ring against the one before, as a share of the way from copy to copy.', 0, 1, 'ratio', { fallback: 0.5 }), radius: n('around, on the face of a sheet: radius of the innermost circle, mm.', 0.05, 5000, 'mm'),
    turn: n('Added to on.around for each copy, so a row can wind. 137.5 spreads single copies evenly around.', -360, 360, 'deg', { fallback: 0 }),
    change: {
      is: 'list', optional: true, most: 24, help: 'What changes over the row. Give one of to, times and plus: a number, or [[0, first copy], ..., [1, last copy]]. With several rings it runs from the first ring to the last.', of: {
        is: 'group', help: 'One number of the part.', fields: {
          path: { is: 'name', of: 'field', help: "Field of the part, such as 'length', 'on.around' or 'effects.lean.amount'." },
          to: { ...over('Sets it.'), optional: true } as Field, times: { ...over('Multiplies what the part has.'), optional: true } as Field, plus: { ...over('Adds to what the part has.'), optional: true } as Field,
          vary: n('Seeded irregularity: up to this much more or less than to, times or plus say, for each copy by itself.', 0, 1e6, 'ratio', { fallback: 0 }),
        },
      },
    },
    each: { is: 'copies', help: 'Changes to single copies by their number: any fields of the part, also its colour. The others stay exactly as they are.' },
    without: { is: 'list', optional: true, most: COPIES, help: 'Numbers of copies that are left out. The others keep their places and names.', of: { is: 'number', help: 'Number of a copy, from 0.', min: 0, max: COPIES - 1, whole: true } },
  },
};

const TAKES: Record<Repeat['make'], readonly string[]> = {
  along: ['count', 'spacing', 'between'], line: ['count', 'spacing', 'between', 'points', 'network', 'line'], around: ['count', 'rows', 'gap', 'stagger', 'radius'],
};
const SHARED = ['make', 'turn', 'change', 'each', 'without'];

/** Settings of a row that do not go together. `written` is what the recipe says, before defaults. */
export function repeatIssues(name: string, r: Repeat, written: Record<string, unknown>): Issue[] {
  const out: Issue[] = [], say = (code: string, message: string, hint?: string): void => { out.push({ code, message: `The copies of '${name}': ${message}`, parts: [name], ...(hint ? { hint } : {}) }); };
  for (const key of Object.keys(written)) if (![...TAKES[r.make], ...SHARED].includes(key)) say('unused-field', `'${key}' does nothing with make: '${r.make}'.`, `It takes ${[...TAKES[r.make], ...SHARED.slice(1)].join(', ')}.`);
  if (r.count === undefined && (r.make === 'around' || r.spacing === undefined)) say('missing', r.make === 'around' ? 'a ring needs a count.' : 'they need a count or a spacing.');
  if (r.make === 'around' && r.rows > 1 && r.gap === undefined) say('missing', 'several rings need a gap between them.');
  if (r.make === 'line' && !r.points === !r.network) say('missing', 'a line needs either points or a network.');
  if (r.make === 'line' && r.line && !r.network) say('missing', 'to name a line, name its network too.');
  if (r.between && !(r.between[0] < r.between[1])) say('bad-region', 'between must rise.');
  for (const c of r.change ?? []) {
    if (['to', 'times', 'plus'].filter((k) => c[k as 'to'] !== undefined).length !== 1) say('bad-change', `the change of '${c.path}' needs exactly one of to, times and plus.`);
    if (/^(repeat|type)\b/.test(c.path)) say('bad-path', `'${c.path}' cannot change from copy to copy.`);
  }
  for (const [key, own] of Object.entries(r.each)) for (const no of ['repeat', 'type']) if (Object.hasOwn(own, no)) say('bad-path', `copy ${key} cannot have its own ${no}.`);
  for (const [key, own] of Object.entries(r.each)) if (own.on === null || Object.hasOwn(own.on ?? {}, 'part')) say('bad-path', `copy ${key} stands on the same part as the others.`, 'Leave it out with `without` and add a part of its own there.');
  return out;
}

export interface Place { number: number; /** Where in the row it stands, 0 the first and 1 the last. */ share: number; spot: Omit<Spot, 'aside'> }

/** Where every copy goes. `hidden`: share of the parent that lies inside its own parent. */
export function placesOf(name: string, r: Repeat, spot: Spot, c: Carrier, hidden: number, networks: Record<string, NetworkSpec> | undefined, seed: number): Place[] {
  const refuse = (code: string, message: string, more: Partial<Issue> = {}): never => { throw new IssueError({ code, message: `The copies of '${name}': ${message}`, parts: [name, c.part], ...more }); };
  const sheet = c.kind === 'sheet', { rest } = c, length = rest?.length ?? c.charts[0].restSize[1], id = c.charts[0].id;
  // Shares of the length measured along the middle, and back to the address: caps and bends make the two differ.
  const measured = (v: number): number => (sheet || !rest ? v : rest.at(id, 0, v).along[0]);
  const address = (s: number): number => { if (sheet || !rest) return s; let a = 0, b = 1; for (let i = 0; i < 52; i++) { const m = (a + b) / 2; if (measured(m) < s) a = m; else b = m; } return (a + b) / 2; };
  const shows = length * (sheet ? 1 - hidden : 1), [from, to] = r.between ?? [0.1, 0.9];
  /** How far along a stretch each copy stands, mm. */
  const spread = (long: number): number[] => {
    if (!r.spacing) return Array.from({ length: r.count! }, (_, i) => (r.count === 1 ? long / 2 : (i * long) / (r.count! - 1)));
    const fits = Math.floor(long / r.spacing + 1e-9) + 1, count = r.count ?? fits;
    if (count > fits) refuse('row-too-long', `${count} copies ${r.spacing} mm apart need ${(r.spacing * (count - 1)).toFixed(1)} mm, and there are ${long.toFixed(1)}.`, { observed: r.spacing * (count - 1), limit: long, unit: 'mm', hint: 'Use fewer, or a wider `between`.' });
    if (count > COPIES) refuse('too-many-copies', `${count} fit at that spacing, and at most ${COPIES} are made.`, { observed: count, limit: COPIES, unit: 'count' });
    return Array.from({ length: count }, (_, i) => i * r.spacing!);
  };
  const row = (spots: Place['spot'][]): Place[] => spots.map((s, i) => ({ number: i, share: spots.length > 1 ? i / (spots.length - 1) : 0, spot: s }));
  const { at: _, around, aside: __, ...where } = spot;
  if (r.make === 'along') {
    const [a, b] = [from, to].map(measured);
    return row(spread((b - a) * shows).map((d, i) => ({ ...where, at: Math.min(1, address(a + d / shows)), around: around + i * r.turn })));
  }
  if (r.make === 'line') {
    const face = spot.face ?? 'front';
    if (sheet && face !== 'front' && face !== 'back') refuse('wrong-place', `a line runs over a face, not along the ${face} edge.`, { hint: "Use make: 'along' for an edge." });
    const { curve, side } = lineOf(name, r, c, hidden, networks, seed), long = curve.length;
    return row(spread((to - from) * long).map((d, i) => {
      const { at, way } = onCurve(curve, from * long + d), turned = around + i * r.turn;
      if (sheet) return { ...where, face: side ?? face, at: (at[0] / length - hidden) / (1 - hidden), across: at[1] / rest!.wide, around: turned + Math.atan2(way[1], way[0]) / DEG };
      const [u, v] = nearest(c, at as unknown as Vec3);
      return { ...where, at: v, around: turned + 360 * u };
    }));
  }
  const count = r.count!, step = 360 / count, total = count * r.rows, face = spot.face ?? 'front';
  if (total > COPIES) refuse('too-many-copies', `${total} copies, and at most ${COPIES} are made.`, { observed: total, limit: COPIES, unit: 'count' });
  if (sheet && face !== 'front' && face !== 'back') refuse('wrong-place', 'a ring has no place on an edge.');
  if (sheet && !r.radius) refuse('missing', 'a ring on a sheet needs a radius.');
  if (!sheet && r.radius) refuse('wrong-place', `radius is for circles on a sheet; a ring around '${c.part}' lies on its surface.`);
  const start = measured(spot.at);
  return Array.from({ length: total }, (_x, i): Place => {
    const ring = Math.floor(i / count), turn = (i % count + ring * r.stagger) * step, share = r.rows > 1 ? ring / (r.rows - 1) : count > 1 ? i / (count - 1) : 0;
    if (sheet) {
      const far = r.radius! + ring * (r.gap ?? 0), at = spot.at + (far * Math.cos(turn * DEG)) / shows, across = (spot.across ?? 0) + (far * Math.sin(turn * DEG)) / (rest?.wide ?? c.charts[0].restSize[0] / 2);
      if (!(at >= 0 && at <= 1 && Math.abs(across) <= 1)) refuse('beside-the-part', `copy ${i} would stand beside '${c.part}'.`, { hint: 'Make the circle smaller, or move its middle with on.at and on.across.' });
      return { number: i, share, spot: { ...where, at, across, around: around + turn + i * r.turn } };
    }
    const s = start + (ring * (r.gap ?? 0)) / length;
    if (ring && s > measured(1)) refuse('row-too-long', `ring ${ring} would stand past the end of '${c.part}'.`, { observed: ring * r.gap!, limit: Math.max(0, measured(1) - start) * length, unit: 'mm', hint: 'Use fewer rings or a smaller gap, or start further back with on.at.' });
    return { number: i, share, spot: { ...where, at: ring ? address(s) : spot.at, around: around + turn + i * r.turn } };
  });
}

/** The line a row runs along: on a sheet on its flat pattern in mm, else in space. */
function lineOf(name: string, r: Repeat, c: Carrier, hidden: number, networks: Record<string, NetworkSpec> | undefined, seed: number): { curve: Curve; side?: Face } {
  const refuse = (code: string, message: string, hint?: string): never => { throw new IssueError({ code, message: `The copies of '${name}': ${message}`, parts: [name, c.part], ...(hint ? { hint } : {}) }); };
  if (!c.rest) return refuse('wrong-place', `'${c.part}' takes no lines.`);
  const known = networks ?? {}, of = r.network ?? 'row', given = r.points ? { row: { make: 'lines', width: 1, edges: 0, lines: { row: { points: r.points, closed: false, ends: 'full', height: 1, taper: 0 } } } as NetworkSpec } : known;
  if (!Object.hasOwn(given, of)) return refuse('no-such-line', `'${c.part}' has no network '${of}'.`, `Its networks: ${Object.keys(known).join(', ') || 'none'}.`);
  const { strands } = makeNetwork(c.rest, of, wholeNetworks({ [of]: given[of] }, c.kind === 'sheet' ? hidden : 0)[of], seed, c), lines = strands.filter((s) => !s.stamp), found = r.line ? lines.find((s) => s.name === r.line) : lines[0];
  if (!found) return refuse('no-such-line', `network '${of}' of '${c.part}' has no line${r.line ? ` '${r.line}'` : 's'}.`, `Its lines: ${lines.slice(0, 20).map((s) => s.name).join(', ') || 'none'}.`);
  return { curve: found.curve, ...(found.face && !r.points ? { side: found.face } : {}) };
}

function onCurve({ at, way, s }: Curve, d: number): { at: number[]; way: number[] } {
  const i = Math.min(at.length - 2, Math.max(0, s.findIndex((x) => x > d) < 0 ? at.length - 2 : s.findIndex((x) => x > d) - 1)), t = Math.min(1, Math.max(0, (d - s[i]) / (s[i + 1] - s[i])));
  return { at: at[i].map((x, k) => x + t * (at[i + 1][k] - x)), way: way[i].map((x, k) => x + t * (way[i + 1][k] - x)) };
}

/** The address of the place on a round part nearest to a point beside its surface. */
function nearest(c: Carrier, p: Vec3): [number, number] {
  const { id } = c.charts[0], far = (u: number, v: number): number => { const d = sub(c.evaluate(id, u, v).point, p); return dot(d, d); }, turn = (u: number): number => u - Math.floor(u);
  let best = Infinity, u = 0, v = 0;
  for (let i = 0; i < 48; i++) for (let j = 0; j <= 96; j++) { const d = far(i / 48, j / 96); if (d < best) { best = d; u = i / 48; v = j / 96; } }
  for (let i = 0; i < 40; i++) {
    const s = c.evaluate(id, turn(u), v), d = sub(p, s.point), a = dot(s.du, s.du), b = dot(s.du, s.dv), e = dot(s.dv, s.dv), x = dot(d, s.du), y = dot(d, s.dv), det = a * e - b * b;
    if (!(det > 0)) break;
    const [du, dv] = [(e * x - b * y) / det, (a * y - b * x) / det];
    u = turn(u + du); v = Math.min(1, Math.max(0, v + dv));
    if (Math.hypot(du, dv) < 1e-13) break;
  }
  return [turn(u), v];
}
