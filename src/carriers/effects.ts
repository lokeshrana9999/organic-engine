// Named effects on a shape: how much it turns, where, and how that is spread. They only add to what the shape does anyway, and
// effects of one kind add up, in order of their names, so that the order they were written in never matters.
import type { Issue, RestShape } from '../contract/types.ts';
import { product, profile, stretch, type Field, type Spot } from '../fields/index.ts';
import { between, steady, type Fn, type Jet } from '../math/interpolate.ts';
import { gaussLegendre } from '../math/quadrature.ts';
import { IssueError, type Reader } from './input.ts';

/** bend, sway and twist turn the shape along its length; cup and curl turn a sheet across its width. */
export type Turn = 'bend' | 'sway' | 'twist' | 'cup' | 'curl';
export interface Effect {
  name: string;
  do: Turn;
  /** Degrees: for bend, sway and twist the total turn, for cup and curl the turn where the effect is at full strength. */
  amount: number;
  where?: {
    /** Stretch of the middle line, in shares of its length. Default: all of it. */
    along?: readonly number[];
    /** The one side of a sheet that cups or curls. */
    side?: 'left' | 'right';
    /** Width of the fade at each end of the stretch, a share of the length. The ends of the shape itself don't fade. Two numbers: one for each end. */
    soft?: number | readonly [number, number];
  };
  /** How the turn is spread over the length: [position 0..1, strength 0..1]. Default: evenly. */
  profile?: readonly (readonly [number, number])[];
  /** A fold: it is as short as its radius asks for, however long the shape is. `crease`: mesh lines have to lie along both sides of it. */
  fold?: { crease: boolean; radius: number };
}

/** Stations of a profile that `steady` runs through. */
export interface Row { x: readonly number[]; y: readonly number[] }
/** Everything that turns a shape in one way, by place along it from 0 to 1. */
export interface Turning {
  at: Fn;
  /** Places at which it changes its course. */
  stations: readonly number[];
  /** The same as one list of stations, where there is one that is exactly this. */
  row?: Row;
  /** What each effect adds. */
  parts: readonly { name: string; at: Fn }[];
  /** What the shape turns by itself. */
  own: Fn;
}

/** Fade of a region that names none, and the least one that may be named. */
export const SOFT = 0.1, LEAST_SOFT = 0.001;
const RULE = gaussLegendre(8);
const LINE_WAYS = ['bend', 'sway', 'twist'];
const TURNS: readonly string[] = [...LINE_WAYS, 'cup', 'curl'];

/** Reports what is wrong with a list of effects by the effect's name. `ways` are those the shape can do. */
export function readEffects(read: Reader, effects: readonly Effect[] | undefined, ways: readonly Turn[], most: Partial<Record<Turn, number>>): readonly Effect[] {
  if (effects === undefined) return [];
  if (!Array.isArray(effects)) { read.refuse('not-a-list', 'effects must be a list.'); return []; }
  const seen = new Set<string>();
  for (const e of effects as readonly Effect[]) {
    if (!read.fields(e, ['name', 'do', 'amount', 'where', 'profile', 'fold'], 'An effect')) continue;
    const says = `effect '${e.name}'`;
    if (typeof e.name !== 'string' || !e.name || seen.has(e.name)) read.refuse('bad-name', `Each effect needs a name of its own, got ${JSON.stringify(e.name)}.`);
    seen.add(e.name);
    if (!TURNS.includes(e.do) || !ways.includes(e.do)) { read.refuse('unknown-effect', `${says}: this shape can ${ways.join(', ')}, not '${e.do}'.`); continue; }
    const limit = most[e.do];
    read.number(`${says}: amount`, e.amount, { ...(limit === undefined ? {} : { min: -limit, max: limit }), unit: 'deg' });
    if (e.where !== undefined && !read.fields(e.where, ['along', 'side', 'soft'], `${says}: where`)) continue;
    const { along, side, soft } = e.where ?? {};
    if (along !== undefined && !(Array.isArray(along) && along.length === 2 && along.every(Number.isFinite) && along[0] >= 0 && along[1] <= 1 && along[0] < along[1])) read.refuse('bad-region', `${says}: along must be two rising places from 0 to 1, got ${JSON.stringify(along)}.`);
    if (soft !== undefined) for (const s of Array.isArray(soft) ? soft : [soft]) read.number(`${says}: soft`, s, { ...(e.fold ? { above: 0 } : { min: LEAST_SOFT }), max: 1, unit: 'ratio' });
    if (side !== undefined && side !== 'left' && side !== 'right') read.refuse('bad-region', `${says}: side must be left or right, got ${JSON.stringify(side)}.`);
    else if (side !== undefined && e.do !== 'cup' && e.do !== 'curl') read.refuse('bad-region', `${says}: a ${e.do} turns the middle line, which both sides share, so it cannot be on one side only. Only a cup and a curl take a side.`, { hint: 'To lift or lower one side, use a cup with that side. A profile that grows along the length makes it look twisted.' });
    if (e.profile !== undefined) {
      const { x, y } = read.profile(`${says}: profile`, e.profile, { min: 0, max: 1, unit: 'ratio' });
      if (x.length < 2) read.refuse('bad-profile', `${says}: profile must be a list of stations.`);
      else if (!y.some((v) => v > 0)) read.refuse('bad-profile', `${says}: its profile is 0 everywhere, so there is no place for the turn.`);
    }
  }
  return [...effects as readonly Effect[]].sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0));
}

