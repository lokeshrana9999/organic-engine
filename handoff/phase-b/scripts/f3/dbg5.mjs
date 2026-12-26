import { readFileSync, writeFileSync } from 'node:fs';
const f='C:/Users/lokes/AppData/Local/Temp/claude/s/622419409127/scratchpad/f3/dbg/measure.ts';
let t=readFileSync(f,'utf8');
t=t.replace("for (let k = 0; k < 16; k++) {\n        const m = (lo + hi) / 2;\n        if (m >= over", "globalThis.H ??= {}; { const q = Math.round(Math.log2((over-under)/(hi-lo))); globalThis.H[q]=(globalThis.H[q]??0)+1; if ((globalThis.C=(globalThis.C??0)+1)%700===0) console.log(lo,hi,under,over,(over-under)/(hi-lo), failed, seenRoom[failed]-need); }\n      for (let k = 0; k < 16; k++) {\n        const m = (lo + hi) / 2;\n        if (m >= over");
writeFileSync(f,t);
