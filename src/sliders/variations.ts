// Named slider positions (D36). Each keeps the recipe it came to, so it opens the same after the design has moved on.
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { Recipe } from '../recipe/index.ts';
import { locked, writeWhole } from '../store/files.ts';
import { StoreError } from '../store/index.ts';
import type { Values } from './index.ts';

export interface Variation { name: string; revision: string; values: Values; recipe: Recipe; by: string; at: string }
const file = (folder: string): string => join(folder, 'variations.json');

export const readVariations = (folder: string): Variation[] => (existsSync(file(folder)) ? (JSON.parse(readFileSync(file(folder), 'utf8')) as Variation[]) : []);

export function saveVariation(folder: string, v: Omit<Variation, 'at'>): Variation {
  if (!/^[\p{L}\p{N}][\p{L}\p{N} _.-]{0,59}$/u.test(v.name)) throw new StoreError('bad-name', 'A variation needs a name of up to 60 letters, digits, spaces, dots, - and _.');
  return locked(folder, () => {
    const all = readVariations(folder);
    if (all.some((o) => o.name === v.name)) throw new StoreError('exists', `There is already a variation '${v.name}'.`);
    const made = { ...v, at: new Date().toISOString() };
    writeWhole(file(folder), JSON.stringify([...all, made], null, 1));
    return made;
  });
}
