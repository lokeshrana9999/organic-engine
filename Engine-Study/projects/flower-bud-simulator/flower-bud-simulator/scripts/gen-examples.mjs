/**
 * Generates the files under examples/ (the review-case snapshots come from scripts/review-cases.mjs).
 * Deterministic; no external input.
 */
import { writeFileSync, mkdirSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import * as core from '../src/core/index.js';

const dir = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'examples');
mkdirSync(path.join(dir, 'invalid'), { recursive: true });
const write = (name, data, pretty = false) => { writeFileSync(path.join(dir, name), typeof data === 'string' ? data : JSON.stringify(data, null, pretty ? 2 : 0) + '\n'); console.log('wrote', name); };
const errors = (r) => r.messages.filter((m) => m.level === 'error');
const expectStatus = (name, r, status) => { if (r.status !== status) throw new Error(`${name}: expected ${status}, got ${r.status}: ${errors(r).map((m) => m.text).join('; ')}`); return r; };
const round = (v, d = 4) => Math.round(v * 10 ** d) / 10 ** d;
const hash = (r) => createHash('sha256').update(Buffer.from(r.mesh.positions.buffer)).digest('hex');

const two = core.twoPetalRequest();
const flower = core.defaultRequest();
const oval = core.defaultRequest();
Object.assign(oval, { name: 'transfer-oval', base: { radiusX: 9.5, radiusY: 6.8, height: 4 }, clearance: 0.08, apexLean: { amount: 2.8, direction: 90 }, resolution: { along: 28, across: 16, rim: 4, strip: 2 } });
oval.rings = [
  { id: 'A', count: 6, radius: 7, angularOffset: 15, attachAngle: 30, overlapDirection: -1,
    petal: { length: 38, width: 22, thickness: 0.45, baseWidth: 7.5, attachLength: 2.5, taper: 1.2 },
    closed: { bellyRadius: 10.6, bellyPosition: 0.36, tipRadius: 0.8, cup: 0, edgeRoll: 0 },
    open: { angle: 66, recurve: 34, recurveStart: 0.45, cup: 22, edgeRoll: 6 }, schedule: { ...flower.rings[0].schedule } },
  { id: 'B', count: 5, radius: 4.6, angularOffset: 0, attachAngle: 14, overlapDirection: -1,
    petal: { length: 24, width: 14, thickness: 0.4, baseWidth: 5, attachLength: 2.5, taper: 1.2 },
    closed: { bellyRadius: 7.4, bellyPosition: 0.38, tipRadius: 0.8, cup: 0, edgeRoll: 0 },
    open: { angle: 32, recurve: 26, recurveStart: 0.5, cup: 16, edgeRoll: 4 }, schedule: { ...flower.rings[1].schedule } },
];
write('transfer-oval.request.json', oval, true);
write('two-petal.request.json', two, true);
write('default.request.json', flower, true);

for (const [name, request, opening] of [['two-petal', two, 0.35], ['default-open', flower, 1], ['default-half', flower, 0.5], ['default-closed', flower, 0]])
  write(`${name}.snapshot.json`, core.toSnapshot(expectStatus(name, core.build(request, { opening }), 'ok')));
write('default-closed-refined.snapshot.json', core.toSnapshot(expectStatus('refined', core.build(core.refineRequest(flower), { opening: 0 }), 'ok')));

// Presets use the editor's own file format, so "Open preset file" accepts them.
const preset = (name, opening, change) => {
  const request = core.mergeRequest(flower, { ...change, name, opening });
  for (const o of [0, 0.25, 0.5, 0.75, 1, opening]) expectStatus(`preset ${name} @${o}`, core.build(request, { opening: o }), 'ok');
  write(`${name}.preset.json`, { format: 'flower-bud-preset', version: 1, name, opening, request }, true);
};
preset('windswept', 0.82, { petals: { R0P0: { lengthScale: 1.12, tipCurl: -25, edgeRoll: 14 }, R0P1: { lengthScale: 1.05, sideBias: 0.4 }, R0P3: { lengthScale: 0.88, tipCurl: 20 }, R1P2: { widthScale: 1.12, cup: 10 }, R1P5: { lengthScale: 0.92, tipCurl: 25 }, R2P4: { tipCurl: 20 } } });
preset('half-open-cup', 0.45, { petals: { R0P2: { cup: 12 }, R0P4: { widthScale: 1.1 }, R1P0: { tipCurl: 18 }, R1P3: { edgeRoll: 12 } } });

// Negative fixtures: a legal request that cannot be built, and a contradictory order.
const enlarged = core.mergeRequest(flower, { name: 'infeasible-enlarged-ring', opening: 0, petals: Object.fromEntries(Array.from({ length: 7 }, (_, i) => [`R1P${i}`, { widthScale: 1.3, lengthScale: 1.3, thickness: 1 }])) });
const cyclic = core.mergeRequest(flower, { name: 'infeasible-order-cycle', opening: 0, orderExceptions: [{ above: 'R0P1', below: 'R0P0', sMin: 0.3, sMax: 0.7 }, { above: 'R0P2', below: 'R0P1', sMin: 0.3, sMax: 0.7 }, { above: 'R0P0', below: 'R0P2', sMin: 0.3, sMax: 0.7 }] });
const expected = {};
for (const q of [enlarged, cyclic]) {
  const r = core.build(q);
  if (r.status !== 'infeasible') throw new Error(`${q.name}: expected infeasible, got ${r.status}`);
  write(`${q.name}.request.json`, q, true);
  expected[`${q.name}.request.json`] = { status: r.status, messages: errors(r).slice(0, 4) };
}

