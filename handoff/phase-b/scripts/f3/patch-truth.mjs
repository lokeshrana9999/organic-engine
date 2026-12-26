import { readFileSync, writeFileSync } from 'node:fs';
const f = 'C:/Users/lokes/AppData/Local/Temp/claude/s/622419409127/scratchpad/f3/truth.ts';
let t = readFileSync(f, 'utf8');
t = t.replace(`{ short++; k[4]++; }`, `{ const a = on.address(p), s = c.evaluate(a.chart, a.u, a.v).point; if (Math.abs(Math.hypot(s[0] - p[0], s[1] - p[1], s[2] - p[2]) - Math.abs(said)) > 1e-5) { short++; k[4]++; } else better++; }`);
t = t.replace(`let time = 0;`, `let time = 0, better = 0;`).replace(`wrongSide, short,`, `wrongSide, short, better,`);
writeFileSync(f, t);
