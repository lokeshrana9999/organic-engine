// One description of every field an agent may write. It drives three things, so they cannot drift
// apart: reading a recipe, the `describe` tool, and the ranges sliders are held to.
import type { Issue } from '../contract/types.ts';

export type Field =
  | { is: 'number'; help: string; min: number; max: number; unit?: Unit; fallback?: number; whole?: true }
  | { is: 'choice'; help: string; values: readonly string[]; fallback?: string }
  | { is: 'flag'; help: string; fallback?: boolean }
  | { is: 'name'; help: string; fallback?: string }
  /** '#rrggbb'. Never changes the shape. */
  | { is: 'colour'; help: string; fallback: string }
  | { is: 'vector'; help: string; fallback?: readonly [number, number, number] }
  /** One value, or [position 0..1, value] stations. */
  | { is: 'profile'; help: string; min: number; max: number; unit?: Unit; fallback?: number }
  | { is: 'group'; help: string; fields: Fields; optional?: true }
  | { is: 'list'; help: string; of: Field; least?: number; most: number; optional?: true };
export type Fields = Readonly<Record<string, Field>>;
type Unit = 'mm' | 'deg' | 'ratio' | 'count' | 's';

export const NAME = /^[A-Za-z][A-Za-z0-9_-]{0,39}$/;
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
    if (field.fallback === undefined) return refuse('missing', `${path} is missing. ${field.help}`);
    return field.fallback;
  }
  switch (field.is) {
    case 'number': return number(value, path, field);
    case 'choice': return field.values.includes(value as string) ? value : refuse('unknown-choice', `${path} must be one of ${field.values.join(', ')}, got ${show(value)}.`);
    case 'flag': return typeof value === 'boolean' ? value : refuse('not-a-flag', `${path} must be true or false, got ${show(value)}.`);
    case 'name': return typeof value === 'string' && NAME.test(value) ? value : refuse('bad-name', `${path} must be a name: a letter, then up to 39 letters, digits, - or _. Got ${show(value)}.`);
    case 'colour': return typeof value === 'string' && /^#[0-9a-fA-F]{6}$/.test(value) ? value.toLowerCase() : refuse('not-a-colour', `${path} must be a colour such as '#4f8f3e', got ${show(value)}.`);
    case 'vector':
      if (!Array.isArray(value) || value.length !== 3) return refuse('not-a-vector', `${path} must be [x, y, z] in mm, got ${show(value)}.`);
      return value.map((x, i) => number(x, `${path}[${i}]`, { min: -1e6, max: 1e6 }));
    case 'profile': {
      if (!Array.isArray(value)) return number(value, path, field);
      if (value.length < 2 || !value.every((r) => Array.isArray(r) && r.length === 2)) return refuse('bad-profile', `${path} must be a number or at least two [position 0..1, value] stations.`);
      const rows = value.map((r, i) => [number(r[0], `${path}[${i}] position`, { min: 0, max: 1 }), number(r[1], `${path}[${i}]`, field)]);
      if (rows[0][0] !== 0 || rows.at(-1)![0] !== 1 || rows.some((r, i) => i > 0 && !(r[0]! > rows[i - 1][0]!))) return refuse('bad-profile', `${path}: positions must rise from exactly 0 to exactly 1.`);
      return rows;
    }
    case 'group': {
      if (!isRecord(value)) return refuse('not-an-object', `${path} must be an object with the fields ${Object.keys(field.fields).join(', ')}.`);
      const out: Record<string, unknown> = {};
      for (const key of Object.keys(value)) if (!Object.hasOwn(field.fields, key)) refuse('unknown-field', `${path} has no field '${key}'.`, { hint: `Its fields: ${Object.keys(field.fields).join(', ')}.` });
      for (const [key, f] of Object.entries(field.fields)) out[key] = read(f, value[key], `${path}.${key}`, parts, issues);
      return out;
    }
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
      return `${field.is === 'profile' ? 'number or [[position 0..1, value], ...]' : field.whole ? 'whole number' : 'number'} ${field.min}..${field.max}${field.unit ? ` ${field.unit}` : ''}, ${field.fallback === undefined ? 'required' : `default ${field.fallback}`}. ${help}`;
    case 'choice': return `${field.values.join(' | ')}, ${field.fallback === undefined ? 'required' : `default ${field.fallback}`}. ${help}`;
    case 'flag': return `true | false, default ${field.fallback}. ${help}`;
    case 'name': return `name, ${field.fallback === undefined ? 'required' : `default ${field.fallback}`}. ${help}`;
    case 'colour': return `'#rrggbb', default ${field.fallback}. ${help}`;
    case 'vector': return `[x, y, z], ${field.fallback === undefined ? 'required' : `default ${JSON.stringify(field.fallback)}`}. ${help}`;
    case 'group': return { help: field.optional ? `optional. ${help}` : help, fields: Object.fromEntries(Object.entries(field.fields).map(([k, f]) => [k, explain(f)])) };
    case 'list': return { help: `${field.optional ? 'optional ' : ''}list, up to ${field.most}. ${help}`, each: explain(field.of) };
  }
}
