import { readFileSync, writeFileSync } from 'node:fs';
const p = 'E:/projects/personal/engine/research/05-experiment-bud.md';
let t = readFileSync(p, 'utf8');
for (const [a, b] of [
  ['Every row marked ok was called valid by the checker, with 0 crossings.', 'Every row with a gap was called valid by the checker, with 0 crossings.'],
  ['**Cause.** Every rule', '**Cause** (read from the code and borne out by the fix, not isolated in a run of its own). Every rule'],
  ["5.3 to 12 s a pose for the study's veins on a machine", "4.2 to 15.8 s a pose for the study's veins (table below) on a machine"],
]) { if (t.split(a).length !== 2) throw new Error(a); t = t.replace(a, () => b); }
writeFileSync(p, t);
console.log('ok');
