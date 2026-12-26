import { readFileSync, writeFileSync } from 'node:fs';
const R = 'E:/projects/personal/engine/src/check/';
const edit = (f, pairs) => { let s = readFileSync(R + f, 'utf8'); for (const [a, b] of pairs) { if (s.split(a).length !== 2) throw new Error(f + ': ' + s.split(a).length + ' ' + a.slice(0, 80)); s = s.replace(a, () => b); } return () => writeFileSync(R + f, s); };
edit('crease.ts', [
 ["  const open = (angle: number): Crease => ({ angle, error: Math.max(0, angle - mark) });", "  /** Neither smooth nor creased. */\n  const open = (angle: number): Crease => ({ angle, error: Math.abs(angle - mark) + 1 });"],
 ["    return between > mark && !smoothEnd ? { angle: between, error: Math.max(0, between - mark - (between > 2 * mark && between > turned / 2 ? 1e-9 : 0)) } : open(Math.max(between, mark));", "    // They also turn by plain curvature, so twice the mark is asked of them, and that the narrow ones hide no more.\n    return !smoothEnd && between > 2 * mark && between > turned / 2 ? { angle: between, error: 0 } : open(between);"],
 ["grid: facing !== undefined && A.grid && B.grid };", "grid: facing !== undefined && A.grid && B.grid && wander < EVEN_LINE };"],
 ["/** A turn from one mesh edge to the next, in radians, that can be a rim. */", "/** So little in a grid made row by row, where the reading cannot be off by chance. */\nconst EVEN_LINE = (1 * Math.PI) / 180;\n/** A turn from one mesh edge to the next, in radians, that can be a rim. */"],
])();
edit('join.ts', [["const PLAINLY = 45;", "const PLAINLY = 60;"]])();
