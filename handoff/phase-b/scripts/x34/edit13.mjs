import { readFileSync, writeFileSync } from 'node:fs';
const R = 'E:/projects/personal/engine/src/check/';
const edit = (f, pairs) => { let s = readFileSync(R + f, 'utf8'); for (const [a, b] of pairs) { if (s.split(a).length !== 2) throw new Error(f + ': ' + s.split(a).length + ' ' + a.slice(0, 80)); s = s.replace(a, () => b); } return () => writeFileSync(R + f, s); };
edit('crease.ts', [
 ["  loose?: boolean;\n}", "  loose?: boolean;\n  /** True where it was read off a line of a grid, which no chance arrangement of triangles upsets. */\n  grid?: boolean;\n}"],
 ["loose: found.loose };\n      if (settled", "loose: found.loose, grid: found.grid };\n      if (settled"],
 ["loose: wander > SMOOTH_LINE };", "loose: wander > SMOOTH_LINE, grid: facing !== undefined && A.grid && B.grid };"],
 ["    let at = x, from = p, bent = before;", "    let at = x, from = p, bent = before, grid = true;"],
 ["      if (facing === undefined) for (const y of allowed) {", "      if (facing === undefined && line.length < 2) grid = false;\n      if (facing === undefined) for (const y of allowed) {"],
 ["return { ...best, turn, line, o };", "return { ...best, turn, line, o, grid };"],
 ["  level: number;\n  o: Vec3;\n}", "  level: number;\n  o: Vec3;\n  /** Whether it runs over points where six edges meet. */\n  grid: boolean;\n}"],
 ["  if (wide && worst.angle > plain) worst = { angle: plain, error: worst.error };", "  if (wide && worst.angle > plain) worst = { ...worst, angle: plain };"],
])();
edit('join.ts', [
 ["creased = chained(all, [], Math.min(COMPANY, seam.length));", "firm = chained(all, [], Math.min(COMPANY, seam.length));\n    const creased = all.filter((x) => x.crease.grid || x.crease.angle > PLAINLY || firm.includes(x));"],
 ["const COMPANY = 6;", "const COMPANY = 6;\n/** Sharper than this, in degrees, it needs no company. */\nconst PLAINLY = 45;"],
])();
