import test from 'node:test';
import assert from 'node:assert/strict';
import { build, createSample, defaultRequest, measurementRow, prepare, pressSurface, sectionArea, sectionLoops, signedVolume, toCSV, validateRequest, volumeFromSections } from '../core/index.js';
import { checkOf, pose, sample, stops } from './helpers.mjs';

const KINDS = ['rounded-block', 'pear', 'rectangular-block'];
const near = (a, b, tolerance, what) => assert.ok(Math.abs(a - b) <= tolerance, `${what ?? ''} ${a} vs ${b}`);
const ok = (result) => { assert.equal(result.status, 'ok', result.failure?.message); return result; };
const maxResidual = (result) => Math.max(...result.mesh.positions.map((v, i) => Math.abs(v - result.mesh.restPositions[i])));

test('calibration: 25% height cut gives equal expansion factors and keeps the volume', () => {
  for (const level of [0, 1]) {
    const result = ok(pose({ model: 'calibration', compression: 0.25 }, 'rectangular-block', level));
    const { positions, indices } = result.mesh;
    near(result.achieved.heightMm, 22.5, 1e-9);
    near(result.achieved.expansionX, Math.sqrt(4 / 3), 1e-12);
    near(result.achieved.expansionY, Math.sqrt(4 / 3), 1e-12);
    near(volumeFromSections(positions, indices, 'x', 50) / signedVolume(positions, indices), 1, 1e-9);
  }
});

test('requests out of range are reported, not adjusted', () => {
  assert.deepEqual(validateRequest(defaultRequest()), []);
  const bad = [
    [{ compression: 0.51 }, 'compression'], [{ press: { width: 5 } }, 'press.width'], [{ press: { type: 'ball' } }, 'press.type'],
    [{ volume: { targetRatio: 0.9 } }, 'volume.targetRatio'], [{ stops: { left: { gap: -1 } } }, 'stops.left.gap'],
    [{ recovery: { set: 0.1 } }, 'recovery.set'], [{ compresion: 0.2 }, 'compresion'], [{ phase: NaN }, 'phase'],
    [{ model: 'calibration', base: 'pinned' }, 'base'],
  ];
  for (const [overrides, path] of bad) {
    assert.ok(validateRequest(defaultRequest(overrides)).some((i) => i.path === path), path);
    const result = pose(overrides);
    assert.equal(result.status, 'invalid-input');
    assert.equal(result.mesh, null);
  }
});

test('zero travel returns the rest shape exactly, also with a tilted press', () => {
  for (const kind of KINDS) for (const press of [{}, { tiltDeg: 15 }, { type: 'bar', tiltDeg: -15 }]) {
    for (const phase of [0, 2]) assert.equal(maxResidual(ok(pose({ press, phase }, kind))), 0);
    assert.equal(maxResidual(ok(pose({ press, compression: 0 }, kind))), 0);
  }
});

test('volume, contact heights and all checks hold over presses, bases and samples', () => {
  const presses = [{}, { tiltDeg: 10 }, { type: 'bar' }, { type: 'bar', x: 20, tiltDeg: 15 }, { type: 'pad', x: -15, y: 8 }];
  for (const kind of KINDS) for (const press of presses) for (const base of ['pinned', 'slide']) for (const compression of [0.1, 0.3, 0.45]) {
    const result = ok(pose({ press, base, compression }, kind));
    assert.equal(result.verification, 'verified');
    near(signedVolume(result.mesh.positions, result.mesh.indices) / prepare(sample(kind)).volume, 1, 1e-6);
  }
});

test('the press surface is where the core says it is and the top lies on it', () => {
  const overrides = { press: { type: 'pad', x: 10, y: 5, tiltDeg: 6 } };
  const result = ok(pose(overrides));
  const press = pressSurface(defaultRequest(overrides), sample('rounded-block'));
  near(press.heightAt(10, 5), 21, 1e-12);
  near(result.achieved.heightMm, 21, 1e-6);
  assert.ok(result.contact.top.areaMm2 > 400);
  const { positions: p } = result.mesh;
  for (let i = 0; i < p.length; i += 3) assert.ok(p[i + 2] <= press.heightAt(p[i], p[i + 1]) + 1e-9);
});

