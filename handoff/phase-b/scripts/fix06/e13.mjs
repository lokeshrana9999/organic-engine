import { readFileSync, writeFileSync } from 'node:fs';
const root = 'E:/projects/personal/engine/test/solvers/leaf/';
const edit = (file, pairs) => {
  let t = readFileSync(root + file, 'utf8').replace(/\r\n/g, '\n');
  for (const [a, b] of pairs) {
    if (t.split(a).length !== 2) throw new Error(`${file}: ${t.split(a).length - 1} x ${a.slice(0, 70)}`);
    t = t.replace(a, () => b);
  }
  writeFileSync(root + file, t);
};
edit('setup.ts', [
  [` * \`turn\` is the angle in degrees between the oval's long axis and x. Moved up by \`shift\` mm.
 */`, ` * \`turn\` is the angle in degrees between the oval's long axis and x. Moved up by \`shift\` mm. With the
 * face 'front' all of it is above the root line instead, and moved down.
 */`],
  [`gap = 0.3, shift = 0): Carrier {`, `gap = 0.3, shift = 0, face: 'back' | 'front' = 'back'): Carrier {`],
  [`y = shift - top - gap;`, `y = (shift - top - gap) * (face === 'back' ? 1 : -1);`],
]);
edit('run.ts', [
  [`Long axis to root line, deg | Status`, `Long axis to root line, deg | Face | Status`],
  [`|---|---|---|---|---|---|---|---|---|');
  for (const r of [18, 14]) for (const aspect of [1, 1.4, 2.4]) for (const turn of [0, 45, 90]) {
    const support = stem(r, aspect, turn), made = makeLeaf(specOf({}, LONG), carrierObstacle(support))`, `|---|---|---|---|---|---|---|---|---|---|');
  for (const r of [18, 14, 25]) for (const aspect of [1, 1.4, 2.4]) for (const turn of [0, 45, 90]) for (const face of ['back', 'front'] as const) {
    const support = stem(r, aspect, turn, 0.3, 0, face), made = makeLeaf(specOf({ route: { face } }, LONG), carrierObstacle(support))`],
  ["`| ${r} | ${aspect} | ${turn} | ${made.status}: ${made.issues[0].message}", "`| ${r} | ${aspect} | ${turn} | ${face} | ${made.status}: ${made.issues[0].message}"],
  ["`| ${r} | ${aspect} | ${turn} | ${made.status} |", "`| ${r} | ${aspect} | ${turn} | ${face} | ${made.status} |"],
  [`  const spec = specOf({}, LONG), old: number[] = [], runs = 120;
  for (const aspect of [1, 1.4, 2.4]) {
    const support = stem(18, aspect, 0), on = carrierObstacle(support), leaf: number[] = [], obstacle: number[] = [];`, `  const runs = 120;
  for (const aspect of [1, 1.4, 2.4]) for (const face of ['back', 'front'] as const) {
    const spec = specOf({ route: { face } }, LONG), support = stem(18, aspect, 0, 0.3, 0, face), on = carrierObstacle(support), leaf: number[] = [], obstacle: number[] = [], old: number[] = [];`],
  ["    console.log(`aspect ${aspect}: leaf ${pick(leaf)}; obstacle, once per stem ${pick(obstacle)}`);\n  }\n  console.log(`the study's own round build in the same loop: ${pick(old)}`);", "    // The study's own build beside it tells a slow solver from a busy machine.\n    console.log(`aspect ${aspect}, ${face}: leaf ${pick(leaf)}; obstacle, once per stem ${pick(obstacle)}; the study's round build, same loop ${pick(old)}`);\n  }"],
]);
edit('leaf.test.ts', [
  [`for (const aspect of [1, 1.4, 2.4]) {
  test(`, `test('rests on its front face as well', () => {
  for (const aspect of [1, 1.4, 2.4]) for (const turn of [0, 45, 90]) {
    const support = stem(18, aspect, turn, 0.3, 0, 'front'), { leaf, readings } = solved(specOf({ route: { face: 'front' } }, LONG), carrierObstacle(support));
    assert.ok(readings.clearance.least >= -MARKS.restingDepth);
    assert.ok(deepest(leaf, support, readings.contact.start, readings.contact.end) >= -MARKS.restingDepth);
  }
});

for (const aspect of [1, 1.4, 2.4]) {
  test(`],
]);
