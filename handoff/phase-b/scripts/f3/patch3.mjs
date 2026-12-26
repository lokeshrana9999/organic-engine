import { readFileSync, writeFileSync } from 'node:fs';
const file = 'E:/projects/personal/engine/src/solvers/leaf/obstacle.ts';
let t = readFileSync(file, 'utf8');
const swap = (a, b) => { const n = t.split(a).length - 1; if (n !== 1) throw new Error(`${n} matches: ${a.slice(0, 80)}`); t = t.replace(a, () => b); };
const between = (a, z, b) => { const i = t.indexOf(a), j = t.indexOf(z, i); if (i < 0 || j < 0) throw new Error('no ' + a.slice(0, 60)); t = t.slice(0, i) + b + t.slice(j); };
between(`  const toRingAt = (`, `  const score = new Float64Array(SEEDS), near`, `  /**
   * Goes to the closest point of the ring at v and leaves it behind like a search does. Returns how fast the distance
   * grows with v there, times the distance: 0 at a closest point of the whole surface.
   */
  const visit = (px: number, py: number, pz: number, v: number): number => {
    load(v);
    const ex = px - ring[0], ey = py - ring[1], ez = pz - ring[2], a = Math.hypot(ring[3], ring[4], ring[5]), b = Math.hypot(ring[6], ring[7], ring[8]);
    const x = (ex * ring[3] + ey * ring[4] + ez * ring[5]) / a, y = (ex * ring[6] + ey * ring[7] + ez * ring[8]) / b;
    let f = ovalAngle(x, y, a, b), c = Math.cos(f), n = Math.sin(f);
    for (let i = 0; i < 4; i++) {
      const slope = x * a * n - y * b * c - (a * a - b * b) * c * n, bend = x * a * c + y * b * n - (a * a - b * b) * (c * c - n * n);
      if (!(bend > 0)) break;
      f -= slope / bend;
      c = Math.cos(f); n = Math.sin(f);
    }
    const ax = c * ring[6] - n * ring[3], ay = c * ring[7] - n * ring[4], az = c * ring[8] - n * ring[5];
    const bx = ring[9] + c * ring[12] + n * ring[15], by = ring[10] + c * ring[13] + n * ring[16], bz = ring[11] + c * ring[14] + n * ring[17];
    X = ring[0] + c * ring[3] + n * ring[6]; Y = ring[1] + c * ring[4] + n * ring[7]; Z = ring[2] + c * ring[5] + n * ring[8];
    nx = ay * bz - az * by; ny = az * bx - ax * bz; nz = ax * by - ay * bx;
    const size = outward / Math.sqrt(nx * nx + ny * ny + nz * nz);
    nx *= size; ny *= size; nz *= size; phi = f; place = v;
    return (X - px) * bx + (Y - py) * by + (Z - pz) * bz;
  };
  /**
   * Search from piece j, for a point closer than its middle ring. The curvature of a profile may jump at a crest,
   * and Newton's method can then go back and forth across it for ever. So when it fails, walk downhill along the
   * body until the distance grows again, and halve that stretch.
   */
  const descendFrom = (px: number, py: number, pz: number, j: number, start: number): boolean => {
    const closer = (): boolean => Math.sqrt((px - X) ** 2 + (py - Y) ** 2 + (pz - Z) ** 2) <= start + SETTLED, step = (ends[j + 1] - ends[j]) / 2;
    if (descend(px, py, pz, ends[j] + step, false) && closer()) return true;
    let down = ends[j] + step, up = down;
    const slope = visit(px, py, pz, down);
    if (!Number.isFinite(slope)) return false;
    if (slope !== 0) for (let i = 1; ; i++) {
      up = Math.min(1 - NEAR_POLE, Math.max(NEAR_POLE, down - Math.sign(slope) * step));
      if (visit(px, py, pz, up) * slope <= 0) break;
      if (i === WALK || up === down) return false;
      down = up;
    }
    for (let i = 0; i < 52 && down !== up; i++) {
      const m = (down + up) / 2;
      if (visit(px, py, pz, m) * slope > 0) down = m; else up = m;
    }
    return closer();
  };

`);
swap(`/** A piece counts as standing out`, `/** Half pieces that a search may walk before it is given up. */
const WALK = 8;
/** A piece counts as standing out`);
writeFileSync(file, t);
