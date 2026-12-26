// The five review cases of the brief, the sampling study and the shipped examples.
import { readFileSync, readdirSync } from 'node:fs';
import { build, loadFixture, prepare, selfIntersections, signedVolume, validateMesh, volumeFromSections } from '../../core/index.js';
import * as G from './geometry.mjs';
import { anchorsOn, audit, enclosure, largestMove, poseFor, pressGap, stopPlanes, targetVolume } from './audit.mjs';
import { ROOT, defaultRequest, evaluate, fixtureOf, shortRequest } from './run.mjs';

const BLOCK = { kind: 'rounded-block', level: 0 }, PEAR = { kind: 'pear', level: 0 }, CUBOID = { kind: 'rectangular-block', level: 0 };
export const PRESSES = ['broad', 'bar', 'pad'];
const stopsAt = (gaps) => Object.fromEntries(Object.entries(gaps).map(([side, gap]) => [side, { enabled: true, gap }]));

/** Collects targets, observations and the runs whose failures need a record. */
export class CaseReport {
  constructor(id, title) { Object.assign(this, { id, title, targets: [], observations: [], data: {}, runs: [] }); }
  target(name, ok, measured, limit, unit = '', mandatory = true) { this.targets.push({ name, ok: Boolean(ok), measured, limit, unit, mandatory }); }
  observe(text, data) { this.observations.push(data === undefined ? { text } : { text, data }); }
  run(spec, options) { const run = evaluate(spec, options); this.runs.push(run); return run; }
  /** Accepted by the core and clean in every independent check. */
  sound(name, run) {
    this.target(`${name}: accepted, and every independent check passes`, run.outcome === 'ok', run.outcome === 'ok' ? `${run.checks.length} checks` : `${run.outcome}: ${run.observed}`, 'all checks');
    return run.outcome === 'ok';
  }
}

export function calibration() {
  const report = new CaseReport('1', 'Calibration block at 25%');
  for (const level of [0, 1]) {
    const name = level ? 'doubled sampling' : 'baseline', planes = level ? 128 : 64;
    const run = report.run({ fixture: { ...CUBOID, level }, request: defaultRequest({ model: 'calibration', compression: 0.25 }) }, { full: true });
    if (!report.sound(name, run)) continue;
    const { positions, indices } = run.mesh, { rest } = run;
    const now = G.bounds(positions).size, was = rest.box.size, factor = Math.sqrt(1 / 0.75), volume = G.tetraVolume(positions, indices);
    if (level === 0) report.target('rest volume of an 80 × 50 × 30 block', Math.abs(rest.volume - 120000) < 1e-6, rest.volume, 120000, 'mm³');
    report.target(`${name}: height`, Math.abs(now[2] - 22.5) < 0.01 * 22.5, now[2], 22.5, 'mm ± 1%');
    report.target(`${name}: length factor`, Math.abs(now[0] / was[0] / factor - 1) < 0.01, now[0] / was[0], factor, '± 1%');
    report.target(`${name}: width factor`, Math.abs(now[1] / was[1] / factor - 1) < 0.01, now[1] / was[1], factor, '± 1%');
    const cuts = {};
    for (const [label, direction, at] of [['along X', 'x', 0.5], ['along X, cuts offset by a quarter step', 'x', 0.25], ['along Y', 'y', 0.5], ['along Z', 'z', 0.5], ['oblique (1, 0.7, 0.3)', [1, 0.7, 0.3], 0.5], ['oblique, offset cuts', [1, 0.7, 0.3], 0.25]]) {
      const { volume: sections, open } = G.integrateSections(positions, indices, direction, planes, at);
      cuts[label] = sections;
      report.target(`${name}: ${planes} sections ${label} against tetrahedra`, open === 0 && Math.abs(sections / volume - 1) < 0.01, 100 * (sections / volume - 1), 1, '% (limit is the absolute value)');
    }
    report.data[name] = { size: now, volumeMm3: volume, sectionsMm3: cuts, vertices: positions.length / 3, triangles: indices.length / 3 };
    report.target(`${name}: volume against rest`, Math.abs(volume / rest.volume - 1) < 0.01, 100 * (volume / rest.volume - 1), 1, '%');
    crossCheck(report, name, run);
  }
  return report;
}

