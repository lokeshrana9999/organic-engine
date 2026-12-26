// One record per check, a table on the console and a JSON file.
import { writeFileSync } from 'node:fs';
import os from 'node:os';
import { execFileSync } from 'node:child_process';

export const KINDS = ['sampled observation', 'exact', 'skipped', 'unresolved'];

/** Collects checks. `pass` is true, false, or null for skipped and unresolved cases. */
export class Recorder {
  constructor(command) { this.command = command; this.checks = []; this.group = ''; }
  add(c) {
    if (!KINDS.includes(c.kind)) throw new Error(`unknown check kind ${c.kind}`);
    const id = `${this.group}/${c.id}`;
    if (this.checks.some((x) => x.id === id)) throw new Error(`two checks are called ${id}`);
    const rec = {
      id, name: c.name, kind: c.kind, pass: c.kind === 'skipped' || c.kind === 'unresolved' ? null : !!c.pass,
      expected: c.expected ?? null, observed: c.observed ?? null, units: c.units ?? null, tolerance: c.tolerance ?? null,
      fixture: c.fixture ?? null, parameters: c.parameters ?? null, witness: c.witness ?? null, note: c.note ?? null,
      reproduce: `${this.command} --only ${id}`,
    };
    this.checks.push(rec);
    return rec.pass;
  }
  /** |observed - expected| <= tolerance * |expected| */
  relative(c) { return this.add({ kind: 'sampled observation', ...c, tolerance: `${c.tol * 100}% relative`, pass: Number.isFinite(c.observed) && Math.abs(c.observed - c.expected) <= c.tol * Math.abs(c.expected) }); }
  /** |observed - expected| <= tol */
  within(c) { return this.add({ kind: 'sampled observation', ...c, tolerance: c.tol, pass: Number.isFinite(c.observed) && Math.abs(c.observed - c.expected) <= c.tol }); }
  equal(c) { return this.add({ kind: 'exact', ...c, tolerance: 0, pass: JSON.stringify(c.observed) === JSON.stringify(c.expected) }); }
  skip(c) { return this.add({ ...c, kind: 'skipped' }); }
  unresolved(c) { return this.add({ ...c, kind: 'unresolved' }); }
}

/** Which source was measured: the commit, and whether src/ or examples/ held changes that were not committed. */
export function source() {
  const git = (...a) => execFileSync('git', a, { cwd: new URL('../../', import.meta.url), encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim();
  try { return { commit: git('log', '-1', '--format=%h', '--', 'src', 'examples'), uncommittedChanges: git('status', '--short', '--', 'src', 'examples') !== '' }; } catch { return null; }
}

export function hardware() {
  const cpus = os.cpus();
  return { cpu: cpus[0]?.model, threads: cpus.length, memoryGB: +(os.totalmem() / 2 ** 30).toFixed(1), platform: `${os.platform()} ${os.release()} ${os.arch()}`, node: process.version };
}

const short = (v, n) => {
  let s = typeof v === 'number' ? (Number.isInteger(v) ? String(v) : v.toPrecision(5)) : v === null || v === undefined ? '-' : typeof v === 'string' ? v : JSON.stringify(v);
  return s.length > n ? s.slice(0, n - 1) + '…' : s;
};

export function printTable(checks) {
  const rows = checks.map((c) => [c.pass === true ? 'ok' : c.pass === false ? 'FAIL' : c.kind.toUpperCase(), c.id, short(c.expected, 34), short(c.observed, 40), short(c.units, 6), short(c.tolerance, 16), c.kind]);
  const head = ['result', 'check', 'expected', 'observed', 'units', 'tolerance', 'kind'];
  const w = head.map((h, i) => Math.max(h.length, ...rows.map((r) => r[i].length)));
  const line = (r) => r.map((x, i) => x.padEnd(w[i])).join('  ').trimEnd();
  console.log(line(head));
  console.log(w.map((n) => '-'.repeat(n)).join('  '));
  for (const r of rows) console.log(line(r));
}

/** Writes the report file, prints the summary, returns the process exit code. */
export function finish(checks, { file, title, seconds, extra = {} }) {
  const failed = checks.filter((c) => c.pass === false);
  const summary = {
    total: checks.length, passed: checks.filter((c) => c.pass === true).length, failed: failed.length,
    skipped: checks.filter((c) => c.kind === 'skipped').length, unresolved: checks.filter((c) => c.kind === 'unresolved').length,
  };
  const report = { title, date: new Date().toISOString(), source: source(), hardware: hardware(), seconds, summary, firstFailure: failed[0] ?? null, ...extra, checks };
  if (file) writeFileSync(file, JSON.stringify(report, null, 1) + '\n');
  printTable(checks);
  console.log(`\n${title}: ${summary.passed} passed, ${summary.failed} failed, ${summary.skipped} skipped, ${summary.unresolved} unresolved of ${summary.total} in ${seconds.toFixed(1)} s`);
  if (failed.length) {
    const f = failed[0];
    console.log(`\nFirst failure: ${f.id}\n  ${f.name}\n  expected ${JSON.stringify(f.expected)}\n  observed ${JSON.stringify(f.observed)} ${f.units ?? ''} (tolerance ${f.tolerance})\n  witness ${JSON.stringify(f.witness)}\n  ${f.reproduce}`);
  }
  if (!checks.length) { console.log('No checks ran.'); return 1; }
  return failed.length ? 1 : 0;
}
