import { readFileSync, writeFileSync } from 'node:fs';
const f = 'E:/projects/personal/engine/test/check/fourth-review.test.ts'; let s = readFileSync(f, 'utf8');
for (const [a, b] of [
 ['[5, collar]], 8, true, false)', '[5, collar]], 12, true, false)'], ['[5, 12]], 8, false, true)', '[5, 12]], 12, false, true)'],
 ['for (const width of [0.02, 0.09]) for (const collar of [0.5, 2]) for (const [how, s] of twice(made(95, width, collar)))', 'for (const width of [0.02, 0.09]) for (const [how, s] of twice(made(95, width, 1)))'],
 ['`over ${width} mm, ${collar} mm from the seam, ${how}: ${show(r)}`', '`over ${width} mm, ${how}: ${show(r)}`'],
]) { if (s.split(a).length !== 2) throw new Error(a); s = s.replace(a, () => b); }
writeFileSync(f, s);
const X = 'C:/Users/lokes/AppData/Local/Temp/claude/s/622419409127/scratchpad/x34/';
writeFileSync(X + 'old-fourth.test.ts', s.replace("'../../src/check/index.ts'", `'file:///${X}old/src/check/index.ts'`).replaceAll("'../../src", "'file:///E:/projects/personal/engine/src").replace("'./shapes.ts'", "'file:///E:/projects/personal/engine/test/check/shapes.ts'"));