/** The core's own helpers next to the independent ones. Information only: neither is evidence for the other. */
function crossCheck(report, name, { mesh: { positions, indices }, core, measured }) {
  const mine = G.integrateSections(positions, indices, 'x', 64).volume, theirs = volumeFromSections(positions, indices, 'x', 64);
  const pairs = selfIntersections(positions, indices, { limit: 4 });
  report.observe(`${name}: core helpers against this script`, {
    tetraVolume: [signedVolume(positions, indices), G.tetraVolume(positions, indices)],
    sections64: [typeof theirs === 'number' ? theirs : theirs?.volume ?? null, mine],
    crossingPairs: [pairs.count, G.crossings(positions, indices).count],
    meshChecksFailed: [validateMesh(positions, indices).checks.filter((c) => c.status === 'fail').length, G.topology(positions, indices).ok ? 0 : 1],
    thinnestMm: [core.achieved.minThicknessMm, measured.thinnestMm],
    bulge: [core.bulge, measured.bulge],
  });
}

/** Where the top went down and where points moved, from rest and exported vertex positions. */
export function pattern({ rest, mesh }) {
  const { area, normal } = G.vertexFrames(rest.positions, rest.indices);
  let weight = 0, depthX = 0, depthY = 0, moveWeight = 0, moveX = 0, moveY = 0, deepest = 0, largest = 0, at = null;
  const depth = [];
  for (let i = 0; i < rest.positions.length; i += 3) {
    const [x, y, z] = rest.positions.subarray(i, i + 3);
    const d = [0, 1, 2].map((k) => mesh.positions[i + k] - rest.positions[i + k]), size = Math.hypot(...d);
    moveWeight += area[i / 3] * size; moveX += area[i / 3] * size * x; moveY += area[i / 3] * size * y;
    if (size > largest) { largest = size; at = [x, y, z]; }
    if (normal[i + 2] < 0.9) continue;
    const down = Math.max(0, -d[2]);
    depth.push([down, x, y, area[i / 3]]);
    deepest = Math.max(deepest, down);
    weight += area[i / 3] * down; depthX += area[i / 3] * down * x; depthY += area[i / 3] * down * y;
  }
  const floor = depth.filter(([d]) => d >= 0.95 * deepest), sum = floor.reduce((s, f) => s + f[3], 0);
  return {
    depthCentroid: [depthX / weight, depthY / weight], movementCentroid: [moveX / moveWeight, moveY / moveWeight],
    deepestMm: deepest, deepestCentre: [1, 2].map((k) => floor.reduce((s, f) => s + f[k] * f[3], 0) / sum),
    largestMoveMm: largest, largestMoveFrom: at,
  };
}

/** Largest difference between a pose and the pose of the mirrored request, reflected back. */
export function mirrorDifference(a, b, { x, y }) {
  const sx = x ? -1 : 1, sy = y ? -1 : 1, r = a.rest.positions;
  const key = (px, py, pz) => `${Math.round(px * 1e5) + 0},${Math.round(py * 1e5) + 0},${Math.round(pz * 1e5) + 0}`;
  const where = new Map();
  for (let i = 0; i < r.length; i += 3) where.set(key(r[i], r[i + 1], r[i + 2]), i);
  let worst = 0, unmatched = 0;
  for (let i = 0; i < r.length; i += 3) {
    const j = where.get(key(sx * r[i], sy * r[i + 1], r[i + 2]));
    if (j === undefined) { unmatched++; continue; }
    const p = a.mesh.positions, q = b.mesh.positions;
    worst = Math.max(worst, Math.hypot(p[i] - sx * q[j], p[i + 1] - sy * q[j + 1], p[i + 2] - q[j + 2]));
  }
  return { worst, unmatched };
}

const OFFSET = { broad: { x: 20, y: 0, width: 60 }, bar: { x: 15, y: 0 }, pad: { x: 15, y: 8 } };

