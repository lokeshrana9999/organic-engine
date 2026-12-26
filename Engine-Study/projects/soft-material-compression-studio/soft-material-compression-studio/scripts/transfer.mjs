// Transfer to the pear: the same press motion as on the block, through the public API only.
//   node scripts/transfer.mjs            required motion, harder motions, section plot
//   node scripts/transfer.mjs --repro    rebuild the recorded first failure
// One code path serves both samples. Writes reports/transfer.json and reports/transfer-sections.svg.
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { build, defaultRequest, exportSnapshot, loadFixture, sharedMotionRequest } from '../core/index.js';
import { audit, restOf } from './lib/audit.mjs';
import { loopsArea, slice } from './lib/geometry.mjs';
import { ROOT, failureRecord, judgeBound, shortRequest } from './lib/run.mjs';

const out = `${ROOT}reports/`, file = `${out}transfer.json`;
mkdirSync(out, { recursive: true });
const [block, pear] = ['rounded-block', 'pear'].map((name) => {
  const fixture = loadFixture(readFileSync(`${ROOT}fixtures/${name}.json`, 'utf8'));
  return { name, fixture, rest: restOf(fixture) };
});

/** Build, export, read back and judge: identical for every sample. */
function pose(sample, request) {
  const result = build(request, sample.fixture);
  const run = { fixture: { kind: sample.name, level: 0 }, request, code: result.failure?.code ?? null, observed: result.failure?.message, witnesses: result.failure?.witnesses?.slice(0, 8) ?? [] };
  if (result.status !== 'ok') {
    if (result.status === 'infeasible') run.boundCheck = judgeBound(request, sample.rest, result.failure);
    return { ...run, outcome: run.boundCheck && !run.boundCheck.ok ? 'disputed-bound' : result.status, expected: 'a verified shape, or an infeasible result with a bound' };
  }
  const { mesh } = JSON.parse(JSON.stringify(exportSnapshot({ request, fixture: sample.fixture, result }))).result;
  const read = { positions: Float64Array.from(mesh.positions.data), indices: Uint32Array.from(mesh.indices.data), materialIds: mesh.materialIds.data };
  const { checks, measured, failed } = audit(read, request, sample.rest);
  const bad = checks.filter((c) => !c.ok);
  return { ...run, mesh: read, checks, measured, failed, outcome: failed.length ? 'violation' : 'ok', ...(failed.length && { expected: bad.map((c) => `${c.id}: ${c.limit} ${c.unit}`).join('; '), observed: bad.map((c) => `${c.id}: ${c.observed}`).join('; '), witnesses: bad.flatMap((c) => c.witnesses.map((witness) => ({ check: c.id, witness }))) }) };
}

if (process.argv.includes('--repro')) {
  const { firstFailure } = JSON.parse(readFileSync(file, 'utf8'));
  if (!firstFailure) { console.log('No failure is recorded.'); process.exit(0); }
  const now = pose({ [block.name]: block, [pear.name]: pear }[firstFailure.fixture.kind], firstFailure.request);
  console.log(JSON.stringify({ recorded: firstFailure, now: { outcome: now.outcome, code: now.code, observed: now.observed, witnesses: now.witnesses } }, null, 2));
  process.exit(['ok', 'infeasible'].includes(now.outcome) ? 0 : 1);
}

const stopsAt = (gaps) => Object.fromEntries(Object.entries(gaps).map(([side, gap]) => [side, { enabled: true, gap }]));
const MAIN = 'centre pad';
const motions = [
  [MAIN, { compression: 0.3, press: { type: 'pad' } }],
  ['pad at (15, 8)', { compression: 0.3, press: { type: 'pad', x: 15, y: 8 } }],
  ['bar, 10°', { compression: 0.3, press: { type: 'bar', tiltDeg: 10 } }],
  ['plate', { compression: 0.3, press: { type: 'broad' } }],
  ['plate, left stop 5 mm', { compression: 0.3, press: { type: 'broad' }, stops: stopsAt({ left: 5 }) }],
];
const PHASES = [0, 0.25, 0.5, 0.75, 1, 1.5, 2];
const PLACES = [['1/4', 0.25], ['1/2', 0.5], ['3/4', 0.75]];

