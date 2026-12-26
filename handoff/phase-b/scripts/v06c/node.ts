import { rng, makeTube, carrierObstacle, dot, sub, cloud } from './lib.ts';
// Does the obstacle ever put a point further out than a real surface point is? A found surface point is proof by itself.
let shapes = 0, points = 0, over = 0, none = 0, worst = 0, bad = 0;
for (let seed = 1; seed <= 60; seed++) {
  const r = rng(seed + 500), b = (x: number, y: number) => x + (y - x) * r(), R = b(4, 20), high = b(0.15, 0.6) * R * 0.4, wide = b(0.6, 3) * high + 1, L = b(120, 400), at = b(0.3, 0.7), w = wide / 2 / L;
  const m = makeTube({ part: 'stem', points: [[0, 0, 0], [b(-10, 10), b(-10, 10), L / 2], [0, 0, L]], radius: [[0, R], [at - w, R], [at, R + high], [at + w, R], [1, R * b(0.7, 1)]] });
  if (m.status !== 'ok') { bad++; continue; }
  shapes++;
  let on: any; try { on = carrierObstacle(m.carrier); } catch (e: any) { console.log(seed, 'refused', e.message); continue; }
  const c = m.carrier, ch = c.charts[0].id;
  // v of the ring's top: widest place
  let best = 0, vt = 0; const mid = (v: number) => { const p = c.evaluate(ch, 0, v).point, q = c.evaluate(ch, 0.5, v).point; return Math.hypot(...sub(p, q)); };
  for (let i = 1; i < 4000; i++) { const d = mid(i / 4000); if (d > best) { best = d; vt = i / 4000; } }
  let here = 0, big = 0, nan = 0;
  for (let i = 0; i < 300; i++) {
    const s = c.evaluate(ch, r(), vt), h = b(0.05, 3), p = s.point.map((x: number, k: number) => x + s.normal[k] * h), said = on.clearance(p); points++;
    if (Number.isNaN(said)) { nan++; none++; continue; }
    // the truth is at most h
    if (said > h + 1e-3) { here++; over++; big = Math.max(big, said - h); }
  }
  worst = Math.max(worst, big);
  if (here || nan) console.log(`seed ${seed} R ${R.toFixed(1)} ring ${high.toFixed(2)} high ${wide.toFixed(2)} wide, length ${L.toFixed(0)}: too far at ${here}/300, by up to ${big.toFixed(3)} mm, no answer ${nan}`);
}
console.log({ shapes, refusedShapes: bad, points, over, none, worst });
