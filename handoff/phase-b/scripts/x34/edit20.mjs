import { readFileSync, writeFileSync } from 'node:fs';
const R = 'E:/projects/personal/engine/src/check/';
const edit = (f, pairs) => { let s = readFileSync(R + f, 'utf8'); for (const [a, b] of pairs) { if (s.split(a).length !== 2) throw new Error(f + ': ' + s.split(a).length + ' ' + a.slice(0, 80)); s = s.replace(a, () => b); } return () => writeFileSync(R + f, s); };
edit('crease.ts', [
 ['  /** True where it was read off a line of a grid, which no chance arrangement of triangles upsets. */\n  grid?: boolean;', '  /** True where it was read off a line of a grid, which no chance arrangement of triangles upsets. */\n  grid?: boolean;\n  /** True where a crease is certain by itself: read off a grid, or in a surface that turns little around it. */\n  alone?: boolean;'],
 ['  const open = (angle: number): Crease => ({ angle, error: Math.abs(angle - mark) + 1 });', '  const open = (angle: number): Crease => ({ angle, error: Math.abs(angle - mark) + 1 });\n  const calm = (): boolean => [edge.from, edge.to].every((t, i) => {\n    const seed = normalOf(m, t), { triangles } = gather(m, edge.p, t, blur, along, scale(outward, i ? 1 : -1), (x) => !m.degenerate[x] && dot(normalOf(m, x), seed) > SAME_FACE);\n    return sweep(m, triangles, along, blur) <= CALM;\n  });'],
 ['    if (between === undefined || worst.angle <= between) return smoothEnd ? open(worst.angle) : worst;', '    if (between === undefined || worst.angle <= between) return smoothEnd ? open(worst.angle) : { ...worst, alone: !!worst.grid || calm() };'],
 ['? { angle: between, error: 0 } : open(between);', '? { angle: between, error: 0, alone: calm() } : open(between);'],
 ['  return usual ? open(worst.angle) : worst;', '  return usual ? open(worst.angle) : { ...worst, alone: (worst.grid && plain <= DRAWN) || plain - more <= mark / 2 || calm() };'],
 ['/** The patch on one side may turn this much', '/** A surface that turns no more than this to each side of an edge, in degrees, as far as a patch reaches, is calm. */\nconst CALM = 18;\n/** Steps longer than this, in degrees, draw no round surface, not even in a grid. */\nconst DRAWN = 45;\n/** The patch on one side may turn this much'],
])();
edit('join.ts', [['(x) => x.crease.grid || x.crease.angle > PLAINLY', '(x) => x.crease.alone || x.crease.angle > PLAINLY']])();
