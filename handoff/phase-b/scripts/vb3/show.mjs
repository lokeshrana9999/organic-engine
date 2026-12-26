import { readFileSync, readdirSync } from 'node:fs';
for (const f of readdirSync('.').filter((f) => /^(marks|attack).*\.txt$/.test(f))) for (const l of readFileSync(f, 'utf8').split('\n')) {
  if (!l.startsWith('{')) { if (l.trim()) console.log('RAW', f, l.slice(0, 200)); continue; }
  const r = JSON.parse(l);
  if (r.refused) { console.log(r.name, 'REFUSED', JSON.stringify(r.issue).slice(0, 300)); continue; }
  const bad = r.status === 'ok' && (r.cross > 0 || r.checker === false || r.base > 0 || r.gap < r.clearance - 0.015);
  console.log(bad ? '***' : '   ', r.name, '@', r.o, r.status, `bare ${r.bare}`, `x ${r.cross} gap ${r.gap}/${r.clearance} base ${r.base} (${r.baseBare}) chk ${r.checker} ${r.pairs} grow ${r.growth} ${r.withRelief} ${r.ms}ms`, r.codes.join(' ').slice(0, 160), (r.failed ?? []).join(' ').slice(0, 160), r.meshErr ?? '', r.checkErr ?? '');
}
