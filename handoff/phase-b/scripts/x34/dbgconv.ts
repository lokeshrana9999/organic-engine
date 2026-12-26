// Lists the edges that convict (or, with `open`, that stay open) on smooth fillets.
import { readFileSync } from 'node:fs';
import { load, planted } from './plant.ts';
import { byNormals, sides } from './steady.ts';
const S = 'file:///C:/Users/lokes/AppData/Local/Temp/claude/s/622419409127/scratchpad/x34/';
const { prepare, normalOf } = await import(S + 'dbg/src/check/prepare.ts'), { joinItem } = await import(S + 'dbg/src/check/join.ts');
const [label, what, kinkText, ...pick] = process.argv.slice(2);
const rows = readFileSync(new URL(`./logs/bench-${label}.jsonl`, import.meta.url), 'utf8').split('\n').map((l) => JSON.parse(l)).filter((r) => r.kink === +kinkText && r.v === what && (!pick[0] || new RegExp(pick[0]).test(`${r.kind}_${r.seed}_${r.type}_${r.share}_${r.way}_${r.k}`)));
for (const r of rows.slice(0, +(pick[1] ?? 12))) {
  const f = `${r.kind}_${r.seed}_${r.type}_${r.share}_${r.way}_${r.k}.bin`, d = load(new URL('./fillets/' + f, import.meta.url).pathname.slice(1)), s = planted(d.subject, r.kink, 0.5 * d.fillet), m = prepare(s.mesh);
  let n = 0, total = 0; console.log('#', f, 'fillet', d.fillet.toFixed(2), 'radius', s.joins[0].radius.toFixed(2));
  (globalThis as any).trace = (t: any) => {
    const o = t.out; total++; if (!o || (what === 'crease' ? o.angle - o.error <= 5 || !(o.grid || o.angle > 45) : o.angle + o.error <= 5) || n++ >= 5) return;
    const blur = 0.02 * s.joins[0].radius, x = sides(t.m, t.edge, blur), b = byNormals(t.m, t.edge, blur), h = (u: number) => (2 * t.m.area[u] / Math.max(...[0, 1, 2].map((k) => Math.hypot(...[0, 1, 2].map((c) => t.m.P[t.m.tp[3 * u + k]][c] - t.m.P[t.m.tp[3 * u + (k + 1) % 3]][c]))))).toFixed(3);
    console.log('  fold', t.fold.toFixed(1), 'out', o.angle.toFixed(1), o.error.toFixed(1), 'next', x.from[0]?.turn.toFixed(1), x.to[0]?.turn.toFixed(1), 'usual', (x.from[0]?.rate * x.wf + x.to[0]?.rate * x.wt).toFixed(1), 'normals', b?.jump.toFixed(1), b?.error.toFixed(1), 'slim', h(t.edge.from), h(t.edge.to), 'blur', blur.toFixed(3), 'grid', o.grid, 'blend', t.blended.join(), t.claims.join(), 'slant', t.runs);
  };
  joinItem(m, s); console.log('  edges looked at', total, 'flagged', n);
}
