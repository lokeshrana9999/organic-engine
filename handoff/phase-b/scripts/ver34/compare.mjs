// Verifier: adds up my sweep and holds it against the study's own list of requests that were not ok.
import { readFileSync } from 'node:fs';
const rows = [0, 1, 2, 3, 4, 5, 6, 7].flatMap((i) => readFileSync(new URL(`sweep-${i}.jsonl`, import.meta.url), 'utf8').trim().split('\n').map((x) => JSON.parse(x)));
const d = JSON.parse(readFileSync('E:/projects/personal/engine/Engine-Study/projects/clay-workbench/clay-workbench/results/sweep.json', 'utf8')).data;
console.log('study counts', JSON.stringify(d.count), 'rows', d.rows.map((r) => `${r.scalar} ${r.ok}`).join('; '));
const notOk = new Set(d.notOk.map((o) => o.tag)); let wrong = 0;
for (const r of rows) { const theirs = [...notOk].some((t) => t.startsWith(r.tag)); if (theirs === (r.status === 'ok')) { wrong++; console.log('status differs from study', r.tag, r.status); } }
const ok = rows.filter((r) => r.status === 'ok'), n = (l) => l.reduce((s, r) => s + r.n, 0), refused = ok.filter((r) => !r.valid);
console.log(`requests ${n(rows)}, ok ${n(ok)}, refused ${n(refused)} = ${(100 * n(refused) / n(ok)).toFixed(2)}%, status differences ${wrong}`);
for (const r of refused) console.log(JSON.stringify(r));
console.log('valid although my count finds crossings:', JSON.stringify(ok.filter((r) => r.valid && r.own).map((r) => [r.tag, r.own, r.states])));
console.log('contact states among valid', JSON.stringify(ok.filter((r) => r.valid).reduce((m, r) => ({ ...m, [r.states]: (m[r.states] ?? 0) + r.n }), {})), 'parts', [...new Set(ok.map((r) => r.parts))], 'own crossings in refused', refused.map((r) => r.own).join());
