import { rng, makeLeaf, why, makeTube, carrierObstacle, deepest, cloud, judge, dot, sub } from './lib.ts';
// Random stems with one raised node; the leaf lies over or beside it. Looks for 'ok' leaves that are cut.
const N = Number(process.argv[2] ?? 150), tally: Record<string, number> = {}; let ok = 0, over = 0, lied = 0;
for (let seed = 1; seed <= N; seed++) {
  const r = rng(seed + 31000), b = (x: number, y: number) => x + (y - x) * r(), R = b(12, 24), high = b(0.4, 3), wide = b(1.2, 6), z = b(-14, 14), L = 200, at = 0.5 + z / L, w = wide / 2 / L;
  const made = makeTube({ part: 'stem', points: [[60, -R - 0.3, -100], [60, -R - 0.3, 100]], up: [1, 0, 0], radius: [[0, R], [at - w, R], [at, R + high], [at + w, R], [1, R]] });
  if (made.status !== 'ok') { tally['support ' + why(made)] = (tally['support ' + why(made)] ?? 0) + 1; continue; }
  const on = carrierObstacle(made.carrier), spec: any = { part: 'leaf', blade: { length: 200, maxWidth: b(8, 34) }, base: { position: [0, 0, 0], direction: [1, b(0, 0.1), 0], facing: [0, 1, 0] }, route: { wrap: b(30, 120) }, controls: { cup: b(-10, 25) } };
  const m = makeLeaf(spec, on); tally[why(m)] = (tally[why(m)] ?? 0) + 1; if (m.status !== 'ok') continue;
  ok++;
  const D = cloud(made.carrier, 90, 4000), d = deepest(m.carrier, D, 801, 121);
  if (d.least < -0.02) {
    over++;
    const p = m.carrier.evaluate(...(d.at as [string, number, number])).point, j = judge(m.carrier, made.carrier, 0.5, 0.5);
    if (on.clearance(p) > d.least + 0.01) lied++;
    console.log(`seed ${seed} R ${R.toFixed(1)} ring ${high.toFixed(2)} high ${wide.toFixed(2)} wide at z ${z.toFixed(1)}: ok, solver least ${m.readings.clearance.least.toFixed(4)}, true skin ${d.least.toFixed(4)} at ${d.at}; obstacle says ${on.clearance(p).toFixed(4)} there; checker ${j.state} ${j.valid} ${j.depth?.toFixed(3)}`);
  }
}
console.log(tally, { ok, over, lied });