// Malformed inputs.
const bad = (name, text, kind = 'request') => {
  const body = typeof text === 'string' ? text : JSON.stringify(text, null, 1) + '\n';
  write(`invalid/${name}`, body);
  let result;
  if (kind === 'snapshot') { try { core.loadSnapshot(body); } catch (e) { result = { error: e.name, message: e.message }; } } else {
    let data; try { data = JSON.parse(body); } catch { result = { error: 'SyntaxError' }; }
    if (data !== undefined) { const r = core.build(data); if (r.status === 'invalid') result = { status: r.status, messages: r.messages.slice(0, 3) }; }
  }
  if (!result) throw new Error(`${name} was accepted`);
  expected[`invalid/${name}`] = result;
};
bad('out-of-range.request.json', core.mergeRequest(flower, { petals: { R1P2: { lengthScale: 1.6 } } }));
bad('unknown-petal.request.json', core.mergeRequest(flower, { petals: { R9P1: { lengthScale: 1.1 } } }));
bad('unknown-field.request.json', core.mergeRequest(flower, { petals: { R1P2: { lenghtScale: 1.1 } } }));
bad('wrong-type.request.json', { ...flower, clearance: '0.06' });
bad('null-number.request.json', core.mergeRequest(flower, { rings: flower.rings.map((g, i) => (i ? g : { ...g, radius: null })) }));
bad('truncated.request.json', JSON.stringify(flower).slice(0, 600));
const snap = JSON.parse(JSON.stringify(core.toSnapshot(core.build(two, { opening: 0.35 }))));
bad('truncated.snapshot.json', JSON.stringify(snap).slice(0, 5000), 'snapshot');
bad('unknown-version.snapshot.json', { ...snap, version: 99 }, 'snapshot');
write('expected-verdicts.json', expected, true);

// A saved flowering sequence: per-petal data at sampled openings. Solving `request` at an opening reproduces the mesh hash.
const N = 41; const prepared = core.prepare(flower); const frames = [];
for (let i = 0; i < N; i++) {
  const opening = i / (N - 1);
  const r = expectStatus(`sequence @${opening}`, core.solve(prepared, { opening }, { gaps: true }), 'ok');
  const P = r.mesh.positions; const at = (v) => [P[v * 3], P[v * 3 + 1], P[v * 3 + 2]];
  frames.push({
    opening, status: r.status, crossings: r.crossings.count, minGap: { distance: round(r.minGap.distance), a: r.minGap.a, b: r.minGap.b }, positionsSha256: hash(r),
    petals: Object.fromEntries(r.petals.map((p) => {
      const { inner, outer } = p.spineVertices; const a = r.achieved.petals[p.id];
      const mid = (j) => { const u = at(inner[j]); const w = at(outer[j]); return u.map((x, k) => round((x + w[k]) / 2, 3)); };
      const rows = [0, 2]; for (let j = 7; j < inner.length; j += 5) rows.push(j);
      return [p.id, { progress: round(core.ringProgress(flower.rings.find((g) => g.id === p.ring).schedule, opening)), spine: rows.map(mid), tip: at(p.tipVertices[(p.tipVertices.length - 1) / 2]).map((x) => round(x, 3)), marginAngle: round(a.marginAngle, 2), tipCurl: round(a.tipCurl, 2), neighbourPush: round(a.neighbourPush, 3) }];
    })),
  });
}
write('flowering-sequence.json', { format: 'flower-bud-sequence', version: 1, units: { length: 'mm', angle: 'deg' }, kind: 'sampled openings; nothing is claimed between the samples', connectivityHash: prepared.connectivityHash ?? core.solve(prepared, { opening: 1 }).mesh.connectivityHash, request: flower, frames });

const reports = [0, 0.3, 1].map((opening) => { const r = expectStatus('report', core.solve(prepared, { opening }), 'ok'); const m = core.measure(r); return { opening, petals: m.petals.map((p) => ({ ...p, neighbourPush: r.achieved.petals[p.id].neighbourPush, marginAngle: r.achieved.petals[p.id].marginAngle, tipCurl: r.achieved.petals[p.id].tipCurl })) }; });
write('petal-report.json', { format: 'flower-bud-petal-report', version: 1, units: { length: 'mm', area: 'mm^2', volume: 'mm^3', angle: 'deg' }, source: 'measured on the generated triangles', reports }, true);
const columns = [['opening', (p, o) => o], ['petal', (p) => p.id], ['requested_spine_mm', (p) => p.requested.spineLength], ['achieved_spine_mm', (p) => p.achieved.spineLength], ['spine_drift_percent', (p) => p.spineDriftPercent], ['requested_width_mm', (p) => p.requested.width], ['achieved_width_mm', (p) => p.achieved.width], ['width_drift_percent', (p) => p.widthDriftPercent], ['requested_thickness_mm', (p) => p.requested.thickness], ['achieved_thickness_min_mm', (p) => p.achieved.thicknessMin], ['achieved_thickness_max_mm', (p) => p.achieved.thicknessMax], ['mid_surface_area_mm2', (p) => p.achieved.midArea], ['area_change_percent', (p) => p.areaChangePercent], ['volume_mm3', (p) => p.achieved.volume], ['min_gap_mm', (p) => p.minGap], ['nearest_petal', (p) => p.nearest], ['neighbour_push_mm', (p) => p.neighbourPush], ['margin_angle_deg', (p) => p.marginAngle], ['tip_curl_deg', (p) => p.tipCurl], ['tip_x_mm', (p) => p.tip[0]], ['tip_y_mm', (p) => p.tip[1]], ['tip_z_mm', (p) => p.tip[2]]];
write('petal-report.csv', [columns.map((c) => c[0]).join(','), ...reports.flatMap((q) => q.petals.map((p) => columns.map((c) => c[1](p, q.opening)).join(',')))].join('\n') + '\n');
