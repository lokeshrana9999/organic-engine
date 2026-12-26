// node dbgj3.mjs <seed>: every edge near the crease of one J3 case, as the traced checker reads it.
import { readFileSync, writeFileSync } from 'node:fs';
const S = 'file:///C:/Users/lokes/AppData/Local/Temp/claude/s/622419409127/scratchpad/x34/', seed = process.argv[2];
let c = readFileSync('dbg/src/check/crease.ts', 'utf8');
if (!c.includes('__r')) {
  c = c.replace('export function creaseAt(', 'export function creaseAt(m: any, edge: any, mark: any, blur: any, z: any): Crease { (globalThis as any).ends = []; const __r = creaseAt0(m, edge, mark, blur, z); (__r as any).ends = (globalThis as any).ends; return __r; }\nfunction creaseAt0(')
    .replace('    if (here.angle + here.error <= mark) smoothEnd = true;', "    if (here.angle + here.error <= mark) smoothEnd = true;\n    (globalThis as any).ends.push([here.angle.toFixed(1), here.error.toFixed(1), here.grid, here.loose].join('/'));")
    .replace('  const seen = beside(m, edge, along, outward, blur);', '  const seen = beside(m, edge, along, outward, blur); (globalThis as any).ends.push(JSON.stringify(seen));');
  writeFileSync('dbg/src/check/crease.ts', c);
}
let t = readFileSync('../r4/more.ts', 'utf8').split('// C6:')[0].replaceAll('E:/projects/personal/engine/src/check/index.ts', S.slice(8) + 'dbg/src/check/index.ts').replace('seed <= 1500', `seed <= ${seed}`).replace('let seed = 1;', `let seed = ${seed};`);
if (!t.includes('dbg/src')) t = t.replace(/const \{ check \} = await import\([^)]*\)/, `const { check } = await import('${S}dbg/src/check/index.ts')`);
writeFileSync('dbg-j3.ts', t);
const f3 = (p) => p.map((x) => x.toFixed(2)).join();
globalThis.trace = (d) => { const o = d.out, z = d.m.P[d.edge.p][2], w = d.m.P[d.edge.q][2]; if (d.fold && Math.abs(d.fold) > 5) console.log(f3(d.m.P[d.edge.p]), '->', f3(d.m.P[d.edge.q]), 'fold', d.fold.toFixed(1), 'read', d.crease.angle.toFixed(1), d.crease.error.toFixed(1), 'out', o && o.angle.toFixed(1) + ' ' + o.error.toFixed(1), 'slant', d.runs, d.claims.join(), d.crease.ends?.join(' ')); };
await import(S + 'dbg-j3.ts');
