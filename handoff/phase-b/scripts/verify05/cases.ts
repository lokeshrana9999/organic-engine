const E = 'file:///E:/projects/personal/engine/';
const { makeTube, makeSheet, makeBulk } = await import(E + 'src/carriers/index.ts');
const ok = (m: any) => { if (m.status !== 'ok') throw new Error('carrier refused: ' + JSON.stringify(m.issues)); return m.carrier; };
const tube = (part: string, points: any, radius: any, more: any = {}) => ok(makeTube({ part, points, radius, ...more }));
const sheet = (o: any) => ok(makeSheet({ part: 'leaf', ...o }));
// the fixed joints, typed again from the plan's fixture values rather than imported
const forkA = () => tube('stem', [[0, 0, 0], [0, 0, 20], [-4, 0, 42], [-11, 0, 62]], [[0, 4.2], [0.4, 3.6], [1, 2.6]]);
const forkB = () => tube('branch', [[-0.5, 0, 22], [6, 0.5, 32], [13, 1, 46], [17, 1, 60]], [[0, 2.3], [1, 1.5]]);
const leafA = () => tube('stem', [[0, 0, 0], [0.5, 0, 20], [0, 0.5, 40]], [[0, 3.2], [1, 2.8]]);
const leafSpec = { length: 34, width: [[0.12, 3.6], [0.5, 12], [0.8, 8]], baseRadius: 1.2, tipRadius: 0.6, thickness: 0.6, base: { position: [0.5, 0, 18], direction: [1, 0, 0.8], facing: [-0.8, 0, 1] }, bend: -40, cup: 25 };
const leaf = (o: any = {}) => () => sheet({ ...leafSpec, ...o });
const st = (r: any = 3, more: any = {}) => () => tube('stem', [[0, 0, 0], [0.4, 0, 20], [0, 0.3, 40]], r, more);
type C = { a: () => any; b: () => any; r: number; e: number };
export const cases: Record<string, C> = {
  'D-fork-0.9': { a: forkA, b: forkB, r: 2.2, e: 0.9 }, 'D-fork-0.45': { a: forkA, b: forkB, r: 2.2, e: 0.45 },
  'D-leaf-0.6': { a: leafA, b: leaf(), r: 1.1, e: 0.6 }, 'D-leaf-0.3': { a: leafA, b: leaf(), r: 1.1, e: 0.3 },
  // same fixed joints at densities not shown
  'fork-1.3': { a: forkA, b: forkB, r: 2.2, e: 1.3 }, 'fork-0.7': { a: forkA, b: forkB, r: 2.2, e: 0.7 }, 'fork-0.6': { a: forkA, b: forkB, r: 2.2, e: 0.6 },
  'leaf-0.8': { a: leafA, b: leaf(), r: 1.1, e: 0.8 }, 'leaf-0.5': { a: leafA, b: leaf(), r: 1.1, e: 0.5 }, 'leaf-0.4': { a: leafA, b: leaf(), r: 1.1, e: 0.4 },
  // leaves: angle, thickness, width, turn, twist
  'leaf-square': { a: leafA, b: leaf({ base: { position: [0.5, 0, 18], direction: [1, 0, 0], facing: [0, 0, 1] } }), r: 1.1, e: 0.6 },
  'leaf-steep': { a: leafA, b: leaf({ base: { position: [0.5, 0, 18], direction: [1, 0, 1.8], facing: [-1.8, 0, 1] } }), r: 1.1, e: 0.6 },
  'leaf-turned': { a: leafA, b: leaf({ base: { position: [0.3, 0.2, 18], direction: [0.7, 0.7, 0.6], facing: [-0.5, -0.1, 0.7] } }), r: 1.1, e: 0.6 },
  'leaf-on-edge': { a: leafA, b: leaf({ base: { position: [0.5, 0, 18], direction: [1, 0, 0.5], facing: [0, 1, 0] } }), r: 1.1, e: 0.6 },
  'leaf-thin': { a: leafA, b: leaf({ thickness: 0.3 }), r: 1.1, e: 0.6 }, 'leaf-thick': { a: leafA, b: leaf({ thickness: 1.2 }), r: 1.1, e: 0.6 },
  'leaf-broad-base': { a: leafA, b: leaf({ width: [[0.12, 6], [0.5, 14], [0.8, 8]], baseRadius: 2 }), r: 1.5, e: 0.6 },
  'leaf-twisted': { a: leafA, b: leaf({ twist: 60, cup: 50 }), r: 1.1, e: 0.6 },
  'leaf-shifted': { a: leafA, b: leaf({ base: { position: [0.5, 1.4, 18], direction: [1, 0, 0.8], facing: [-0.8, 0, 1] } }), r: 1.1, e: 0.6 },
  // forks: sizes and slants
  'fork-even': { a: st(3), b: () => tube('branch', [[0, 0, 18], [9, 0, 28], [16, 0, 40]], 2.9), r: 2.6, e: 0.8 },
  'fork-shallow': { a: st(3), b: () => tube('branch', [[0.5, 0, 12], [4.2, 0, 24], [9, 0, 38]], 1.4), r: 1.4, e: 0.6 },
  'fork-tiny': { a: st(3), b: () => tube('twig', [[1, 0, 20], [6, 0, 22], [12, 0, 26]], 0.35), r: 0.35, e: 0.6 },
  'fork-offset': { a: st(3), b: () => tube('branch', [[0, 1.5, 20], [8, 2, 25], [15, 2, 32]], 1.2), r: 1.2, e: 0.6 },
  'fork-huge': { a: () => tube('trunk', [[0, 0, 0], [10, 0, 300], [0, 0, 600]], [[0, 60], [1, 40]]), b: () => tube('limb', [[0, 0, 300], [130, 0, 380], [260, 20, 520]], [[0, 30], [1, 18]]), r: 30, e: 10 },
  'fork-down': { a: st(3), b: () => tube('root', [[0, 0, 20], [-7, -3, 12], [-12, -6, 2]], [[0, 1.8], [1, 0.8]]), r: 1.6, e: 0.6 },
  'fork-far-away': { a: () => tube('stem', [[5000, 5000, 5000], [5000.4, 5000, 5020], [5000, 5000.3, 5040]], 3), b: () => tube('branch', [[5001, 5000, 5020], [5008, 5000, 5024], [5016, 5000, 5031]], 1.2), r: 1.2, e: 0.6 },
  // must fail
  'F-apart': { a: st(3), b: () => tube('branch', [[9, 0, 20], [18, 0, 24]], 1), r: 1, e: 0.6 },
  'F-graze': { a: st(3), b: () => tube('branch', [[-12, 3.95, 20], [0, 3.95, 20], [12, 3.95, 20]], 1), r: 1, e: 0.6 },
  'F-swallowed': { a: st(4), b: () => tube('branch', [[0, 0, 18], [0.5, 0, 22]], 1), r: 1, e: 0.6 },
  'F-radius-lie': { a: forkA, b: forkB, r: 8, e: 0.9 },
};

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
