import { readdirSync, appendFileSync, readFileSync, writeFileSync } from 'node:fs';
import { load, planted } from './plant.ts';
const S = 'file:///C:/Users/lokes/AppData/Local/Temp/claude/s/622419409127/scratchpad/x34/';
const { prepare } = await import(S + 'dbg/src/check/prepare.ts'), { joinItem } = await import(S + 'dbg/src/check/join.ts');
const [kinks, filter, shard, out] = process.argv.slice(2), [i0, of] = shard.split('/').map(Number);
const look = (name: string, kink: number, s: any) => { let seam = 0, hit = 0; const e: number[][] = [], feat: any[] = [];
  (globalThis as any).trace = (d: any) => { const on = d.m.part[d.edge.from] !== d.m.part[d.edge.to], sure = d.out && d.out.angle - d.out.error > 5; if (on) { seam++; if (sure) hit++; } if (sure) e.push([d.edge.p, d.edge.q]); const c: any = d.crease; if (d.out && c.f && c.f.raw[0] - c.f.raw[1] > 5) feat.push({ on, grid: c.grid, alone: c.alone, e: [d.edge.p, d.edge.q], ...c.f }); };
  const it = joinItem(prepare(s.mesh), s);
  const at = new Map<number, number>(), f = (x: number): number => { while (at.has(x) && at.get(x) !== x) x = at.get(x)!; return x; };
  for (const [p, q] of e) { if (!at.has(p)) at.set(p, p); if (!at.has(q)) at.set(q, q); at.set(f(p), f(q)); } const c: any = {}; for (const [p] of e) c[f(p)] = (c[f(p)] ?? 0) + 1;
  appendFileSync(out, JSON.stringify({ name, kink, seam, hit, all: e.length, chain: Math.max(0, ...Object.values(c) as number[]), feat, v: it.issues.map((x: any) => x.code).join() }) + '\n'); };
if (filter === 'IRR') {
  const E = 'file:///E:/projects/personal/engine/';
  let t = readFileSync('E:/projects/personal/engine/test/check/irregular.test.ts', 'utf8').replaceAll("from '../../", `from '${E}`).replaceAll("from '../", `from '${E}test/`).replaceAll("from './", `from '${E}test/check/`).replaceAll("from 'manifold-3d'", `from '${E}node_modules/manifold-3d/manifold.js'`).replace(/^( *)test\(/gm, '$1(() => {})(').replace('function cut(', 'export function cut(').replace('const SHAPES', 'export const SHAPES');
  writeFileSync(new URL('./irrshapes.ts', import.meta.url), t); const { cut, SHAPES } = await import(S + 'irrshapes.ts');
  let i = 0; for (const [n, sh] of Object.entries(SHAPES) as any) for (const smooth of [0, 10]) for (const band of [0, sh.band]) for (const edge of [1.4, 0.9, 0.6]) for (const k of [0, 8, 12]) if (i++ % of === i0) look(`${n} ${smooth} ${band} ${edge}`, k, cut({ ...sh, band }, edge, smooth, k));
} else for (const f of readdirSync(new URL('./fillets/', import.meta.url)).filter((f) => new RegExp(filter).test(f)).filter((_, i) => i % of === i0)) for (const k of kinks.split(',').map(Number)) { const d = load(new URL('./fillets/' + f, import.meta.url).pathname.slice(1)); look(f, k, planted(d.subject, k, 0.5 * d.fillet)); }
