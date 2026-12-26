import { readFileSync, writeFileSync } from 'node:fs';
const root = 'E:/projects/personal/engine/';
function edit(name, pairs) {
  let t = readFileSync(root + name, 'utf8').replaceAll('\r\n', '\n');
  for (const [a, b] of pairs) { if (t.split(a).length !== 2) throw new Error(`${name}: ${t.split(a).length - 1} times: ${a.slice(0, 60)}`); t = t.replace(a, () => b); }
  writeFileSync(root + name, t);
}
edit('test/solvers/bud/bud.test.ts', [
  ['/** Share of the clearance that must be left between raised petals. The solver keeps it to 0.01 mm; a mesh with flat facets loses a little more. */\nconst KEPT = 0.6;\n',
   '/**\n * Least gap a mesh of this edge may show. The solver keeps the clearance to 0.01 mm on the smooth surface;\n * flat facets cut into the rest by up to edge^2 / 8R, here with R = 4 mm, about the radius of a closed tip.\n */\nconst leastGap = (clearance: number, edge: number): number => clearance - 0.01 - (edge * edge) / 32;\n'],
  ['assert.ok(m.gap >= KEPT * 0.06, `gap at ${opening}: ${m.gap}`);', '// Stricter than leastGap: before gaps were measured, 0.025 mm was left at 90%.\n    assert.ok(m.gap >= 0.036, `gap at ${opening}: ${m.gap}`);'],
  ['m.gap >= KEPT * request.clearance,', 'm.gap >= leastGap(request.clearance, edge),'],
]);
