import { readFileSync, writeFileSync } from 'node:fs';
const file = 'E:/projects/personal/engine/src/solvers/leaf/measure.ts';
let t = readFileSync(file, 'utf8');
const cut = (a, b, to) => {
  const i = t.indexOf(a), j = t.indexOf(b, i);
  if (i < 0 || j < 0 || t.indexOf(a, i + 1) >= 0) throw new Error(a);
  t = t.slice(0, i) + to + t.slice(j);
};
cut('/** Halvings that a margin', '/**\n * Two responses of each margin', '');
cut('      const roomAt = (k', '      if (clears(0)) continue;', '');
cut('      const low = lo, high = hi, halve', '      (side > 0 ? margins.liftLeft', `      for (let k = 0; k < 16; k++) {
        const m = (lo + hi) / 2;
        if (clears(sign * m)) hi = m; else lo = m;
      }
`);
writeFileSync(file, t);
