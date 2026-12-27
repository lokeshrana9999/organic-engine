// A part that stands for a row, turned into its copies: each a part of its own, read again with what is different about it.
import type { Carrier, ContactDeclaration, Issue } from '../contract/types.ts';
import { signedUnit } from '../../vendor/study/botanical/core/hash.js';
import type { NetworkSpec } from '../networks/index.ts';
import { along, designed, drive, fieldAt, isMovable, isRows } from './paths.ts';
import { placesOf } from './repeat.ts';
import { merged, readPart, type Drive, type Filled, type Recipe } from './types.ts';

/** The copies of a part, in the order of their numbers. What is wrong with one is said under its own name. */
export function copiesOf(p: Filled, parent: Carrier, hidden: number, networks: Record<string, NetworkSpec> | undefined, seed: number, issues: Issue[]): Filled[] {
  const r = p.repeat!, places = placesOf(p.name, r, p.on!, parent, hidden, networks, seed), out: Filled[] = [], left = new Set(r.without ?? []);
  for (const number of [...left, ...Object.keys(r.each).map(Number)]) if (number >= places.length) issues.push({ code: 'no-such-copy', message: `'${p.name}' has no copy ${number}: they go from 0 to ${places.length - 1}.`, parts: [p.name], observed: number, limit: places.length - 1, unit: 'count' });
  for (const c of r.change ?? []) {
    const plain = { parts: { [p.name]: p.spec } } as unknown as Recipe, path = `parts.${p.name}.${c.path}`, field = fieldAt(plain, path), now = designed(plain, path);
    if (!field || !isMovable(field) || !(typeof now === 'number' || isRows(now) || (now === undefined && c.to !== undefined))) issues.push({ code: 'bad-path', message: `The copies of '${p.name}': '${c.path}' is not a number of this part that can change.`, parts: [p.name], hint: 'Set it on the part first, unless `to` gives it.' });
  }
  if (issues.length) return [];
  for (const { number, share, spot } of places) {
    if (left.has(number)) continue;
    const name = `${p.name}/${number}`, one = { parts: { [name]: merged(structuredClone(p.spec!), { on: spot as Record<string, unknown> }) } } as unknown as Recipe;
    for (const [i, { path, vary, ...by }] of (r.change ?? []).entries()) {
      const stray = vary * signedUnit(seed, name, `${path}/${i}`), [how, rows] = Object.entries(by).find(([, x]) => x !== undefined)! as [string, number | [number, number][]];
      const value = (typeof rows === 'number' ? rows : along(rows, share)) + stray;
      drive(one, [{ path: `parts.${name}.${path}`, [how]: [[0, value]] } as unknown as Drive], (row) => row[0][1]);
    }
    const copy = readPart(name, merged(one.parts[name], r.each[number] ?? {}) as Recipe['parts'][string], issues);
    if (copy) out.push({ ...copy, copyOf: p.name });
  }
  return out;
}

/** Contacts between parts as contacts between their pieces: a row stands for all its copies, and with itself for every pair of them. */
export function contactsOf(contacts: readonly ContactDeclaration[], parts: readonly Filled[]): ContactDeclaration[] {
  const rows = new Map<string, string[]>();
  for (const { name, copyOf } of parts) if (copyOf) rows.set(copyOf, [...(rows.get(copyOf) ?? []), name]);
  if (!rows.size) return [...contacts];
  return contacts.flatMap((c) => {
    const [a, b] = [rows.get(c.a) ?? [c.a], rows.get(c.b) ?? [c.b]];
    return a.flatMap((x, i) => (c.a === c.b ? a.slice(i + 1) : b).map((y) => ({ ...c, a: x, b: y })));
  });
}