/** What `make` gives, or undefined with its refusal among the issues. */
export function attempt<T>(read: Reader, make: () => T): T | undefined {
  try { return make(); } catch (error) {
    if (!(error instanceof IssueError)) throw error;
    read.issues.push(error.issue);
    return undefined;
  }
}

const value = (f: Field, t: number): Jet => { const j = f.at({ rest: { along: [t, 1, 0, 0, 0, 0] } } as unknown as Spot); return [j[0], j[1], j[3]]; };

/** Strength of one effect along the length, and the places where it changes its course. */
function spread(part: string, { name, where, profile: rows }: Effect): { at: Fn; stations: readonly number[]; row?: Row } {
  const [from, to] = where?.along ?? [0, 1], stations = [0, 1], fields: Field[] = [];
  // The fields only ask for the place along and its unit here.
  const line: RestShape = { part, sheet: true, length: 1, wide: 1, at: () => { throw new Error('A line has no addresses.'); } };
  try {
    if (from > 0 || to < 1) {
      const room = (to - from) / (+(from > 0) + +(to < 1)), soft = where?.soft ?? Math.min(SOFT, room), [first, last] = Array.isArray(soft) ? soft as readonly [number, number] : [soft as number, soft as number];
      if (first === last) fields.push(stretch(line, [from, to], first));
      else fields.push(stretch(line, [from, 1], first), stretch(line, [0, to], last));
      stations.push(...(from > 0 ? [from, from + first] : []), ...(to < 1 ? [to - last, to] : []));
    }
    if (rows) { fields.push(profile(line, 'along', rows)); stations.push(...rows.map((r) => r[0])); }
  } catch (error) {
    if (!(error instanceof IssueError)) throw error;
    throw new IssueError({ ...error.issue, message: `Effect '${name}': ${error.issue.message}` });
  }
  if (!fields.length) return { at: () => [1, 0, 0], stations: [], row: { x: [0], y: [1] } };
  const whole = product(...fields);
  return { at: (t) => value(whole, t), stations };
}

const added = (a: Jet, b: Jet): Jet => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
const rising = (x: readonly number[]): number[] => [...new Set(x)].sort((a, b) => a - b).filter((v, i, all) => i === 0 || v - all[i - 1] > 1e-12);

/**
 * All turning of one kind together: what the shape has of its own, in degrees per whole length or at a place, and the effects of
 * that kind. With no effects the shape's own list comes back untouched. `ends` calms what the effects add near the ends of the shape;
 * a turn along the length still comes to its amount.
 */