export function centreAndOffset() {
  const report = new CaseReport('2', 'Rounded block, centre and off-centre, 30%');
  for (const type of PRESSES) for (const level of [0, 1]) {
    const fixture = { ...BLOCK, level }, at = `${type}${level ? ', doubled sampling' : ''}`;
    const width = OFFSET[type].width ?? defaultRequest({ press: { type } }).press.width;
    const pose = (press) => report.run({ fixture, request: defaultRequest({ compression: 0.3, press: { type, width, ...press } }) }, { full: true });
    const centre = pose({}), moved = pose(OFFSET[type]), { x, y } = OFFSET[type], mirrored = pose({ x: -x, y: -y });
    if (![['centre', centre], ['off-centre', moved], ['mirrored', mirrored]].map(([n, r]) => report.sound(`${at} ${n}`, r)).every(Boolean)) continue;
    for (const [n, run] of [['centre', centre], ['off-centre', moved]]) {
      const { measured } = run;
      report.target(`${at} ${n}: volume drift`, Math.abs(measured.volumeDriftPct) < 1, measured.volumeDriftPct, 1, '%');
      report.target(`${at} ${n}: height under the press centre`, Math.abs(measured.heightAtPressMm - 21) < 0.05, measured.heightAtPressMm, 21, 'mm ± 0.05');
      report.data[`${at} ${n}`] = { bulgeMm: measured.bulge, coreBulgeMm: run.core.bulge, thinnestMm: measured.thinnestMm, pattern: pattern(run), smallestAltitudeMm: measured.smallestAltitudeMm };
      if (level === 0 && type === 'pad') crossCheck(report, `${at} ${n}`, run);
    }
    const a = pattern(centre), b = pattern(moved);
    // A plate that covers most of the sample can only shift the pattern part of the way.
    const share = ((b.depthCentroid[0] - a.depthCentroid[0]) * x + (b.depthCentroid[1] - a.depthCentroid[1]) * y) / (x * x + y * y);
    const wanted = type === 'broad' ? 0.25 : 0.5;
    report.target(`${at}: indentation centroid follows a press offset of (${x}, ${y}) mm`, share > wanted, share, wanted, 'of the offset, at least');
    report.target(`${at}: deepest zone shifts with the press`, (b.deepestCentre[0] - a.deepestCentre[0]) * x > 0 && (b.deepestCentre[1] - a.deepestCentre[1]) * y >= 0, b.deepestCentre.map((v, k) => v - a.deepestCentre[k]), [x, y], 'mm, same direction');
    const nearer = moved.measured.bulge.right - moved.measured.bulge.left;
    report.target(`${at}: the side nearer the press bulges more`, nearer > 0, nearer, 0, 'mm more than the far side');
    const mirror = mirrorDifference(moved, mirrored, { x: true, y: true });
    report.target(`${at}: press at (−${x}, −${y}) gives the mirrored shape`, mirror.unmatched === 0 && mirror.worst < 0.1, mirror.worst, 0.1, 'mm largest vertex difference');
  }
  return report;
}

const FACES = { left: [0, -1], right: [0, 1], front: [1, -1], back: [1, 1] };
/** Volume beyond each rest face, mm³. Corner material counts for both of its sides. */
function spilled({ rest, mesh }) {
  return Object.fromEntries(Object.entries(FACES).map(([side, [axis, sign]]) => [side, G.volumeBeyond(mesh.positions, mesh.indices, axis, sign < 0 ? rest.box.min[axis] : rest.box.max[axis], sign)]));
}

