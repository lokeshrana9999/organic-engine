// 200+ own seeded cases on engine carriers: convergence, exact depth by brute force, checker, throws, time.
import * as L from './lib.ts';
import * as C from './cases.ts';
const N = Number(process.argv[2] ?? 200), from = Number(process.argv[3] ?? 0), CHECK = Number(process.argv[4] ?? 60);
const tally: Record<string, number> = {}, times: number[] = []; let n = 0, refused = 0, nc = 0, checked = 0, bad = 0, worst = 0, facet = 0;
const spins: any = [];
for (let seed = from; n < N; seed++) {
  const r = L.rng(seed + 50000), b = (x: number, y: number) => x + (y - x) * r(), R = b(8, 28), k = b(1, 2.4), roll = b(0, Math.PI), face = r() < 0.6 ? 'back' : 'front', sg = face === 'back' ? -1 : 1;
  const { a, b: c } = L.oval(R, k), w = () => b(-12, 12), top = Math.hypot(a * Math.sin(roll), c * Math.cos(roll)), y = sg * (top + b(-4, 6)), x = b(45, 90), t1 = b(-0.35, 0.35), t2 = b(-0.35, 0.35);
  const at = (z: number, p = 0, q = 0): L.V => [x + t1 * z + p, y + t2 * z + q, z];
  const kind = r() < 0.75 ? 'tube' : 'bulk';
  const made: any = kind === 'tube' ? L.makeTube({ part: 'stem', points: [at(-110, w(), w()), at(-40, w() / 4, w() / 4), at(35), at(105, w(), w())], up: [Math.cos(roll), Math.sin(roll), 0], radius: [[0, a * b(0.7, 1.2)], [0.5, a], [1, a * b(0.7, 1.2)]], oval: [[0, c / a], [0.5, c / a], [1, 1 / b(1, 2.4)]], twist: [[0, b(-40, 40)], [1, b(-40, 40)]] })
    : L.makeBulk({ part: 'stem', spine: [at(-50, w() / 3, w() / 3), at(0), at(50, w() / 3, w() / 3)], up: [Math.cos(roll), Math.sin(roll), 0], sections: [{ at: 0.25, width: 2 * a, height: 2 * c }, { at: 0.7, width: 2 * a * b(0.8, 1.1), height: 2 * c }] });
  if (made.status !== 'ok') { refused++; continue; }
  n++;
  const spec: any = { part: 'leaf', blade: { length: b(140, 280), maxWidth: b(6, 34), thickness: b(0.2, 1.2) }, base: { position: [0, 0, b(-12, 12)], direction: [1, b(-0.12, 0.12), b(-0.25, 0.25)], facing: [b(-0.1, 0.1), 1, b(-0.35, 0.35)], locked: r() < 0.6 }, route: { face, wrap: b(20, 180) }, controls: { cup: b(-20, 35), curlLeft: b(-30, 30), curlRight: b(-30, 30), tipBend: b(-60, 60), looseTip: b(5, 30) } };
  let m: any; const on = L.carrierObstacle(made.carrier);
  try { m = L.makeLeaf(spec, on); } catch (e: any) { m = { status: 'THROWS', issues: [{ code: '', message: e.message }] }; console.log(`seed ${seed} THROWS ${e.message}`); }
  const key = `${m.status} ${m.issues[0]?.code ?? ''}`; tally[key] = (tally[key] ?? 0) + 1;
  if (m.status === 'numerical-failure' || m.status === 'unverified' || m.status === 'THROWS') { nc++; console.log(`seed ${seed} ${kind}: ${key}: ${m.issues[0].message}`); }
  if (m.status !== 'ok') continue;
  const t: number[] = []; for (let i = 0; i < 7; i++) { const s = performance.now(); L.makeLeaf(spec, on); t.push(performance.now() - s); } times.push(L.med(t));
  facet = Math.min(facet, m.readings.clearance.least);
  const d = L.deepest(m.carrier, on.clearance, 700, 24), P = m.carrier.evaluate(d.c, d.u, d.v).point, own = L.brute(made.carrier)(P);
  worst = Math.min(worst, own, d.d);
  if (Math.abs(own - d.d) > 1e-5) console.log(`seed ${seed}: obstacle says ${d.d}, brute force ${own}`);
  if (d.d < -0.02) console.log(`seed ${seed} ${kind}: 'ok' but exact skin ${d.d.toFixed(4)} mm deep at ${d.c} u ${d.u.toFixed(3)} v ${d.v.toFixed(3)}; solver's own least ${m.readings.clearance.least.toFixed(4)}; ${JSON.stringify(spec)}`);
  if (checked++ < CHECK) { const v = L.verdict(m.carrier, made.carrier, 0.5, 1); if (!v.valid) { bad++; console.log(`seed ${seed} ${kind} R ${R.toFixed(1)} k ${k.toFixed(2)}: checker ${v.state} ${v.depth?.toFixed(4)} ${v.bad.join(' ; ')}`); } }
}
console.log(Object.entries(tally).sort((p, q) => q[1] - p[1]).map(([k, m]) => `${m} x ${k}`).join('\n'));
console.log(`cases ${n}, supports refused ${refused}, not converged ${nc} (${((100 * nc) / n).toFixed(1)}%), deepest exact skin of an ok leaf ${worst.toFixed(5)}, solver's least incl. facets ${facet.toFixed(5)}, checker not valid ${bad} of ${Math.min(checked, CHECK)}`);
console.log(`time of ${times.length} ok cases (median of 7 each): median ${L.med(times).toFixed(1)} p95 ${L.med(times, 0.95).toFixed(1)} max ${Math.max(...times).toFixed(1)}, over 30 ms: ${times.filter((t) => t > 30).length}`);
void spins; void C;
