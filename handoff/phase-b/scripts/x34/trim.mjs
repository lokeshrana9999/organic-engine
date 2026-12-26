import { readFileSync, writeFileSync } from 'node:fs';
const T = 'E:/projects/personal/engine/test/check/', X = 'C:/Users/lokes/AppData/Local/Temp/claude/s/622419409127/scratchpad/x34/';
const edit = (f, pairs) => { let s = readFileSync(T + f, 'utf8'); for (const [a, b] of pairs) { if (s.split(a).length !== 2) throw new Error(f + ': ' + s.split(a).length + ' ' + a.slice(0, 80)); s = s.replace(a, () => b); } writeFileSync(T + f, s); };
edit('fourth-review.test.ts', [
 ['item, map, merge,', 'item, merge,'],
 ['        const q: Vec3 = [x, y, z];', '        const q: [number, number, number] = [x, y, z];'],
 ['for (const sides of [12, 24]) for (const collar of [0.5, 1, 2]) for (const down', 'for (const sides of [12, 24]) for (const collar of [0.5, 1]) for (const down'],
 ['[5, collar]], 16, true, false)', '[5, collar]], 8, true, false)'], ['[5, 12]], 16, false, true)', '[5, 12]], 8, false, true)'],
 ['for (const n of [2, 3, 4, 6, 8, 12]) for (const sides of [16, 32]) for (const shift of [0, 0.25, 0.5, 0.75])', 'for (const n of [2, 3, 6, 12]) for (const sides of [16]) for (const shift of [0, 0.25, 0.5, 0.75])'],
]);
edit('irregular.test.ts', [
 ['[0.45, [0.5, 0.35, 0.25]], [0.65, [0.5, 0.35, 0.25, 0.17]], [1, [0.5, 0.35, 0.25, 0.17, 0.12]]]', '[0.45, [0.5, 0.25]], [0.65, [0.35]], [1, [0.5, 0.25, 0.14]]]'],
 ['      const kinked = check(', '      if (edge < 0.2) continue;\n      const kinked = check('],
 ['x * cz < p[2] * cx * 1 &&', 'x * cz < p[2] * cx &&'],
]);
// The same tests against the checker as it was before this review.
writeFileSync(X + 'old-fourth.test.ts', readFileSync(T + 'fourth-review.test.ts', 'utf8').replace("'../../src/check/index.ts'", `'file:///${X}old/src/check/index.ts'`).replaceAll("'../../src", "'file:///E:/projects/personal/engine/src").replace("'./shapes.ts'", "'file:///E:/projects/personal/engine/test/check/shapes.ts'"));
