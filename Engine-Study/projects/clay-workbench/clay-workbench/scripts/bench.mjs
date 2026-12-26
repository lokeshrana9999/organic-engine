// Timings on this machine. `node --expose-gc scripts/bench.mjs [--edits 300]`; run it with nothing else busy.
import * as core from '../src/core/index.js';
import { loadavg } from 'node:os';
import { Report, table } from './verify/lib/harness.mjs';
import { stats } from './verify/lib/mesh.mjs';
import { clone, triangles } from './verify/lib/trial.mjs';
const i = process.argv.indexOf('--edits'), N = i < 0 ? 300 : +process.argv[i + 1], R = new Report('bench', { edits: N, loadAverageAtStart: loadavg() }), scene = core.createDefaultScene(), rows = [], sum = (t, re) => Object.entries(t).filter(([k, v]) => typeof v === 'number' && re.test(k)).reduce((s, [, v]) => s + v, 0);
// Stage names of the core's own timings. A display stage builds the display and checks it in one go, so it cannot be split here.
const STAGE = { generation: /^(import|support|strokes|refine|eval)$/, validation: /^(measure|contact)$/, display: /^display[AB]$/ };
const parts = t => { const o = Object.fromEntries(Object.entries(STAGE).map(([k, re]) => [k, sum(t, re)])); return { ...o, unattributed: t.total - o.generation - o.validation - o.display }; };
const row = (what, s, extra = {}) => { const x = { what, n: s.n, p50: +s.p50.toFixed(3), p95: +s.p95.toFixed(3), worst: +s.max.toFixed(3), ...extra }; rows.push(x); return x; };
const preset = n => { const p = core.presets[n], v = typeof p === 'function' ? p(scene) : p; return clone(v.request ?? v); };
for (const name of ['budget40', 'budget120']) {
  const q = preset(name), cold = []; let last; for (let k = 0; k < 5; k++) { globalThis.gc?.(); const t = performance.now(); last = core.build(q, scene); cold.push(performance.now() - t); } // no ctx: nothing is reused between builds
  const m = last.meshes, sizes = Object.fromEntries(Object.entries(m).filter(([, v]) => v).map(([k, v]) => [k, { triangles: triangles(v), vertices: v.positions.length / 3 }])), first = cold[0], target = name === 'budget40' ? 1200 : 4000;
  R.check(name, 'cold build, first in process', first <= target, { requested: target, achieved: +first.toFixed(1), unit: 'ms' }); row(`${name} cold build (5)`, stats(cold), { first: +first.toFixed(1) }); (R.out.data.sizes ??= {})[name] = sizes; (R.out.data.coldStages ??= {})[name] = last.timings;
  const s = core.createSession(scene, q), stroke = clone(q.strokes[0]), rest = q.strokes.slice(1), pv = [], cm = [], split = [];
  for (let k = 0; k < N; k++) { const e = [{ ...stroke, strength: stroke.strength * (1 + 0.3 * Math.sin(k / 9)) }, ...rest], t = performance.now(); s.preview(e, 'work'); pv.push(performance.now() - t); }
  const p = row(`${name} preview edit, frozen mesh`, stats(pv), { triangles: sizes.work.triangles }); if (name === 'budget40') R.check(name, 'preview p95', p.p95 <= 16, { requested: 16, achieved: p.p95, unit: 'ms' });
  const one = []; for (let k = 0; k < N; k++) { const e = [{ ...stroke, radius: stroke.radius * (1 + 0.1 * Math.sin(k / 7)) }, ...rest], t = performance.now(); s.preview(e, 'work'); one.push(performance.now() - t); } row(`${name} preview edit, radius`, stats(one));
  const commits = name === 'budget40' ? N : Math.min(N, 60); let bad = 0; for (let k = 0; k < commits; k++) { const e = [{ ...stroke, strength: stroke.strength * (1 + 0.2 * Math.sin(k / 9 + 1)) }, ...rest], t = performance.now(), r = s.commit(e); cm.push(performance.now() - t); split.push(parts(s.result.timings)); if ((r?.status ?? s.result.status) !== 'ok') bad++; }
  row(`${name} commit`, stats(cm)); for (const [k, label] of [['generation', 'generation (support, strokes, refine, eval)'], ['validation', 'validation (features, contact)'], ['display', 'displays (coarsening and their checks, not separable)'], ['unattributed', 'unattributed (topology checks, parent map, hashing)']]) row(`${name} commit: ${label}`, stats(split.map(x => x[k]))); R.check(name, 'every timed commit was ok', bad === 0, { requested: 0, achieved: bad, unit: `of ${commits}` });
}
R.out.data.rows = rows; R.out.data.unavailable = { drawing: 'unavailable here (no renderer in Node)', presentation: 'unavailable here (measured in the browser)' }; R.out.data.loadAverageAtEnd = loadavg(); R.out.data.peakRssMiB = +(process.resourceUsage().maxRSS / 1024).toFixed(0); R.note(`Peak resident memory of this process: ${R.out.data.peakRssMiB} MiB.`); R.note('Generation and validation come from the core\'s own stage timings, split by stage name; totals are measured from outside.'); if (loadavg()[0] > 1.5) R.note(`Load average ${loadavg()[0].toFixed(2)}: other work was running, so these timings are pessimistic.`);
console.log(R.out.hardware); table(rows, ['what', 'n', 'p50', 'p95', 'worst', 'first', 'triangles']); console.log('drawing: unavailable; presentation: unavailable\n'); process.exit(R.finish());
