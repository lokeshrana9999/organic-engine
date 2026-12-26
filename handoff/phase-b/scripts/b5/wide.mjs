// Runs the verifier's scripts against the current code, 8 at a time, output and exit codes to after2/.
import { spawn } from 'node:child_process';
import { createWriteStream, mkdirSync, writeFileSync } from 'node:fs';
mkdirSync('after2', { recursive: true });
const jobs = [
  ...['ridgesA', 'ridgesB', 'cones', 'front', 'low', 'low2', 'amp', 'one', 'clear', 'dir', 'hold', 'res', 'size', 'engraved', 'study2', 'mustfail'].map((s) => ['attack.ts', s]),
  ...Array.from({ length: 12 }, (_, i) => ['attack.ts', `f${2 * i},f${2 * i + 1}`]),
  ...[0, 1, 2, 3, 4].map((i) => ['more.ts', `mild-${i}`]),
  ...Array.from({ length: 10 }, (_, i) => ['zero2.ts', String(i), '10']),
];
const codes = {}, t0 = Date.now();
await Promise.all(Array.from({ length: 8 }, async () => {
  for (let j; (j = jobs.shift());) {
    const name = `${j[0] === 'zero2.ts' ? 'zero' : 'attack'}-${j[1]}`;
    codes[name] = await new Promise((done) => { const p = spawn('node', j), o = createWriteStream(`after2/${name}.txt`); p.stdout.pipe(o); p.stderr.pipe(o, { end: false }); p.on('close', done); });
    writeFileSync('after2/codes.json', JSON.stringify(codes));
  }
}));
console.log('minutes', ((Date.now() - t0) / 60000).toFixed(1), 'nonzero', Object.entries(codes).filter(([, c]) => c));
