import { readFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
const rows = readFileSync('logs/b7.jsonl', 'utf8').split('\n').map((l) => JSON.parse(l)).filter((r) => r.kink === 0 && r.v === 'crease');
for (const r of rows) { const p = spawnSync(process.execPath, ['share.ts', '0', `${r.kind}_${r.seed}_${r.type}_${r.share}_${r.way}_${r.k}.bin`.replace('0.5.bin', '0.5'), '0/1', 'logs/only.jsonl']); if (p.stderr.length) console.log(String(p.stderr).slice(0, 300)); }
