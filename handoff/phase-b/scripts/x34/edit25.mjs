import { readFileSync, writeFileSync } from 'node:fs';
const R = 'E:/projects/personal/engine/src/check/';
const edit = (f, pairs) => { let s = readFileSync(R + f, 'utf8'); for (const [a, b] of pairs) { if (s.split(a).length !== 2) throw new Error(f + ': ' + s.split(a).length + ' ' + a.slice(0, 80)); s = s.replace(a, () => b); } return () => writeFileSync(R + f, s); };
const a = edit('prepare.ts', [
 ["import { buildBvh, triangleBoxes } from", "import { triangleBoxes } from"],
 ['bvh: buildBvh(boxes) as Bvh', 'bvh: buildTree(boxes)'],
 ['bvh: buildBvh(own) as Bvh', 'bvh: buildTree(own)'],
 ['    // No float normal is just as unusable as exactly no area.\n    if (!(l > 0) || isDegenerate(a, b, c)) degenerate[t] = 1;', '    // Exactly no area shows as 0 in all three projections. No float normal is just as unusable.\n    if (!(l > 0) || s === 0) degenerate[t] = 1;'],
]);
const b = edit('crossings.ts', [
 ["import { selfPairs } from '../../vendor/study/gasket/inspect/bvh.js';\n", ''],
 ['selfPairs(m.tree().bvh, NEAR_MM)', 'pairsOf(m.tree().bvh, NEAR_MM)'],
 ["} from './prepare.ts';\n", "} from './prepare.ts';\nimport { pairsOf } from './tree.ts';\n"],
]);
a(); b();
let s = readFileSync(R + 'prepare.ts', 'utf8');
console.log(s.slice(0, 1500));