export function stopsAndEnclosure() {
  const report = new CaseReport('3', 'Side stops and the closed box');
  const gap = 5;
  for (const base of ['pinned', 'slide']) for (const volume of [{ mode: 'preserve', targetRatio: 1 }, { mode: 'compressible', targetRatio: 0.9 }]) {
    const name = `${base}, ${volume.mode === 'preserve' ? 'volume preserved' : '90% volume'}`;
    const request = (stops) => defaultRequest({ compression: 0.3, press: { type: 'broad' }, base, volume, stops });
    const free = report.run({ fixture: BLOCK, request: request({}) }, { full: true });
    const stopped = report.run({ fixture: BLOCK, request: request(stopsAt({ left: gap })) }, { full: true });
    if (![report.sound(`${name}, no stop`, free), report.sound(`${name}, left stop`, stopped)].every(Boolean)) continue;
    const plane = stopPlanes(stopped.request, stopped.rest.box).left, reach = G.bounds(stopped.mesh.positions).min[0];
    report.target(`${name}: distance past the left stop at x = ${plane} mm`, plane - reach <= 1e-6, plane - reach, 1e-6, 'mm (negative means clear of it)');
    const a = spilled(free), b = spilled(stopped), change = Object.fromEntries(Object.keys(a).map((s) => [s, b[s] - a[s]]));
    report.target(`${name}: less material goes left`, change.left < 0, change.left, 0, 'mm³ against the open case');
    report.target(`${name}: more material on the other sides`, change.right + change.front + change.back > 0, change.right + change.front + change.back, 0, 'mm³ against the open case');
    report.data[name] = { volumeBeyondRestFaceMm3: { open: a, leftStop: b, change }, bulgeMm: { open: free.measured.bulge, leftStop: stopped.measured.bulge } };
  }

  const { rest } = fixtureOf(BLOCK);
  const box = (compression, volume = {}) => defaultRequest({ compression, press: { type: 'broad' }, stops: stopsAt({ left: 2, right: 2, front: 2, back: 2 }), volume });
  const closed = report.run({ fixture: BLOCK, request: box(0.3) });
  const room = 84 * 54 * 21, own = enclosure(box(0.3), rest);
  report.target('closed box: rejected as infeasible with a bound', closed.status === 'infeasible' && Number.isFinite(closed.bound?.value), closed.status === 'infeasible' ? closed.observed : closed.status, 'infeasible');
  report.target('closed box: reported bound against 84 × 54 × 21 mm', Math.abs(closed.bound?.value / room - 1) < 1e-3, closed.bound?.value, room, 'mm³ ± 0.1%');
  report.target('closed box: numeric integral of the enclosure against the same product', Math.abs(own.mm3 / room - 1) < 1e-6, own.mm3, room, 'mm³');
  report.target('closed box: requested volume exceeds the room', targetVolume(box(0.3), rest) > room, targetVolume(box(0.3), rest), room, 'mm³, more than');
  report.data.closedBox = { message: closed.observed, requestedMm3: rest.volume, enclosureMm3: room };

  // Tilted plate over the box: the bound must follow the tilted ceiling (mean height at the centre).
  const tilted = { ...box(0.35), press: { ...box(0.35).press, tiltDeg: 10, x: 5 } };
  const leaning = report.run({ fixture: BLOCK, request: tilted });
  report.target('tilted lid: bound against the independent integral', leaning.outcome === 'infeasible' && leaning.boundCheck.ok, leaning.bound?.value ?? leaning.status, leaning.boundCheck?.own ?? null, 'mm³ ± 0.1%');

  // The exact threshold is known: full when 84 × 54 × height equals the sample volume.
  const exact = 1 - rest.volume / (84 * 54 * 30);
  for (const [label, c, want] of [['just past the exact limit', exact + 1e-4, true], ['just short of it', exact - 1e-4, false]]) {
    const run = report.run({ fixture: BLOCK, request: box(c) });
    report.target(`closed box ${label} (compression ${c.toFixed(5)}): ${want ? 'infeasible' : 'not called infeasible'}`, (run.status === 'infeasible') === want, run.status, want ? 'infeasible' : 'ok or numerical-failure');
  }
  let low = 0, high = exact;
  const probe = (c) => report.run({ fixture: BLOCK, request: box(c) });
  for (let i = 0; i < 9; i++) { const c = (low + high) / 2; if (probe(c).outcome === 'ok') low = c; else high = c; }
  const tight = report.run({ fixture: BLOCK, request: box(low) }, { full: true });
  report.sound(`just-feasible neighbour at compression ${low.toFixed(4)}`, tight);
  report.data.justFeasible = {
    exactLimit: exact, largestAccepted: low, smallestRefusedAsNumerical: high < exact ? high : null,
    fillAtLargestAccepted: rest.volume / (84 * 54 * 30 * (1 - low)),
  };
  report.observe(`Between compression ${low.toFixed(4)} and ${exact.toFixed(4)} the box still has room, but the core does not find a shape. These poses are unresolved, not proven impossible.`);
  const loose = report.run({ fixture: BLOCK, request: { ...box(0.3), volume: { mode: 'compressible', targetRatio: 0.75 } } }, { full: true });
  report.sound('same closed box at 30% with a 75% volume target', loose);

  // "Infeasible" must mean that no shape exists. Squashing the sample to 70% of its height meets every
  // requirement of this request exactly, so an infeasible answer is wrong whatever bound comes with it.
  const squash = { ...box(0.3), volume: { mode: 'compressible', targetRatio: 0.7 } };
  const shape = { positions: rest.positions.map((v, i) => (i % 3 === 2 ? 0.7 * v : v)), indices: rest.indices };
  const verdict = audit(shape, squash, rest), refused = report.run({ fixture: BLOCK, request: squash });
  report.target('70% volume at 30% compression is not called infeasible although a plain squash satisfies it', verdict.failed.length === 0 && refused.status !== 'infeasible', refused.status === 'infeasible' ? `infeasible: ${refused.observed}` : refused.status, 'ok or numerical-failure');
  report.data.squashCounterexample = { failedChecks: verdict.failed, volumeMm3: verdict.measured.volumeMm3, targetMm3: verdict.measured.targetMm3, thinnestMm: verdict.measured.thinnestMm, core: { status: refused.status, code: refused.code, message: refused.observed } };
  return report;
}

