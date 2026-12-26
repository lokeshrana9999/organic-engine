// Copies the old bud solver and makes fit.ts print each pass: who asks for how much. node trace.mjs <kind> <amplitude>
import { cpSync, readFileSync, writeFileSync } from 'node:fs';
const root = 'E:/projects/personal/engine/src/';
cpSync('bud-src-before', 'trace/solvers/bud', { recursive: true });
for (const d of ['contract', 'carriers', 'mesh', 'math']) cpSync(root + d, 'trace/' + d, { recursive: true });
const f = 'trace/solvers/bud/fit.ts';
let s = readFileSync(f, 'utf8');
const put = (a, b) => { if (!s.includes(a)) throw new Error(a); s = s.replace(a, b); };
put('let w = 0;\n      rg.D2.fill(0); rg.E2.fill(0);', 'let w = 0; let T: any = {};\n      rg.D2.fill(0); rg.E2.fill(0);');
put('w = slopeDemand(rg);', 'w = slopeDemand(rg); T.slope = w;');
put('if (rg.pads) w = Math.max(w, reliefDemand(rg));', 'if (rg.pads) { const x = reliefDemand(rg); T.relief = x; w = Math.max(w, x); }');
put('axisDemand(rg, found);', 'axisDemand(rg, found); T.axis = d;');
put('d = Math.max(d, nestingDemand(rg, rings[q], found, false));', '{ const x = nestingDemand(rg, rings[q], found, false); T.nest = Math.max(T.nest ?? 0, x); d = Math.max(d, x); }');
put('measured++;', 'measured++; T.gap = rg.tight.amount;');
put('found.passes++;\n    }\n    if (!done)', `found.passes++;
      let push = 0, S = 0; for (let q = 0; q < rg.h.length; q++) { push = Math.max(push, Math.abs(rg.h[q] - rg.S[q] - rg.alone[q])); S = Math.max(S, Math.abs(rg.S[q])); }
      console.log(rg.id, it, JSON.stringify(T, (_, v) => typeof v === 'number' ? +v.toFixed(3) : v), 'maxE', Math.max(...rg.E).toFixed(2), 'maxD', Math.max(...rg.D).toFixed(2), 'push', push.toFixed(2), 'S', S.toFixed(2), 'sec', rg.pads ? Math.max(...rg.pads.sec).toFixed(2) : '');
    }
    if (!done)`);
writeFileSync(f, s);
