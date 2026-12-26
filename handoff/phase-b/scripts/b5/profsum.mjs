// Self time by function of a .cpuprofile
import { readdirSync, readFileSync } from 'node:fs';
const f = readdirSync('prof').filter((x) => x.endsWith('.cpuprofile')).sort().pop(), p = JSON.parse(readFileSync('prof/' + f));
const id = new Map(p.nodes.map((n) => [n.id, n])), t = new Map(); let all = 0;
p.samples.forEach((s, i) => { const n = id.get(s), k = `${n.callFrame.functionName}@${n.callFrame.url.split('/').pop()}:${n.callFrame.lineNumber + 1}`; t.set(k, (t.get(k) ?? 0) + p.timeDeltas[i]); all += p.timeDeltas[i]; });
for (const [k, v] of [...t].sort((a, b) => b[1] - a[1]).slice(0, 16)) console.log((v / 1000).toFixed(0).padStart(7), 'ms', (100 * v / all).toFixed(1) + '%', k);
