import { readFileSync, writeFileSync } from 'node:fs';
let s = readFileSync('dbgconv.ts', 'utf8');
s = s.replace(" || !(o.grid || o.angle > 45)", '').replace('n++ >= 5', 'n++ >= 14').replace("'fold', t.fold", "t.edge.p, t.edge.q, 'fold', t.fold"); writeFileSync('dbgtwo.ts', s);
