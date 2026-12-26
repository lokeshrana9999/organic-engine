import { readFileSync } from 'node:fs';
const r = (x) => Math.round(x * 10) / 10;
for (const y of readFileSync('logs/only.jsonl', 'utf8').trim().split('\n').slice(-13).map((l) => JSON.parse(l))) { console.log('##', y.name, 'chain', y.chain, y.v); console.log(y.feat.filter((x) => x.alone || x.raw[0] > 60).slice(0, 5).map((x) => `raw ${r(x.raw[0])}/${r(x.raw[1])} plain ${r(x.plain)} near ${r(x.near)} seen ${x.seen?.map((v) => (typeof v === 'number' ? r(v) : v))} sw ${r(x.sw)} grid ${x.grid} alone ${x.alone}`).join('\n')); }
