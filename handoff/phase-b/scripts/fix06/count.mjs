import { readFileSync, writeFileSync } from 'node:fs';
let t = readFileSync('prof.ts', 'utf8');
t = t.replace('let foot = 0', "const by: any = {}, who = (n: string) => { const f = new Error().stack!.split('\\n').slice(3, 7).map((x) => x.trim().split(' ')[1]).filter((x) => !x.startsWith('file')).join('<'); by[n + ' ' + f] = (by[n + ' ' + f] ?? 0) + 1; };\nlet foot = 0")
 .replace('{ foot++;', "{ foot++; who('foot');").replace('{ clearance++;', "{ clearance++; who('clr');").replace('for (let i = 0; i < 200', "console.log(by);\nif (0) for (let i = 0; i < 200");
writeFileSync('count.ts', t);
