// Which bounds against which bend: for each case and opening, the largest bound*curvature on both sides, and what a mesh says.
import { B, all, cones, fadeFrom, layer, partsOf, ridges, studyVeins, table, verdict } from './kit.ts';
import { bumps, ownVeins } from '../vbud/lib.ts';
const d = (): any => B.defaultRequest();
const outer = (t: any, a: number) => all(d(), 'back', t, a).filter((l: any) => l.part.startsWith('R0'));
export const C: Record<string, [() => any[], number[]]> = {
  veins: [() => all(d(), 'back', studyVeins(), 0.45), [0, 0.1, 0.3, 1]],
  engraved: [() => all(d(), 'back', studyVeins(), 0.45, -1), [0, 0.3]],
  frontveins: [() => all(d(), 'front', studyVeins(), 0.44), [0, 0.3, 1]],
  dense: [() => all(d(), 'back', ownVeins(12, 1, 0.012, 0.2), 0.45), [0, 0.2]],
  seven: [() => all(d(), 'back', ownVeins(), 0.45), [0, 0.2]],
  cones1: [() => partsOf(d()).map((p, i) => layer(p, 'back', cones(900 + i), 0.45)), [0, 0.22]],
  cones2: [() => partsOf(d()).map((p, i) => layer(p, 'back', cones(1800 + i), 0.45)), [0, 0.22]],
  bumps1: [() => partsOf(d()).map((p, i) => layer(p, 'back', bumps(100 + i), 0.45)), [0, 0.3]],
  bumps2: [() => partsOf(d()).map((p, i) => layer(p, 'back', bumps(200 + i), 0.45)), [0, 0.3]],
  bumps3: [() => partsOf(d()).map((p, i) => layer(p, 'back', bumps(300 + i), 0.45)), [0, 0.3]],
  outer08: [() => outer(table(fadeFrom(0.08)), 0.45), [0, 0.3]],
  len30: [() => all(d(), 'back', ridges(9, 0), 0.3), [0, 0.12]],
  slant30: [() => all(d(), 'back', ridges(14, 0.5), 0.3), [0, 0.12]],
  front20: [() => all(d(), 'front', ridges(12, 0.8), 0.2), [0, 0.35]],
};
for (const name of process.argv[2].split(',')) {
  const [make, os] = C[name], L = make(), bud: any = B.makeBud(d(), L);
  for (const o of os) {
    const p = bud.pose(o), raw = [0, 0];
    let real = 0, who = '';
    for (const c of p.carriers) {
      const l = L.filter((x: any) => x.part === c.part), n = 60, m = 120;
      for (const chart of ['front', 'back']) for (let i = 0; i <= n; i++) for (let j = 0; j <= m; j++) {
        const u = i / n, v = j / m, b = l.reduce((x: number, y: any) => x + y.bound({ chart, u: [Math.max(0, u - .5 / n), Math.min(1, u + .5 / n)], v: [Math.max(0, v - .5 / m), Math.min(1, v + .5 / m)] }), 0);
        if (!b) continue;
        const h = l.reduce((x: number, y: any) => x + y.height(chart, u, v).h, 0), k = c.evaluate(chart, u, v).curvature;
        raw[0] = Math.max(raw[0], b * k[0]); raw[1] = Math.max(raw[1], -b * k[1]);
        const r = Math.abs(h) * Math.max(0, h >= 0 ? k[0] : -k[1]);
        if (r > real) { real = r; who = `${c.part} ${chart} ${u.toFixed(2)} ${v.toFixed(2)}`; }
      }
    }
    const say = (e: number) => { try { const k = verdict(p, L, e); return `${k.valid} ${k.failed}`; } catch (x) { return String(x).slice(0, 90); } };
    console.log(name, o, p.status, p.room ?? '', p.issues.map((i: any) => `${i.code}:${i.parts}:${(+i.observed).toFixed(2)}`).join(' '), 'bound*k out', raw[0].toFixed(2), 'in', raw[1].toFixed(2), 'height*k', real.toFixed(2), who, '| 0.6:', say(0.6), '| 0.3:', say(0.3));
  }
}
