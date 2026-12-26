// Runs every examples/transfer-*.request.json through the public API and judges the exported triangles with verify/.
// No viewer, no branches on the fixture's shape. Usage: node scripts/transfer-check.mjs [fixture.json]
import { readFile, readdir, writeFile, mkdir, rm } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { tmpdir } from 'node:os';
import { basename, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { build, defaultRequest, prepare, solve, scanMotion, measure, toSnapshot } from '../src/core/index.js';

const run = promisify(execFile), root = fileURLToPath(new URL('..', import.meta.url));
const SAMPLES = 101, EXPORTED = [0, 0.05, 0.1, 0.35, 1];
const hashOf = (r) => createHash('sha256').update(new Uint8Array(r.mesh.positions.buffer)).digest('hex').slice(0, 16);

async function checkFixture(path) {
  const request = JSON.parse(await readFile(path, 'utf8')), name = basename(path);
  // The schedule of the default flower is transferred ring by ring.
  const schedules = defaultRequest().rings.map((r) => r.schedule);
  const fixture = { rings: request.rings.map((r, i) => ({ ...r, schedule: schedules[Math.min(i, schedules.length - 1)] })) };
  const out = { fixture: `examples/${name}`, base: request.base, rings: request.rings.map((r) => `${r.id}: ${r.count} petals, ${r.petal.length} x ${r.petal.width} x ${r.petal.thickness} mm`), samples: SAMPLES, firstFailure: null, statuses: {} };
  const saved = build(request, { ...fixture, opening: 0 });
  if (!saved.mesh) return { ...out, statuses: { [saved.status]: 1 }, firstFailure: { opening: 0, ...saved.messages[0] } };
  const prepared = prepare(saved.requested?.rings ? saved.requested : { ...request, ...fixture });
  const forward = [], reverse = [];
  let drift = 0;
  const step = (i, list) => {
    const opening = i / (SAMPLES - 1), r = solve(prepared, { opening });
    list[i] = r.mesh ? hashOf(r) : r.status;
    if (list === reverse) return;
    out.statuses[r.status] = (out.statuses[r.status] || 0) + 1;
    if (r.status === 'ok') { if (i % 10 === 0) for (const p of measure(r, { gaps: false }).petals) drift = Math.max(drift, Math.abs(p.spineDriftPercent)); }
    else if (!out.firstFailure) { const m = r.messages.find((x) => x.level === 'error') ?? r.messages[0]; out.firstFailure = { opening, status: r.status, code: m?.code, text: m?.text, witnessIds: m?.ids, expected: m?.expected, observed: m?.observed, reproduce: `node scripts/transfer-check.mjs examples/${name}` }; }
  };
  for (let i = 0; i < SAMPLES; i++) step(i, forward);
  for (let i = SAMPLES - 1; i >= 0; i--) step(i, reverse);
  out.maxSpineDriftPercent = +drift.toFixed(5);
  out.forwardVersusReverseMismatches = forward.filter((h, i) => h !== reverse[i]).length;
  const closing = scanMotion(prepared, { from: 1, to: 0, samples: 41 }), opening = scanMotion(prepared, { from: 0, to: 1, samples: 41 });
  out.reach = { closingStopsAt: closing.firstFailure ? closing.achieved : null, openingStopsAt: opening.firstFailure ? opening.achieved : null };
  out.returnToSavedPose = { saved: hashOf(saved), afterTravel: forward[0], identical: hashOf(saved) === forward[0] && forward[0] === reverse[0] };
  // Independent verdicts on exported JSON.
  const dir = join(tmpdir(), `transfer-${process.pid}`); await mkdir(dir, { recursive: true });
  const files = [];
  for (const o of EXPORTED) { const f = join(dir, `${o}.snapshot.json`); await writeFile(f, JSON.stringify(toSnapshot(solve(prepared, { opening: o })))); files.push(f); }
  out.independent = [];
  for (const [i, f] of files.entries()) { let code = 0, text; try { text = (await run('node', [join(root, 'verify/cli.mjs'), f, '--coverage'], { maxBuffer: 1e8 })).stdout; } catch (e) { code = e.code; text = e.stdout; } const lines = text.split('\n'); out.independent.push({ opening: EXPORTED[i], exitCode: code, verdict: lines.find((l) => /claimed/.test(l))?.trim(), closest: lines.find((l) => l.startsWith('Pairs:')), coverage: lines.find((l) => /^\s+above /.test(l))?.trim() }); }
  await rm(dir, { recursive: true });
  return out;
}

if (process.argv[2]) console.log(JSON.stringify(await checkFixture(process.argv[2]), null, 2));
else {
  const h = createHash('sha256');
  for (const f of (await readdir(join(root, 'src/core'))).sort()) h.update(f).update(await readFile(join(root, 'src/core', f)));
  const names = (await readdir(join(root, 'examples'))).filter((f) => /^transfer-.*\.request\.json$/.test(f)).sort();
  const results = await Promise.all(names.map(async (f) => JSON.parse((await run('node', [fileURLToPath(import.meta.url), join(root, 'examples', f)], { maxBuffer: 1e8 })).stdout)));
  const report = { generatedBy: 'node scripts/transfer-check.mjs', coreFingerprint: h.digest('hex').slice(0, 16), kind: 'sampled observations', results };
  await writeFile(join(root, 'results/transfer-check.json'), JSON.stringify(report, null, 2) + '\n');
  for (const r of results) console.log(r.fixture, JSON.stringify(r.statuses), 'mismatches', r.forwardVersusReverseMismatches, 'drift %', r.maxSpineDriftPercent, 'return', r.returnToSavedPose?.identical, 'first failure', JSON.stringify(r.firstFailure), JSON.stringify(r.independent));
}
