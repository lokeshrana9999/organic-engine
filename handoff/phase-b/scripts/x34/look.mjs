import { readFileSync } from 'node:fs';
const rd = (f) => readFileSync(`logs/${f}.jsonl`, 'utf8').trim().split('\n').map((l) => JSON.parse(l)), L = process.argv[2];
const I = rd('SI-' + L), F = rd('SF-' + L), r = (x) => Math.round(x * 10) / 10;
const show = (y) => y.feat.map((x) => `${x.on ? 'S' : '-'}${x.usual ? 'o' : 'C'} raw ${r(x.raw[0])}/${r(x.raw[1])} plain ${r(x.plain)} near ${r(x.near)} seen ${x.seen?.map((v) => (typeof v === 'number' ? r(v) : v))} sw ${r(x.sw)} end ${x.end} grid ${x.grid}`);
for (const y of I.filter((y) => /ball 10 [03] 0.6|ball 10 0 0.9|torus 10 0 0.6/.test(y.name) && y.kink === 8)) { console.log('##', y.name, y.kink); console.log(show(y).slice(0, 12).join('\n')); }
for (const y of F.filter((y) => y.kink === 0 && y.feat.some((x) => !x.usual)).slice(0, 14)) { console.log('##', y.name, y.kink); console.log(show(y).filter((l) => /^.C/.test(l)).slice(0, 4).join('\n')); }
