import { readFileSync, writeFileSync } from 'node:fs';
const root = 'E:/projects/personal/engine/';
function edit(name, pairs) {
  let t = readFileSync(root + name, 'utf8').replaceAll('\r\n', '\n');
  for (const [a, b] of pairs) { if (t.split(a).length !== 2) throw new Error(`${name}: ${t.split(a).length - 1} times: ${a.slice(0, 60)}`); t = t.replace(a, () => b); }
  writeFileSync(root + name, t);
}
edit('test/solvers/bud/survey.ts', [
  ['  const m = measure(bud, opening, layers, +(process.argv[3] ?? 0.6)), before', `  let m: ReturnType<typeof measure>;
  try {
    m = measure(bud, opening, layers, +(process.argv[3] ?? 0.6));
  } catch (error) {
    // Too tight a curl for a mesh, or relief taller than the bend: say so and go on.
    const pose = bud.pose(opening);
    console.log(JSON.stringify({ name, opening, solver: pose.status, noMesh: String(error).slice(0, 170), issues: pose.issues.map((i) => i.code) }));
    continue;
  }
  const before`],
]);
edit('src/solvers/bud/solve.ts', [
  ["import { validateRequest } from './params.ts';", "import { validateRequest } from './params.ts';\nimport { smooth } from './profile.ts';"],
  ['const isFixed = (d: Demand): boolean => (d.ring!.sig[Math.floor(d.at! / d.ring!.NC)] - d.ring!.a) / (0.13 * d.ring!.maxL) < 0.3;', 'const isFixed = (d: Demand): boolean => smooth((d.ring!.sig[Math.floor(d.at! / d.ring!.NC)] - d.ring!.a) / (0.13 * d.ring!.maxL)) < ROOT;'],
  ["import { seedsFrom, solveRings } from './fit.ts';", "import { ROOT, seedsFrom, solveRings } from './fit.ts';"],
]);
edit('src/solvers/bud/fit.ts', [['const ROOT = 0.3; ', 'export const ROOT = 0.3; ']]);
// Tests
edit('test/solvers/bud/bud.test.ts', [
  ["import { measure, partsOf, petalMesh, radius, veined } from './measure.ts';", "import { measure, partsOf, petalMesh, radius, veined } from './measure.ts';\nimport { sample } from './patterns.ts';"],
  ["    assert.equal(m.receptacle, 0);\n    const before", "    assert.equal(m.receptacle, 0);\n    assert.ok(m.gap >= KEPT * 0.06, `gap at ${opening}: ${m.gap}`);\n    const before"],
  ["test('the same relief on a bud that was not told about it crosses', () => {", `// The rules on the height field alone called all of these ok while faces met between the nodes of the grid:
// gaps of 0 to 0.004 mm, crossing or not depending on the mesh.
test('narrow relief and other flowers keep their clearance, whatever the mesh', () => {
  for (const [name, opening] of [['dense', 0], ['seven', 0], ['flower13', 0], ['flower14', 0], ['bumps3', 0.3]] as const) {
    const { request, layers } = sample(name), bud = ok(makeBud(request, layers));
    for (const edge of [0.9, 0.6, 0.45]) {
      const m = measure(bud, opening, layers, edge);
      assert.equal(m.solver, 'ok', \`\${name}: \${JSON.stringify(m)}\`);
      assert.equal(m.valid, true, \`\${name}: \${JSON.stringify(m)}\`);
      assert.ok(m.gap >= KEPT * request.clearance, \`\${name} at edge \${edge}: gap \${m.gap}, asked for \${request.clearance}\`);
    }
  }
});

test('a gap the solver cannot keep is reported, with its size', () => {
  const layers = veined(0.45), loose = mergeRequest(defaultRequest(), { fit: { enabled: false } });
  const { status, issues } = ok(makeBud(loose, layers)).pose(0), gap = issues.find((i) => i.code === 'gap-too-small');
  assert.equal(status, 'infeasible');
  assert.ok(gap && gap.parts.length === 2 && gap.at && gap.observed! < 0.05 && gap.limit === 0.06 && gap.unit === 'mm', JSON.stringify(issues));
  // The dense veins fit when the solver may take its time, and not in a single pass.
  const { layers: dense } = sample('dense'), hasty = mergeRequest(defaultRequest(), { fit: { iterations: 1 } });
  const rushed = ok(makeBud(hasty, dense)).pose(0);
  assert.equal(rushed.status, 'numerical-failure');
  assert.ok(rushed.issues.some((i) => i.code === 'gap-too-small' && i.observed! < 0.05), JSON.stringify(rushed.issues));
  // A face raised as a whole has no room where the petals are held.
  const { layers: plateau } = sample('plateau'), full = ok(makeBud(defaultRequest(), plateau)).pose(0);
  assert.notEqual(full.status, 'ok');
});

test('the same relief on a bud that was not told about it crosses', () => {`],
  ['const bytes = (a: Float64Array)', '/** Share of the clearance that must be left between raised petals. The solver keeps it to 0.01 mm; a mesh with flat facets loses a little more. */\nconst KEPT = 0.6;\nconst bytes = (a: Float64Array)'],
]);
