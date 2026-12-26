import { readFileSync, writeFileSync } from 'node:fs';
const R = 'E:/projects/personal/engine/src/check/';
const edit = (f, pairs) => { let s = readFileSync(R + f, 'utf8'); for (const [a, b] of pairs) { if (s.split(a).length !== 2) throw new Error(f + ': ' + s.split(a).length + ' ' + a.slice(0, 80)); s = s.replace(a, () => b); } return () => writeFileSync(R + f, s); };
edit('crease.ts', [
 ["<= REACH * fit.angle) return fit;", "<= Math.max(ROUND, fit.angle)) return fit;"],
 ["/** The patch on one side may turn so many times the crease it finds, about the direction of the edge. */\nconst REACH = 2.2;",
  "/** The patch on one side may turn this much about the direction of the edge, in degrees, or as much as the crease it finds. */\nconst ROUND = 30;"],
])();
edit('join.ts', [
 ["    const creased = looked.filter((x) => sure(x.crease)), open = looked.filter((x) => unsure(x.crease));",
  "    const all = looked.filter((x) => sure(x.crease)), creased = chained(all, [], Math.min(COMPANY, seam.length));\n    const open = looked.filter((x) => unsure(x.crease) || (sure(x.crease) && !creased.includes(x)));"],
 ["function chained<T extends { edge: SeamEdge }>(faint: readonly T[], plain: readonly T[]): T[] {", "function chained<T extends { edge: SeamEdge }>(faint: readonly T[], plain: readonly T[], least = CHAIN): T[] {"],
 [">= CHAIN);\n}", ">= least);\n}"],
 ["const CHAIN = 3;", "const CHAIN = 3;\n/**\n * A crease is a line. Among the many edges near a join a few always read as creased by chance, so fewer than this\n * hanging together leave the question open.\n */\nconst COMPANY = 6;"],
])();
