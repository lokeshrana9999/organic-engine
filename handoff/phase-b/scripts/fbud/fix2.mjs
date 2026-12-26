import { readFileSync, writeFileSync } from 'node:fs';
const dir = 'E:/projects/personal/engine/src/solvers/bud/';
function edit(name, pairs) {
  let t = readFileSync(dir + name, 'utf8');
  for (const [a, b] of pairs) { if (t.split(a).length !== 2) throw new Error(`${name}: ${t.split(a).length - 1} times: ${a.slice(0, 60)}`); t = t.replace(a, () => b); }
  writeFileSync(dir + name, t);
}
edit('clearance.ts', [
  ['seen: number[] = [];\n  near.fill(Infinity);', 'seen: number[] = [];\n  // Further than this the nearest sample may lie outside the boxes searched, and a wrong one says nothing.\n  const far = reach * reach;\n  near.fill(far);'],
  ['if (near[o] === Infinity) seen.push(o);', 'if (near[o] === far) seen.push(o);'],
  ['          near[o] = Infinity;\n', '          near[o] = far;\n'],
]);
