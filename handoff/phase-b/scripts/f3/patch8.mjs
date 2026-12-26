import { readFileSync, writeFileSync } from 'node:fs';
const file = 'E:/projects/personal/engine/src/solvers/leaf/measure.ts';
let t = readFileSync(file, 'utf8');
const swap = (a, b) => { const n = t.split(a).length - 1; if (n !== 1) throw new Error(`${n} matches: ${a.slice(0, 80)}`); t = t.replace(a, () => b); };
swap(`  const seenRoom = new Float64Array(SECTION_STEPS + 1), seenX = new Float64Array(SECTION_STEPS + 1), seenZ = new Float64Array(SECTION_STEPS + 1);
`, `  // By side and step: the last place asked about and the room there. It holds from one station to the next.
  const rooms = [1, 2].map(() => new Float64Array(4 * (SECTION_STEPS + 1)).fill(-Infinity));
`);
swap(`      seenRoom.fill(-Infinity);
      let failed = `, `      const seen = rooms[side > 0 ? 0 : 1];
      let failed = `);
swap(`        fillSection(half, cup, curl, lift, buf);
        const x = side * buf.x[k], z = buf.z[k];
        if (x !== seenX[k] || z !== seenZ[k]) {
          seenX[k] = x;
          seenZ[k] = z;
          seenRoom[k] = on.clearance([P[0] + x * B[0] + z * N[0], P[1] + x * B[1] + z * N[1], P[2] + x * B[2] + z * N[2]]);
        }
        return seenRoom[k] - (k % 3 ? need - leaf.limits.penetration / 2 : need);
      };`, `        fillSection(half, cup, curl, lift, buf);
        return roomAt(k) - (k % 3 ? need - leaf.limits.penetration / 2 : need);
      };`);
swap(`      /** Room of step k at a lift`, `      /** Room at step k of the section in buf. With \`enough\`, only a lower bound when that is already more than this. */
      const roomAt = (k: number, enough = Infinity): number => {
        const o = 4 * k, u = side * buf.x[k], w = buf.z[k], x = P[0] + u * B[0] + w * N[0], y = P[1] + u * B[1] + w * N[1], z = P[2] + u * B[2] + w * N[2];
        // Clearance changes no faster than one moves, so most places are settled by the last answer there.
        const moved = Math.sqrt((x - seen[o]) ** 2 + (y - seen[o + 1]) ** 2 + (z - seen[o + 2]) ** 2);
        if (moved === 0 || seen[o + 3] - moved > enough) return seen[o + 3] - moved;
        seen[o] = x; seen[o + 1] = y; seen[o + 2] = z;
        return (seen[o + 3] = on.clearance([x, y, z]));
      };
      /** Room of step k at a lift`);
swap(`          const x = side * buf.x[k], z = buf.z[k];
          // Clearance changes no faster than one moves, so most places are settled by the last answer there.
          if (seenRoom[k] - Math.sqrt((x - seenX[k]) ** 2 + (z - seenZ[k]) ** 2) > need + ROUNDING) continue;
          seenX[k] = x;
          seenZ[k] = z;
          seenRoom[k] = on.clearance([P[0] + x * B[0] + z * N[0], P[1] + x * B[1] + z * N[1], P[2] + x * B[2] + z * N[2]]);
          if (!(seenRoom[k] >= (`, `          if (!(roomAt(k, need + ROUNDING) >= (`);
writeFileSync(file, t);
