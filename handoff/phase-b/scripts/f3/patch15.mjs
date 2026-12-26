import { readFileSync, writeFileSync } from 'node:fs';
const file = 'E:/projects/personal/engine/src/solvers/leaf/obstacle.ts';
let t = readFileSync(file, 'utf8');
const swap = (a, b) => { const n = t.split(a).length - 1; if (n !== 1) throw new Error(`${n} matches: ${a.slice(0, 80)}`); t = t.replace(a, () => b); };
swap(`  const PIECES = ends.length - 1;
`, `  // The flank of a ring may run on into the next stretch, and must be judged together with the rest of the ring.
  const steep = rough.slice();
  for (let i = 0; i < SEEDS; i++) if (!rough[i] && (steep[i - 1] || steep[i + 1])) rough[i] = 1;
  const PIECES = ends.length - 1;
`);
writeFileSync(file, t);
