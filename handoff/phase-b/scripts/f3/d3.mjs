import { readFileSync, writeFileSync } from 'node:fs';
const f='dbg/obstacle.ts'; let t = readFileSync(f, 'utf8');
t = t.replace("const within = (px - X) * nx + (py - Y) * ny + (pz - Z) * nz < 0;", "$&\n    if (globalThis.TR) console.log('keep', d, within, place, place * SEEDS, distance, inside);");
t = t.replace("const end = descendFrom(px, py, pz, j, d);", "$&\n      if (globalThis.TR) console.log(' piece', j, ends[j], ends[j + 1], 'ring', d, 'low', low, end, place, Math.hypot(px - X, py - Y, pz - Z));");
writeFileSync(f, t);
t = readFileSync('truth2.ts', 'utf8');
t = t.replace("if (Math.abs(said) > d + 1e-4) {", "$& if (!too) { (globalThis as any).TR = 1; on.clearance([0, 0, 0]); console.log('----'); on.clearance(p); (globalThis as any).TR = 0; }");
writeFileSync('truth3.ts', t);