const targets = [], failures = [], rows = [], outlines = [];
const target = (name, ok, measured, limit, unit) => targets.push({ name, ok, measured, limit, unit });
const cutAt = ({ positions, indices }, rest, share) => {
  const x = rest.box.min[0] + share * (rest.box.max[0] - rest.box.min[0]);
  const { loops, open } = slice(positions, indices, 'x', x);
  const points = loops.flat(), ys = points.map((p) => p[0]), zs = points.map((p) => p[1]);
  return { x, loops, open, areaMm2: loopsArea(loops), widthMm: Math.max(...ys) - Math.min(...ys), heightMm: Math.max(...zs) - Math.min(...zs) };
};

for (const [name, overrides] of motions) {
  const motion = defaultRequest(overrides), shared = sharedMotionRequest(motion, block.fixture, pear.fixture);
  for (const [sample, base] of [[block, shared.a], [pear, shared.b]]) {
    let drift = 0, bad = null, residual = null, full = null;
    for (const phase of PHASES) {
      const run = pose(sample, { ...base, phase });
      if (run.outcome !== 'ok') { bad ??= run; failures.push(failureRecord(run, `transfer: ${name}, phase ${phase}`)); continue; }
      drift = Math.max(drift, Math.abs(run.measured.volumeDriftPct));
      if (phase === 1) full = run;
      if (phase === 2) residual = run.measured.largestMoveMm;
    }
    const label = `${sample.name}, ${name}`;
    target(`${label}: ${PHASES.length} poses accepted and clean`, bad === null, bad ? `${bad.outcome}: ${bad.observed}` : PHASES.length, PHASES.length, 'poses');
    target(`${label}: volume drift`, drift < 1, drift, 1, '%');
    target(`${label}: residual after release`, residual !== null && residual <= 0.1, residual, 0.1, 'mm');
    if (!full) continue;
    const sections = PLACES.map(([place, share]) => {
      const was = cutAt(sample.rest, sample.rest, share), now = cutAt(full.mesh, sample.rest, share);
      if (name === MAIN) outlines.push({ sample: sample.fixture.name, place, x: was.x, rest: was.loops, current: now.loops });
      const pick = ({ areaMm2, widthMm, heightMm }) => ({ areaMm2, widthMm, heightMm });
      return { place, x: was.x, rest: pick(was), current: pick(now), areaChangePct: 100 * (now.areaMm2 / was.areaMm2 - 1), openEnds: was.open + now.open };
    });
    rows.push({ motion: name, travelMm: shared.travelMm, sample: sample.name, thinnestMm: full.measured.thinnestMm, bulgeMm: full.measured.bulge, largestMoveMm: full.measured.largestMoveMm, heightAtPressMm: full.measured.heightAtPressMm, pressPlaneMm: full.measured.requestedHeightMm, restHeightAtPressMm: full.measured.restHeightAtPressMm, sections });
  }
}

// Harder motions on the pear, always in this order. All of them run, so the first failure has a context.
const ladder = [];
for (const [stopName, stops] of [['no stops', {}], ['left closed', { left: 0 }], ['left, front and back closed', { left: 0, front: 0, back: 0 }]]) {
  for (const type of ['pad', 'bar', 'broad']) for (const tiltDeg of [0, 8, 15, -15]) for (const compression of [0.35, 0.4, 0.45, 0.5]) for (const base of ['pinned', 'slide']) {
    ladder.push({ name: `${type}, ${tiltDeg}°, ${100 * compression}%, ${base}, ${stopName}`, request: defaultRequest({ compression, base, press: { type, tiltDeg }, stops: stopsAt(stops) }) });
  }
}
const outcomes = {};
let firstAt = null;
ladder.forEach(({ name, request }, i) => {
  const run = pose(pear, request);
  outcomes[run.outcome] = (outcomes[run.outcome] ?? 0) + 1;
  if (['ok', 'infeasible'].includes(run.outcome)) return;
  firstAt ??= i;
  failures.push(failureRecord(run, `transfer, harder motions #${i + 1}: ${name}`));
});

