// For each mesh: the edges that convict, with every quantity a rule could use. One line per edge, to logs/convict-*.jsonl
import { readdirSync, readFileSync, writeFileSync, appendFileSync } from 'node:fs';
import { load, planted } from './plant.ts';
const S = 'file:///C:/Users/lokes/AppData/Local/Temp/claude/s/622419409127/scratchpad/x34/dbg/src/check/';
let src = readFileSync(new URL('./dbg/src/check/crease.ts', import.meta.url), 'utf8');
if (!src.includes('why?.(')) {
  src = src.replace("  return usual ? open(worst.angle) : worst;\n}", "  if (!usual) (globalThis as any).why?.({ e: [edge.p, edge.q], wide, plain, turned, worst, seen, usual: usualTurn(m, edge, along, blur), ...(globalThis as any).last });\n  return usual ? open(worst.angle) : worst;\n}")
    .replace("      const found = way();", "      const found = way(); (globalThis as any).last = { ...(globalThis as any).last, way: ways.indexOf(way), of: zones.length };")
    .replace("      if (fit.angle - fit.error <= mark || Math.max(", "      (globalThis as any).last = { a: sweep(m, a.triangles, along, blur), b: sweep(m, b.triangles, along, blur) };\n      if (fit.angle - fit.error <= mark || Math.max(")
    .replace("    if (between === undefined || worst.angle <= between) return", "    (globalThis as any).why?.({ e: [edge.p, edge.q], wide, plain, turned, between, worst, ...(globalThis as any).last });\n    if (between === undefined || worst.angle <= between) return");
  writeFileSync(new URL('./dbg/src/check/crease.ts', import.meta.url), src);
}
const { prepare } = await import(S + 'prepare.ts'), { joinItem } = await import(S + 'join.ts');
const [kinks, filter, shard, out] = process.argv.slice(2), [i0, of] = shard.split('/').map(Number);
for (const f of readdirSync(new URL('./fillets/', import.meta.url)).filter((f) => new RegExp(filter).test(f)).filter((_, i) => i % of === i0)) for (const kink of kinks.split(',').map(Number)) {
  const d = load(new URL('./fillets/' + f, import.meta.url).pathname.slice(1)), s = planted(d.subject, kink, 0.5 * d.fillet), rows: any[] = [];
  (globalThis as any).why = (x: any) => rows.push(x);
  joinItem(prepare(s.mesh), s);
  appendFileSync(out, JSON.stringify({ f, kink, rows }) + '\n');
}