const BAR = (width, extra = {}) => ({ press: { type: 'bar', width, tiltDeg: 15, ...extra.press }, ...extra.rest });
const PINCHES = [
  ['bar 6 mm, 15°', BAR(6)], ['bar 12 mm, 15°', BAR(12)], ['bar 40 mm, 15°', BAR(40)],
  ['bar 12 mm, 15°, softness 1', BAR(12, { press: { softness: 1 } })],
  ['bar 12 mm, 15°, near the right end, x = 30', BAR(12, { press: { x: 30 } })],
  ['bar 12 mm, 15°, sliding base', BAR(12, { rest: { base: 'slide' } })],
  ['bar 12 mm, 15°, closed left and right stops', BAR(12, { rest: { stops: stopsAt({ left: 0, right: 0 }) } })],
  ['bar 40 mm, 15°, x = 20, 10 mm must remain', BAR(40, { press: { x: 20 }, rest: { minThickness: 10 } })],
  ['bar 12 mm, 15°, 14 mm must remain', BAR(12, { rest: { minThickness: 14 } })],
  ['plate 100 mm, 15°, x = −30: the hidden far edge', { press: { type: 'broad', x: -30, tiltDeg: 15 } }],
  ['pear, bar 12 mm, 15°', BAR(12), PEAR],
];

export function pinchSweep([name, overrides, fixture = BLOCK], steps = 25) {
  const row = { name, fixture: fixture.kind, steps: [], failures: [] };
  for (let i = 0; i <= steps; i++) {
    const compression = (0.5 * i) / steps;
    const run = evaluate({ fixture, request: defaultRequest({ ...overrides, compression }) });
    row.steps.push({ compression, outcome: run.outcome, code: run.code, thinnestMm: run.measured?.thinnestMm ?? null, altitudeMm: run.measured?.smallestAltitudeMm ?? null, foldDeg: run.measured?.sharpestFoldDeg ?? null, bound: run.bound?.value ?? null, own: run.boundCheck?.own ?? null, message: run.observed });
    delete run.mesh; delete run.rest;
    if (run.outcome !== 'ok') row.failures.push(run);
  }
  return row;
}

