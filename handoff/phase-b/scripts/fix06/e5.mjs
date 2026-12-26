import { readFileSync, writeFileSync } from 'node:fs';
let t = readFileSync('time3.ts', 'utf8');
t = t.replace("const p =", "import * as O from '../fix06-before/index.ts';\nconst p =").replace("ven: number[] = [];", "ven: number[] = [], was: number[] = [], before = O.carrierObstacle(s.carrier);")
 .replace("L.carrierObstacle(s.carrier); const t2", "O.makeLeaf(spec(i, len, face), before); const t9 = performance.now(); L.carrierObstacle(s.carrier); const t2").replace("obs.push(t2 - t1)", "obs.push(t2 - t9); was.push(t9 - t1)").replace("| obstacle", "| before ${p(was)} | obstacle");
writeFileSync('time4.ts', t);
