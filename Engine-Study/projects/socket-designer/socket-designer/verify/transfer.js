// node verify/transfer.js [panel.json tube.json]
// Reads any fixture pair from disk and puts it through importPart, build and openSession with the same trials as verify.js.
// There is nothing in here, or in the trials it calls, that depends on the shape of the parts.
import { mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { fileUrl } from './checks.js';
import { FIXTURES } from './suite.js';
import { printEvidence, printFailures, printFixture, printRefusals, runFixtures, totals } from './run.js';

const args = process.argv.slice(2), root = fileURLToPath(fileUrl('.')); if (args.length !== 0 && args.length !== 2) { console.error('usage: node verify/transfer.js [panel.json tube.json]'); process.exit(2); }
const rel = (p) => path.relative(root, path.resolve(p)), src = args.length ? { panel: rel(args[0]), tube: rel(args[1]) } : FIXTURES.transfer, t0 = performance.now();
console.log(`panel ${src.panel}\ntube  ${src.tube}`);
const results = await runFixtures({ transfer: src }); printFixture('transfer', results); printRefusals(results); printEvidence();
const failures = printFailures(results), sum = totals(results); console.log(`\n${failures.length ? 'FAILED' : 'PASSED'}: ${sum.attempts} attempts ${JSON.stringify(sum.byStatus)}, ${sum.checkedMeshes} meshes measured, ${((performance.now() - t0) / 1000).toFixed(1)} s`);
mkdirSync(fileUrl('verify/out'), { recursive: true }); writeFileSync(fileUrl('verify/out/transfer.json'), JSON.stringify({ schema: 'socket-designer/verify-report@1', passed: !failures.length, source: src, totals: sum, failures, results }, null, 1));
process.exit(failures.length ? 1 : 0);
