import { readFileSync, writeFileSync } from 'node:fs';
const R = 'E:/projects/personal/engine/src/check/';
const edit = (f, pairs) => { let s = readFileSync(R + f, 'utf8'); for (const [a, b] of pairs) { if (s.split(a).length !== 2) throw new Error(f + ': ' + s.split(a).length + ' ' + a.slice(0, 80)); s = s.replace(a, () => b); } return () => writeFileSync(R + f, s); };
edit('crease.ts', [
 ["          const aside = way *", "          // One that starts at an end of this edge is the diagonal of the row between, not the next row.\n          if (p === edge.p || p === edge.q || q === edge.p || q === edge.q) continue;\n          const aside = way *"],
 ["    const between = acrossNarrow(m, edge, along, blur);", "    const between = acrossNarrow(m, edge, along, outward, blur);"],
 ["function acrossNarrow(m: Prepared, edge: Edge, along: Vec3, blur: number): number | undefined {\n  const side = (start: number, other: number): Vec3[] => {", "function acrossNarrow(m: Prepared, edge: Edge, along: Vec3, outward: Vec3, blur: number): number | undefined {\n  const o = m.P[edge.p];\n  const side = (start: number, other: number, way: number): Vec3[] => {"],
 ["if (u >= 0 && !seen.has(u) && !m.degenerate[u]) { seen.add(u); list.push(u); }", "if (u < 0 || seen.has(u) || m.degenerate[u] || way * dot(sub(centroidOf(m, u), o), outward) <= 0) continue;\n        seen.add(u);\n        list.push(u);"],
 ["  const a = side(edge.from, edge.to), b = side(edge.to, edge.from);", "  const a = side(edge.from, edge.to, -1), b = side(edge.to, edge.from, 1);"],
])();
