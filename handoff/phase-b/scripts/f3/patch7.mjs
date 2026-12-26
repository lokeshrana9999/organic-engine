import { readFileSync, writeFileSync } from 'node:fs';
const file = 'E:/projects/personal/engine/src/solvers/leaf/measure.ts';
let t = readFileSync(file, 'utf8');
const swap = (a, b) => { const n = t.split(a).length - 1; if (n !== 1) throw new Error(`${n} matches: ${a.slice(0, 80)}`); t = t.replace(a, () => b); };
swap(`, m = root + (n % 2 ? -narrow : narrow) / 2;`, `, m = over - root > 2 * narrow ? root + narrow : root - narrow;`);
swap(`      for (let n = 0, k = failed, a`, `      // The place that holds the margin back is mostly the same from one station to the next.
      for (let n = 0, k = failed, a`);
swap(`over - under > 2 * narrow; n++`, `over - under > 4 * narrow; n++`);
swap(`      let failed = step;
`, `      let failed = tightest[side > 0 ? 0 : 1];
`);
swap(`      (side > 0 ? margins.liftLeft : margins.liftRight)[i] = hi * half;`, `      tightest[side > 0 ? 0 : 1] = failed;
      (side > 0 ? margins.liftLeft : margins.liftRight)[i] = hi * half;`);
swap(`step = fine ? 1 : 3;
`, `step = fine ? 1 : 3, tightest = [step, step];
`);
swap(`const SECANTS = 6;`, `const SECANTS = 10;`);
writeFileSync(file, t);
