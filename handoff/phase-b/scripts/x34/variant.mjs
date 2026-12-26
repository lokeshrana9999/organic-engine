import { readFileSync, writeFileSync } from 'node:fs';
const f = 'dbg/src/check/crease.ts'; let s = readFileSync(f, 'utf8'); const v = process.argv[2];
if (v.includes('e')) s = s.replace('if (here.angle + here.error <= mark) smoothEnd = true;', 'if (false) smoothEnd = true;');
if (v.includes('s')) s = s.replace('(seen && (seen.angle <= mark || seen.coarse))', 'false');
if (v.includes('r')) s = s.replace('const ROUND = 30;', 'const ROUND = 60;');
writeFileSync(f, s);
