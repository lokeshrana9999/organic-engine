import { readFileSync } from 'node:fs';
const I = readFileSync('logs/SI-none.jsonl', 'utf8').trim().split('\n').map((l) => JSON.parse(l)), r = (x) => Math.round(x * 10) / 10;
for (const y of I.filter((y) => y.kink === 12 && +y.name.split(' ')[3] <= 0.9)) { const C = y.feat.filter((x) => !x.usual); if (C.some((x) => x.sw <= 20)) continue;
  console.log(y.name, 'seam', y.seam, 'chain', y.chain, C.length, C.slice(0, 6).map((x) => `${r(x.raw[0])}/${r(x.raw[1])} p${r(x.plain)} n${r(x.near)} sw${r(x.sw)} s${x.seen?.map((v) => typeof v === 'number' ? r(v) : '')} g${x.grid}`).join(' | ')); }