export function turningOf(part: string, way: Turn, own: Row, effects: readonly Effect[], side?: 'left' | 'right', ends?: { at: Fn; stations: readonly number[] }): Turning {
  const mine = effects.filter((e) => e.do === way && e.amount !== 0 && !(side && e.where?.side && e.where.side !== side)), first = steady(own.x, own.y);
  if (!mine.length) return { at: first, stations: own.x, row: own, parts: [], own: first };
  const all = mine.map((e) => {
    const plain = spread(part, e), { at, stations, row } = ends
      ? { at: (t: number): Jet => { const [a, a1, a2] = plain.at(t), [b, b1, b2] = ends.at(t); return [a * b, a1 * b + a * b1, a2 * b + 2 * a1 * b1 + a * b2]; }, stations: rising([0, 1, ...plain.stations, ...ends.stations]), row: undefined }
      : plain;
    let k = e.amount;
    if (LINE_WAYS.includes(way) && !row) {
      let total = 0;
      const cuts = rising(stations);
      for (let i = 1; i < cuts.length; i++) for (let j = 0; j < RULE.x.length; j++) total += at(cuts[i - 1] + (cuts[i] - cuts[i - 1]) * RULE.x[j])[0] * RULE.w[j] * (cuts[i] - cuts[i - 1]);
      if (!(total > 1e-6)) throw new IssueError({ code: 'bad-region', parts: [part], message: `Effect '${e.name}': its profile is 0 all over the stretch it is limited to, so there is no place for the turn.` });
      k /= total;
    }
    return { name: e.name, stations, at: (t: number): Jet => { const [y, y1, y2] = at(t); return [k * y, k * y1, k * y2]; } };
  });
  const level = own.y.every((y) => y === 0), start = (t: number): Jet => (level ? [0, 0, 0] : first(t));
  const at = (t: number): Jet => all.reduce((sum, e) => added(sum, e.at(t)), start(t)), stations = rising([...own.x, ...all.flatMap((e) => e.stations)]);
  return { at, stations, row: listOf(at, stations), parts: all, own: start };
}

/**
 * The list of stations that says exactly the same, if there is one. Between stations both are polynomials of degree 10 at most,
 * so two that agree at 12 places of a piece are the same piece.
 */
function listOf(at: Fn, stations: readonly number[]): Row | undefined {
  const x = stations.length < 2 ? [0, 1] : stations, y = x.map((t) => at(t)[0]), list = steady(x, y), size = Math.max(...y.map(Math.abs));
  for (let i = 1; i < x.length; i++) for (let j = 0; j < 12; j++) {
    const t = x[i - 1] + ((x[i] - x[i - 1]) * (j + 0.5)) / 12;
    if (Math.abs(list(t)[0] - at(t)[0]) > 1e-12 * size) return undefined;
  }
  return { x, y };
}

/** Share of the length over which a value still changes past an end. */
const PAST = 0.05;
/** Runs on past both ends of 0..1 and soon stays what it is, for shapes that reach past the ends of their own middle line. */
export const runOn = (fn: Fn): Fn => (t) => {
  if (t >= 0 && t <= 1) return fn(t);
  const end = t < 0 ? 0 : 1, [y, y1] = fn(end), g = Math.tanh((t - end) / PAST), d = 1 - g * g;
  return [y + y1 * PAST * g, y1 * d, (-2 * y1 * g * d) / PAST];
};

/** What an effect adds to a limit at one place, below 0 where it eases it. The shape's own turning goes by the name ''. */
export interface Share { name: string; size: number }
/** Points a refusal at the effect that adds most at the place it is about, if one does. */
export function blame(issue: Issue, shares: readonly Share[]): Issue {
  const most = shares.reduce<Share | undefined>((best, s) => (s.size > (best?.size ?? 0) ? s : best), undefined);
  if (!most?.name) return issue;
  return { ...issue, message: `${issue.message} Effect '${most.name}' adds most there.`, hint: `Lower the amount of '${most.name}', or spread it over a longer stretch.${issue.hint ? ` ${issue.hint}` : ''}` };
}

/** Refuses a turn that the effects together carry past what one alone may be. */
export function checkSum(read: Reader, way: Turn, { at, stations, parts, own }: Turning, most: number): void {
  if (!parts.length) return;
  let worst = 0, place = 0;
  for (const t of between([0, ...stations, 1], 16)) if (Math.abs(at(t)[0]) > worst) { worst = Math.abs(at(t)[0]); place = t; }
  if (worst <= most * (1 + 1e-9)) return;
  const sign = Math.sign(at(place)[0]), size = (fn: Fn): number => sign * fn(place)[0];
  read.issues.push(blame({ code: 'out-of-range', parts: [read.part], observed: worst, limit: most, unit: 'deg', message: `'${read.part}' would ${way} by ${worst.toFixed(1)} degrees at ${place.toFixed(2)} of its length, and at most ${most} is allowed.` }, [{ name: '', size: size(own) }, ...parts.map((p) => ({ name: p.name, size: size(p.at) }))]));
}
