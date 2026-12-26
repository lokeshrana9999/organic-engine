/**
 * Timing of the core on this machine. Writes results/bench.json.
 *   node scripts/bench.mjs
 * Drawing and presentation happen in the browser and cannot be measured here.
 */
import { writeFileSync, mkdirSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { cpus, totalmem, loadavg, platform, release } from 'node:os';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const self = fileURLToPath(import.meta.url);
const round = (v) => Math.round(v * 100) / 100;
if (process.argv[2] === '--cold') {
  // one build in a fresh process: module load, prepare and first solve, nothing compiled yet
  const t0 = performance.now();
  const core = await import('../src/core/index.js');
  const t1 = performance.now(); const p = core.prepare(core.defaultRequest());
  const t2 = performance.now(); const r = core.solve(p, { opening: 0 });
  const t3 = performance.now();
  console.log(JSON.stringify({ loadModulesMs: t1 - t0, prepareMs: t2 - t1, firstSolveMs: t3 - t2, totalMs: t3 - t0, status: r.status }));
} else {
  const core = await import('../src/core/index.js');
  const stats = (list) => { const s = [...list].sort((a, b) => a - b); const at = (q) => s[Math.min(s.length - 1, Math.ceil(q * s.length) - 1)]; return { p50: round(at(0.5)), p95: round(at(0.95)), worst: round(s[s.length - 1]) }; };
  const loadBefore = loadavg().map(round);
  const colds = Array.from({ length: 5 }, () => JSON.parse(execFileSync(process.execPath, [self, '--cold'], { encoding: 'utf8' })));
  const cold = Object.fromEntries(['loadModulesMs', 'prepareMs', 'firstSolveMs', 'totalMs'].map((k) => { const s = stats(colds.map((c) => c[k])); return [k, { median: s.p50, worst: s.worst }]; }));
  const request = core.defaultRequest(); const prepared = core.prepare(request);
  const ids = prepared.petals.map((p) => p.id);
  // Every edit differs from the one before: the kinds alternate, the petal and the value move on each time.
  const kinds = [['opening', 0, 1], ['lengthScale', 0.85, 1.15], ['widthScale', 0.85, 1.15], ['thickness', 0.3, 0.7], ['sideBias', -0.6, 0.6], ['cup', -15, 15], ['edgeRoll', -20, 20], ['tipCurl', -30, 30], ['azimuthShift', -10, 10], ['clearance', 0.02, 0.12]];
  const edit = (i) => {
    const [k, lo, hi] = kinds[i % kinds.length]; const v = lo + (hi - lo) * ((i * 0.6180339887) % 1);
    const opening = [0, 0.15, 0.4, 0.7, 1][Math.floor(i / kinds.length) % 5];
    return k === 'opening' ? { kind: k, change: { opening: v } } : k === 'clearance' ? { kind: k, change: { opening, clearance: v } } : { kind: k, change: { opening, petals: { [ids[(i * 8) % ids.length]]: { [k]: v } } } };
  };
  for (let i = 0; i < 40; i++) core.solve(prepared, edit(i + 1000).change);
  const rows = []; const statuses = {};
  for (let i = 0; i < 300; i++) {
    const e = edit(i); const t = performance.now(); const r = core.solve(prepared, e.change); const total = performance.now() - t;
    statuses[r.status] = (statuses[r.status] || 0) + 1;
    rows.push({ kind: e.kind, generate: r.timings.generateMs, fit: r.timings.fitMs, validate: r.timings.validateMs, interactive: r.timings.generateMs + r.timings.fitMs, total, repairs: r.fit.repairs, opening: r.opening });
  }
  const pick = (k, from = rows) => stats(from.map((r) => r[k]));
  const mesh = core.solve(prepared, { opening: 1 }).mesh;
  const cpu = cpus();
  const report = {
    generatedBy: 'node scripts/bench.mjs', units: 'ms',
    hardware: `${cpu[0].model}, ${cpu.length} logical cores, ${Math.round(totalmem() / 2 ** 30)} GiB, ${platform()} ${release()}, Node ${process.version}; one thread; cloud container`,
    loadAverage: { before: loadBefore, after: loadavg().map(round) },
    mesh: { petals: ids.length, vertices: mesh.positions.length / 3, triangles: mesh.indices.length / 3, resolution: request.resolution },
    coldBuild: { samples: colds.length, note: 'fresh process each time, bud closed', ...cold },
    warmEdits: {
      samples: rows.length, statuses, repaired: rows.filter((r) => r.repairs).length,
      generation: pick('generate'), fit: pick('fit'), generationPlusFit: pick('interactive'), validation: pick('validate'), wholeSolve: pick('total'),
      note: 'fit includes rebuilding the ring data for the edited request; wholeSolve includes validation and any repair rounds',
      generationPlusFitByOpening: Object.fromEntries([0, 0.15, 0.4, 0.7, 1].map((o) => [o, pick('interactive', rows.filter((r) => r.kind !== 'opening' && r.opening === o))])),
    },
    drawing: 'unavailable here (needs a browser)', presentation: 'unavailable here (needs a browser)',
  };
  const dir = path.join(path.dirname(self), '..', 'results'); mkdirSync(dir, { recursive: true });
  writeFileSync(path.join(dir, 'bench.json'), JSON.stringify(report, null, 2) + '\n');
  console.log(JSON.stringify(report, null, 2));
}