export function pinch(rows) {
  const report = new CaseReport('4', 'Hidden pinch and damaged meshes');
  for (const row of rows) {
    const refused = row.steps.find((s) => s.outcome !== 'ok'), accepted = row.steps.filter((s) => s.outcome === 'ok');
    const after = refused ? row.steps.filter((s) => s.compression > refused.compression && s.outcome === 'ok').length : 0;
    report.runs.push(...row.failures);
    const bad = row.steps.filter((s) => ['violation', 'disputed-bound', 'crash', 'invalid-input'].includes(s.outcome));
    report.target(`${row.name}: ${accepted.length} accepted steps pass every independent check`, bad.length === 0, bad.length, 0, 'bad steps');
    report.data[row.name] = {
      fixture: row.fixture, firstRefusal: refused ? { compression: refused.compression, outcome: refused.outcome, code: refused.code, message: refused.message, bound: refused.bound, ownBound: refused.own } : null,
      acceptedAfterRefusal: after, thinnestAcceptedMm: Math.min(...accepted.map((s) => s.thinnestMm)), smallestAltitudeMm: Math.min(...accepted.map((s) => s.altitudeMm)), sharpestFoldDeg: Math.max(...accepted.map((s) => s.foldDeg)),
      outcomes: row.steps.map((s) => ({ ok: '.', infeasible: 'I', 'numerical-failure': 'N' }[s.outcome] ?? '!')).join(''),
    };
    if (!refused) report.observe(`${row.name}: never refused up to 50%. Smallest thickness ${Math.min(...accepted.map((s) => s.thinnestMm)).toFixed(2)} mm.`);
    if (after) report.observe(`${row.name}: ${after} steps after the first refusal are accepted again.`);
  }

  // Negative meshes through the public API: they must be refused before any volume is stated.
  const middle = Math.floor(fixtureOf(BLOCK).fixture.mesh.indices.length / 6);
  const damaged = loadFixture(readFileSync(`${ROOT}fixtures/rounded-block-damaged.json`, 'utf8'));
  const refuse = (name, fixture, mine) => {
    const result = build(defaultRequest({ compression: 0.2 }), fixture), usable = prepare(fixture).ok;
    const got = `${result.status}${result.failure ? `: ${result.failure.code}, witnesses ${JSON.stringify(result.failure.witnesses?.slice(0, 2))}` : ' (accepted)'}`;
    report.target(`${name}: refused, with no mesh or volume`, result.status !== 'ok' && result.mesh === null && result.achieved === null, got, 'any refusal');
    report.target(`${name}: refused as a bad mesh before any press motion`, result.status === 'invalid-input' && !usable, got, 'invalid-input', '', /missing|flipped/.test(name));
    if (mine) report.target(`${name}: also caught by this script`, mine.ok, mine.text, 'a finding');
    report.data[name] = { code: result.failure?.code, message: result.failure?.message, witnesses: result.failure?.witnesses?.slice(0, 6) };
  };
  const find = (f) => {
    const { positions: p, indices: t } = f.mesh, topo = G.topology(p, t), crossed = G.crossings(p, t).count, buried = G.buriedFaces(p, t).length, flat = G.triangleQuality(p, t).degenerate.length;
    return { ok: !topo.ok || crossed || buried || flat, text: `${Object.entries(topo.issues).filter(([, v]) => v).map(([k, v]) => `${v} ${k}`).join(', ') || 'topology clean'}, ${crossed} crossing pairs, ${buried} buried faces, ${flat} degenerate` };
  };
  refuse('shipped damaged block (missing triangle)', damaged, find(damaged));
  const edits = [
    ['missing triangle', { type: 'drop-triangle', triangle: middle }], ['flipped triangle', { type: 'flip-triangle', triangle: middle }],
    ['repeated triangle', { type: 'repeat-triangle', triangle: middle }], ['inside-out block', { type: 'inside-out' }], ['collapsed triangle', { type: 'collapse-triangle', triangle: middle }],
    ['two crossing shells', { type: 'second-shell', scale: 0.5, shift: [30, 0, 5] }], ['shell buried in the block', { type: 'second-shell', scale: 0.4, shift: [0, 0, 8] }],
    ['one point pushed through the far side', { type: 'move-vertex', vertex: 0, by: [120, 3, 2] }],
  ];
  for (const [name, edit] of edits) {
    try { const { fixture } = fixtureOf({ kind: 'rounded-block', level: 0, edit }); refuse(name, fixture, find(fixture)); } catch (error) { report.target(`${name}: refused`, true, `loadFixture threw: ${error.message}`, 'refusal'); }
  }
  return report;
}
pinch.sweeps = PINCHES;

