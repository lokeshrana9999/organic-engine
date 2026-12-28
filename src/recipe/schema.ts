// One description of every field an agent may write. It drives three things, so they cannot drift
// apart: reading a recipe, the `describe` tool, and the ranges sliders are held to.
import type { Issue } from '../contract/types.ts';

export type Field =
  | { is: 'number'; help: string; min: number; max: number; unit?: Unit; fallback?: number; whole?: true; /** May be left out, and then something else decides. */ optional?: true }
  | { is: 'choice'; help: string; values: readonly string[]; fallback?: string; optional?: true }
  | { is: 'flag'; help: string; fallback?: boolean; optional?: true }
  /** `part`: also a piece of a part, such as 'row/3'. `side`: with '-' in front for backwards. `field`: a path to a field of a part, such as 'radius[0][1]'. */
  | { is: 'name'; help: string; fallback?: string; optional?: true; of?: 'part' | 'field' | 'side' }
  /** '#rrggbb'. Never changes the shape. */
  | { is: 'colour'; help: string; fallback?: string; optional?: true }
  /** `or`: the fields of an object that says the place in another way. */
  | { is: 'vector'; help: string; fallback?: readonly [number, number, number]; optional?: true; or?: Fields }
  /** One value, or [position 0..1, value] stations. */
  | { is: 'profile'; help: string; min: number; max: number; unit?: Unit; fallback?: number; optional?: true; /** Rows from one edge of a sheet to the other, at 1 and -1, and never one number. */ across?: true }
  /** [position, value] stations between the ends of a shape, which are left out. With `sides` also one list each for left and right. */
  | { is: 'stations'; help: string; min: number; max: number; unit?: Unit; optional?: true; sides?: { help: string; min: number; max: number } }
  | { is: 'group'; help: string; fields: Fields; optional?: true }
  | { is: 'list'; help: string; of: Field; least?: number; most: number; optional?: true }
  /** Entries under names of the agent's own. Their order never matters. */
  | { is: 'named'; help: string; of: Field; most: number }
  /** Changes to single copies under their numbers, each with the fields of the part itself. They are read with the part. */
  | { is: 'copies'; help: string };
export type Fields = Readonly<Record<string, Field>>;
type Unit = 'mm' | 'deg' | 'ratio' | 'count' | 's';

export const NAME = /^[A-Za-z][A-Za-z0-9_-]{0,39}$/;
/** A mesh part: a part, and for one of several pieces what it is called there. */
export const PIECE = /^[A-Za-z][A-Za-z0-9_-]{0,39}(\/[A-Za-z0-9_-]{1,40}){0,2}$/;
const FIELD = /^[A-Za-z][A-Za-z0-9_.[\]-]{0,199}$/;
const show = (x: unknown): string => (JSON.stringify(x) ?? String(x)).slice(0, 80);
export const isRecord = (x: unknown): x is Record<string, unknown> => typeof x === 'object' && x !== null && !Array.isArray(x);

