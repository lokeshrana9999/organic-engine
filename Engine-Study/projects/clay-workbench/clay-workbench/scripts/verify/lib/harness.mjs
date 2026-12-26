// Bookkeeping shared by the trial commands: checks, tables, JSON output, hardware string.
import { writeFileSync, readFileSync, mkdirSync, existsSync } from 'node:fs';
import { cpus, totalmem, platform, release } from 'node:os';
import { fileURLToPath } from 'node:url';
export const ROOT = fileURLToPath(new URL('../../../', import.meta.url));
mkdirSync(ROOT + 'results', { recursive: true });
export const readJson = p => JSON.parse(readFileSync(ROOT + p, 'utf8'));
export const fixture = n => readJson(`fixtures/${n}.json`);
export const hardware = () => `${cpus()[0].model} x${cpus().length}, ${(totalmem() / 2 ** 30).toFixed(1)} GiB, ${platform()} ${release()}, node ${process.version}, no GPU used`;
const fmt = x => x == null ? '-' : typeof x === 'number' ? (Number.isInteger(x) ? String(x) : Math.abs(x) >= 1e5 || (Math.abs(x) < 1e-3 && x !== 0) ? x.toExponential(2) : x.toFixed(4)) : typeof x === 'object' ? JSON.stringify(x, safe) : String(x);
// JSON has no Infinity/NaN; write them as text instead of a silent null.
export const safe = (k, v) => typeof v === 'number' && !Number.isFinite(v) ? String(v) : ArrayBuffer.isView(v) ? Array.from(v) : v;
export function table(rows, cols) {
  const s = rows.map(r => cols.map(c => fmt(r[c]).slice(0, 58))), w = cols.map((c, i) => Math.max(c.length, ...s.map(r => r[i].length)));
  console.log(cols.map((c, i) => c.padEnd(w[i])).join('  ')); console.log(w.map(n => '-'.repeat(n)).join('  ')); for (const r of s) console.log(r.map((x, i) => x.padEnd(w[i])).join('  '));
}
export class Report {
  constructor(name, meta = {}) { this.name = name; this.t0 = performance.now(); this.out = { schema: 'clay-trial/1', trial: name, command: `node ${process.argv[1].replace(ROOT, '')} ${process.argv.slice(2).join(' ')}`.trim(), hardware: hardware(), ...meta, checks: [], notes: [], data: {} }; }
  // guarantee: 'exact' (every element inspected, bit or integer comparison) or 'sampled' (finite probes; nothing is claimed between them).
  check(group, name, pass, { requested = null, achieved = null, unit = '', guarantee = 'exact', samples, witness, coreReported } = {}) {
    const c = { group, name, pass: pass === null ? null : !!pass, requested, achieved, unit, guarantee }; if (samples !== undefined) c.samples = samples; if (witness !== undefined && witness !== null) c.witness = witness; if (coreReported !== undefined) c.coreReported = coreReported;
    this.out.checks.push(c); return c.pass;
  }
  attempt(group, name, f) { try { return f(); } catch (e) { this.check(group, name, false, { achieved: 'threw: ' + e.message, witness: (e.stack ?? '').split('\n')[1]?.trim() }); return undefined; } }
  note(s) { this.out.notes.push(s); }
  finish(file = `results/${this.name}.json`, { quiet = false } = {}) {
    const c = this.out.checks, n = p => c.filter(x => x.pass === p).length; this.out.summary = { passed: n(true), failed: n(false), unverified: n(null), seconds: +((performance.now() - this.t0) / 1000).toFixed(1) };
    writeFileSync(ROOT + file, JSON.stringify(this.out, safe, 1) + '\n');
    if (!quiet) table(c.map(x => ({ ...x, result: x.pass === null ? 'UNVERIFIED' : x.pass ? 'pass' : 'FAIL' })), ['group', 'name', 'requested', 'achieved', 'unit', 'guarantee', 'result']);
    for (const x of c) if (x.pass === false) console.log('FAIL', x.group, '/', x.name, JSON.stringify(x.witness ?? null, safe).slice(0, 400));
    console.log(`\n${this.name}: ${n(true)} pass, ${n(false)} fail, ${n(null)} unverified in ${this.out.summary.seconds}s -> ${file}`);
    return n(false) ? 1 : 0;
  }
}
export { existsSync };
