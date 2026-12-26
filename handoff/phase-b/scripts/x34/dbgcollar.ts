// What every edge that is not smooth reads, on a collar of narrow rows and on the coarsest fillets of flare.ts.
import { readFileSync, writeFileSync } from 'node:fs';
const S = 'C:/Users/lokes/AppData/Local/Temp/claude/s/622419409127/scratchpad/x34/', E = 'file:///E:/projects/personal/engine/';
let c = readFileSync(S + 'dbg/src/check/crease.ts', 'utf8');
if (!c.includes('__r')) {
  c = c.replace('export function creaseAt(', 'export function creaseAt(m: any, edge: any, mark: any, blur: any, z: any): Crease { (globalThis as any).ends = []; const __r = creaseAt0(m, edge, mark, blur, z); (__r as any).ends = (globalThis as any).ends; return __r; }\nfunction creaseAt0(')
    .replace("    if (here.angle + here.error <= mark) smoothEnd = true;", "    if (here.angle + here.error <= mark) smoothEnd = true;\n    (globalThis as any).ends.push([here.angle.toFixed(1), here.error.toFixed(1), here.grid, here.loose].join('/'));")
    .replace("  if (!wide) {", "  (globalThis as any).ends.push('wide', wide, 'plain', plain.toFixed(1), 'turned', turned.toFixed(1), 'between', acrossNarrow(m, edge, along, outward, blur)?.toFixed(1), 'seen', JSON.stringify(beside(m, edge, along, outward, blur)), 'usual', usualTurn(m, edge, along, blur).toFixed(1));\n  if (!wide) {");
  writeFileSync(S + 'dbg/src/check/crease.ts', c);
}
const f3 = (p: any) => p.map((x: number) => x.toFixed(2)).join();
let n = 0;
(globalThis as any).trace = (d: any) => { const o = d.crease; if (o.angle + o.error <= 5 || n++ > 5) return; console.log('  ', f3(d.m.P[d.edge.p]), '->', f3(d.m.P[d.edge.q]), 'fold', d.fold.toFixed(1), 'read', o.angle.toFixed(1), o.error.toFixed(1), o.grid, (o as any).ends?.join(' ')); };
const { check } = await import('file:///' + S + 'dbg/src/check/index.ts');
let t = readFileSync('E:/projects/personal/engine/test/check/near-misses.test.ts', 'utf8').replace(/^test\(/gm, '(() => {})(').replaceAll("'../../src/check/index.ts'", `'file:///${S}dbg/src/check/index.ts'`).replaceAll("from '../../", `from '${E}`).replaceAll("from '../", `from '${E}test/`).replaceAll("from './", `from '${E}test/check/`).replace('function collared', 'export function collared');
writeFileSync(S + 'dbg-near.ts', t);
const { collared } = await import('file:///' + S + 'dbg-near.ts');
if (process.argv[2] === 'collar') for (const [a, b, o] of [[0.2, 3, 0], [0.2, 2, 0], [0.05, 3, 0]]) { n = 0; const r = check(collared(a, b, o)); console.log(a, b, o, r.items.find((i: any) => i.name === 'join').issues.map((i: any) => i.code + ' ' + i.message)); }
else { const src = readFileSync(S + '../r4/flare.ts', 'utf8').replace("R + 'src/check/index.ts'", `'file:///${S}dbg/src/check/index.ts'`).replace('[1, 2, 3, 4, 6, 8, 12, 16]', process.argv[3]).replace('[.3, .45, .65, 1]', process.argv[4]).replace('  const c = check(s)', '  (globalThis as any).reset(n, sides, shift); const c = check(s)'); (globalThis as any).reset = (...x: any[]) => { n = 0; console.log(...x); }; writeFileSync(S + 'dbg-flare.ts', src); await import('file:///' + S + 'dbg-flare.ts'); }
