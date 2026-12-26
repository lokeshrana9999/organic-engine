import { readFileSync, writeFileSync } from 'node:fs';
const f = 'C:/Users/lokes/AppData/Local/Temp/claude/s/622419409127/scratchpad/f3/truth.ts';
let t = readFileSync(f, 'utf8');
t = t.replace("marks ${marks.slice(0, 3)}`)", "marks ${marks} radii ${rad.map((q) => q[1].toFixed(2))}, p ${p}, foot ${JSON.stringify(on.address(p))}, real ${u} ${w}`)");
writeFileSync(f, t);