test('contact loops are closed and run around the contact area', () => {
  const { contact, mesh } = ok(pose({ stops: stops({ left: 0 }) }));
  for (const [name, axis, sign] of [['top', 2, 1], ['base', 2, -1], ['left', 0, -1]]) {
    let twice = 0;
    const u = (axis + 1) % 3, v = (axis + 2) % 3;
    for (const loop of contact[name].loops) loop.forEach((a, i) => {
      const b = loop[(i + 1) % loop.length];
      twice += mesh.positions[3 * a + u] * mesh.positions[3 * b + v] - mesh.positions[3 * b + u] * mesh.positions[3 * a + v];
    });
    // Counter-clockwise seen from outside, and the enclosed area is the sum of the triangles.
    near((sign * twice) / 2, contact[name].areaMm2, 1e-3 * contact[name].areaMm2, name);
  }
});

test('displacement follows the press and stays small far away from it', () => {
  const centroid = (result) => {
    const { magnitude, rest, ids } = result.anchors;
    let sum = 0, x = 0;
    ids.forEach((id, i) => { if (id.startsWith('T')) { sum += magnitude[i]; x += magnitude[i] * rest[3 * i]; } });
    return x / sum;
  };
  const centre = ok(pose({ press: { type: 'bar' } })), right = ok(pose({ press: { type: 'bar', x: 20 } }));
  near(centroid(centre), 0, 0.01);
  assert.ok(centroid(right) > 8);
  const of = (result, id) => result.anchors.magnitude[result.anchors.ids.indexOf(id)];
  assert.ok(of(right, 'T-01-01') < 0.25 * of(right, 'T-07-03'), 'distant corner');
  assert.ok(centre.achieved.maxHeightMm > 30.2, 'material rises next to the bar');
});

test('a symmetric request gives a symmetric shape', () => {
  const { bulge } = ok(pose({ press: { type: 'pad' }, compression: 0.4 }));
  near(bulge.left.max, bulge.right.max, 1e-6);
  near(bulge.front.max, bulge.back.max, 1e-6);
});

test('bulge follows the material that faces a side, not the outline', () => {
  // The pear's right end hardly moves under this bar, although its flanks widen next to it.
  const end = ok(pose({ press: { type: 'bar', width: 16, softness: 5 } }, 'pear'));
  const { positions: now, restPositions: rest } = end.mesh;
  let tip = 0;
  for (let i = 0; i < rest.length; i += 3) if (rest[i] > 39.9) tip = Math.max(tip, now[i] - rest[i]);
  assert.ok(end.bulge.right.max < tip + 0.3, `${end.bulge.right.max} at the side, ${tip} at the tip`);
  assert.ok(end.bulge.right.profile.outward.includes(null) && end.bulge.right.profile.outward.some((v) => v !== null));

  for (const gap of [0, 2, 5]) {
    const { bulge } = ok(pose({ stops: stops({ left: gap }) }));
    // Facing material on a 6 mm rounding rests at most 6 (1 − cos 25°) behind the side.
    assert.ok(bulge.left.max <= gap + 6 * (1 - Math.cos((25 * Math.PI) / 180)) + 0.05, `gap ${gap}: ${bulge.left.max}`);
  }
  // Turned 45°, nothing faces a side: a square prism on edge has no bulge to report.
  const s = Math.SQRT1_2, { mesh, ...others } = sample('rectangular-block');
  const turned = mesh.positions.map((v, i, p) => [s * (p[i] - p[i + 1]), s * (p[i - 1] + v), v][i % 3]);
  const none = ok(build(defaultRequest(), { ...others, id: 'turned', mesh: { ...mesh, positions: turned } }));
  assert.equal(none.bulge.left.max, null);
  assert.ok(none.bulge.left.profile.outward.every((v) => v === null));
  assert.equal(measurementRow(none).bulge_left_mm, null);
  assert.match(toCSV([measurementRow(none)]), /,,/);
});

test('nothing left open but one side: material leaves there and the pose verifies', () => {
  for (const gap of [0, 5]) for (const compression of [0.3, 0.5]) {
    const result = ok(pose({ compression, stops: stops({ left: gap, front: gap, back: gap }) }));
    assert.equal(result.verification, 'verified');
    assert.ok(result.bulge.right.max > 2 * result.bulge.front.max);
  }
});

test('an uncovered end does not draw the sample out through itself', () => {
  const between = stops({ left: 0, right: 0 });
  const even = ok(pose({ compression: 0.5, stops: between })), shifted = ok(pose({ compression: 0.5, press: { x: 30 }, stops: between }));
  assert.ok(shifted.bulge.front.max < 1.25 * even.bulge.front.max);
});

test('sideways preference moves the bulge between the axes', () => {
  const alongX = ok(pose({ spread: -1 })).bulge, alongY = ok(pose({ spread: 1 })).bulge;
  assert.ok(alongX.left.max > alongY.left.max + 1);
  assert.ok(alongY.front.max > alongX.front.max + 1);
});

