// node runbench.mjs <old|new> <kinks> <filter> <label>: bench.ts on 14 processes, then a table.
import { spawn } from 'node:child_process';
import { writeFileSync } from 'node:fs';
const [which, kinks, filter, label] = process.argv.slice(2), N = 14, here = new URL('.', import.meta.url).pathname.slice(1);
const t0 = performance.now();
const out = await Promise.all(Array.from({ length: N }, (_, i) => new Promise((done) => {
  const p = spawn(process.execPath, [here + 'bench.ts', which, kinks, filter, `${i}/${N}`]); let s = '', e = '';
  p.stdout.on('data', (d) => (s += d)); p.stderr.on('data', (d) => (e += d)); p.on('close', () => { if (e) console.log(e.slice(0, 600)); done(s); });
})));
const rows = out.join('').trim().split('\n').filter(Boolean).map((l) => JSON.parse(l));
writeFileSync(here + `logs/bench-${label}.jsonl`, rows.map((r) => JSON.stringify(r)).join('\n'));
const table = new Map();
for (const r of rows) { const key = `kink ${String(r.kink).padStart(2)} ${r.kind.padEnd(5)} ${r.way.padEnd(4)} k ${r.k}`; const t = table.get(key) ?? [0, 0, 0]; t[{ crease: 0, open: 1, ok: 2 }[r.v]]++; table.set(key, t); }
console.log('crease / open / ok'); for (const k of [...table.keys()].sort()) console.log(k, table.get(k).join(' '));
const ms = rows.map((r) => r.ms).sort((a, b) => a - b); console.log('ms median', ms[ms.length >> 1], 'most', ms.at(-1), 'wall s', ((performance.now() - t0) / 1000).toFixed(0));
