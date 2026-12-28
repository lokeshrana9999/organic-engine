// Which checker gave a verdict: a hash of everything a verdict can depend on besides the mesh. It covers the files of this
// folder, all they import from the vendored inspection code, and the pass marks. A verdict of another version is out of date.
import { createHash } from 'node:crypto';
import { readFileSync, readdirSync } from 'node:fs';
import { MARKS, MAX_COORDINATE_MM, NO_CHART } from '../contract/types.ts';

const HERE = new URL('./', import.meta.url), ROOT = new URL('../../', HERE);
/** Reads a file of the checker. Tests give another one to see that a change is noticed. */
export type Reader = (file: URL) => string;
const read: Reader = (file) => readFileSync(file, 'utf8');

/** The files the version covers, as paths from the root of the project, in order. */
export function versionFiles(reader: Reader = read): string[] {
  const seen = new Set<string>(), queue = readdirSync(HERE, { recursive: true, encoding: 'utf8' }).filter((f) => f.endsWith('.ts')).map((f) => new URL(f.replaceAll('\\', '/'), HERE).href);
  while (queue.length) {
    const file = queue.pop()!;
    if (seen.has(file)) continue;
    seen.add(file);
    for (const [, name] of reader(new URL(file)).matchAll(/\b(?:from|import)\s*\(?\s*['"](\.[^'"]+)['"]/g)) {
      const to = new URL(name, file).href;
      // The contract is mostly words about other things; what a verdict takes from it are its few numbers, see `marks` below.
      if (to.startsWith(new URL('vendor/', ROOT).href)) queue.push(to);
    }
  }
  return [...seen].map((f) => f.slice(ROOT.href.length)).sort();
}

/** Twelve letters and digits. The same on every system: the ends of lines are not counted. */
export function checkerVersion(reader: Reader = read, marks: object = { ...MARKS, MAX_COORDINATE_MM, NO_CHART }): string {
  const hash = createHash('sha256').update(JSON.stringify(marks));
  for (const file of versionFiles(reader)) hash.update(`\n${file}\n`).update(reader(new URL(file, ROOT)).replaceAll('\r\n', '\n'));
  return hash.digest('hex').slice(0, 12);
}