const firstFailure = failures[0] ? { ...failures[0], reproduce: 'node scripts/transfer.mjs --repro', alsoReproduce: failures[0].reproduce } : null;
if (firstFailure) keep(failures[0]);
writeFileSync(`${out}transfer-sections.svg`, plot(outlines));
writeFileSync(file, `${JSON.stringify({
  schema: 'smcs.transfer/1', fixtures: { reference: 'fixtures/rounded-block.json', transfer: 'fixtures/pear.json' },
  method: 'Same press motion in mm on both samples, public API only, one code path. Sections are cut from the exported triangles at fixed positions along the rest length.',
  requiredMotionPassed: targets.every((t) => t.ok), targets, sections: rows,
  harderMotions: { poses: ladder.length, range: 'compression 35–50%, tilt 0, 8, 15, −15°, three presses, both bases, no stops / left closed / left, front and back closed', outcomes, firstFailureAt: firstAt === null ? null : firstAt + 1 },
  firstFailure, failures,
}, null, 1)}\n`);

for (const t of targets) console.log(`${t.ok ? 'pass' : 'FAIL'}  ${t.name}: ${typeof t.measured === 'number' ? Number(t.measured.toPrecision(4)) : t.measured}   [target ${t.limit} ${t.unit}]`);
console.log('\nSections at full load, mm and mm² (rest → current)');
for (const r of rows) for (const s of r.sections) console.log(`  ${r.motion.padEnd(22)} ${r.sample.padEnd(14)} ${s.place}  width ${s.rest.widthMm.toFixed(2)} → ${s.current.widthMm.toFixed(2)}  height ${s.rest.heightMm.toFixed(2)} → ${s.current.heightMm.toFixed(2)}  area ${s.rest.areaMm2.toFixed(0)} → ${s.current.areaMm2.toFixed(0)} (${s.areaChangePct.toFixed(1)}%)`);
console.log(`\nHarder motions on the pear: ${ladder.length} poses, ${JSON.stringify(outcomes)}`);
if (firstFailure) console.log(`First failure: ${firstFailure.source}\n  parameters ${JSON.stringify(shortRequest(firstFailure.request))}\n  witnesses ${JSON.stringify(firstFailure.witnesses)}\n  expected ${firstFailure.expected}\n  observed ${firstFailure.observed}\n  ${firstFailure.reproduce}`);
else console.log('No failure in the required or the harder motions.');
process.exitCode = targets.every((t) => t.ok) ? 0 : 1;

/** The first failure joins the persistent list, so verify.mjs replays it from now on. */
function keep(record) {
  const path = `${out}known-failures.json`;
  const list = existsSync(path) ? JSON.parse(readFileSync(path, 'utf8')) : { schema: 'smcs.known-failures/1', cases: [] };
  if (list.cases.some((c) => c.id === record.id)) return;
  list.cases.push({ ...record, firstSeen: new Date().toISOString().slice(0, 10), state: 'open' });
  writeFileSync(path, `${JSON.stringify(list, null, 1)}\n`);
}