test('a stop flattens the bulge on it and sends material elsewhere', () => {
  const free = ok(pose({})), blocked = ok(pose({ stops: stops({ left: 0 }) })), gap = ok(pose({ stops: stops({ left: 5 }) }));
  assert.ok(blocked.bulge.right.max > free.bulge.right.max && blocked.bulge.front.max > free.bulge.front.max);
  for (const [result, plane] of [[blocked, -40], [gap, -45]]) {
    assert.ok(result.contact.left.areaMm2 > 100);
    for (let i = 0; i < result.mesh.positions.length; i += 3) assert.ok(result.mesh.positions[i] >= plane - 1e-9);
  }
  // A stop the bulge never reaches changes nothing that matters.
  const far = ok(pose({ stops: stops({ left: 30 }) }));
  assert.ok(Math.max(...far.mesh.positions.map((v, i) => Math.abs(v - free.mesh.positions[i]))) < 1e-3);
});

test('impossible requests are refused with a bound', () => {
  const all = (gap) => stops({ left: gap, right: gap, front: gap, back: gap });
  const closed = pose({ compression: 0.25, stops: all(1) });
  assert.equal(closed.status, 'infeasible');
  assert.equal(closed.failure.code, 'enclosure-bound');
  near(closed.failure.bound.value, 82 * 52 * 22.5, 1e-3);
  assert.equal(closed.failure.bound.unit, 'mm³');
  assert.ok(closed.failure.requested.value > closed.failure.bound.value);
  assert.equal(closed.mesh, null);

  const thin = pose({ compression: 0.5, press: { tiltDeg: 15 }, minThickness: 6 });
  assert.equal(thin.failure.code, 'thickness-bound');
  assert.ok(thin.failure.bound.value < 6 && thin.failure.bound.value > 3);
});

const dense = (targetRatio) => ({ volume: { mode: 'compressible', targetRatio } });

test('a target below the volume the press leaves draws the sides in and keeps contact', () => {
  for (const [kind, request] of [
    ['rounded-block', dense(0.6)], ['rounded-block', { ...dense(0.75), press: { type: 'pad' }, base: 'slide' }], ['pear', dense(0.7)],
    ['rectangular-block', { ...dense(0.8), compression: 0 }], ['rounded-block', { ...dense(0.5), stops: stops({ left: 0, right: 2, front: 2, back: 2 }) }],
  ]) {
    const result = ok(pose(request, kind));
    const { volume } = result.request;
    near(result.achieved.volumeRatio, volume.targetRatio, 1e-7);
    assert.ok(result.solver.flowScale < 0 && result.capacity.pressOnlyMm3 > result.achieved.volumeMm3);
    assert.ok(result.achieved.expansionX <= 1 + 1e-9 && result.achieved.expansionY <= 1 + 1e-9, 'sides do not move out');
    // The top under the press centre stays on the press.
    const { heightAt } = pressSurface(result.request, sample(kind));
    near(result.achieved.heightMm, heightAt(0, 0), 1e-3);
  }
});

test('the shape passes smoothly from refilling to densifying', () => {
  const alone = pose(dense(0.8)).capacity.pressOnlyMm3 / prepare(sample('rounded-block')).volume;
  const [above, at, below] = [1e-4, 0, -1e-4].map((d) => ok(pose(dense(alone + d))));
  assert.ok(above.solver.flowScale > 0 && below.solver.flowScale < 0);
  for (const side of [above, below]) {
    assert.ok(Math.max(...side.mesh.positions.map((v, i) => Math.abs(v - at.mesh.positions[i]))) < 0.02);
  }
  // Scrubbing a compressible load cycle: early phases need densification, later ones do not.
  for (const [kind, request] of [['rounded-block', { ...dense(0.9), press: { type: 'pad' } }], ['pear', dense(0.9)]]) {
    let previous = null, reversed = 0;
    for (let phase = 0; phase <= 1.0001; phase += 0.05) {
      const result = ok(pose({ ...request, phase: Math.min(1, phase) }, kind));
      if (result.solver.flowScale < 0) reversed++;
      if (previous) assert.ok(Math.max(...result.mesh.positions.map((v, i) => Math.abs(v - previous[i]))) < 2, `${kind} at ${phase}`);
      previous = result.mesh.positions;
    }
    assert.ok(reversed > 0, kind);
  }
});