/** Reads a value against its field: fallbacks filled in, every fault reported with its path, nothing clamped or guessed. */
export function read(field: Field, value: unknown, path: string, parts: string[], issues: Issue[]): unknown {
  const refuse = (code: string, message: string, more: Partial<Issue> = {}): undefined => { issues.push({ code, message, parts, ...more }); return undefined; };
  const number = (x: unknown, at: string, f: { min: number; max: number; unit?: Unit; whole?: true }): number | undefined => {
    if (typeof x !== 'number' || !Number.isFinite(x)) return refuse('not-a-number', `${at} must be a number, got ${show(x)}.`);
    if (x < f.min || x > f.max) return refuse('out-of-range', `${at} must be from ${f.min} to ${f.max}${f.unit ? ` ${f.unit}` : ''}, got ${x}.`, { observed: x, limit: x < f.min ? f.min : f.max, unit: f.unit });
    if (f.whole && !Number.isInteger(x)) return refuse('not-whole', `${at} must be a whole number, got ${x}.`, { observed: x });
    return x;
  };
  if (value === undefined) {
    if (field.is === 'group') return field.optional ? undefined : read(field, {}, path, parts, issues);
    if (field.is === 'list') return field.optional ? undefined : [];
    if (field.is === 'named' || field.is === 'copies') return {};
    if (field.is === 'stations') return field.optional ? undefined : refuse('missing', `${path} is missing. ${field.help}`);
    if ((field.is === 'number' || field.is === 'flag' || field.is === 'choice' || field.is === 'name' || field.is === 'vector' || field.is === 'profile' || field.is === 'colour') && field.optional) return undefined;
    if (field.fallback === undefined) return refuse('missing', `${path} is missing. ${field.help}`);
    return field.fallback;
  }
  switch (field.is) {
    case 'number': return number(value, path, field);
    case 'choice': return field.values.includes(value as string) ? value : refuse('unknown-choice', `${path} must be one of ${field.values.join(', ')}, got ${show(value)}.`);
    case 'flag': return typeof value === 'boolean' ? value : refuse('not-a-flag', `${path} must be true or false, got ${show(value)}.`);
    case 'name':
      if (field.of === 'side') return typeof value === 'string' && NAME.test(value.replace(/^-/, '')) ? value : refuse('bad-name', `${path} must be the name of a curve, with - in front to run through it backwards. Got ${show(value)}.`);
      if (field.of) return typeof value === 'string' && (field.of === 'part' ? PIECE : FIELD).test(value) ? value : refuse('bad-name', field.of === 'part' ? `${path} must name a part, or a piece of one such as 'row/3'. Got ${show(value)}.` : `${path} must lead to a field, such as 'length' or 'radius[0][1]'. Got ${show(value)}.`);
      return typeof value === 'string' && NAME.test(value) ? value : refuse('bad-name', `${path} must be a name: a letter, then up to 39 letters, digits, - or _. Got ${show(value)}.`);
    case 'colour': return typeof value === 'string' && /^#[0-9a-fA-F]{6}$/.test(value) ? value.toLowerCase() : refuse('not-a-colour', `${path} must be a colour such as '#4f8f3e', got ${show(value)}.`);
    case 'vector':
      if (field.or && isRecord(value)) return read({ is: 'group', help: '', fields: field.or }, value, path, parts, issues);
      if (!Array.isArray(value) || value.length !== 3) return refuse('not-a-vector', `${path} must be [x, y, z] in mm${field.or ? `, or an object with the fields ${Object.keys(field.or).join(', ')}` : ''}, got ${show(value)}.`);
      return value.map((x, i) => number(x, `${path}[${i}]`, { min: -1e6, max: 1e6 }));
    case 'profile': {
      if (field.across) {
        if (!Array.isArray(value) || value.length < 2 || !value.every((r) => Array.isArray(r) && r.length === 2)) return refuse('bad-profile', `${path} must be at least two [position, value] rows, from 1 at the left edge to -1 at the right one.`);
        const rows = value.map((r, i) => [number(r[0], `${path}[${i}] position`, { min: -1, max: 1 }), number(r[1], `${path}[${i}]`, field)]);
        if (rows[0][0] !== 1 || rows.at(-1)![0] !== -1 || rows.some((r, i) => i > 0 && !(r[0]! < rows[i - 1][0]!))) return refuse('bad-profile', `${path}: positions must fall from exactly 1, the left edge, to exactly -1, the right one.`);
        return rows;
      }
      if (!Array.isArray(value)) return number(value, path, field);
      if (value.length < 2 || !value.every((r) => Array.isArray(r) && r.length === 2)) return refuse('bad-profile', `${path} must be a number or at least two [position 0..1, value] stations.`);
      const rows = value.map((r, i) => [number(r[0], `${path}[${i}] position`, { min: 0, max: 1 }), number(r[1], `${path}[${i}]`, field)]);
      if (rows[0][0] !== 0 || rows.at(-1)![0] !== 1 || rows.some((r, i) => i > 0 && !(r[0]! > rows[i - 1][0]!))) return refuse('bad-profile', `${path}: positions must rise from exactly 0 to exactly 1.`);
      return rows;
    }
    case 'stations': {
      const list = (rows: unknown, at: string, f: { min: number; max: number }): unknown => {
        if (!Array.isArray(rows) || !rows.length || rows.length > 64 || !rows.every((r) => Array.isArray(r) && r.length === 2)) return refuse('bad-profile', `${at} must be 1 to 64 [position, value] stations.`);
        const out = rows.map((r, i) => [number(r[0], `${at}[${i}] position`, { min: 0, max: 1 }), number(r[1], `${at}[${i}]`, { ...f, unit: field.unit })]);
        if (out.some(([x], i) => x === undefined || !(x > 0 && x < 1) || (i > 0 && !(x > out[i - 1][0]!)))) return refuse('bad-profile', `${at}: positions must rise and lie between 0 and 1, both left out.`);
        return out;
      };
      if (!field.sides || !isRecord(value)) return list(value, path, field);
      for (const key of Object.keys(value)) if (key !== 'left' && key !== 'right') refuse('unknown-field', `${path} has no field '${key}'.`, { hint: 'Its fields: left, right.' });
      return { left: list(value.left, `${path}.left`, field.sides), right: list(value.right, `${path}.right`, field.sides) };
    }
    case 'named': {
      if (!isRecord(value)) return refuse('not-an-object', `${path} must be an object of named entries.`);
      const names = Object.keys(value).sort();
      if (names.length > field.most) return refuse('out-of-range', `${path} must have at most ${field.most} entries, got ${names.length}.`, { observed: names.length, limit: field.most, unit: 'count' });
      for (const name of names) if (!NAME.test(name)) refuse('bad-name', `${path}: '${name}' is no name: a letter, then up to 39 letters, digits, - or _.`);
      // By name, so that the order they were written in is gone from here on.
      return Object.fromEntries(names.map((name) => [name, read(field.of, value[name], `${path}.${name}`, parts, issues)]));
    }
    case 'group': {
      if (!isRecord(value)) return refuse('not-an-object', `${path} must be an object with the fields ${Object.keys(field.fields).join(', ')}.`);
      const out: Record<string, unknown> = {};
      for (const key of Object.keys(value)) if (!Object.hasOwn(field.fields, key)) refuse('unknown-field', `${path} has no field '${key}'.`, { hint: `Its fields: ${Object.keys(field.fields).join(', ')}.` });
      for (const [key, f] of Object.entries(field.fields)) out[key] = read(f, value[key], `${path}.${key}`, parts, issues);
      return out;
    }
    case 'copies':
      if (!isRecord(value)) return refuse('not-an-object', `${path} must be an object of numbered copies.`);
      for (const key of Object.keys(value)) if (!/^(0|[1-9]\d{0,2})$/.test(key) || !isRecord(value[key])) refuse('bad-name', `${path} must be like { "3": { length: 20 } }, got '${key}': ${show(value[key])}.`);
      return value;
    case 'list':
      if (!Array.isArray(value)) return refuse('not-a-list', `${path} must be a list.`);
      if (value.length > field.most || value.length < (field.least ?? 0)) return refuse('out-of-range', `${path} must have ${field.least ?? 0} to ${field.most} entries, got ${value.length}.`, { observed: value.length, limit: field.most, unit: 'count' });
      return value.map((x, i) => read(field.of, x, `${path}[${i}]`, parts, issues));
  }
}

