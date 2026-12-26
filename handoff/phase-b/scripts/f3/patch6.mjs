import { readFileSync, writeFileSync } from 'node:fs';
const file = 'E:/projects/personal/engine/src/solvers/leaf/measure.ts';
let t = readFileSync(file, 'utf8');
const swap = (a, b) => { const n = t.split(a).length - 1; if (n !== 1) throw new Error(`${n} matches: ${a.slice(0, 80)}`); t = t.replace(a, () => b); };
swap(`        const x = side * buf.x[k], z = buf.z[k];
        return on.clearance([P[0] + x * B[0] + z * N[0], P[1] + x * B[1] + z * N[1], P[2] + x * B[2] + z * N[2]]) - (k % 3 ? need - leaf.limits.penetration / 2 : need);
      };`, `        const x = side * buf.x[k], z = buf.z[k];
        if (x !== seenX[k] || z !== seenZ[k]) {
          seenX[k] = x;
          seenZ[k] = z;
          seenRoom[k] = on.clearance([P[0] + x * B[0] + z * N[0], P[1] + x * B[1] + z * N[1], P[2] + x * B[2] + z * N[2]]);
        }
        return seenRoom[k] - (k % 3 ? need - leaf.limits.penetration / 2 : need);
      };`);
writeFileSync(file, t);
