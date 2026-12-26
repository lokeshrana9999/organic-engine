// Moves the two spline helpers out of petal.ts into spline.ts, unchanged.
import { readFileSync, writeFileSync } from 'node:fs';
const dir = 'E:/projects/personal/engine/src/solvers/bud/', p = dir + 'petal.ts', src = readFileSync(p, 'utf8').replaceAll('\r\n', '\n');
const from = src.indexOf('/** Second derivatives of a natural cubic spline'), to = src.indexOf('/** Middle surface at (f, s)');
if (from < 0 || to < 0) throw new Error('markers');
const body = src.slice(from, to).trimEnd()
  .replace('function secondDerivatives', 'export function secondDerivatives')
  .replace('interface Weights', 'export interface Weights').replace('class Lengthwise', 'export class Lengthwise');
writeFileSync(dir + 'spline.ts', `// The splines that turn a petal's grid of nodes into a surface (petal.ts), and into the samples on\n// which the solver measures its gaps (clearance.ts). Both must see the same surface.\n\n${body}\n`);
writeFileSync(p, (src.slice(0, from) + src.slice(to)).replace("import type { Petal, Ring } from './types.ts';", "import { Lengthwise, secondDerivatives } from './spline.ts';\nimport type { Petal, Ring } from './types.ts';"));
