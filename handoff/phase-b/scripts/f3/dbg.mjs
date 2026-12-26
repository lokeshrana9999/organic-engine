import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
const d='C:/Users/lokes/AppData/Local/Temp/claude/s/622419409127/scratchpad/f3/dbg/';
let t = readFileSync(d+'obstacle.ts','utf8');
t = t.replace("if (doubt < got || got > floor + SETTLED) return NaN;", "if (doubt < got || got > floor + SETTLED) { console.log('nan', {from,to,rough:rough[from],doubt,got,floor}); return NaN; }");
t = t.replace("{ if (low < doubt) doubt = low; continue; }", "{ console.log('fail piece', j, ends[j], ends[j+1], 'd', d, 'low', low, 'at', place, Math.hypot(px-X,py-Y,pz-Z)); for (let q=-4;q<=4;q++) { const v=ends[j]+(ends[j+1]-ends[j])*(q+0.5); const s=visit(px,py,pz,v); console.log('   ', v, s, Math.hypot(px-X,py-Y,pz-Z)); } if (low < doubt) doubt = low; continue; }");
t = t.replace("  let facetError = 0;", "  console.log('rough', [...rough].join(''), 'pieces', PIECES, 'cells', cells, 'seeds', SEEDS);\n  let facetError = 0;");
writeFileSync(d+'obstacle.ts', t);
