// Small answers that took long to find, such as how far a flower's petals must give way to close. They lie in the asset's own
// cache folder, for other threads and for after a restart. An answer only says what the search would find again, so it goes by
// everything the search depends on: the question and the engine's code. Whatever is made from it is judged like anything else.
import { createHash } from 'node:crypto';
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { writeWhole } from '../store/files.ts';

let folder: string | undefined;
/** Where answers are kept from now on in this thread. Nowhere without a folder. */
export function keepAnswersIn(place?: string): void { folder = place; }

/** Changes whenever any file of the engine does. */
let code = '';
function codeHash(): string {
  if (code) return code;
  const hash = createHash('sha256'), root = fileURLToPath(new URL('../..', import.meta.url));
  const walk = (at: string): void => {
    for (const name of readdirSync(at).sort()) {
      const file = join(at, name);
      if (statSync(file).isDirectory()) walk(file);
      else if (/\.(ts|js|json|wasm)$/.test(name)) hash.update(`${name}\n`).update(readFileSync(file));
    }
  };
  for (const part of ['src', 'vendor']) walk(join(root, part));
  return (code = hash.digest('hex'));
}

/** The answer kept for a question, or a new one. `good` says whether something read from disk is an answer at all. */
export function answered<T>(question: unknown, good: (x: unknown) => x is T, find: () => T): T {
  if (!folder) return find();
  const file = join(folder, `${createHash('sha256').update(codeHash()).update(JSON.stringify(question)).digest('hex')}.answer`);
  if (existsSync(file)) try {
    const { answer } = JSON.parse(readFileSync(file, 'utf8')) as { answer: unknown };
    if (good(answer)) return answer;
  } catch { /* not whole: found again and written over */ }
  const answer = find();
  // Only saves time: a full disk or a folder that is gone must not stop a build.
  try { writeWhole(file, JSON.stringify({ answer })); } catch { /* found again next time */ }
  return answer;
}
