// Random stems with rings, grooves, ovals, bends: the obstacle's distance against real surface points.
// node truth.ts <which solver folder or 'now'> <shapes> <from>
import { rng, makeTube } from '../v06c/lib.ts';
const which = process.argv[2] ?? 'now', N = Number(process.argv[3] ?? 60), from = Number(process.argv[4] ?? 0);
const { carrierObstacle } = await import(which === 'now' ? 'file:///E:/projects/personal/engine/src/solvers/leaf/index.ts' : `./${which}/index.ts`);
let asked = 0, none = 0, too = 0, most = 0, wrongSide = 0, short = 0; const kinds: Record<string, number[]> = {};
let time = 0, better = 0;
for (let seed = from; seed < from + N; seed++) {
  const r = rng(seed + 90000), b = (x: number, y: number) => x + (y - x) * r(), kind = ['ring', 'rings', 'groove', 'wavy', 'oval', 'smooth', 'step'][seed % 7];
  const R = b(5, 22), L = b(80, 400), rad: number[][] = [[0, R]], P = (z: number, y: number) => rad.push([z / L, y]);
  if (kind === 'ring' || kind === 'groove' || kind === 'oval') { const w = b(0.4, 8), h = (kind === 'groove' ? -0.6 : 1) * Math.min(b(0.2, 3), R * 0.4), z = b(0.2, 0.8) * L; if (kind !== 'oval') { P(z - w / 2, R); P(z, R + h); P(z + w / 2, R); } }
  if (kind === 'rings') { const n = 2 + Math.floor(r() * 6); for (let i = 0; i < n; i++) { const w = b(0.6, 6), z = ((i + 1) * L) / (n + 1); P(z - w / 2, R); P(z, R + b(0.3, 2.5)); P(z + w / 2, R * b(0.97, 1)); } }
  if (kind === 'wavy') { const n = 6 + Math.floor(r() * 20); for (let i = 1; i < n; i++) P((i * L) / n, R * b(0.75, 1.1)); }
  if (kind === 'step') { const w = b(1, 12), z = b(0.2, 0.8) * L, q = R * b(0.2, 0.7); P(z - w / 2, R); P(z + w / 2, q); rad.push([1, q]); } else rad.push([1, R * b(0.7, 1.1)]);
  const s = b(0, 0.06) * L, m = makeTube({ part: 'stem', points: [[0, 0, 0], [b(-s, s), b(-s, s), L / 2], [0, 0, L]], radius: rad as any, oval: kind === 'oval' ? [[0, 1], [0.45, 1], [0.45 + b(0.005, 0.05), b(0.5, 0.8)], [1, 0.7]] : r() < 0.5 ? 1 : b(0.45, 1), twist: r() < 0.5 ? 0 : [[0, 0], [1, b(-180, 180)]] });
  if (m.status !== 'ok') continue;
  const c = m.carrier, id = c.charts[0].id; let on: any;
  try { on = carrierObstacle(c); } catch (e: any) { console.log(seed, kind, 'refused', e.message); continue; }
  // Where to look: near the features, else anywhere.
  const k = (kinds[kind] ??= [0, 0, 0, 0, 0]), marks = rad.slice(1, -1).map((q) => q[0]);
  // A cloud dense along v near the marks.
  const vs: number[] = []; for (let i = 0; i <= 1200; i++) vs.push(i / 1200); for (const q of marks) for (let i = -300; i <= 300; i++) { const v = q + (i * 5) / 300 / L; if (v > 0 && v < 1) vs.push(v); }
  vs.sort((x, y) => x - y);
  const NU = 72, cloud = new Float64Array(3 * NU * vs.length); vs.forEach((v, i) => { for (let j = 0; j < NU; j++) cloud.set(c.evaluate(id, j / NU, v).point, 3 * (i * NU + j)); });
  for (let q = 0; q < 60; q++) {
    const v = marks.length && r() < 0.8 ? Math.min(0.999, Math.max(0.001, marks[Math.floor(r() * marks.length)] + b(-6, 6) / L)) : r(), S = c.evaluate(id, r(), v), h = r() < 0.15 ? -b(0, 0.5) : r() < 0.5 ? b(0, 1.5) : b(0, 40), p = [0, 1, 2].map((d) => S.point[d] + h * S.normal[d]);
    const t0 = performance.now(), said = on.clearance(p); time += performance.now() - t0; asked++; k[0]++;
    if (Number.isNaN(said)) { none++; k[1]++; continue; }
    let bk = 0, best = Infinity; for (let i = 0; i < cloud.length; i += 3) { const e = (cloud[i] - p[0]) ** 2 + (cloud[i + 1] - p[1]) ** 2 + (cloud[i + 2] - p[2]) ** 2; if (e < best) { best = e; bk = i; } }
    // Refine: pattern search on the carrier itself.
    let u = ((bk / 3) % NU) / NU, w = vs[Math.floor(bk / 3 / NU)], hu = 1 / NU, hv = 1 / 1200, T: any = c.evaluate(id, u, w); const D = (x: any) => Math.hypot(x.point[0] - p[0], x.point[1] - p[1], x.point[2] - p[2]); let d = D(T);
    for (let it = 0; it < 400 && hu > 1e-8; it++) { let ok = false; for (const [x, y] of [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [-1, -1], [1, -1], [-1, 1]]) { const U = u + x * hu - Math.floor(u + x * hu), V = Math.min(1, Math.max(0, w + y * hv)), Q = c.evaluate(id, U, V), e = D(Q); if (e < d - 1e-13) { d = e; u = U; w = V; T = Q; ok = true; break; } } if (!ok) { hu /= 2; hv /= 2; } }
    const side = Math.sign([0, 1, 2].reduce((x, e) => x + (p[e] - T.point[e]) * T.normal[e], 0));
    if (Math.abs(said) > d + 1e-4) { if (!too) { (globalThis as any).TR = 1; on.clearance([0, 0, 0]); console.log('----'); on.clearance(p); (globalThis as any).TR = 0; } too++; k[2]++; most = Math.max(most, Math.abs(said) - d); if (k[2] < 4) console.log(`${seed} ${kind} R ${R.toFixed(1)} L ${L.toFixed(0)}: says ${said}, a point is ${d} away (made ${h.toFixed(3)} off at v ${v.toFixed(4)}), TABLE ${JSON.stringify(on.table)} CHECK ${(() => { const a = on.address(p), f = on.foot(p), s = c.evaluate('side', a.u, a.v); const o = [0,1,2].map((d) => p[d] - s.point[d]); const d = Math.hypot(...o); return JSON.stringify({ d, cos: o.reduce((x, y, k) => x + y * s.normal[k], 0) / d, foot: f, s }); })()} marks ${marks} radii ${rad.map((q) => q[1].toFixed(2))}, p ${p}, foot ${JSON.stringify(on.address(p))}, real ${u} ${w}`); }
    else if (Math.sign(said) !== side && d > 1e-4) { wrongSide++; k[3]++; }
    // Closer than any real point would be a made-up answer.
    if (Math.abs(said) < d - 1e-3) { const a = on.address(p), s = c.evaluate(a.chart, a.u, a.v).point; if (Math.abs(Math.hypot(s[0] - p[0], s[1] - p[1], s[2] - p[2]) - Math.abs(said)) > 1e-5) { short++; k[4]++; } else better++; }
  }
}
console.log(which, { asked, none, too, most, wrongSide, short, better, microseconds: (1000 * time) / asked }, 'kind: asked, none, too far, wrong side, too near', JSON.stringify(kinds));
