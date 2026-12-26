#!/usr/bin/env node
// node verify/cli.mjs <snapshot.json> [...more] [options]    see verify/README.md
import { writeFileSync } from 'node:fs';
import { loadFile, UnreadableError } from './load.mjs';
import { verifySnapshot } from './verify.mjs';
import { compare } from './compare.mjs';
import { printReport, printCompare, HELP } from './print.mjs';

const args = process.argv.slice(2), files = [], opt = { sections: 6 };
const usage = (m) => { console.error(`${m}\n\n${HELP}`); process.exit(2); };
const num = (v, name, min) => { const n = Number(v); if (v === undefined || v === '' || !Number.isFinite(n) || n < min) usage(`${name} needs a number of at least ${min}`); return n; };
for (let i = 0; i < args.length; i++) {
  const a = args[i];
  if (a === '--help' || a === '-h') { console.log(HELP); process.exit(0); } else if (a === '--json') { opt.json = args[++i]; if (!opt.json) usage('--json needs a file name'); } else if (a === '--compare') { opt.compare = args[++i]; if (!opt.compare) usage('--compare needs a file name'); } else if (a === '--sections') opt.sections = Math.floor(num(args[++i], a, 0)); else if (a === '--touch') opt.touch = num(args[++i], a, 0); else if (a === '--pairs') opt.pairs = true; else if (a === '--strict') opt.strict = true; else if (a === '--quiet') opt.quiet = true; else if (a === '--coverage') opt.coverage ??= {}; else if (a === '--target-radius') (opt.coverage ??= {}).radius = num(args[++i], a, 1e-6); else if (a === '--elevation') (opt.coverage ??= {}).elevation = num(args[++i], a, 0); else if (a === '--target') { const c = (args[++i] ?? '').split(',').map(Number); if (c.length !== 3 || !c.every(Number.isFinite)) usage('--target needs x,y,z'); (opt.coverage ??= {}).center = c; } else if (a.startsWith('-')) usage(`unknown option ${a}`); else files.push(a);
}
if (!files.length) usage('no snapshot given');

process.on('uncaughtException', (e) => { console.error(`VERIFIER ERROR (no verdict)\n${e.stack}`); process.exit(2); });
let code = 0; const out = [];
const read = (f) => { try { return loadFile(f); } catch (e) { if (!(e instanceof UnreadableError)) throw e; console.error(`UNREADABLE  ${f}\n  ${e.message}`); out.push({ file: f, exitCode: 2, error: e.message }); code = 2; return null; } };
let other = null;
if (opt.compare) { const snap = read(opt.compare); if (snap) other = { snap, report: verifySnapshot(snap, { ...opt, coverage: null }) }; }
for (const f of files) {
  const t = performance.now(), snap = read(f); if (!snap) continue;
  const report = verifySnapshot(snap, opt); report.file = f; report.milliseconds = performance.now() - t;
  if (other) { report.compare = compare({ snap, report }, other); report.compare.file = opt.compare; if (report.compare.defects.length) report.exitCode = 1; }
  if (!opt.quiet) printReport(report, opt); else console.log(`${report.exitCode ? 'FAIL' : 'PASS'}  ${f}  ${report.verdict.reason}${report.defects.length ? `; ${report.defects.length} defect(s)` : ''}`);
  if (report.compare) printCompare(report.compare);
  out.push(report); if (code !== 2) code = Math.max(code, report.exitCode);
}
if (opt.json) writeFileSync(opt.json, `${JSON.stringify(files.length === 1 && out.length === 1 ? out[0] : { exitCode: code, reports: out }, null, 1)}\n`);
process.exitCode = code;
