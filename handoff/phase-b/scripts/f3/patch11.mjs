import { readFileSync, writeFileSync } from 'node:fs';
const file = 'E:/projects/personal/engine/src/solvers/leaf/obstacle.ts';
let t = readFileSync(file, 'utf8');
const between = (a, z, b) => { const i = t.indexOf(a), j = t.indexOf(z, i); if (i < 0 || j < 0) throw new Error('no ' + a.slice(0, 60)); t = t.slice(0, i) + b + t.slice(j); };
const swap = (a, b) => { const n = t.split(a).length - 1; if (n !== 1) throw new Error(`${n} matches: ${a.slice(0, 80)}`); t = t.replace(a, () => b); };
between(`  /** Direction along the body on every line at v`, `  // 0 smooth, 1 a shallow`, `  const LINE = Array.from({ length: LINES }, (_, j) => [Math.cos((TAU * j) / LINES), Math.sin((TAU * j) / LINES)]);
  /** At v: the direction along the body on every line, and the way out of the surface there. */
  const directions = (v: number, along: Float64Array, out: Float64Array): void => {
    load(v);
    for (let j = 0; j < LINES; j++) {
      const [c, n] = LINE[j], o = 3 * j;
      const bx = ring[9] + c * ring[12] + n * ring[15], by = ring[10] + c * ring[13] + n * ring[16], bz = ring[11] + c * ring[14] + n * ring[17], b = Math.sqrt(bx * bx + by * by + bz * bz);
      along[o] = bx / b; along[o + 1] = by / b; along[o + 2] = bz / b;
      const ax = c * ring[6] - n * ring[3], ay = c * ring[7] - n * ring[4], az = c * ring[8] - n * ring[5];
      out[o] = outward * (ay * bz - az * by); out[o + 1] = outward * (az * bx - ax * bz); out[o + 2] = outward * (ax * by - ay * bx);
    }
  };
`);
swap(`    let last = directions(a === 0 ? NEAR_POLE : a), thin = Infinity, widest = 0;`, `    let last = new Float64Array(3 * LINES), here = new Float64Array(3 * LINES), thin = Infinity, widest = 0;
    directions(a === 0 ? NEAR_POLE : a, last, facingOut);`);
swap(`      const here = directions(v === 1 ? 1 - NEAR_POLE : v), size = Math.hypot(ring[3], ring[4], ring[5]);`, `      directions(v === 1 ? 1 - NEAR_POLE : v, here, facingOut);
      const size = Math.hypot(ring[3], ring[4], ring[5]);`);
swap(`        const turned = angle(last[j], here[j]);
`, `        const o = 3 * j, x = here[o] - last[o], y = here[o + 1] - last[o + 1], z = here[o + 2] - last[o + 2], turned = 2 * Math.asin(Math.min(1, Math.sqrt(x * x + y * y + z * z) / 2));
`);
swap(`        if (dot(sub(here[j], last[j]), outwards(j)) > 0) hollow[j] += turned;`, `        if (x * facingOut[o] + y * facingOut[o + 1] + z * facingOut[o + 2] > 0) hollow[j] += turned;`);
swap(`      last = here;
    }
    // An end cap`, `      [last, here] = [here, last];
    }
    // An end cap`);
swap(`  const rough = new Uint8Array(SEEDS), first`, `  const facingOut = new Float64Array(3 * LINES), rough = new Uint8Array(SEEDS), first`);
between(`  const PIECE = 14, piece`, `  // The last search's result.`, `  const PIECE = 14, piece = new Float64Array(PIECE * PIECES);
  /** Pieces are measured when they are first needed: those of a smooth stretch hardly ever are. */
  const measured = new Uint8Array(PIECES);
  const measurePiece = (j: number): void => {
    measured[j] = 1;
    const half = (ends[j + 1] - ends[j]) / 2, middle = ends[j] + half;
    let speed = 0, bend = 0;
    for (let m = 0; m <= 8; m++) {
      load(Math.min(1 - NEAR_POLE, Math.max(NEAR_POLE, middle + (m / 4 - 1) * half)));
      for (const [c, n] of LINE) {
        speed = Math.max(speed, Math.hypot(ring[9] + c * ring[12] + n * ring[15], ring[10] + c * ring[13] + n * ring[16], ring[11] + c * ring[14] + n * ring[17]));
        bend = Math.max(bend, Math.hypot(ring[18] + c * ring[21] + n * ring[24], ring[19] + c * ring[22] + n * ring[25], ring[20] + c * ring[23] + n * ring[26]));
      }
    }
    load(middle);
    const a = Math.hypot(ring[3], ring[4], ring[5]), b = Math.hypot(ring[6], ring[7], ring[8]);
    // A tenth more, for what lies between the places looked at.
    piece.set([ring[0], ring[1], ring[2], ring[3] / a, ring[4] / a, ring[5] / a, ring[6] / b, ring[7] / b, ring[8] / b, a, b, 1.1 * speed * half, (1.1 * speed * half) ** 2 / 2, (1.1 * bend * half * half) / 2], PIECE * j);
  };

`);
swap(`        near[j] = out ? Infinity : toRing(px, py, pz, j);`, `        if (!out && !measured[j]) measurePiece(j);
        near[j] = out ? Infinity : toRing(px, py, pz, j);`);
swap(`j++, k += PIECE) {
            const across`, `j++, k += PIECE) {
            if (!measured[j]) measurePiece(j);
            const across`);
swap(`mul, sub, unit }`, `mul, unit }`);
writeFileSync(file, t);
