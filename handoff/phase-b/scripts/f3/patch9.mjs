import { readFileSync, writeFileSync } from 'node:fs';
const file = 'E:/projects/personal/engine/src/solvers/leaf/obstacle.ts';
let t = readFileSync(file, 'utf8');
const swap = (a, b) => { const n = t.split(a).length - 1; if (n !== 1) throw new Error(`${n} matches: ${a.slice(0, 80)}`); t = t.replace(a, () => b); };
swap(`            if (!(height <= RISE)) least = Math.min(least, toRing(p[0], p[1], p[2], j) - piece[k + 11]);`, `            if (height <= RISE) continue;
            const away = toRing(p[0], p[1], p[2], j);
            if (!(height <= RISE + SLANT * away)) least = Math.min(least, away - piece[k + 11]);`);
swap(`/** A piece counts as standing out past a tangent plane from this height on, mm. */
const RISE = 5e-3;`, `/**
 * A piece counts as standing out past a tangent plane from this height on, mm, plus this share of the way to it:
 * a hollow as shallow as that is seen by whoever compares the closest points of a few places.
 */
const RISE = 5e-3;
const SLANT = 0.01;`);
writeFileSync(file, t);