test('an enclosure with room is filled, and an open top is not treated as closed', () => {
  const all = (gap) => stops({ left: gap, right: gap, front: gap, back: gap });
  const filled = ok(pose({ compression: 0.25, stops: all(5) }));
  assert.ok(filled.capacity.enclosureMm3 > filled.achieved.volumeMm3);
  const bar = ok(pose({ press: { type: 'bar' }, stops: all(0) }));
  assert.equal(bar.capacity.openTop, true);
  assert.ok(bar.achieved.maxHeightMm > 32);
});

test('compressible mode reaches the scaled target, below and above the rest volume', () => {
  for (const [targetRatio, phase, expected] of [[0.85, 1, 0.85], [0.85, 0.5, 0.925], [1.1, 1, 1.1]]) {
    const result = ok(pose({ volume: { mode: 'compressible', targetRatio }, phase }));
    near(result.requested.volumeRatio, expected, 1e-12);
    near(result.achieved.volumeRatio, expected, 1e-6);
  }
});

test('release retraces loading; a residual set stays and is reported', () => {
  const load = ok(pose({ phase: 0.6 })), release = ok(pose({ phase: 1.4 }));
  near(maxResidual({ mesh: { positions: load.mesh.positions, restPositions: release.mesh.positions } }), 0, 1e-9);
  const kept = ok(pose({ phase: 2, recovery: { mode: 'residual', set: 0.2 } }));
  near(kept.achieved.heightMm, 30 - 0.2 * 9, 1e-6);
  assert.equal(kept.contact.top.areaMm2, 0);
  near(kept.achieved.volumeRatio, 1, 1e-6);
});

test('results do not depend on earlier builds', () => {
  const request = defaultRequest({ compression: 0.4, press: { type: 'pad', x: 12 }, stops: stops({ back: 3 }) });
  const first = build(request, createSample('rounded-block'));
  const shared = sample('rounded-block');
  for (const phase of [0.2, 1.7, 1]) build({ ...request, phase }, shared);
  assert.deepEqual(build(request, shared).mesh.positions, first.mesh.positions);
});

test('refinement changes sampling, not the shape', () => {
  for (const kind of ['rounded-block', 'pear']) {
    const coarse = ok(pose({ press: { type: 'pad', x: 8 } }, kind, 0)), fine = ok(pose({ press: { type: 'pad', x: 8 } }, kind, 1));
    const n = coarse.mesh.positions.length;
    let moved = 0;
    for (let i = 0; i < n; i++) moved = Math.max(moved, Math.abs(coarse.mesh.positions[i] - fine.mesh.positions[i]));
    assert.ok(moved < 0.1, `${kind}: ${moved} mm`);
  }
});

test('short sweeps stay valid and move in small steps', () => {
  const sweeps = {
    compression: (v) => ({ compression: 0.5 * v }), tilt: (v) => ({ press: { tiltDeg: 30 * v - 15 } }),
    x: (v) => ({ press: { type: 'bar', x: 80 * v - 40 } }), spread: (v) => ({ spread: 2 * v - 1 }),
  };
  for (const [name, at] of Object.entries(sweeps)) {
    let previous = null;
    for (let i = 0; i <= 20; i++) {
      const { positions } = ok(pose(at(i / 20), 'rounded-block', 0, { validation: 'fast' })).mesh;
      if (previous) assert.ok(positions.every((v, k) => Math.abs(v - previous[k]) < 6), `${name} at ${i / 20}`);
      previous = positions;
    }
  }
});

test('marked sections are material rings that start as plane sections', () => {
  const result = ok(pose({ press: { type: 'bar' } }));
  const { positions, indices } = sample('rounded-block').mesh;
  assert.deepEqual(result.markedSections.map((s) => s.restX), [-20, 0, 20]);
  for (const { restX, loops } of result.markedSections) {
    const area = sectionArea(loops.map(({ rest }) => ({ axis: 'x', points: rest })));
    near(area, sectionArea(sectionLoops(positions, indices, 'x', restX)), 1e-9);
    assert.equal(loops[0].rest.length, loops[0].current.length);
  }
});

test('the support never moves a pinned base, and a sliding base does move', () => {
  assert.equal(checkOf(ok(pose({ compression: 0.5 })), 'pinned-base').observed, 0);
  const slid = ok(pose({ compression: 0.5, base: 'slide' }));
  const base = prepare(sample('rounded-block')).baseVertices;
  const moved = Math.max(...Array.from(base, (v) => Math.abs(slid.mesh.positions[3 * v] - slid.mesh.restPositions[3 * v])));
  assert.ok(moved > 3);
});