function plot(items) {
  const all = items.flatMap((i) => [...i.rest, ...i.current].flat());
  const reach = Math.ceil((Math.max(...all.map((p) => Math.abs(p[0]))) + 1) / 10) * 10, top = Math.ceil((Math.max(...all.map((p) => p[1])) + 1) / 10) * 10;
  const scale = 4.2, w = 2 * reach * scale, h = top * scale, gapX = 34, gapY = 62, left = 92, head = 104;
  const width = left + 3 * w + 2 * gapX + 28, height = head + 2 * h + gapY + 62;
  const samples = [...new Set(items.map((i) => i.sample))];
  const text = (x, y, s, attrs = '') => `<text x="${x.toFixed(1)}" y="${y.toFixed(1)}" ${attrs}>${s}</text>`;
  const parts = [];
  items.forEach((item, n) => {
    const col = n % 3, row = samples.indexOf(item.sample), x0 = left + col * (w + gapX), y0 = head + row * (h + gapY);
    const X = (y) => x0 + (y + reach) * scale, Y = (z) => y0 + h - z * scale;
    for (let y = -reach; y <= reach; y += 10) {
      parts.push(`<line x1="${X(y)}" y1="${y0}" x2="${X(y)}" y2="${y0 + h}" class="grid"/>`);
      if (y % 20 === 0) parts.push(text(X(y), y0 + h + 17, String(y).replace('-', '−'), 'class="tick" text-anchor="middle"'));
    }
    for (let z = 0; z <= top; z += 10) {
      parts.push(`<line x1="${x0}" y1="${Y(z)}" x2="${x0 + w}" y2="${Y(z)}" class="${z ? 'grid' : 'base'}"/>`);
      if (col === 0) parts.push(text(x0 - 8, Y(z) + 4, z, 'class="tick" text-anchor="end"'));
    }
    const path = (loops) => loops.map((l) => `M${l.map(([y, z]) => `${X(y).toFixed(2)},${Y(z).toFixed(2)}`).join('L')}Z`).join('');
    parts.push(`<path d="${path(item.current)}" class="now"/><path d="${path(item.rest)}" class="rest"/>`);
    if (row === 0) parts.push(text(x0 + w / 2, y0 - 12, `${item.place} length, x = ${String(item.x).replace('-', '−')} mm`, 'class="head" text-anchor="middle"'));
    if (col === 0) parts.push(`<g transform="translate(${left - 62} ${y0 + h / 2}) rotate(-90)">${text(0, 0, item.sample, 'class="head" text-anchor="middle"')}</g>${`<g transform="translate(${left - 40} ${y0 + h / 2}) rotate(-90)">${text(0, 0, 'height z, mm', 'class="tick" text-anchor="middle"')}</g>`}`);
    if (row === samples.length - 1) parts.push(text(x0 + w / 2, y0 + h + 36, 'width y, mm', 'class="tick" text-anchor="middle"'));
  });
  const key = 32;
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${width} ${height}" width="${width}" height="${height}" role="img" aria-label="Cross sections of the block and the pear at rest and under the same pad motion">
<style>text{font-family:system-ui,-apple-system,"Segoe UI",Helvetica,Arial,sans-serif;fill:#15202b}.title{font-size:17px;font-weight:600}.head{font-size:13px;font-weight:600}.tick{font-size:12px;fill:#485564}.grid{stroke:#e4e8ec;stroke-width:1}.base{stroke:#8a96a3;stroke-width:1.5}.now{fill:#dbe7f6;fill-opacity:.75;stroke:#1f62b8;stroke-width:2;stroke-linejoin:round}.rest{fill:none;stroke:#485564;stroke-width:1.4;stroke-dasharray:5 3}</style>
<rect width="100%" height="100%" fill="#ffffff"/>
${text(key, 32, 'Sections under the same motion: 30 mm pad at the centre, 9 mm travel', 'class="title"')}
<line x1="${key}" y1="52" x2="${key + 26}" y2="52" class="rest"/>${text(key + 34, 56, 'at rest', 'class="tick"')}
<line x1="${key + 96}" y1="52" x2="${key + 122}" y2="52" class="now"/>${text(key + 130, 56, 'at full load', 'class="tick"')}
${parts.join('\n')}
</svg>
`;
}
