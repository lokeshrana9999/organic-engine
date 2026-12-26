import { spawn } from 'node:child_process';
import { openSync } from 'node:fs';
const J = [['zero.ts'], ['planted.ts'], ['det.ts'], ...[0, 1, 2, 3, 4, 5].map((i) => ['marks.ts', String(i), '6']),
  ...'mustfail low low2 ridgesA ridgesB cones front amp one clear dir hold res size engraved study2'.split(' ').map((s) => ['attack.ts', s]),
  ...Array.from({ length: 12 }, (_, i) => ['attack.ts', `f${2 * i},f${2 * i + 1}`])];
let k = 0;
const next = () => {
  if (k >= J.length) return;
  const j = J[k++], f = openSync(j.join('-').replace('.ts', '') + '.txt', 'w'), p = spawn('node', j, { stdio: ['ignore', f, f] });
  p.on('exit', (c) => { console.log(j.join(' '), 'exit', c); next(); });
};
for (let i = 0; i < 9; i++) next();
