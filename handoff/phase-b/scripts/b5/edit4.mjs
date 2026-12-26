import { readFileSync, writeFileSync } from 'node:fs';
const file = 'E:/projects/personal/engine/src/solvers/bud/petal.ts';
let s = readFileSync(file, 'utf8');
const a = `        // Diagonals lean towards the spine at the tip, so none lies along the outline there.
        if (cols[m] < 0) {`, b = `        // Diagonals run up and outwards, as side veins do: across a narrow vein they would cut its crest into teeth.
        // Next to the edge they lean towards the spine instead, so none lies along the outline.
        const edge = m === 0 || m === nc - 2 || j === nr - 2;
        if (cols[m] < 0 === edge) {`;
if (s.split(a).length !== 2) throw new Error('no match');
writeFileSync(file, s.replace(a, () => b));
