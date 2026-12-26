import { readFileSync, writeFileSync } from 'node:fs';
const file = 'E:/projects/personal/engine/src/solvers/leaf/obstacle.ts';
let t = readFileSync(file, 'utf8');
const swap = (a, b) => { const n = t.split(a).length - 1; if (n !== 1) throw new Error(`${n} matches: ${a.slice(0, 80)}`); t = t.replace(a, () => b); };
swap(`    rough[i] = Number(Math.max(...hollow) > HOLLOW || (thin > 0.5 * widest && Math.max(...whole) > SHARP));`, `    rough[i] = Math.max(...hollow) > STANDS || (thin > 0.5 * widest && Math.max(...whole) > SHARP) ? 2 : Math.max(...hollow) > HOLLOW ? 1 : 0;`);
swap(`  const rough = new Uint8Array(SEEDS), first`, `  // 0 smooth, 1 a shallow hollow, 2 steep enough to stand out from the surface beside it.
  const rough = new Uint8Array(SEEDS), first`);
swap(`const roughAt = (v: number): boolean => rough[Math.min(SEEDS - 1, Math.floor(v * SEEDS))] === 1;`, `const roughAt = (v: number, from = 1): boolean => rough[Math.min(SEEDS - 1, Math.floor(v * SEEDS))] >= from;`);
swap(`        if (rough[i]) {
          for`, `        if (rough[i] === 2) {
          for`);
swap(`        // A search that ends in the closest point has found nothing else, and rough stretches have their own turn.
        if (!roughAt(place) &&`, `        // A search that ends in the closest point has found nothing else, and steep stretches have their own turn.
        if (!roughAt(place, 2) &&`);
swap(`const HOLLOW = 0.04;
`, `const HOLLOW = 0.04;
const STANDS = 0.1;
`);
swap(`/** A stretch between two starts is rough when its surface turns outwards, or turns at all, by more than this, radians. */`, `/** A stretch between two starts is rough when its surface turns outwards, or turns at all, by more than HOLLOW or SHARP, radians. */`);
writeFileSync(file, t);
