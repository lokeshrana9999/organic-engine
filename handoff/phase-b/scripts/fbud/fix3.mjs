import { readFileSync, writeFileSync } from 'node:fs';
const dir = 'E:/projects/personal/engine/src/solvers/bud/';
function edit(name, pairs) {
  let t = readFileSync(dir + name, 'utf8');
  for (const [a, b] of pairs) { if (t.split(a).length !== 2) throw new Error(`${name}: ${t.split(a).length - 1} times: ${a.slice(0, 60)}`); t = t.replace(a, () => b); }
  writeFileSync(dir + name, t);
}
edit('clearance.ts', [
  ['  const next = start.slice();\n  for (let i = 0; i < total; i++) list[next[box(i)]++] = i;\n',
   `  const next = start.slice();
  for (let i = 0; i < total; i++) list[next[box(i)]++] = i;
  // In the order of the boxes, so that a search reads them in one go.
  const X = new Float64Array(total), Y = new Float64Array(total), Z = new Float64Array(total), O = new Int32Array(total);
  list.forEach((q, c) => { X[c] = P[3 * q]; Y[c] = P[3 * q + 1]; Z[c] = P[3 * q + 2]; O[c] = owner[q]; });
  const apart = (x: number, from: number): number => Math.max(0, from - x, x - from - cell);
`],
  ['          const row = (cx * sy + cy) * sz;\n', '          const row = (cx * sy + cy) * sz;\n          if (start[row + z0] === start[row + z1 + 1] || apart(x, lo[0] + cx * cell) ** 2 + apart(y, lo[1] + cy * cell) ** 2 > far) continue;\n'],
  [`            const q = list[c], o = owner[q];
            if (ring !== rg && all[o].ring !== rg) continue;
            const qx = P[3 * q], qy = P[3 * q + 1], qz = P[3 * q + 2], d = (qx - x) ** 2 + (qy - y) ** 2 + (qz - z) ** 2;
            if (d >= near[o] || mode * ((qx - px) * nx + (qy - py) * ny + (qz - pz) * nz) < 0) continue;
`, `            const o = O[c], dx = X[c] - x, dy = Y[c] - y, dz = Z[c] - z, d = dx * dx + dy * dy + dz * dz;
            if (d >= near[o] || (!own && o >= rg.n) || mode * ((X[c] - px) * nx + (Y[c] - py) * ny + (Z[c] - pz) * nz) < 0) continue;
            const q = list[c];
`],
  ['    const { rows, columns, points, normals } = skin;\n    for (let a = 0; a < rows; a++) for (let b = 0; b < columns; b++) {\n      const i', '    const { rows, columns, points, normals } = skin, own = ring === rg;\n    for (let a = 0; a < rows; a++) for (let b = 0; b < columns; b++) {\n      const i'],
]);
