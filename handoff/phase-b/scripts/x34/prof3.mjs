// node prof3.mjs <folder>: self time per function of the last cpu profile in it.
import { readFileSync, readdirSync } from 'node:fs';
const d = process.argv[2] + '/', f = readdirSync(d).map((x) => d + x).at(-1), p = JSON.parse(readFileSync(f)), self = {}, by = new Map(p.nodes.map((n) => [n.id, n]));
p.samples.forEach((id, i) => { const n = by.get(id).callFrame, k = n.functionName + ' ' + n.url.split('/').pop() + ':' + n.lineNumber; self[k] = (self[k] ?? 0) + p.timeDeltas[i] / 1000; });
for (const [k, v] of Object.entries(self).sort((a, b) => b[1] - a[1]).slice(0, 16)) console.log(v.toFixed(0), k);
