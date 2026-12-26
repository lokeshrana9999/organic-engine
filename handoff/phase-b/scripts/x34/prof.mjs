import { readFileSync, readdirSync } from 'node:fs';
const f = readdirSync('prof').map((x) => 'prof/' + x).at(-1), p = JSON.parse(readFileSync(f)), self = {}, dt = p.timeDeltas, by = new Map(p.nodes.map((n) => [n.id, n]));
p.samples.forEach((id, i) => { const n = by.get(id).callFrame, k = n.functionName + ' ' + n.url.split('/').pop() + ':' + n.lineNumber; self[k] = (self[k] ?? 0) + dt[i] / 1000; });
for (const [k, v] of Object.entries(self).sort((a, b) => b[1] - a[1]).slice(0, 14)) console.log(v.toFixed(0), k);
