import { readFileSync, writeFileSync } from 'node:fs';
const file = 'E:/projects/personal/engine/src/solvers/bud/clearance.ts';
let s = readFileSync(file, 'utf8');
for (const [a, b] of [
  [`  const apart = (x: number, from: number)`, `  // Samples of one petal follow each other inside a box. Most of what a search meets is its own petal close by,
  // so for each such run: where it ends, and its extent in the flat pattern, to pass over it in one step.
  const end = new Int32Array(total), extent = new Float64Array(4 * total);
  for (let c = 0; c < start.length - 1; c++) for (let q = start[c]; q < start[c + 1];) {
    const o = O[q], { skin } = all[o];
    let e = q, s0 = Infinity, s1 = -Infinity, v0 = Infinity, v1 = -Infinity;
    for (; e < start[c + 1] && O[e] === o; e++) {
      const i = list[e] - first[o], s = skin.s[Math.floor(i / skin.columns)], v = skin.v[i];
      s0 = Math.min(s0, s); s1 = Math.max(s1, s); v0 = Math.min(v0, v); v1 = Math.max(v1, v);
    }
    end[q] = e;
    extent.set([s0, s1, v0, v1], 4 * q);
    q = e;
  }
  const apart = (x: number, from: number)`],
  [`          for (let c = start[row + z0]; c < start[row + z1 + 1]; c++) {
            const o = O[c], dx = X[c] - x, dy = Y[c] - y, dz = Z[c] - z, d = dx * dx + dy * dy + dz * dz;
            if (d >= near[o] || (!own && o >= rg.n) || mode * ((X[c] - px) * nx + (Y[c] - py) * ny + (Z[c] - pz) * nz) < 0) continue;
            const q = list[c];
            if (o === k) {
              const other = q - first[k];
              if (Math.abs(skin.s[Math.floor(other / columns)] - skin.s[a]) < OWN && Math.abs(skin.v[other] - skin.v[i]) < OWN) continue;
            }
            if (near[o] === far) seen.push(o);
            near[o] = d; who[o] = q;
          }
`, `          for (let run = start[row + z0], last = start[row + z1 + 1]; run < last; run = end[run]) {
            const o = O[run];
            if (!own && o >= rg.n) continue;
            if (o === k) {
              const e = 4 * run, sa = skin.s[a], va = skin.v[i];
              if (extent[e] > sa - OWN && extent[e + 1] < sa + OWN && extent[e + 2] > va - OWN && extent[e + 3] < va + OWN) continue;
            }
            for (let c = run, stop = end[run]; c < stop; c++) {
              const dx = X[c] - x, dy = Y[c] - y, dz = Z[c] - z, d = dx * dx + dy * dy + dz * dz;
              if (d >= near[o] || mode * ((X[c] - px) * nx + (Y[c] - py) * ny + (Z[c] - pz) * nz) < 0) continue;
              const q = list[c];
              if (o === k) {
                const other = q - first[k];
                if (Math.abs(skin.s[Math.floor(other / columns)] - skin.s[a]) < OWN && Math.abs(skin.v[other] - skin.v[i]) < OWN) continue;
              }
              if (near[o] === far) seen.push(o);
              near[o] = d; who[o] = q;
            }
          }
`],
]) {
  if (s.split(a).length !== 2) throw new Error(a);
  s = s.replace(a, () => b);
}
writeFileSync(file, s);
