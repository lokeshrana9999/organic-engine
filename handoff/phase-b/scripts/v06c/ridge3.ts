import { rng, makeLeaf, why, makeTube, carrierObstacle, judge } from './lib.ts';
// Straight round stems with a raised node. Distance from the meridian curve (a body of revolution), so it is quick and exact to 1e-4 mm.
const N = Number(process.argv[2] ?? 400), from = Number(process.argv[3] ?? 0), tally: Record<string, number> = {}; let ok = 0, over = 0, shown = 0, worst = 0;
for (let seed = from; seed < from + N; seed++) {
  const r = rng(seed + 41000), b = (x: number, y: number) => x + (y - x) * r(), R = b(12, 24), high = b(0.2, 2), wide = b(1.2, 6), z0 = b(-17, 17), at = 0.5 + z0 / 200, w = wide / 400, y0 = -R - 0.3;
  const made = makeTube({ part: 'stem', points: [[60, y0, -100], [60, y0, 100]], up: [1, 0, 0], radius: [[0, R], [at - w, R], [at, R + high], [at + w, R], [1, R]] });
  if (made.status !== 'ok') continue;
  const c = made.carrier, ch = c.charts[0].id, on = carrierObstacle(c);
  const m = makeLeaf({ part: 'leaf', blade: { length: 200, maxWidth: b(10, 36) }, base: { position: [0, 0, 0], direction: [1, b(0, 0.06), 0], facing: [0, 1, 0] }, route: { wrap: b(30, 120) }, controls: { cup: b(-10, 25) }, limits: { maxStretch: r() < 0.5 ? 0.12 : 0.5 } } as any, on);
  tally[why(m)] = (tally[why(m)] ?? 0) + 1; if (m.status !== 'ok') continue;
  ok++;
  // meridian as (radius, z), 0.004 mm apart around the node
  const V: number[] = [], M: [number, number][] = []; { const e = c.evaluate(ch, 0, 0.5).point; void e; let lo = 0, hi = 1; for (let k = 0; k < 40; k++) { const q = (lo + hi) / 2; if (c.evaluate(ch, 0, q).point[2] < z0 - wide) lo = q; else hi = q; } const a = lo; lo = 0; hi = 1; for (let k = 0; k < 40; k++) { const q = (lo + hi) / 2; if (c.evaluate(ch, 0, q).point[2] < z0 + wide) lo = q; else hi = q; } const n = Math.ceil((2 * wide) / 0.004); for (let i = 0; i <= n; i++) { V.push(a + ((hi - a) * i) / n); const p = c.evaluate(ch, 0, V[i]).point; M.push([Math.hypot(p[0] - 60, p[1] - y0), p[2]]); } }
  let least = Infinity, where: any;
  for (const g of ['back', 'front']) for (let i = 0; i <= 900; i++) for (let j = 0; j <= 120; j++) {
    const p = m.carrier.evaluate(g, j / 120, i / 900).point, q = Math.hypot(p[0] - 60, p[1] - y0);
    if (Math.abs(p[2] - z0) > wide / 2 || q > R + high) continue;
    // Inside the node: depth is the way to the closest place of the meridian.
    const k = Math.round(((p[2] - M[0][1]) / (M[M.length - 1][1] - M[0][1])) * (M.length - 1)); let n = Math.max(0, Math.min(M.length - 1, k));
    while (n > 0 && M[n][1] > p[2]) n--; while (n < M.length - 1 && M[n][1] < p[2]) n++;
    if (q >= M[n][0]) continue;
    let d = Infinity; for (const s of M) d = Math.min(d, Math.hypot(s[0] - q, s[1] - p[2]));
    if (-d < least) { least = -d; where = { chart: g, u: j / 120, v: i / 900, p }; }
  }
  if (least < -0.02) {
    over++; worst = Math.min(worst, least);
    if (shown++ < 12) { const J = judge(m.carrier, c, 0.5, 0.4); console.log(`seed ${seed} R ${R.toFixed(1)} node ${high.toFixed(2)} high ${wide.toFixed(2)} wide at z ${z0.toFixed(1)}: ok; solver least ${m.readings.clearance.least.toFixed(4)}; skin really ${least.toFixed(4)} at ${where.chart} ${where.u.toFixed(3)},${where.v.toFixed(3)}; obstacle there ${on.clearance(where.p).toFixed(4)}; checker ${J.state} valid ${J.valid} ${J.depth?.toFixed(4)}`); }
  }
}
console.log(tally, { ok, over, worst });
