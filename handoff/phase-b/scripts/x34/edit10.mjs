import { readFileSync, writeFileSync } from 'node:fs';
const R = 'E:/projects/personal/engine/src/check/';
const edit = (f, pairs) => { let s = readFileSync(R + f, 'utf8'); for (const [a, b] of pairs) { if (s.split(a).length !== 2) throw new Error(f + ': ' + s.split(a).length + ' ' + a.slice(0, 80)); s = s.replace(a, () => b); } return () => writeFileSync(R + f, s); };
edit('join.ts', [
 [`  const up = unit(add(normalOf(m, edge.from), normalOf(m, edge.to))), across = unit(cross(unit(sub(to, from)), up));
  return Math.abs(dot(unit(sub(m.P[edge.q], m.P[edge.p])), across));
}`, `  return length(cross(unit(sub(m.P[edge.q], m.P[edge.p])), unit(sub(to, from))));
}`],
 [`import { add, cross, distance, dot, mid, scale, sub, unit } from './vec.ts';`, `import { add, cross, distance, dot, length, mid, scale, sub, unit } from './vec.ts';`],
 [`const ALONG = Math.sin(Math.PI / 12);`, `const ALONG = Math.sin(Math.PI / 12);
/** An edge this far off the seam's way is no crease round the join by itself. So many that hang together may be, zigzag or not. */
const OBLIQUE = 0.5;
const CHAIN = 3;`],
 [`    for (const edge of [...blendEdges(m, [a, b], near), ...beside]) {`, `    const faint: typeof looked = [];
    for (const edge of [...blendEdges(m, [a, b], near), ...beside]) {`],
 [`      if (!crease) continue;
`, `      if (!crease) continue;
      // Nothing speaks against the part's claim that this is its own shape, only the proof is missing.
      const mine = !blended(m, edge.from) && !blended(m, edge.to) && claims(edge.from) !== 'false' && claims(edge.to) !== 'false';
      if (mine && unsure(crease) && crease.angle <= Math.max(MARKS.joinAngleDeg, crease.error) && slant(edge) >= OBLIQUE) {
        faint.push({ edge, crease });
        continue;
      }
`],
 [`    const top = (list: typeof looked)`, `    looked.push(...chained(faint, looked.filter(({ crease: x }) => sure(x) || unsure(x))));
    const top = (list: typeof looked)`],
 [`/** Distance of each point from the seam. */`, `/** Those of the faint edges that hang together in a chain, with each other or with the plain ones. */
function chained<T extends { edge: SeamEdge }>(faint: readonly T[], plain: readonly T[]): T[] {
  const all = [...faint, ...plain], at = new Map<number, number[]>();
  all.forEach(({ edge }, i) => { for (const p of [edge.p, edge.q]) at.set(p, [...(at.get(p) ?? []), i]); });
  const groups = unionFind(all.length), size = new Map<number, number>();
  for (const list of at.values()) for (const i of list) groups.join(list[0], i);
  all.forEach((_, i) => size.set(groups.find(i), (size.get(groups.find(i)) ?? 0) + 1));
  return faint.filter((_, i) => (size.get(groups.find(i)) as number) >= CHAIN);
}

/** Distance of each point from the seam. */`],
 [`import { capWitnesses, corner, normalOf, partsOf, type Prepared } from './prepare.ts';`, `import { capWitnesses, corner, partsOf, unionFind, type Prepared } from './prepare.ts';`],
])();
