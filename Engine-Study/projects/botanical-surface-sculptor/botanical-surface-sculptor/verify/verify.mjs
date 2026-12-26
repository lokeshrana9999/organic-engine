// Independent verification. Run all: node verify/verify.mjs   One group or check: node verify/verify.mjs --only <id>
// --list shows the groups, --jobs <n> sets the number of worker processes. Exit code 1 on any failure.
import { fork } from 'node:child_process';
import os from 'node:os';
import { fileURLToPath } from 'node:url';
import { Recorder, finish } from './lib/report.mjs';

const args = process.argv.slice(2), arg = (n) => { const i = args.indexOf(n); return i < 0 ? null : args[i + 1]; };
const here = fileURLToPath(import.meta.url);
const COMMAND = 'node verify/verify.mjs';

async function load() {
  const all = {};
  for (const f of ['patch', 'leaf', 'regressions', 'examples', 'requests']) Object.assign(all, (await import(`./cases/${f}.mjs`)).groups);
  return all;
}

if (process.send && process.env.BSS_WORKER) {
  const groups = await load();
  process.on('message', async ({ group, options }) => {
    const r = new Recorder(COMMAND); r.group = group;
    const t = performance.now();
    try { await groups[group](r, options); } catch (e) {
      r.add({ id: 'threw', name: 'the case ran to its end', kind: 'exact', expected: 'no exception', observed: String(e), pass: false, witness: String(e.stack).split('\n').slice(1, 5).map((s) => s.trim()), parameters: options });
    }
    process.send({ checks: r.checks, seconds: (performance.now() - t) / 1000 });
  });
  process.send({ ready: true });
} else {
  const started = performance.now();
  let names;
  try { names = Object.keys(await load()); } catch (e) { console.error(`The core could not be loaded: ${e.stack}`); process.exit(2); }
  if (args.includes('--list')) { console.log(names.join('\n')); process.exit(0); }
  const only = arg('--only'), PARTS = 8, split = new Set(['pairs', 'random', 'verdict']);
  const wanted = only ? names.filter((n) => only === n || only.startsWith(`${n}/`)) : names;
  if (!wanted.length) { console.error(`No group for "${only}". Groups: ${names.join(', ')}`); process.exit(2); }
  const partOf = !only || only.startsWith('verdict') ? null : /-(\d+)$/.exec(only)?.[1];
  const jobs = wanted.flatMap((group) => (!split.has(group) ? [{ group }] : Array.from({ length: PARTS }, (_, part) => ({ group, options: { part, parts: PARTS } })).filter((j) => partOf == null || +partOf === j.options.part)));
  const order = new Map(jobs.map((j, i) => [j, i])), results = [], times = {};
  const queue = [...jobs].sort((a, b) => (/^(sweep|pairs|random|verdict)/.test(b.group) ? 1 : 0) - (/^(sweep|pairs|random|verdict)/.test(a.group) ? 1 : 0));
  const workers = Math.min(+(arg('--jobs') ?? os.cpus().length), queue.length);
  await Promise.all(Array.from({ length: workers }, () => new Promise((done) => {
    let child, job;
    const next = () => { job = queue.shift(); if (job) child.send(job); else { child.removeAllListeners('exit'); child.disconnect(); done(); } };
    const start = () => {
      child = fork(here, [], { env: { ...process.env, BSS_WORKER: '1' }, execArgv: ['--max-old-space-size=3072'] });
      child.on('message', (m) => { if (m.checks) { results.push([order.get(job), m.checks]); const n = job.options ? `${job.group}#${job.options.part}` : job.group; times[n] = +m.seconds.toFixed(1); process.stderr.write(`  ${n} ${m.seconds.toFixed(1)} s, ${m.checks.filter((c) => c.pass === false).length} failed\n`); } next(); });
      child.on('exit', (code, signal) => {
        if (job) { const r = new Recorder(COMMAND); r.group = job.group; r.add({ id: 'crashed', name: 'the worker survived the case', kind: 'exact', expected: 'exit 0', observed: `exit ${code} ${signal ?? ''}`, pass: false, parameters: job.options }); results.push([order.get(job), r.checks]); }
        if (queue.length) start(); else done();
      });
    };
    start();
  })));
  let checks = results.sort((a, b) => a[0] - b[0]).flatMap((x) => x[1]);
  if (only?.includes('/')) checks = checks.filter((c) => c.id === only || c.id.endsWith('/threw') || c.id.endsWith('/crashed'));
  const file = only ? null : fileURLToPath(new URL('./report.json', import.meta.url));
  process.exitCode = finish(checks, { file, title: 'Independent verification', seconds: (performance.now() - started) / 1000, extra: { groupSeconds: times } });
}
