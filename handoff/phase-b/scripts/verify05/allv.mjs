// node all.mjs <out.jsonl> <parallel> <job>...   job = case[:runs[:spoil]]
import { spawn } from 'node:child_process';
import { appendFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
const [file, n, ...jobs] = process.argv.slice(2), one = fileURLToPath(new URL('./onev.ts', import.meta.url));
const work = async () => { for (let j = jobs.shift(); j; j = jobs.shift()) await new Promise((done) => {
  const p = spawn(process.execPath, [one, ...j.split(':')]); let o = '', e = '';
  p.stdout.on('data', (d) => { o += d; }); p.stderr.on('data', (d) => { e += d; });
  p.on('close', (code) => { appendFileSync(file, o.trim() ? o.trim() + '\n' : JSON.stringify({ name: j, exit: code, err: e.slice(0, 800) }) + '\n'); done(); });
}); };
await Promise.all(Array.from({ length: +n }, work));
