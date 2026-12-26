import { readFileSync, writeFileSync } from 'node:fs';
const R = 'E:/projects/personal/engine/src/check/';
const edit = (f, pairs) => { let s = readFileSync(R + f, 'utf8'); for (const [a, b] of pairs) { if (s.split(a).length !== 2) throw new Error(f + ': ' + s.split(a).length + ' ' + a.slice(0, 80)); s = s.replace(a, () => b); } return () => writeFileSync(R + f, s); };
edit('crease.ts', [
 ['  const calm = (): boolean => [edge.from', '  const calm = (most = CALM): boolean => [edge.from'],
 ['blur) <= CALM;', 'blur) <= most;'],
 ['alone: (worst.grid && plain <= DRAWN) || plain - more <= mark / 2 || calm() };', 'alone: (worst.grid && plain <= DRAWN) || calm() || (worst.angle - worst.error > 1.5 * mark && plain - more <= mark / 2 && calm(2 * CALM)) };'],
 ['/** A surface that turns no more than this to each side of an edge, in degrees, as far as a patch reaches, is calm. */', '/**\n * A surface that turns no more than this to each side of an edge, in degrees, as far as a patch reaches, is calm. Twice\n * as much will do for a crease well over the mark between two flat strips.\n */'],
])();
edit('join.ts', [['const PLAINLY = 60;', 'const PLAINLY = 95;']])();
