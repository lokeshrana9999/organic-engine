// node runshare.mjs <label> <kinks>: share.ts over the irregular test shapes and the fillets on 14 processes, into logs/SI-<label>.jsonl and logs/SF-<label>.jsonl
import { spawn } from 'node:child_process';
import { mkdirSync, readFileSync, writeFileSync, existsSync } from 'node:fs';
const [label, kinks = '0,8'] = process.argv.slice(2), N = 14, dir = `logs/run-${label}-${Date.now()}`; mkdirSync(dir);
const run = (args) => new Promise((done) => { const p = spawn(process.execPath, ['share.ts', ...args]); let e = ''; p.stderr.on('data', (d) => (e += d)); p.on('close', () => { if (e) console.log(e.slice(0, 500)); done(); }); });
await Promise.all(Array.from({ length: N }, async (_, i) => { await run(['0,8,12', 'IRR', `${i}/${N}`, `${dir}/I${i}`]); await run([kinks, '_0.(35|17|12)', `${i}/${N}`, `${dir}/F${i}`]); }));
for (const k of 'IF') writeFileSync(`logs/S${k}-${label}.jsonl`, Array.from({ length: N }, (_, i) => `${dir}/${k}${i}`).filter(existsSync).map((f) => readFileSync(f, 'utf8')).join(''));
