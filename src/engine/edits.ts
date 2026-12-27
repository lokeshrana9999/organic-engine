// Edits as plain data. The same paths into a recipe are used by edits, sliders and clips.
import type { Issue } from '../contract/types.ts';
import type { PartSpec, Recipe } from '../recipe/index.ts';

export type Op =
  | { op: 'add'; part: string; spec: Record<string, unknown> }
  | { op: 'set'; path: string; value: unknown }
  | { op: 'remove'; part: string; withGrowth?: boolean }
  | { op: 'rename'; part: string; to: string }
  | { op: 'copy'; part: string; to: string; set?: Record<string, unknown> }
  | { op: 'contact'; a: string; b: string; allow: boolean };

/** An edit that cannot be carried out, with the number of the operation that is at fault, counted from 0. */
export class EditError extends Error {
  readonly issue: Issue;
  readonly index: number;
  constructor(index: number, code: string, message: string, parts: string[] = [], hint?: string) { super(message); this.index = index; this.issue = { code, message: `Operation ${index}: ${message}`, parts, ...(hint ? { hint } : {}) }; }
}

const TOP = ['seed', 'look', 'finished', 'detail', 'limits', 'kind', 'parts'];
const isObject = (x: unknown): x is Record<string, unknown> => typeof x === 'object' && x !== null;

/** 'parts.leaf1.relief[0].height' as its steps. */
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
    if (!Object.hasOwn(recipe.parts, way[1])) return `there is no part '${way[1]}'. Parts: ${Object.keys(recipe.parts).join(', ') || 'none'}.`;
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
  // The two ways to set the density exclude each other: the one set last counts.
  if (way[0] === 'detail' && isObject(recipe.detail) && value) { if (last === 'vertices') delete recipe.detail.edge; if (last === 'edge') delete recipe.detail.vertices; }
  return undefined;
}

/** The recipe after all operations; the one given stays as it was. */
export function applyOps(recipe: Recipe, ops: readonly Op[]): Recipe {
  const r = structuredClone(recipe);
  ops.forEach((o, i) => {
    const fail = (code: string, message: string, parts: string[] = [], hint?: string): never => { throw new EditError(i, code, message, parts, hint); };
    const known = (name: string): PartSpec => (Object.hasOwn(r.parts, name) ? r.parts[name] : fail('unknown-part', `there is no part '${name}'. Parts: ${Object.keys(r.parts).join(', ') || 'none'}.`, [name]));
    const free = (name: string): void => { if (Object.hasOwn(r.parts, name)) fail('exists', `there is already a part '${name}'.`, [name], "Use 'set' to change it."); if (name === '__proto__') fail('bad-name', `'${name}' is no name for a part.`); };
    switch (o.op) {
      // Without the field a sheet keeps the outline it was saved with, so a new one has to say that it takes the smooth one.
      case 'add': free(o.part); r.parts[o.part] = { ...structuredClone(o.spec), ...(o.spec?.type === 'sheet' && o.spec.outline === undefined ? { outline: 'smooth' } : {}) } as PartSpec; break;
      case 'set': { const wrong = writeAt(r, o.path, structuredClone(o.value)); if (wrong) fail('bad-path', wrong, steps(o.path)[0] === 'parts' && steps(o.path)[1] ? [steps(o.path)[1]] : []); break; }
      case 'remove': {
        known(o.part);
        const gone = new Set([o.part]);
        for (let more = true; more;) { more = false; for (const [name, p] of Object.entries(r.parts)) if (!gone.has(name) && gone.has((p.on as { part?: string } | undefined)?.part ?? '')) { gone.add(name); more = true; } }
        if (gone.size > 1 && !o.withGrowth) fail('still-in-use', `${[...gone].slice(1).join(', ')} grow${gone.size === 2 ? 's' : ''} on '${o.part}'.`, [...gone], 'Set withGrowth to true to remove them too, or move them first.');
        for (const name of gone) delete r.parts[name];
        r.contacts = r.contacts.filter((c) => !gone.has(c.a) && !gone.has(c.b));
        break;
      }
      case 'rename': {
        known(o.part); free(o.to);
        r.parts = Object.fromEntries(Object.entries(r.parts).map(([k, v]) => [k === o.part ? o.to : k, v]));
        for (const p of Object.values(r.parts)) { const on = p.on as { part: string } | undefined; if (on?.part === o.part) on.part = o.to; }
        for (const c of r.contacts) { if (c.a === o.part) c.a = o.to; if (c.b === o.part) c.b = o.to; }
        break;
      }
      case 'copy': {
        const from = known(o.part);
        free(o.to);
        r.parts[o.to] = structuredClone(from);
        for (const [path, value] of Object.entries(o.set ?? {})) { const wrong = writeAt(r, `parts.${o.to}.${path}`, structuredClone(value)); if (wrong) fail('bad-path', wrong, [o.to]); }
        break;
      }
      case 'contact':
        known(o.a.split('/')[0]); known(o.b.split('/')[0]);
        r.contacts = r.contacts.filter((c) => !((c.a === o.a && c.b === o.b) || (c.a === o.b && c.b === o.a)));
        if (o.allow) r.contacts.push({ a: o.a, b: o.b });
        break;
      default: fail('unknown-op', `'${String((o as { op?: unknown }).op)}' is no operation. Operations: add, set, remove, rename, copy, contact.`);
    }
  });
  return r;
}

/** Which operation an issue most likely comes from: the last one that names one of its parts. */
export function blame(ops: readonly Op[], issue: Issue): number | undefined {
  const names = (o: Op): string[] => (o.op === 'set' ? [steps(o.path)[1]] : o.op === 'contact' ? [o.a, o.b] : 'to' in o ? [o.part, o.to] : [o.part]);
  const at = ops.findLastIndex((o) => names(o).some((n) => issue.parts.some((p) => p.split('/')[0] === n)));
  return at < 0 ? undefined : at;
}
