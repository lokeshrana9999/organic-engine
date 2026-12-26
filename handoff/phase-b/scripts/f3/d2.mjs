import { readFileSync, writeFileSync } from 'node:fs';
let t = readFileSync('truth.ts', 'utf8');
t = t.replace("marks ${marks}", "TABLE ${JSON.stringify(on.table)} CHECK ${(() => { const a = on.address(p), f = on.foot(p), s = c.evaluate('side', a.u, a.v); const o = [0,1,2].map((d) => p[d] - s.point[d]); const d = Math.hypot(...o); return JSON.stringify({ d, cos: o.reduce((x, y, k) => x + y * s.normal[k], 0) / d, foot: f, s }); })()} marks ${marks}");
writeFileSync('truth2.ts', t);
