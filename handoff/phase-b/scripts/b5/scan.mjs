// Status per opening of every case the verifier ran, from its saved lines.
import { readdirSync, readFileSync } from 'node:fs';
const dir = process.argv[2] ?? '../vb3', by = new Map();
for (const f of readdirSync(dir)) if (/^(attack|marks)/.test(f)) for (const l of readFileSync(`${dir}/${f}`, 'utf8').split('\n')) {
  if (!l.startsWith('{')) continue;
  const r = JSON.parse(l), k = r.name; if (!by.has(k)) by.set(k, []);
  by.get(k).push(r.refused ? `refused ${r.refused}` : `${r.o}:${r.status === 'ok' ? 'ok' : r.status + '[' + r.codes.map((c) => c.split(':')[0]) + ']'}/${r.checker ?? r.checkErr?.slice(0, 20)}/${r.growth}%/bare ${r.bare}${r.room ? '/' + r.room : ''}`);
}
for (const [k, v] of by) console.log(k.padEnd(28), v.join('  '));
