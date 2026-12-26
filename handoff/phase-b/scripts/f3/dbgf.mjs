import { readFileSync, writeFileSync } from 'node:fs';
const f='C:/Users/lokes/AppData/Local/Temp/claude/s/622419409127/scratchpad/f3/dbg/blade.ts';
let t=readFileSync(f,'utf8');
t=t.replace("const { x, z, a } = out, dw", "{ const s = new Error().stack!, k = ['height','spare','clears','buildLattice','measureStretch'].find((n) => s.includes(n)) ?? 'other'; ((globalThis as any).F ??= {})[k] = ((globalThis as any).F[k] ?? 0) + 1; }\n  const { x, z, a } = out, dw");
writeFileSync(f,t);
