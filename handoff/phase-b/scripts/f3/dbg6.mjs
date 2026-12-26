import { readFileSync, writeFileSync } from 'node:fs';
const f='C:/Users/lokes/AppData/Local/Temp/claude/s/622419409127/scratchpad/f3/dbg/measure.ts';
let t=readFileSync(f,'utf8');
t=t.replace("        // Off the range,", "        if (i > 100 && i < 104) console.log(i, side, 'n',n,'k',k,'a',a,fa,'b',b,fb,'root',root,'range',under,over);\n        // Off the range,");
writeFileSync(f,t);
