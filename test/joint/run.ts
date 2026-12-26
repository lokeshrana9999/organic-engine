// Judges one method on every mark of D12 and prints the table for research/04-joint-test.md.
// Usage: node test/joint/run.ts <module> <exported method>
//        node test/joint/run.ts test/joint/bare-union.ts tidyUnion
// Exit code 0 only when every mark is met.
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import type { JoinMethod } from '../../src/join/types.ts';
import { judge, rows } from './judge.ts';

const [file = 'test/joint/bare-union.ts', name = 'bareUnion'] = process.argv.slice(2);
const method = (await import(pathToFileURL(resolve(file)).href))[name] as JoinMethod | undefined;
if (typeof method?.join !== 'function') throw new Error(`${file} exports no join method called '${name}'`);

const j = await judge(method);
console.log(`${j.method}: ${j.met ? 'every mark met' : 'REFUSED'}\n\n${rows(j)}\n`);
for (const c of j.cases) for (const i of c.issues) {
  console.log(`- ${c.joint} at ${c.edge}: ${i.code} (${i.parts.join(', ')}), ${i.observed} against ${i.limit} ${i.unit ?? ''}${i.at ? ` at ${i.at.map((x) => x.toFixed(2)).join(', ')}` : ''}: ${i.message}`);
}
process.exitCode = j.met ? 0 : 1;
