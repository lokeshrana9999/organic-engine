import { readFileSync, writeFileSync } from 'node:fs';
const R = 'E:/projects/personal/engine/src/check/';
const edit = (f, pairs) => { let s = readFileSync(R + f, 'utf8'); for (const [a, b] of pairs) { if (s.split(a).length !== 2) throw new Error(f + ': ' + s.split(a).length + ' ' + a.slice(0, 80)); s = s.replace(a, () => b); } return () => writeFileSync(R + f, s); };
edit('crossings.ts', [
 [' * has shown them to be the facets of a resting contact. Where it could not decide, neither can this.\n */', ' * has shown them to be the facets of a resting contact. Where it could not decide, neither can this.\n * Two triangles with an edge in common that lie on each other are no contact but a surface folded flat, whatever parts\n * they belong to.\n */'],
 ['    if (pa !== pb && contacts.allowed(pa, pb)) continue;\n    if (pa !== pb && contacts', '    const folded = shareEdge(m, a, b);\n    if (pa !== pb && !folded && contacts.allowed(pa, pb)) continue;\n    if (pa !== pb && !folded && contacts'],
 ['const TEXT: Record', 'const shareEdge = (m: Prepared, a: number, b: number): boolean => m.neighbour[3 * a] === b || m.neighbour[3 * a + 1] === b || m.neighbour[3 * a + 2] === b;\n\nconst TEXT: Record'],
])();
