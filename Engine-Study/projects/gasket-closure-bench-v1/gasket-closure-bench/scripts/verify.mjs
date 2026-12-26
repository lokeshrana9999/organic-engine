// Independent verification of the inspector and the generator core. No browser, no DOM.
//
//   node scripts/verify.mjs                                  everything, writes results/verify.json
//   node scripts/verify.mjs --only sweeps                    one section
//   node scripts/verify.mjs --only sweeps --case mixed/17    one case, or all cases below a prefix
// Options: --jobs <n>, --out <file>. Partial runs write nothing unless --out is given.
//
// Exit code 0: no false pass, no mismatch with a known verdict, no program error. 1: at least one. 2: bad arguments.
import { Worker, isMainThread, parentPort } from 'node:worker_threads';
import { mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { availableParallelism, cpus, platform, release, totalmem } from 'node:os';
import { createHash } from 'node:crypto';
import { dirname, join, resolve } from 'node:path';
import { performance } from 'node:perf_hooks';
import { fileURLToPath } from 'node:url';

const self = fileURLToPath(import.meta.url), root = resolve(dirname(self), '..'), results = join(root, 'results');

function options(argv) {
  const out = { only: null, case: null, jobs: null, out: null };
  for (let i = 0; i < argv.length; i++) {
    const [name, inline] = argv[i].split('='), key = name.replace(/^--/, '');
    if (!name.startsWith('--') || !(key in out)) throw new Error(`unknown argument ${argv[i]}`);
    const value = inline ?? argv[++i];
    if (value === undefined) throw new Error(`${name} needs a value`);
    out[key] = value;
  }
  return out;
}

/** Hash over src/, so that a record can be tied to the code it was made with. */
function sourceHash() {
  const h = createHash('sha256'), walk = (dir) => { for (const e of readdirSync(dir, { withFileTypes: true }).sort((a, b) => (a.name < b.name ? -1 : 1))) { const p = join(dir, e.name); if (e.isDirectory()) walk(p); else { h.update(e.name); h.update(readFileSync(p)); } } };
  walk(join(root, 'src'));
  return h.digest('hex').slice(0, 12);
}

/** Run tasks on `jobs` workers, heaviest first. A worker that dies turns its task into a program error. */
function execute(tasks, jobs, onProgress) {
  const queue = tasks.slice().sort((a, b) => b.weight - a.weight), rows = Object.assign([], { workSeconds: {} });
  return new Promise((done) => {
    let alive = 0;
    const start = () => {
      const worker = new Worker(new URL(import.meta.url));
      let task = null, ended = false;
      alive++;
      const finish = () => { if (ended) return; ended = true; if (--alive === 0) done(rows); };
      worker.on('message', (answer) => {
        if (answer) { rows.push(...answer.rows); rows.workSeconds[task.section] = (rows.workSeconds[task.section] ?? 0) + answer.ms / 1000; onProgress(rows.length); }
        task = queue.shift() ?? null;
        worker.postMessage(task);
      });
      worker.on('error', (error) => {
        if (task) rows.push({ section: task.section, id: task.cases[0], group: task.kind, fixture: task.cases[0], parameters: task.arg ?? null, expected: 'a result', observed: `worker stopped: ${error.message}`, outcome: 'program error', reproduce: `node scripts/verify.mjs --only ${task.section} --case ${task.cases[0]}` });
        if (queue.length) start();
        finish();
      });
      worker.on('exit', finish);
    };
    for (let i = 0; i < Math.min(jobs, tasks.length); i++) start();
  });
}

const pad = (x, n) => String(x ?? '-').padEnd(n), left = (x, n) => String(x ?? '-').padStart(n);
function table(head, lines) {
  const width = head.map((h, i) => Math.max(h.length, ...lines.map((l) => String(l[i] ?? '-').length)));
  const row = (l) => '  ' + l.map((x, i) => (i ? left(x, width[i]) : pad(x, width[i]))).join('  ');
  console.log(row(head)); console.log('  ' + width.map((w) => '-'.repeat(w)).join('  '));
  for (const l of lines) console.log(row(l));
}
const tally = (rows, f) => rows.filter(f).length;
const by = (rows, key) => { const m = new Map(); for (const r of rows) { const k = key(r); if (!m.has(k)) m.set(k, []); m.get(k).push(r); } return m; };
const small = (x) => (x === null || x === undefined ? '-' : x === 0 ? '0' : Math.abs(x) >= 0.001 ? x.toFixed(5) : x.toExponential(1));

function counts(rows) {
  const is = (o) => tally(rows, (r) => r.outcome === o);
  return {
    cases: rows.length, match: is('match'), falsePass: is('false pass'), falseAlarm: is('false alarm'), missedFault: is('missed fault'),
    detailMismatch: is('detail mismatch') + is('mismatch'), unresolvedByTheory: is('unresolved, allowed by theory'), unresolved: is('unresolved'),
    infeasible: is('infeasible'), numericalFailure: is('numerical failure'), skipped: is('skipped'), programError: is('program error'),
    correctVerdicts: Object.fromEntries(['closed', 'open', 'fault', 'unresolved', 'clear', 'allowed-contact'].map((v) => [v, tally(rows, (r) => r.outcome === 'match' && r.observed === v)]).filter(([, n]) => n)),
  };
}

const HEAD = ['', 'cases', 'match', 'false pass', 'false alarm', 'missed fault', 'unresolved', 'unres. by theory', 'detail diff', 'skipped', 'error'];
const line = (name, rows) => { const c = counts(rows); return [name, c.cases, c.match, c.falsePass, c.falseAlarm, c.missedFault, c.unresolved, c.unresolvedByTheory, c.detailMismatch, c.skipped, c.programError]; };

function print(section, rows) {
  console.log(`\n== ${section}`);
  if (section === 'library') table(HEAD, [...[...by(rows, (r) => r.group)].map(([k, v]) => line(k, v)), line('all', rows)]);
  if (section === 'variants') {
    console.log('  Same verdict expected. "unres. by theory": rounding removes exact coplanarity, declared before the run, not counted as a match.');
    table(HEAD, [...[...by(rows, (r) => r.group)].map(([k, v]) => line(k, v)), line('all', rows)]);
  }
  if (section === 'measure') {
    console.log('  Read back from exported JSON triangles. Errors are closed form minus mesh, in du; widths are the largest error over all cuts.');
    table(['pose', 'sampling', 'triangles', 'area', 'area err', 'width err stations', 'width err offset', 'gap err', 'covered', 'inspector', 'checks'], rows.flatMap((r) => (r.levels ?? []).map((l, i) => [i ? '' : r.id, l.level, l.triangles, l.area.toFixed(6), small(l.areaError), small(l.cuts.stations.widthMax), small(l.cuts.offset.widthMax), small(Math.max(l.cuts.stations.gapMax, l.cuts.offset.gapMax)), l.coveredFraction.toFixed(4), l.verdict, i ? '' : r.observed])));
  }
  if (section === 'sweeps') {
    console.log('  closed/open/fault count verdicts that agree with sections cut from the triangles. One pass is inspected;\n  the way back is proven by bitwise equal positions ("forward and back").');
    const inspected = rows.filter((r) => r.group !== 'forward and back' && r.group !== 'request status');
    const cells = (name, list) => { const c = counts(list), v = c.correctVerdicts; return [name, c.cases, v.closed ?? 0, v.open ?? 0, v.fault ?? 0, (v.unresolved ?? 0) + c.unresolvedByTheory + c.unresolved, c.infeasible, c.numericalFailure, c.falsePass, c.falseAlarm + c.missedFault, c.detailMismatch, c.skipped, c.programError]; };
    table(['', 'values', 'closed', 'open', 'fault', 'unresolved', 'infeasible', 'numerical', 'false pass', 'false alarm', 'differs', 'skipped', 'error'], [...[...by(inspected, (r) => r.group)].map(([k, v]) => cells(k, v)), cells('all', inspected)]);
    console.log(`  numerical failures reported by the inspector: ${inspected.reduce((n, r) => n + (r.numericalFailures ?? 0), 0)} in ${tally(inspected, (r) => r.numericalFailures !== undefined)} inspected poses`);
    for (const g of ['forward and back', 'request status']) { const list = rows.filter((r) => r.group === g); if (list.length) console.log(`  ${g}: ${tally(list, (r) => r.outcome === 'match')} of ${list.length} as expected`); }
  }
  if (section === 'continuous') {
    console.log('  "certified" holds for every instant under the stated motion. "sampled" are single poses and prove nothing in between.');
    table(['motion', 'model', 'frames', 'certified', 'unresolved', 'first contact', 'closed form', 'sampled poses', 'contradicting', 'verdict'], rows.map((r) => [r.id, r.group, r.keyframes, r.certified === undefined ? '-' : `${(100 * r.certified).toFixed(2)}%`, r.unresolved === undefined ? '-' : `${(100 * r.unresolved).toFixed(2)}%`,
      r.segments?.find((s) => s.state === 'allowed-contact')?.t0.toFixed(6), r.firstContactClosedForm, r.sampled?.poses, r.sampled?.disagree, r.observed]));
  }
}

/** Failures ever seen by a full run stay on record, with their latest state. */
function updateLog(rows, failures, source, now) {
  const file = join(results, 'failure-log.json');
  let log = { schema: 'gasket-closure-failure-log', version: '1.0.0', note: 'Every failure ever recorded by `npm run verify`, oldest first. Entries are never removed.', entries: [] };
  try { log = JSON.parse(readFileSync(file, 'utf8')); } catch (error) { if (error.code !== 'ENOENT') throw error; }
  const key = (r) => `${r.section}/${r.id}`, current = new Map(failures.map((r) => [key(r), r])), ran = new Set(rows.map(key));
  for (const e of log.entries) {
    const k = key(e);
    if (current.has(k)) { Object.assign(e, { state: 'still failing', lastSeen: now, lastSource: source }); current.delete(k); } else if (ran.has(k) && e.state !== 'no longer fails') Object.assign(e, { state: 'no longer fails', passedSince: now, passedSource: source });
  }
  for (const r of current.values()) log.entries.push({ section: r.section, id: r.id, fixture: r.fixture, parameters: r.parameters, expected: r.expected, observed: r.observed, outcome: r.outcome, mismatches: r.mismatches?.slice(0, 5), witnesses: r.witnesses, reproduce: r.reproduce, state: 'new', firstSeen: now, source });
  writeFileSync(file, JSON.stringify(log, null, 1) + '\n');
  return log.entries;
}

async function main() {
  let opt;
  const started = performance.now(), now = new Date().toISOString();
  const { plan, select, SECTIONS, FAILURES, SETTINGS } = await import('./lib/verify-sections.mjs');
  try {
    opt = options(process.argv.slice(2));
    if (opt.only && !SECTIONS.includes(opt.only)) throw new Error(`unknown section ${opt.only}`);
    if (opt.jobs && !(Number(opt.jobs) >= 1)) throw new Error('--jobs needs a positive number');
  } catch (error) { console.error(`${error.message}\nUsage: node scripts/verify.mjs [--only ${SECTIONS.join('|')}] [--case <id>] [--jobs <n>] [--out <file>]`); return 2; }
  const tasks = select(plan(), opt.only, opt.case), jobs = Math.max(1, Math.floor(Number(opt.jobs) || Math.min(availableParallelism(), 8)));
  if (!tasks.length) { console.error(`No case matches ${opt.case}.`); return 2; }
  const total = tasks.reduce((n, t) => n + t.cases.length, 0);
  if (!opt.case) console.log(`${total} cases on ${Math.min(jobs, tasks.length)} workers`);
  let shown = 0;
  const rows = await execute(tasks, jobs, (n) => { if (!opt.case && process.stdout.isTTY && n - shown > 20) { shown = n; process.stdout.write(`\r  ${n} of ${total} `); } });
  if (shown) process.stdout.write('\r' + ' '.repeat(30) + '\r');

  const order = new Map(tasks.flatMap((t) => t.cases.map((id) => `${t.section}/${id}`)).map((k, i) => [k, i]));
  rows.sort((a, b) => order.get(`${a.section}/${a.id}`) - order.get(`${b.section}/${b.id}`));
  // The poses inspected in the forward pass must be the ones the edit session produced.
  for (const pass of rows.filter((r) => r.group === 'forward and back' && r.hashes)) {
    const base = pass.id.replace(/pass$/, '');
    pass.hashes.forEach((h, i) => { const r = rows.find((x) => x.section === 'sweeps' && x.id === `${base}${i}`); if (r && (r.hash ?? null) !== h) { pass.outcome = 'mismatch'; pass.mismatches.push({ field: `value ${i}`, expected: h, observed: r.hash ?? null }); } });
    delete pass.hashes;
  }
  if (opt.case) { console.log(JSON.stringify(rows.length === 1 ? rows[0] : rows, null, 1)); }
  const sections = by(rows, (r) => r.section), failures = rows.filter((r) => FAILURES.has(r.outcome) || (r.outcome === 'unresolved' && r.known));
  if (!opt.case) for (const s of SECTIONS) if (sections.has(s)) print(s, sections.get(s));

  if (failures.length && !opt.case) {
    console.log(`\n== failures (${failures.length})`);
    for (const r of failures.slice(0, 25)) {
      console.log(`  ${r.section}/${r.id}: ${r.outcome}. Expected ${r.expected}, observed ${r.observed}.`);
      for (const m of (r.mismatches ?? []).slice(0, 3)) console.log(`    ${m.name ?? m.field}: expected ${JSON.stringify(m.expected)?.slice(0, 120)}, observed ${JSON.stringify(m.observed)?.slice(0, 160)}`);
      const w = r.witnesses?.[0];
      if (w) console.log(`    witness ${w.event ?? ''} ${w.code ?? ''} triangles ${w.triangles?.join(', ')}`);
      console.log(`    ${r.reproduce}`);
    }
    if (failures.length > 25) console.log(`  and ${failures.length - 25} more in results/verify.json`);
  }
  const honest = rows.filter((r) => r.outcome.startsWith('unresolved') && !failures.includes(r));
  if (honest.length && !opt.case) {
    console.log(`\n== unresolved, not counted as a match (${honest.length})`);
    for (const r of honest) console.log(`  ${r.section}/${r.id}: ${r.limit ?? (r.section === 'continuous' ? `only a deviation bound is known for this motion (${r.motion?.deviation?.toExponential(1)} du)` : `expected ${r.expected}`)}`);
  }
  const all = counts(rows), seconds = (performance.now() - started) / 1000, complete = !opt.only && !opt.case, source = sourceHash();
  if (!opt.case) console.log(`\n${rows.length} cases in ${seconds.toFixed(0)} s: ${all.falsePass} false passes, ${failures.length} failures, ${all.unresolved + all.unresolvedByTheory} unresolved, ${all.infeasible} infeasible, ${all.numericalFailure} numerical failures, ${all.skipped} skipped.`);

  const target = opt.out ? resolve(opt.out) : complete ? join(results, 'verify.json') : null;
  if (target) {
    mkdirSync(dirname(target), { recursive: true });
    const log = complete ? updateLog(rows, failures, source, now) : [];
    const head = {
      schema: 'gasket-closure-verification', version: '1.0.0', date: now, source, node: process.version, platform: `${platform()} ${release()} ${process.arch}`, cpu: cpus()[0]?.model ?? 'unknown', cores: cpus().length, memoryGB: Number((totalmem() / 2 ** 30).toFixed(1)), jobs, seconds: Number(seconds.toFixed(1)),
      complete, passed: failures.length === 0, settings: SETTINGS, totals: all, sections: Object.fromEntries([...sections].map(([k, v]) => [k, { workerSeconds: Number((rows.workSeconds[k] ?? 0).toFixed(1)), ...counts(v), groups: Object.fromEntries([...by(v, (r) => r.group)].map(([g, list]) => [g, counts(list)])) }])),
      firstFailureEver: log[0] ?? null, failureLog: complete ? 'results/failure-log.json' : null,
    };
    const listed = { failures, unresolved: honest, skipped: rows.filter((r) => r.outcome === 'skipped') };
    const lines = (list) => `[\n${list.map((r) => JSON.stringify(r)).join(',\n')}\n]`;
    writeFileSync(target, `${JSON.stringify(head, null, 1).slice(0, -2)},\n${Object.entries({ ...listed, cases: rows }).map(([k, v]) => `"${k}": ${lines(v)}`).join(',\n')}\n}\n`);
    console.log(`Written: ${target}`);
  }
  return failures.length ? 1 : 0;
}

if (!isMainThread) {
  const { run } = await import('./lib/verify-sections.mjs');
  parentPort.on('message', (task) => { if (task === null) process.exit(0); const t = performance.now(), rows = run(task); parentPort.postMessage({ rows, ms: performance.now() - t }); });
  parentPort.postMessage(null); // ready
} else process.exitCode = await main();
