import { readFileSync, writeFileSync } from 'node:fs';
let t = readFileSync('truth.ts', 'utf8');
t = t.replace("try { on = carrierObstacle(c); }", "try { const t0 = performance.now(); on = carrierObstacle(c); console.log(seed, kind, 'build', (performance.now() - t0).toFixed(0), 'ms', JSON.stringify(on.table)); }").replace("q < 60", "q < 0");
writeFileSync('build.ts', t);
