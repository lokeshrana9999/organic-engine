// Adds the numbers behind each reading to the traced copy, and has share.ts write them down.
import { readFileSync, writeFileSync } from 'node:fs';
const f = 'dbg/src/check/crease.ts'; let s = readFileSync(f, 'utf8');
const put = (a, b) => { if (s.split(a).length !== 2) throw new Error(a); s = s.replace(a, () => b); };
put('error: 0, alone: calm() } : open(between);', 'error: 0, alone: calm(), f: { plain, near: -1, seen: [between], usual: false, raw: [between, 0], sw: calm() ? 0 : 99 } } as any : open(between);');
put('  return usual ? open(worst.angle) : { ...worst, alone: (worst.grid && plain <= DRAWN) || plain - more <= mark / 2 || calm() };', '  const res: any = usual ? open(worst.angle) : { ...worst, alone: (worst.grid && plain <= DRAWN) || plain - more <= mark / 2 || calm() }; (res as any).f = { plain, near: plain - more, seen: seen && [seen.angle, seen.error, seen.coarse], end: smoothEnd, usual: !!usual, raw: [worst.angle, worst.error], sw: Math.max(...[edge.from, edge.to].map((t, i) => { const g = gather(m, edge.p, t, blur, along, scale(outward, i ? 1 : -1), (x) => !m.degenerate[x] && dot(normalOf(m, x), normalOf(m, t)) > SAME_FACE); return sweep(m, g.triangles, along, blur); })) }; return res;');
writeFileSync(f, s);
let t = readFileSync('share.ts', 'utf8');
if (!t.includes('feat')) {
  t = t.replace('if (sure) e.push([d.edge.p, d.edge.q]);', 'if (sure) e.push([d.edge.p, d.edge.q]); const c: any = d.crease; if (d.out && c.f && c.f.raw[0] - c.f.raw[1] > 5) feat.push({ on, grid: c.grid, alone: c.alone, e: [d.edge.p, d.edge.q], alone: c.alone, ...c.f });')
    .replace('const e: number[][] = [];', 'const e: number[][] = [], feat: any[] = [];').replace('v: it.issues', 'feat, v: it.issues');
  writeFileSync('share.ts', t);
}