/** A field in words an agent can act on. */
export function explain(field: Field): unknown {
  const { help } = field;
  switch (field.is) {
    case 'number': case 'profile':
      return `${field.is === 'profile' ? field.across ? '[[1 the left edge .. -1 the right edge of the widest place, value], ...]' : 'number or [[position 0..1, value], ...]' : field.whole ? 'whole number' : 'number'} ${field.min}..${field.max}${field.unit ? ` ${field.unit}` : ''}, ${field.optional ? 'optional' : field.fallback === undefined ? 'required' : `default ${field.fallback}`}. ${help}`;
    case 'choice': return `${field.values.join(' | ')}, ${field.optional ? 'optional' : field.fallback === undefined ? 'required' : `default ${field.fallback}`}. ${help}`;
    case 'flag': return `true | false, ${field.optional ? 'optional' : `default ${field.fallback}`}. ${help}`;
    case 'name': return `name, ${field.optional ? 'optional' : field.fallback === undefined ? 'required' : `default ${field.fallback}`}. ${help}`;
    case 'colour': return `'#rrggbb', default ${field.fallback}. ${help}`;
    case 'vector': if (field.or) { const { or, ...own } = field; return { help: explain(own), or: explain({ is: 'group', help: 'The same place on a part, which it then follows.', fields: or }) }; } return `[x, y, z], ${field.optional ? 'optional' : field.fallback === undefined ? 'required' : `default ${JSON.stringify(field.fallback)}`}. ${help}`;
    case 'group': return { help: field.optional ? `optional. ${help}` : help, fields: Object.fromEntries(Object.entries(field.fields).map(([k, f]) => [k, explain(f)])) };
    case 'stations': return `[[position between 0 and 1, value], ...] ${field.min}..${field.max}${field.unit ? ` ${field.unit}` : ''}${field.sides ? `, or { left: [...], right: [...] } ${field.sides.help}, ${field.sides.min}..${field.sides.max}` : ''}, ${field.optional ? 'optional' : 'required'}. ${field.help}`;
    case 'named': return { help: `optional, up to ${field.most} entries under names of your own. ${field.help}`, each: explain(field.of) };
    case 'copies': return `{ "3": { ... }, ... }, optional. ${help}`;
    case 'list': return { help: `${field.optional ? 'optional ' : ''}list, up to ${field.most}. ${help}`, each: explain(field.of) };
  }
}