export function release() {
  const report = new CaseReport('5', 'Release and recovery');
  report.observe('The model has no history: a pose depends only on the current press position. A zero residual on release is therefore built in. This case checks the implementation, not the behaviour of a material.');
  const shapes = [['pad', { press: { type: 'pad', x: 15, y: 8 } }], ['tilted bar with a left stop', { press: { type: 'bar', tiltDeg: 10 }, stops: stopsAt({ left: 4 }), base: 'slide' }], ['plate', { press: { type: 'broad' } }], ['plate, compressible 85%', { press: { type: 'broad' }, volume: { mode: 'compressible', targetRatio: 0.85 } }]];
  const residual = ({ mesh, rest }) => {
    const now = anchorsOn(rest.anchors, mesh.positions, mesh.indices), was = anchorsOn(rest.anchors, rest.positions, rest.indices);
    return now.reduce((best, q, i) => { const d = Math.hypot(...q.map((v, k) => v - was[i][k])); return d > best.mm ? { mm: d, dot: rest.anchors[i].id } : best; }, { mm: 0, dot: null });
  };
  for (const fixture of [BLOCK, PEAR]) for (const [name, overrides] of shapes) {
    const label = `${fixture.kind}, ${name}`;
    const at = (phase, extra = {}) => report.run({ fixture, request: defaultRequest({ compression: 0.3, ...overrides, phase, ...extra }) }, { full: true });
    const loaded = at(1), released = at(2);
    if (![report.sound(`${label} loaded`, loaded), report.sound(`${label} released`, released)].every(Boolean)) continue;
    const moved = residual(loaded), left = residual(released), all = largestMove(released.rest.positions, released.mesh.positions).mm;
    report.target(`${label}: largest residual of ${loaded.rest.anchors.length} marked points`, left.mm <= 0.1, left.mm, 0.1, 'mm');
    report.data[label] = { largestLoadedMm: moved.mm, dot: moved.dot, residualMm: left.mm, residualAnyVertexMm: all };
    const down = at(0.6), up = at(1.4);
    if (down.mesh && up.mesh) report.target(`${label}: load at 60% and release at 60% have the same shape`, largestMove(down.mesh.positions, up.mesh.positions).mm < 1e-9, largestMove(down.mesh.positions, up.mesh.positions).mm, 1e-9, 'mm');
  }
  const kept = report.run({ fixture: BLOCK, request: defaultRequest({ compression: 0.3, press: { type: 'pad' }, phase: 2, recovery: { mode: 'residual', set: 0.2 } }) }, { full: true });
  if (report.sound('residual set 20%, press lifted', kept)) {
    const r = residual(kept), { fixture } = fixtureOf(BLOCK);
    const result = build(kept.request, fixture);
    const reported = Math.max(...result.anchors.magnitude);
    report.target('residual set 20%: a residual above 0.1 mm is there', r.mm > 0.1, r.mm, 0.1, 'mm, more than');
    report.target('residual set 20%: the core reports the same residual', Math.abs(reported - r.mm) < 1e-9, reported, r.mm, 'mm');
    report.target('residual set 20%: pose says release with the shape at 20% load', result.pose.direction === 'release' && result.pose.effectivePhase === 0 && Math.abs(result.pose.shapePhase - 0.2) < 1e-12, `${result.pose.direction}, press ${result.pose.effectivePhase}, shape ${result.pose.shapePhase}`, 'release, press 0, shape 0.2');
    const same = report.run({ fixture: BLOCK, request: defaultRequest({ compression: 0.3, press: { type: 'pad' }, phase: 0.2 }) });
    report.target('residual set 20%: same shape as 20% of the load', same.mesh && largestMove(same.mesh.positions, kept.mesh.positions).mm < 1e-9, same.mesh ? largestMove(same.mesh.positions, kept.mesh.positions).mm : null, 1e-9, 'mm');
    report.data['residual set 20%'] = { residualMm: r.mm, dot: r.dot };
  }
  return report;
}

const STUDY = [
  ['calibration block 25%', 'rectangular-block', { model: 'calibration', compression: 0.25 }],
  ['block, plate 30%', 'rounded-block', { compression: 0.3, press: { type: 'broad' } }],
  ['block, pad 30% off-centre', 'rounded-block', { compression: 0.3, press: { type: 'pad', x: 15, y: 8 } }],
  ['block, bar 30%, 10°', 'rounded-block', { compression: 0.3, press: { type: 'bar', tiltDeg: 10 } }],
  ['block, bar 50%, 15°', 'rounded-block', { compression: 0.5, press: { type: 'bar', tiltDeg: 15 } }],
  ['block, plate 30%, left stop 5 mm', 'rounded-block', { compression: 0.3, press: { type: 'broad' }, stops: stopsAt({ left: 5 }) }],
  ['block, plate 30%, sliding, 90% volume', 'rounded-block', { compression: 0.3, press: { type: 'broad' }, base: 'slide', volume: { mode: 'compressible', targetRatio: 0.9 } }],
  ['pear, pad 30%', 'pear', { compression: 0.3, press: { type: 'pad' } }],
  ['pear, plate 30%, 5°', 'pear', { compression: 0.3, press: { type: 'broad', tiltDeg: 5 } }],
];

