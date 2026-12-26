import { readFileSync, readdirSync } from 'node:fs';
for (const f of readdirSync(process.argv[2])) {
  const p = JSON.parse(readFileSync(process.argv[2] + '/' + f, 'utf8')), by = {}, of = new Map(p.nodes.map((n) => [n.id, n.callFrame]));
  let all = 0;
  p.samples.forEach((s, i) => { const c = of.get(s), k = `${c.functionName}:${c.url.split('/').pop()}:${c.lineNumber + 1}`; by[k] = (by[k] ?? 0) + p.timeDeltas[i]; all += p.timeDeltas[i]; });
  console.log(f, (all / 1000).toFixed(0), 'ms');
  for (const [k, v] of Object.entries(by).sort((a, b) => b[1] - a[1]).slice(0, 16)) console.log('  ', ((100 * v) / all).toFixed(1), k);
}
