import { readFileSync, writeFileSync } from 'node:fs';
const S = 'C:/Users/lokes/AppData/Local/Temp/claude/s/622419409127/scratchpad/x34/';
const f3 = (p: any) => p.map((x: number) => x.toFixed(2)).join();
(globalThis as any).trace = (d: any) => { const o = d.out; if (!o || o.angle + o.error <= 5) return;
  console.log('edge', f3(d.m.P[d.edge.p]), '->', f3(d.m.P[d.edge.q]), 'fold', d.fold.toFixed(1), 'read', d.crease.angle.toFixed(1), d.crease.error.toFixed(1), 'runs', d.runs, d.claims.join(), JSON.stringify(d.lines().map((l: any) => l.fold.toFixed(1)))); };
writeFileSync(S + 'dbgsl1.ts', readFileSync(S + 'dbgsl0.ts', 'utf8').replace('file:///E:/projects/personal/engine/src/check/index.ts', 'file:///' + S + 'dbg/src/check/index.ts'));
await import('file:///' + S + 'dbgsl1.ts');