export function sampling() {
  const report = new CaseReport('sampling', 'Baseline against doubled sampling');
  for (const [name, kind, overrides] of STUDY) {
    const request = defaultRequest(overrides);
    const [coarse, fine] = [0, 1].map((level) => report.run({ fixture: { kind, level }, request }, { auditOptions: { sections: level ? 96 : 48 } }));
    if (![report.sound(`${name}, baseline`, coarse), report.sound(`${name}, doubled`, fine)].every(Boolean)) continue;
    const row = {}, note = (key, a, b, unit) => { row[key] = { baseline: a, doubled: b, difference: b - a, unit }; };
    note('volume', coarse.measured.volumeMm3, fine.measured.volumeMm3, 'mm³');
    row.volume.differencePct = 100 * (fine.measured.volumeMm3 / coarse.measured.volumeMm3 - 1);
    note('height under press', coarse.measured.heightAtPressMm, fine.measured.heightAtPressMm, 'mm');
    for (const side of Object.keys(FACES)) note(`bulge ${side}`, coarse.measured.bulge[side], fine.measured.bulge[side], 'mm');
    note('largest movement', coarse.measured.largestMoveMm, fine.measured.largestMoveMm, 'mm');
    note('thinnest', coarse.measured.thinnestMm, fine.measured.thinnestMm, 'mm');
    note('facets inside the press edge', coarse.checks.find((c) => c.id === 'press-facets').observed, fine.checks.find((c) => c.id === 'press-facets').observed, 'mm');
    const dots = new Map(coarse.rest.anchors.map((a, i) => [a.id, i])), a = anchorsOn(coarse.rest.anchors, coarse.mesh.positions, coarse.mesh.indices), b = anchorsOn(fine.rest.anchors, fine.mesh.positions, fine.mesh.indices);
    let worst = 0, matched = 0;
    fine.rest.anchors.forEach((dot, i) => { if (dots.has(dot.id)) { matched++; worst = Math.max(worst, Math.hypot(...b[i].map((v, k) => v - a[dots.get(dot.id)][k]))); } });
    row.dots = { matched, largestShiftMm: worst };
    report.data[name] = row;
    // 1% of the 80 mm length would hide everything, so lengths are held to 0.5 mm.
    const lengths = Object.entries(row).filter(([key, v]) => v.unit === 'mm' && key !== 'facets inside the press edge');
    const [key, largest] = lengths.reduce((m, e) => (Math.abs(e[1].difference) > Math.abs(m[1].difference) ? e : m));
    report.target(`${name}: volume, baseline to doubled`, Math.abs(row.volume.differencePct) < 1, row.volume.differencePct, 1, '%');
    report.target(`${name}: largest change of a length (${key})`, Math.abs(largest.difference) < 0.5, largest.difference, 0.5, 'mm', false);
    report.target(`${name}: largest shift of ${matched} dots`, worst < 0.5, worst, 0.5, 'mm', false);
  }
  return report;
}

export function examples() {
  const report = new CaseReport('examples', 'Shipped examples replayed');
  const folder = `${ROOT}examples/`;
  if (!readdirSync(folder).includes('index.json')) { report.observe('examples/index.json is missing; skipped'); return report; }
  for (const { file, fixture, expected, code } of JSON.parse(readFileSync(`${folder}index.json`, 'utf8')).cases) {
    const kind = fixture.match(/([\w-]+)\.json$/)[1], request = JSON.parse(readFileSync(folder + file, 'utf8'));
    const run = evaluate({ fixture: { kind, level: 0 }, request }, { full: true });
    const ok = run.status === expected && (code ?? run.code) === run.code && ['ok', 'infeasible', 'invalid-input'].includes(run.outcome);
    report.target(`${file}: ${expected}${code ? ` (${code})` : ''}, independent checks agree`, ok, `${run.outcome}${run.code ? ` (${run.code})` : ''}${run.failed?.length ? ` ${run.observed}` : ''}`, expected);
    if (!ok) report.runs.push(run);
  }
  return report;
}

export { poseFor, pressGap, shortRequest };
