// node sweep.ts <fork|leaf> <seed0> <seed1> <edges as share of radius, comma list>
import { ballUnion, brief, check, facets, leaf, level, random, remesh, roundCone, roundUnion, subject, through, truth, unit, type Shape, type Tri, type V } from './lib.ts';
const [kind, s0, s1, list] = process.argv.slice(2), edges = list.split(',').map(Number);
export function make(kind: string, seed: number): Shape & { say: string } {
  const next = random(seed * 7919 + 13), p = (a: number, b: number) => a + (b - a) * next();
  const share = [0.3, 0.45, 0.65, 1][seed % 4], ball = seed % 8 < 4;
  if (kind === 'fork') {
    const r = 2.2, R = r * p(1.05, 2), lean = p(25, 90) * Math.PI / 180, f = share * r, L = 3.2 * R + 4 * r;
    const d: V = [Math.sin(lean), 0, Math.cos(lean)], reach = (R + 4.5 * r + 2 * f) / Math.sin(lean) ** 0.7;
    const a = roundCone([0, 0, -L * .8], [p(-1, 1), p(-1, 1), L * 1.1], R * 1.06, R * .92), b = roundCone([0, 0, 0], [d[0] * reach, p(-1.5, 1.5), d[2] * reach], r * 1.05, r * .85);
    const hi = Math.max(L * 1.1 + R, d[2] * reach + r) + 1;
    return { a, b, field: (ball ? ballUnion : roundUnion)(a, b, f), lo: [-R - 3, -R - 3, -L * .8 - R - 2], hi: [Math.max(R + 3, d[0] * reach + r + 1), R + 3, hi], fillet: f, radius: r, at: [R, 0, 0], say: `R/r ${(R / r).toFixed(2)} lean ${(lean * 57.3).toFixed(0)} f/r ${share} ${ball ? 'ball' : 'round'}` };
  }
  // Leaf 0.6 thick, base half-width about 1.8, on a stem of 3.2: fillets from the local radius of 1.1.
  const r = 1.1, R = p(2.4, 3.4), lean = p(35, 90) * Math.PI / 180, f = share * r, h = p(.25, .4), w = p(1.4, 2.1);
  const x: V = [Math.sin(lean), 0, Math.cos(lean)], roll = p(0, 1) < .5 ? 0 : p(-1.2, 1.2), z0: V = [-Math.cos(lean), 0, Math.sin(lean)], z = unit([z0[0] * Math.cos(roll), Math.sin(roll), z0[2] * Math.cos(roll)]);
  const l = (R + 6) / Math.sin(lean), a = roundCone([0, 0, -8], [p(-.5, .5), 0, 11], R * 1.04, R * .95), b = leaf([0, 0, 0], x, z, l, w, w * p(1, 1.6), h);
  return { a, b, field: (ball ? ballUnion : roundUnion)(a, b, f), lo: [-R - 2, -R - 3, -8 - R - 2], hi: [R + 13, R + 3, Math.max(11 + R + 2, x[2] * l + 6)], fillet: f, radius: r, at: [R, 0, 0], say: `R ${R.toFixed(2)} lean ${(lean * 57.3).toFixed(0)} roll ${roll.toFixed(2)} thick ${(2 * h).toFixed(2)} w ${w.toFixed(2)} f/r ${share} ${ball ? 'ball' : 'round'}` };
}
if (process.argv[1].endsWith('sweep.ts')) {
  const tally: Record<string, number[]> = {};
  for (let seed = +s0; seed < +s1; seed++) {
    const s = make(kind, seed);
    const base = level(s, 0.3 * s.radius, 2);
    const H = [3e-2, 1e-2, 1e-3, 1e-4], t = H.map((h) => truth(s, base.P, h * s.radius));
    // Turn over a step may not exceed what the tightest bend explains; a jump would.
    const tight = Math.max(...t.map((x, i) => (x * Math.PI) / 180 / H[i]));
    const ok = tight < 12 && t[3] < .1;
    console.log(`# ${kind} ${seed} ${s.say} exact normal turn over 3e-2,1e-2,1e-3,1e-4 r: ${t.map((x) => x.toFixed(3))} least bend radius ${(1 / tight).toFixed(2)} r ${ok ? 'smooth' : 'NOT SMOOTH, skipped'}`);
    if (!ok) continue;
    for (const share of edges) {
      const e = share * s.radius, even = (_: V) => e;
      // Finer in the fillet: what a method that refines near the join would make.
      const fine = (q: V) => { const d = Math.abs(s.a(q) - s.b(q)); return Math.min(e, Math.max(Math.min(e, s.fillet * .35), .35 * d)); };
      const ways: [string, () => Tri][] = [
        ['level0', () => level(s, e, 0)], ['level10', () => level(s, e, 10)], ['levelcut', () => through(s, level(s, e, 4))],
        ['even', () => remesh(s, base, even)], ['evenseam', () => remesh(s, through(s, base), even)], ['evencut', () => through(s, remesh(s, base, even))], ['fineseam', () => remesh(s, through(s, base), fine)],
      ];
      for (const [name, way] of ways) {
        let line = '';
        try {
          const m = way(), q = facets(s, m), r = check(subject(s, m)), it = r.items.find((x: any) => x.name === 'join');
          const crease = it.issues.some((x: any) => x.code === 'join-crease'), definite = r.items.filter((x: any) => x.outcome === 'fail').flatMap((x: any) => x.issues.map((y: any) => y.code)).filter((c: string) => c !== 'join-unresolved');
          const key = `${name} f/r ${s.fillet / s.radius < .4 ? '0.30' : (s.fillet / s.radius).toFixed(2)} e/r ${share}`, x = (tally[key] ??= [0, 0, 0, 0, 0]);
          x[0]++; if (r.valid) x[1]++; if (crease) x[2]++; if (it.outcome === 'unresolved') x[3]++; if (definite.some((c: string) => c !== 'join-crease')) x[4]++;
          if (!r.valid) line = `${definite.length ? 'FAULT' : 'open'} ${brief(r)} | tri ${m.T.length / 3} turn ${q.turn.toFixed(0)} edge ${q.edge.toFixed(2)} min ${q.min.toFixed(3)}`;
        } catch (x: any) { line = 'ERR ' + x.message; }
        if (line) console.log(`${seed} e/r ${share} ${name} ${line}`);
      }
    }
  }
  console.log('key: n valid crease unresolved otherfault'); for (const k of Object.keys(tally).sort()) console.log('T', k, tally[k].join(' '));
}
