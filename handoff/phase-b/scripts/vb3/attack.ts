import { B, all, cones, fadeFrom, layer, partsOf, ridges, rng, run, studyVeins, table } from './kit.ts';
const d = (): any => B.defaultRequest(), V = studyVeins();
const S: Record<string, () => void> = {
  ridgesA: () => { for (const [k, t] of [[9, 0], [14, 0.5]]) run(`ridges ${k} turn ${t}`, d(), all(d(), 'back', ridges(k, t), 0.45), [0, 0.12]); },
  ridgesB: () => { for (const [k, t] of [[20, 1.2], [30, 1.57]]) run(`ridges ${k} turn ${t}`, d(), all(d(), 'back', ridges(k, t, 8), 0.45), [0, 0.12]); },
  cones: () => { for (const s of [1, 2]) run(`cones ${s}`, d(), partsOf(d()).map((p, i) => layer(p, 'back', cones(900 * s + i), 0.45)), [0, 0.22]); },
  front: () => {
    run('front ridges', d(), all(d(), 'front', ridges(12, 0.8), 0.3), [0, 0.35]);
    run('both, crossed ridges', d(), [...all(d(), 'back', ridges(12, 0.8), 0.25), ...all(d(), 'front', ridges(12, -0.8), 0.25)], [0, 0.35]);
  },
  low: () => { for (const f of [0.1, 0.05]) run(`ridges low from ${f}`, d(), all(d(), 'back', ridges(12, 0.8, 4, f), 0.45), [0, 0.5, 1]); },
  low2: () => {
    run('low from .1, .2 mm', d(), all(d(), 'back', ridges(12, 0.8, 4, 0.1), 0.2), [0, 0.5, 1]);
    run('front low from .1, .2 mm', d(), all(d(), 'front', ridges(12, 0.8, 4, 0.1), 0.2), [0, 0.5, 1]);
  },
  amp: () => { for (const a of [0.1, 0.3, 0.6, 0.8]) run(`veins ${a}`, d(), all(d(), 'back', V, a), [0]); },
  one: () => {
    run('one petal R2P4', d(), [layer('R2P4', 'back', V, 0.45)], [0, 0.4]);
    run('one ring R1 front', d(), all(d(), 'front', V, 0.45).filter((l) => l.part.startsWith('R1')), [0, 0.4]);
  },
  clear: () => { for (const c of [0, 0.02, 0.3]) { const q = d(); q.clearance = c; run(`clearance ${c}`, q, all(q, 'back', V, 0.45), [0, 0.3]); } },
  dir: () => {
    const q = d(); q.rings.forEach((r: any) => (r.overlapDirection = -1)); run('all under', q, all(q, 'back', V, 0.45), [0, 0.1]);
    const z = d(); z.rings.forEach((r: any) => { r.overlapDirection = 0; r.petal.width *= 0.45; }); run('no overlap, narrow', z, all(z, 'back', V, 0.45), [0, 0.5]);
  },
  hold: () => { const q = d(); q.petals = { R1P2: { hold: 1, cup: 20, edgeRoll: 20 }, R0P0: { hold: 0.6, tipCurl: 30 } }; run('held petals', q, all(q, 'back', V, 0.3), [0, 0.2]); },
  res: () => { for (const [a, c] of [[10, 6], [48, 20]]) { const q = d(); q.resolution = { along: a, across: c, rim: 4, strip: 2 }; run(`grid ${a}x${c}`, q, all(q, 'back', V, 0.45), [0, 0.15]); } },
  size: () => {
    for (const k of [0.6, 1.8]) {
      const q = d(); q.base.radiusX *= k; q.base.radiusY *= k; q.base.height *= k;
      for (const r of q.rings) { r.radius *= k; for (const x of ['length', 'width', 'baseWidth', 'attachLength']) r.petal[x] *= k; r.closed.bellyRadius *= k; r.closed.tipRadius *= k; }
      run(`size ${k}`, q, all(q, 'back', V, 0.45), [0, 0.3]);
    }
  },
  engraved: () => run('engraved -.45', d(), all(d(), 'back', V, 0.45, -1), [0, 0.3]),
  study2: () => run('fine own mesh', d(), all(d(), 'back', V, 0.45), [0, 0.067], { nu: 160, nv: 300, edge: 0.3 }),
  mustfail: () => {
    run('not told', d(), all(d(), 'back', V, 0.45), [0], { told: false });
    run('wall 2 mm', d(), all(d(), 'back', table(fadeFrom(0.2)), 2), [0]);
    const q = d(); q.fit.enabled = false; run('fit off', q, all(q, 'back', V, 0.45), [0]);
    run('on the strip', d(), all(d(), 'back', table((u, v) => Math.min(1, 40 * Math.min(u, 1 - u, 1 - v))), 0.45), [0]);
  },
};
// Flowers of my own: other seeds, other ranges, three kinds of relief in turn.
for (let i = 0; i < 24; i++) S[`f${i}`] = () => {
  const x = rng(424200 + i), f = (a: number, b: number) => a + (b - a) * x(), q = d(), g = f(0.8, 1.3);
  q.clearance = f(0.03, 0.12); q.apexLean = { amount: f(0, 4), direction: f(0, 360) }; q.base.radiusX *= g; q.base.radiusY *= g;
  for (const r of q.rings) {
    r.count = Math.max(3, r.count + Math.floor(f(-2, 3))); r.radius *= g; r.angularOffset = f(0, 360); r.overlapDirection = x() < 0.4 ? -1 : 1;
    r.petal.length *= g * f(0.95, 1.05); r.petal.width *= g * f(0.8, 1.15); r.petal.thickness = f(0.3, 0.6); r.petal.taper = f(0.8, 1.5);
    r.closed.bellyRadius *= g; r.open.cup = f(-10, 30); r.open.edgeRoll = f(-15, 20);
  }
  const t = [() => V, () => ridges(6 + Math.floor(f(0, 12)), f(-1.5, 1.5)), () => cones(i, 30, 0.03)][i % 3]();
  run(`f${i} ${['veins', 'ridges', 'cones'][i % 3]}`, q, all(q, 'back', t, 0.45), [0, +f(0.05, 0.35).toFixed(3)]);
};
for (const s of process.argv[2].split(',')) S[s]();
