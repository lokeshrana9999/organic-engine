import { readFileSync, writeFileSync } from 'node:fs';
const f = new URL('./cases.ts', import.meta.url); let s = readFileSync(f, 'utf8');
s += `
Object.assign(cases, {
  'X-fork-coarse': { a: forkA, b: forkB, r: 2.2, e: 2.2 }, 'X-leaf-coarse': { a: leafA, b: leaf(), r: 1.1, e: 1.2 },
  'X-fork-r3.1': { a: forkA, b: forkB, r: 3.1, e: 0.9 }, 'X-fork-r1': { a: forkA, b: forkB, r: 1, e: 0.9 },
  'X-twig-r0.5': { a: st(3), b: () => tube('twig', [[1, 0, 20], [6, 0, 22], [12, 0, 26]], 0.35), r: 0.5, e: 0.6 },
});
// seeded random joints like the two fixed ones: sizes, slants, turns
const rng = (seed: number) => () => { seed = (seed + 0x6d2b79f5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
for (let n = 1; n <= 8; n++) {
  const q = rng(1000 + n), u = (a: number, b: number) => a + (b - a) * q();
  const R = u(2, 5), k = u(0.3, 0.75), up = u(25, 70) * Math.PI / 180, az = u(0, 6.28), d = [Math.cos(az) * Math.sin(up), Math.sin(az) * Math.sin(up), Math.cos(up)], l = u(18, 30), z = u(18, 28), e = u(0.45, 0.9), r = k * R;
  cases['R-fork-' + n] = { a: () => tube('stem', [[0, 0, 0], [0.5, 0, 25], [0, 0.6, 50]], R), b: () => tube('branch', [[0.2 * d[0], 0.2 * d[1], z], [d[0] * l / 2, d[1] * l / 2, z + d[2] * l / 2], [d[0] * l, d[1] * l, z + d[2] * l + 3]], r), r: 0.95 * r, e };
  const tilt = u(0, 1), a2 = u(0, 6.28), c = Math.cos(a2), w = Math.sin(a2), br = u(0.7, 1.4), th = u(0.4, 0.8), e2 = u(0.4, 0.7);
  cases['R-leaf-' + n] = { a: () => tube('stem', [[0, 0, 0], [0.5, 0, 20], [0, 0.5, 40]], u0(n)), b: () => sheet({ length: 30, width: [[0.12, 3 * br], [0.5, 11], [0.8, 7]], baseRadius: br, tipRadius: 0.6, thickness: th, base: { position: [0.4 * c, 0.4 * w, 18], direction: [c, w, tilt], facing: [-c * tilt, -w * tilt, 1] }, bend: -30, cup: 20 }), r: 0.9 * br, e: e2 };
}
function u0(n: number) { return 2.6 + 0.2 * n; }
`;
writeFileSync(f, s);
