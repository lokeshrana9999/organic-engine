// Paths into a recipe, such as 'parts.pipe.radius[0][1]', and moving the numbers they lead to. Edits, sliders, clips and the
// changes over repeated copies all go through here.
import type { Field, Fields } from './schema.ts';
import { PARTS, RECIPE, type Drive, type Recipe } from './types.ts';

const TOP = ['seed', 'look', 'finished', 'detail', 'limits', 'kind', 'distances', 'places', 'touches', 'rules', 'seals', 'parts'];
const isObject = (x: unknown): x is Record<string, unknown> => typeof x === 'object' && x !== null;

/** 'parts.pipe.relief[0].height' as its steps. */
export const steps = (path: string): string[] => path.replace(/\[(\d+)\]/g, '.$1').split('.').filter(Boolean);

export function valueAt(recipe: Recipe, path: string): unknown {
  let at: unknown = recipe;
  for (const key of steps(path)) { if (!isObject(at) || !Object.hasOwn(at, key)) return undefined; at = at[key]; }
  return at;
}

/** Writes one value into a recipe it may change. `undefined` or null takes the field out, so its default holds again. */
export function writeAt(recipe: Recipe, path: string, value: unknown): string | undefined {
  const way = steps(path);
  if (!TOP.includes(way[0]) || way.some((k) => k === '__proto__' || k === 'constructor' || k === 'prototype')) return `'${path}' is no path. Paths start with ${TOP.join(', ')}.`;
  if (way[0] === 'parts') {
    if (way.length < 3) return `'${path}' names a whole part. Use 'add', 'remove' or 'rename' for that.`;
    if (!Object.hasOwn(recipe.parts, way[1])) return Object.hasOwn(recipe.parts, way[1].split('/')[0]) ? `'${way[1]}' is a copy. Change it with parts.${way[1].split('/')[0]}.repeat.each.${way[1].split('/')[1]}.` : `there is no part '${way[1]}'. Parts: ${Object.keys(recipe.parts).join(', ') || 'none'}.`;
    if (way[2] === 'type') return `the type of a part cannot be changed. Remove '${way[1]}' and add another.`;
  }
  let at: Record<string, unknown> = recipe as unknown as Record<string, unknown>;
  for (const key of way.slice(0, -1)) {
    if (!isObject(at[key])) { if (Array.isArray(at) || at[key] !== undefined) return `'${path}' leads through '${key}', which holds a single value.`; at[key] = {}; }
    at = at[key] as Record<string, unknown>;
  }
  const last = way.at(-1)!;
  if (Array.isArray(at)) {
    const i = Number(last);
    if (!Number.isInteger(i) || i < 0 || i > at.length) return `'${path}': the list has ${at.length} entries.`;
    if (value === null || value === undefined) at.splice(i, 1); else at[i] = value;
  } else if (value === null || value === undefined) delete at[last];
  else at[last] = value;
  // The ways to set the density exclude each other: the one set last counts.
  if (way[0] === 'detail' && isObject(recipe.detail) && value) for (const other of ['vertices', 'edge', 'error']) if (['vertices', 'edge', 'error'].includes(last) && other !== last) { delete recipe.detail[other as 'edge']; if (last !== 'error') delete recipe.detail.triangles; }
  return undefined;
}

/** The field a path leads to. Steps into a profile end at one of its numbers. */
export function fieldAt(recipe: Recipe, path: string): Field | undefined {
  const way = steps(path);
  let fields: Fields = RECIPE, rest = way;
  if (way[0] === 'parts') { const type = recipe.parts[way[1]]?.type; if (!type || !Object.hasOwn(PARTS, type)) return undefined; fields = PARTS[type].fields; rest = way.slice(2); }
  let at: Field = { is: 'group', help: '', fields };
  for (const key of rest) {
    if (at.is === 'group') { if (!Object.hasOwn(at.fields, key)) return undefined; at = at.fields[key]; }
    else if (at.is === 'list' || at.is === 'named') at = at.of;
    else if (at.is === 'copies') { const { repeat: _, ...own } = fields; at = { is: 'group', help: '', fields: own }; }
    else if (at.is === 'stations' && at.sides && (key === 'left' || key === 'right')) { const { sides, ...one }: Extract<Field, { is: 'stations' }> = at; at = { ...one, min: sides!.min, max: sides!.max }; }
    else if (at.is === 'stations' && !/^\d+$/.test(key)) return undefined;
    else if (at.is === 'vector' && at.or && Object.hasOwn(at.or, key)) at = at.or[key];
    else if (at.is === 'vector') at = { is: 'number', help: '', min: -1e6, max: 1e6 };
    else if (at.is !== 'profile' && at.is !== 'stations') return undefined;
  }
  return at;
}

/** Whether a field holds numbers that a slider, a clip or a row of copies can move. */
export const isMovable = (f: Field): boolean => f.is === 'number' || f.is === 'profile' || f.is === 'stations';
export const isRows = (x: unknown): x is [number, number][] => Array.isArray(x) && x.every((r) => Array.isArray(r) && r.length === 2);
export const rowsOf = (d: Drive): [number, number][] => ('to' in d ? d.to : 'times' in d ? d.times : d.plus);
/** The design's own value, or the default that holds there. */
export function designed(recipe: Recipe, path: string): unknown {
  const f = fieldAt(recipe, path), own = valueAt(recipe, path), [parts, name, , , , ...way] = steps(path);
  if (own !== undefined || !f) return own;
  // What a single copy does not say about itself is as on the part, unless the row gives it a value of its own: then only `each` can name it.
  if (parts === 'parts' && /^parts\.[^.]+\.repeat\.each\.\d+\./.test(path)) return way.some((k) => /^\d+$/.test(k)) || givenByRow(recipe, name, way.join('.')) ? undefined : designed(recipe, `parts.${name}.${way.join('.')}`);
  return 'fallback' in f ? f.fallback : undefined;
}
const givenByRow = (recipe: Recipe, name: string, path: string): boolean => ['on.at', 'on.around', 'on.across'].includes(path) || !!(recipe.parts[name].repeat as { change?: { path: string }[] }).change?.some((c) => c.path === path || c.path.startsWith(`${path}[`));

/** Straight between the rows, and the end rows beyond them. */
export function along(rows: readonly (readonly [number, number])[], x: number): number {
  const i = Math.min(rows.length - 1, Math.max(1, rows.findIndex(([p]) => p >= x) < 0 ? rows.length - 1 : rows.findIndex(([p]) => p >= x))), [a, b] = [rows[i - 1], rows[i]];
  return a[1] + ((b[1] - a[1]) * (Math.min(b[0], Math.max(a[0], x)) - a[0])) / (b[0] - a[0]);
}

/** Moves every value the drives name, each to what `read` makes of its rows. Changes the recipe it is given. */
export function drive(r: Recipe, drives: readonly Drive[], read: (rows: readonly [number, number][]) => number): void {
  for (const d of drives) {
    const now = designed(r, d.path), y = read(rowsOf(d)), f = fieldAt(r, d.path), whole = f?.is === 'number' && f.whole;
    const move = (v: number): number => { const z = 'to' in d ? y : 'times' in d ? v * y : v + y; return whole ? Math.round(z) : Number(z.toPrecision(12)); };
    writeAt(r, d.path, isRows(now) ? now.map(([p, v]) => [p, move(v)]) : move(now as number));
  }
}
