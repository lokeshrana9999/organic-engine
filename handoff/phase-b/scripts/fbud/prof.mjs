import { readFileSync, readdirSync } from 'node:fs';
const f = readdirSync(process.argv[2]).map((x) => process.argv[2] + '/' + x).pop(), p = JSON.parse(readFileSync(f)), self = new Map(), by = new Map(p.nodes.map((n) => [n.id, n]));
let all = 0;
p.samples.forEach((id, i) => { const n = by.get(id), k = n.callFrame.functionName + ' ' + n.callFrame.url.split('/').pop(), d = p.timeDeltas[i]; all += d; self.set(k, (self.get(k) ?? 0) + d); });
console.log(Math.round(all / 1e3), 'ms'); for (const [k, v] of [...self].sort((a, b) => b[1] - a[1]).slice(0, 14)) console.log((v / 1e3).toFixed(0), k);
