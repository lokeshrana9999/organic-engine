// Traces the join item on shapes that should be valid.
import { readFileSync, writeFileSync } from 'node:fs';
const S = 'C:/Users/lokes/AppData/Local/Temp/claude/s/622419409127/scratchpad/x34/';
const { check } = await import('file:///' + S + 'dbg/src/check/index.ts');
const f3 = (p: any) => p.map((x: number) => x.toFixed(3)).join();
let n = 0;
(globalThis as any).trace = (d: any) => {
  const o = d.out; if (!o || o.angle + o.error <= 5 || n++ > +(process.argv[3] ?? 6)) return;
  console.log('edge', f3(d.m.P[d.edge.p]), '->', f3(d.m.P[d.edge.q]), 'fold', d.fold.toFixed(1), 'read', d.crease.angle.toFixed(1), d.crease.error.toFixed(1), 'out', o.angle.toFixed(1), o.error.toFixed(1), 'runs', d.runs, d.claims.join(), d.blended.join(), 'lines', JSON.stringify(d.lines().map((l: any) => [l.fold.toFixed(1), f3(d.m.P[l.x.p])])));
};
(globalThis as any).tried = (s: any, what: string) => { n = 0; const r = check(s); console.log(what, r.valid, r.items.find((i: any) => i.name === 'join').issues.map((i: any) => [i.code, i.observed].join()).join(' ')); return r; };
// The tests' own shapes: the file is run with its `check` swapped for the traced one, one test only.
let t = readFileSync('E:/projects/personal/engine/test/check/' + process.argv[2].split(':')[0], 'utf8').replaceAll("'../../src/check/index.ts'", `'file:///${S}dbg/src/check/index.ts'`).replaceAll("from '../../", "from 'file:///E:/projects/personal/engine/").replaceAll("from '../", "from 'file:///E:/projects/personal/engine/test/").replaceAll("from './", "from 'file:///E:/projects/personal/engine/test/check/");
writeFileSync(S + 'dbg-test.ts', t);
await import('file:///' + S + 'dbg-test.ts');
