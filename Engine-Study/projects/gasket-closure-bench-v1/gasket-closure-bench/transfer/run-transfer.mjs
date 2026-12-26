// Runs the transfer files through the public API and compares the reports with
// examples/transfer/expected.json. It knows nothing about the shapes: every
// file is loaded, inspected with its own declarations, and compared.
//
// Usage: node transfer/run-transfer.mjs [--only <id>] [--out <report.json>]
// Exit code: 0 all match, 1 at least one mismatch, 2 the run itself failed.

import { readFileSync, writeFileSync } from 'node:fs';
import { performance } from 'node:perf_hooks';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const examples = join(here, '..', 'examples', 'transfer');
const option = (name) => { const i = process.argv.indexOf(name); return i > 0 ? process.argv[i + 1] : null; };

const BAD = new Set(['crossing', 'invalid-coincidence', 'unresolved']);

function compare(report, want) {
  const out = [];
  const check = (ok, field, expected, observed) => { if (!ok) out.push({ field, expected, observed: observed ?? null }); };
  check(report.verdict === want.verdict, 'verdict', want.verdict, report.verdict);
  if (want.path) check(report.path?.status === want.path, 'path.status', want.path, report.path?.status);
  const codes = [...new Set([...report.events, ...report.reasons].map((x) => x.code))];
  for (const c of want.codes ?? []) check(codes.includes(c), 'codes', c, codes);
  for (const [end, v] of Object.entries(want.endpoints ?? {})) check(report.coverage?.endpoints?.[end] === v, `endpoints.${end}`, v, report.coverage?.endpoints?.[end]);
  const d = want.defect;
  if (d?.kind === 'open') {
    // The one interruption of the strip must be the built defect, and nothing else.
    const seen = (report.coverage?.interruptions ?? []).map((i) => [i.s0, i.s1]);
    check(seen.length === 1 && Math.abs(seen[0][0] - d.s[0]) <= d.tol && Math.abs(seen[0][1] - d.s[1]) <= d.tol, 'defect.s', d.s, seen);
    const width = report.coverage?.interruptions?.[0]?.length;
    check(Math.abs(width - d.width) <= 2 * d.tol, 'defect.width', d.width, width);
  } else if (d?.kind === 'crossing') {
    // Crossing witnesses exist and none of them points outside the corner region.
    const seen = report.events.filter((e) => e.class === 'crossing').map((e) => e.s);
    check(seen.length > 0 && seen.every((s) => s && s[0] >= d.s[0] - d.tol && s[1] <= d.s[1] + d.tol), 'defect.s', d.s, seen.slice(0, 8));
  } else if (d === null && want.verdict === 'closed') {
    check((report.coverage?.interruptions ?? []).length === 0, 'interruptions', [], report.coverage?.interruptions);
  }
  return out;
}

/** Separates the harmful direction (closed although it is not) from the others. */
function outcome(mismatches, report, want) {
  if (!mismatches.length) return 'match';
  if (report.verdict === want.verdict) return 'detail-mismatch';
  if (report.verdict === 'closed') return 'FALSE PASS';
  return report.verdict === 'unresolved' ? 'unresolved' : 'false alarm or wrong class';
}

function witnesses(report) {
  const picked = report.events.filter((e) => BAD.has(e.class));
  return (picked.length ? picked : report.events).slice(0, 12)
    .map(({ id, class: cls, code, triangles, s }) => ({ event: id, class: cls, code, triangles, s }));
}

async function main() {
  let api;
  try { api = await import('../src/index.js'); } catch (error) {
    console.error(`The public API src/index.js could not be loaded: ${error.message}`);
    return 2;
  }
  const { cases } = JSON.parse(readFileSync(join(examples, 'expected.json'), 'utf8'));
  const only = option('--only');
  const chosen = only ? cases.filter((c) => c.id === only) : cases;
  if (!chosen.length) {
    console.error(`Unknown case ${only}. Known: ${cases.map((c) => c.id).join(', ')}`);
    return 2;
  }

  const results = chosen.map((c) => {
    const base = {
      id: c.id, fixture: `examples/transfer/${c.file}`, parameters: c.parameters, policy: c.policy ?? {},
      reproduce: `node transfer/run-transfer.mjs --only ${c.id}`, expected: c.expected,
    };
    try {
      const snapshot = api.loadSnapshot(readFileSync(join(examples, c.file), 'utf8'));
      const policy = api.defaultPolicy(snapshot, c.policy ?? {});
      const start = performance.now();
      const report = api.inspect(snapshot, policy);
      const ms = performance.now() - start;
      const mismatches = compare(report, c.expected);
      return {
        ...base, outcome: outcome(mismatches, report, c.expected), triangles: snapshot.arrays.materialIds.data.length, ms,
        observed: {
          verdict: report.verdict, path: report.path?.status, reasons: report.reasons, counts: report.counts,
          fraction: report.coverage?.fraction, endpoints: report.coverage?.endpoints, interruptions: report.coverage?.interruptions,
          numericalFailures: report.numerical?.failures?.length ?? 0,
        },
        mismatches, witnesses: witnesses(report),
      };
    } catch (error) {
      // A thrown error is a numerical or program failure, not a geometric result.
      return { ...base, outcome: 'error', observed: null, mismatches: [{ field: 'run', expected: 'a report', observed: `${error.name}: ${error.message}` }], witnesses: [] };
    }
  });

  const cell = (x, n) => String(x ?? '-').padEnd(n);
  console.log([cell('case', 26), cell('expected', 12), cell('observed', 12), cell('path', 12), cell('triangles', 10), cell('ms', 8), 'outcome'].join(' '));
  for (const r of results) {
    console.log([cell(r.id, 26), cell(r.expected.verdict, 12), cell(r.observed?.verdict, 12), cell(r.observed?.path, 12), cell(r.triangles, 10), cell(r.ms?.toFixed(0), 8), r.outcome].join(' '));
  }
  const failed = results.filter((r) => r.outcome !== 'match');
  for (const r of failed) {
    console.log(`\n${r.id}: ${r.outcome}\n  fixture    ${r.fixture} ${JSON.stringify(r.parameters)}`);
    for (const m of r.mismatches) console.log(`  ${m.field}: expected ${JSON.stringify(m.expected)}, observed ${JSON.stringify(m.observed)?.slice(0, 300)}`);
    console.log(`  witnesses  ${r.witnesses.map((w) => `${w.event} (triangles ${w.triangles?.join(', ')})`).join('; ') || 'none'}\n  reproduce  ${r.reproduce}`);
  }
  console.log(`\n${results.length - failed.length} of ${results.length} cases match, ${results.filter((r) => r.outcome === 'FALSE PASS').length} false passes`);

  // A single-case run must not overwrite the record of the full run.
  const target = option('--out') ?? (only ? null : join(here, 'transfer-report.json'));
  if (target) {
    writeFileSync(resolve(target), JSON.stringify({
      schema: 'gasket-closure-transfer-report', version: '1.0.0', node: process.version, platform: `${process.platform} ${process.arch}`,
      total: results.length, matched: results.length - failed.length, firstFailure: failed[0]?.id ?? null, results,
    }, null, 2) + '\n');
  }
  return failed.length ? 1 : 0;
}

process.exitCode = await main();
