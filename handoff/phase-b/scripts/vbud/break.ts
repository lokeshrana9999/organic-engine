// node break.ts <set> : inputs the builder did not show. One JSON line per pose.
import { B, build, bumps, cross, layer, mesh, ownVeins, partsOf, plateau, radius, receptacle, rng, studyVeins, table, verdict, fade } from './lib.ts';
import { randomRequest } from './random.ts';
const set = process.argv[2], from = +(process.argv[3] ?? 0), to = +(process.argv[4] ?? 1e9);
function go(name: string, q: any, layers: any[], openings: number[], told = true, dense = false) {
  const bud: any = B.makeBud(q, told ? layers : []);
  if (bud.status !== 'ok') return console.log(JSON.stringify({ name, refused: bud.status, issue: bud.issues[0] }));
  for (const o of openings) {
    const pose = bud.pose(o), n = bud.receptacle.vertex, e = build(q, { opening: o }) as any;
    if (!pose.carriers.length) { console.log(JSON.stringify({ name, o, status: pose.status })); continue; }
    const m = mesh(pose, layers, dense ? 120 : 60, dense ? 220 : 110), c = cross(m, 0.1); let k: any;
    try { k = verdict(pose, layers, dense ? 0.35 : 0.6); } catch (x) { k = { threw: String(x) }; }
    console.log(JSON.stringify({ name, o: +o.toFixed(3), status: pose.status, codes: pose.issues.map((i: any) => i.code), bareStatus: e.status, cross: c.count, who: c.names, gap: +c.gap.toFixed(4), base: receptacle(bud, pose, m), checker: k.valid ?? k.threw, pairs: k.pairs, failed: k.failed, growth: +(100 * (radius(pose.solution.positions, n) / radius(e.mesh.positions, n) - 1)).toFixed(2) }));
  }
}
const all = (q: any, chart: string, t: any, a: number, sign = 1) => partsOf(q).map((p) => layer(p, chart, t, a, sign));
const d = () => B.defaultRequest();
if (set === 'random') for (let i = from; i < Math.min(to, 24); i++) { const x = rng(i + 500), q = randomRequest(i); go(`random${i}`, q, all(q, 'back', studyVeins(), 0.45), [0, x()]); }
if (set === 'fields') {
  go('front veins .45', d(), all(d(), 'front', studyVeins(), 0.45), [0, 0.3, 1]);
  go('both faces .3', d(), [...all(d(), 'back', studyVeins(), 0.3), ...all(d(), 'front', studyVeins(), 0.3)], [0, 0.3, 1]);
  for (const s of [1, 2, 3]) go(`bumps ${s} .45`, d(), partsOf(d()).map((p, i) => layer(p, 'back', bumps(100 * s + i), 0.45)), [0, 0.3, 1]);
  go('engraved -.45', d(), all(d(), 'back', studyVeins(), 0.45, -1), [0, 1]);
}
if (set === 'more') {
  go('dense side veins 12 full height', d(), all(d(), 'back', ownVeins(12, 1, 0.012, 0.2), 0.45), [0, 0.3, 1]);
  go('thin ridge', d(), all(d(), 'back', table((u, v) => fade(u, v) * Math.max(0, 1 - Math.abs(u - 0.31) / 0.006), 1001, 200), 0.45), [0, 0.3, 1], true, true);
  go('0.8 mm veins', d(), all(d(), 'back', studyVeins(), 0.8), [0, 0.3, 1]);
  go('one petal only .45', d(), [layer('R1P3', 'back', studyVeins(), 0.45)], [0, 0.3, 1]);
  const c = d(); c.resolution = { along: 16, across: 8, rim: 4, strip: 2 }; go('coarse solver grid', c, all(c, 'back', studyVeins(), 0.45), [0, 0.3, 0.9]);
}
if (set === 'between') { const L = all(d(), 'back', studyVeins(), 0.45); go('between', d(), L, Array.from({ length: 20 }, (_, i) => (i + 0.5) / 20).filter((_, i) => i % 2 === from)); go('fine', d(), L, from ? [0.9] : [0.3], true, true); }
if (set === 'mustfail') {
  go('not told', d(), all(d(), 'back', studyVeins(), 0.45), [0, 1], false);
  go('plateau .45', d(), all(d(), 'back', plateau(), 0.45), [0]);
  go('plateau .2', d(), all(d(), 'back', plateau(), 0.2), [0]);
}
