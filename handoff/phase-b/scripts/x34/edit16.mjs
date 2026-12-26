import { readFileSync, writeFileSync } from 'node:fs';
const R = 'E:/projects/personal/engine/src/check/';
const edit = (f, pairs) => { let s = readFileSync(R + f, 'utf8'); for (const [a, b] of pairs) { if (s.split(a).length !== 2) throw new Error(f + ': ' + s.split(a).length + ' ' + a.slice(0, 80)); s = s.replace(a, () => b); } return () => writeFileSync(R + f, s); };
edit('crease.ts', [
 ["  const usual = smoothEnd || plain - usualTurn(m, edge, along, blur) <= STANDS_OUT * mark || (seen", "  const near = usualTurn(m, edge, along, blur), stands = near > STEP ? near / 2 : STANDS_OUT * mark;\n  const usual = smoothEnd || plain - near <= stands || (seen"],
 ["/** Share of the mark by which an edge must turn more than the surface around it. Irregular triangles make that a rough figure. */", "/**\n * Share of the mark by which an edge must turn more than the surface around it. Irregular triangles make that a rough\n * figure. Beside steps longer than STEP it is half such a step: a fillet may end anywhere inside one.\n */"],
])();
