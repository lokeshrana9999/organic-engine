import { readFileSync } from 'node:fs';
for (const f of ['SI', 'SF']) { const r = readFileSync(`logs/${f}.jsonl`, 'utf8').trim().split('\n').map((l) => JSON.parse(l));
 for (const k of [0, 8, 12]) { const x = r.filter((y) => y.kink === k), q = (g) => { const l = x.map(g).sort((a, b) => a - b); return [0, .1, .5, .9, .97, 1].map((p) => +l[Math.min(l.length - 1, Math.floor(p * l.length))].toFixed(2)).join(' '); };
  console.log(f, 'kink', k, 'n', x.length, '| share', q((y) => y.hit / y.seam), '| hit', q((y) => y.hit), '| chain', q((y) => y.chain), '| all', q((y) => y.all)); }
 if (f === 'SI') for (const y of r.filter((y) => y.kink && +y.name.split(' ')[3] <= 0.9)) if (y.chain < 6) console.log(y.name, y.kink, y.hit, y.seam, y.chain, y.v); }
