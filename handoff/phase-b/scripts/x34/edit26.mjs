import { readFileSync, writeFileSync } from 'node:fs';
const R = 'E:/projects/personal/engine/';
const edit = (f, pairs) => { let s = readFileSync(R + f, 'utf8'); for (const [a, b] of pairs) { if (s.split(a).length !== 2) throw new Error(f + ': ' + s.split(a).length + ' ' + a.slice(0, 80)); s = s.replace(a, () => b); } return () => writeFileSync(R + f, s); };
const a = edit('src/check/prepare.ts', [
 ['import { isDegenerate, orient2d } from', 'import { orient2d } from'],
 ["import { centroid, distance } from './vec.ts';", "import { buildTree, type BoxTree } from './tree.ts';\nimport { centroid, distance } from './vec.ts';"],
 ['export interface Bvh {\n  nt: number;\n  boxes: Float64Array;\n  order: Int32Array;\n  bounds: Float64Array;\n  left: Int32Array;\n  first: Int32Array;\n  count: Int32Array;\n}\n', ''],
 ['  bvh: Bvh;', '  bvh: BoxTree;'],
]);
const b = edit('test/check/crossings.test.ts', [
 ["test('40,000 triangles within 200 ms'", `test('the box tree and its pairs are those of the vendored code', () => {
  const next = random(5), soup = (n: number, spread: number, size: number): Float64Array => Float64Array.from({ length: 6 * n }, () => 0).map((_, i, a) => { const k = i % 6; if (k >= 3) return a[i]; const lo = Math.round(next() * spread) / 4; a[i + 3] = lo + size * next(); return lo; });
  // Coarse coordinates put many centres at one place, so the lopsided splits are met too.
  for (const [n, spread, size] of [[1, 4, 1], [5, 4, 1], [300, 40, 1], [3000, 400, 3], [500, 0, 2]]) {
    const boxes = soup(n, spread, size), mine = buildTree(boxes), theirs = buildBvh(boxes);
    for (const key of ['order', 'bounds', 'left', 'first', 'count'] as const) assert.deepEqual(mine[key], theirs[key], \`\${n} boxes: \${key}\`);
    const sorted = (p: { pairs: Int32Array; count: number }): string => Array.from({ length: p.count }, (_, i) => \`\${p.pairs[2 * i]},\${p.pairs[2 * i + 1]}\`).sort().join(' ');
    assert.equal(sorted(pairsOf(mine, 1e-3)), sorted(selfPairs(theirs, 1e-3) as { pairs: Int32Array; count: number }));
  }
});

test('40,000 triangles within 200 ms'`],
]);
a(); b();
console.log(readFileSync(R + 'test/check/crossings.test.ts', 'utf8').slice(0, 1400));
