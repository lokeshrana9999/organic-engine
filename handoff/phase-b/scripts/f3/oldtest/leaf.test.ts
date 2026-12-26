// Experiment 2: a leaf on any obstacle. The figures behind the marks come from run.ts, which prints them.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { MARKS, type Obstacle, type Vec3 } from 'file:///E:/projects/personal/engine/src/contract/types.ts';
import { makeTube } from 'file:///E:/projects/personal/engine/src/carriers/index.ts';
import { carrierObstacle, facesOf, makeLeaf, type LeafCarrier, type LeafSpec } from '../before/index.ts';
import { cross, dot, len, mul, random, sub, unit } from 'file:///E:/projects/personal/engine/test/support.ts';
import { seeded } from './cases.ts';
import { deepest, difference, studyCase, verdict } from './run.ts';
import { branchObstacle, carrierOf, hooked, outlineDistance, ringed, specOf, stem, study } from './setup.ts';

const LONG = { blade: { length: 200 } };
const solved = (spec: LeafSpec, on: Obstacle) => {
  const made = makeLeaf(spec, on);
  assert.equal(made.status, 'ok', made.issues.map((i) => i.message).join(' '));
  return { leaf: made.carrier as LeafCarrier, readings: made.readings! };
};

test('rests on its front face as well', () => {
  for (const aspect of [1, 1.4, 2.4]) for (const turn of [0, 45, 90]) {
    const support = stem(18, aspect, turn, 0.3, 0, 'front'), { leaf, readings } = solved(specOf({ route: { face: 'front' } }, LONG), carrierObstacle(support));
    assert.ok(readings.clearance.least >= -MARKS.restingDepth);
    assert.ok(deepest(leaf, support, readings.contact.start, readings.contact.end) >= -MARKS.restingDepth);
  }
});

for (const aspect of [1, 1.4, 2.4]) {
  test(`rests on a stem of aspect ${aspect}, and the same leaf is a fault once the stem moves 1 mm up`, () => {
    for (const turn of [0, 45, 90]) {
      const support = stem(18, aspect, turn), { leaf, readings } = solved(specOf({}, LONG), carrierObstacle(support));
      assert.ok(readings.clearance.least >= -MARKS.restingDepth);
      assert.ok(Math.abs(readings.contact.wrap - 120) < 1e-6);
      assert.ok(deepest(leaf, support, readings.contact.start, readings.contact.end) >= -MARKS.restingDepth);
      if (turn) continue;
      const good = verdict(leaf, support, 0.5, 1);
      assert.deepEqual([good.state, good.valid], ['resting', true], good.failed.join(' '));
      const moved = stem(18, aspect, turn, 0.3, 1), bad = verdict(leaf, moved, 0.5, 1);
      assert.deepEqual([bad.state, bad.valid], ['fault', false]);
      assert.ok(deepest(leaf, moved, readings.contact.start, readings.contact.end) < -0.9);
    }
  });
}

test('round branches give the answers of the study to 1e-6 mm', () => {
  let compared = 0;
  for (let seed = 1; seed <= 60; seed++) {
    const { request, fixture } = studyCase(seed), old = study.build(request, fixture), made = makeLeaf(specOf(request, fixture), branchObstacle(old.fixture.branch, true));
    if (old.status !== 'ok') continue;
    compared++;
    assert.ok(made.carrier, `seed ${seed}: ${made.issues[0]?.message}`);
    const off = difference(old.mesh.positions, facesOf(made.carrier.lattice));
    assert.ok(off <= 1e-6, `seed ${seed}: ${off} mm off`);
  }
  assert.ok(compared >= 45, String(compared));
});

test('a real round tube, and a branch that hides its axis, give the answers of the study too', () => {
  const old = study.build({}, {}), tube = carrierOf(makeTube({ part: 'stem', points: [[60, -14.3, -70], [60, -14.3, 70]], radius: 14 }));
  for (const on of [carrierObstacle(tube), branchObstacle({}, false)]) {
    assert.ok(difference(old.mesh.positions, facesOf(solved(specOf({}, {}), on).leaf.lattice)) <= 1e-6);
  }
});

test('at most one seeded case in ten fails to converge', () => {
  let count = 0, failed = 0, ok = 0;
  for (let seed = 0; count < 200; seed++) {
    const c = seeded(seed);
    if (!c) continue;
    count++;
    const made = makeLeaf(c.spec, carrierObstacle(c.support));
    if (made.status === 'ok') { ok++; assert.ok(made.readings!.clearance.least >= -MARKS.restingDepth); }
    if (made.status === 'numerical-failure' || made.status === 'unverified') failed++;
  }
  assert.ok(failed <= 20, `${failed} of ${count}`);
  assert.ok(ok >= 100, `only ${ok} cases are possible at all`);
});

test('any object with a distance will do: a ball written out by hand', () => {
  const centre: Vec3 = [60, -20.3, 0], ball: Obstacle = {
    part: 'ball', facetError: 0, clearance: (p) => len(sub(p, centre)) - 20,
    foot: (p) => { const n = unit(sub(p, centre)); return { point: [centre[0] + 20 * n[0], centre[1] + 20 * n[1], centre[2] + 20 * n[2]], normal: n, curvature: [-0.05, -0.05] }; },
  };
  const { leaf, readings } = solved(specOf({ route: { wrap: 90 } }, { blade: { maxWidth: 12 } }), ball);
  assert.ok(Math.abs(readings.contact.end - readings.contact.start - (Math.PI / 2) * 20.3) < 1e-3, 'a great circle at half a thickness');
  let least = Infinity;
  for (let i = 0; i <= 400; i++) for (let j = 0; j <= 20; j++) least = Math.min(least, ball.clearance(leaf.evaluate('back', j / 20, i / 400).point));
  assert.ok(least >= -MARKS.restingDepth && least < 0.05, String(least));
});

test('a facet error lifts the leaf by that much', () => {
  const support = stem(18, 2.4, 0), on = carrierObstacle(support, { edge: 2 }), { leaf, readings } = solved(specOf({}, LONG), on);
  assert.ok(on.facetError > 0.05);
  const gap = deepest(leaf, support, readings.contact.start, readings.contact.end);
  assert.ok(Math.abs(gap - on.facetError) < 0.005, `${gap} for ${on.facetError}`);
  assert.equal(verdict(leaf, support, 2, 2).valid, true);
});

test('a thin shoot of the stem that runs through the blade never ends in ok', () => {
  for (const tip of [1, 0.6, 0.4]) for (const z of [9.8, 10.1]) {
    const made = makeLeaf(specOf({ controls: { cup: 0 } }, { blade: { length: 260, maxWidth: 60 } }), carrierObstacle(hooked(tip, 60, z, true)));
    assert.equal(made.carrier, undefined, `radius ${tip} at ${z}: ${made.status}`);
    assert.ok(made.rejected && made.issues.length);
  }
});

test('an ok leaf is clear on its exact skin, not only where its lattice has points', () => {
  let ok = 0;
  // Shoots that end beside the blade, thinner than its columns are wide.
  for (const tip of [1, 0.6, 0.3]) for (const [x, z] of [[30, 3], [30, 4.1], [31.3, 5.2]]) {
    const on = carrierObstacle(hooked(tip, x, z, false)), made = makeLeaf(specOf({}, { blade: { length: 260 } }), on);
    if (made.status !== 'ok') { assert.equal(made.carrier, undefined); continue; }
    ok++;
    let least = Infinity;
    for (let i = 0; i <= 500; i++) for (let j = 0; j <= 80; j++) for (const chart of ['front', 'back']) least = Math.min(least, on.clearance(made.carrier!.evaluate(chart, j / 80, 0.08 + (0.08 * i) / 500).point));
    assert.ok(least >= -MARKS.restingDepth, `radius ${tip} at ${x}, ${z}: ${least}`);
  }
  assert.ok(ok >= 3, String(ok));
});

test('a leaf on a stem with a raised ring gets a true answer, and rests when it is ok', () => {
  let ok = 0;
  for (const [high, wide, z] of [[1, 1.5, 0], [1, 3, 0], [2, 3, 0], [2, 6, 0], [1, 6, 3], [3, 12, 0], [0.5, 2, 9]]) {
    const y = -16.3, tube = carrierOf(makeTube({ part: 'stem', points: [[60, y, -100], [60, y, 100]], radius: ringed(16, 200, [[0.5 + z / 200, high, wide]]) }));
    const made = makeLeaf(specOf({ route: { wrap: 100 } }, { blade: { length: 200, maxWidth: 30 } }), carrierObstacle(tube)), name = `${high} high, ${wide} wide at ${z}: ${made.status} ${made.issues[0]?.message}`;
    // The axis is 62 mm from the root.
    assert.notEqual(made.issues[0]?.code, 'root-inside-support', name);
    assert.notEqual(made.issues[0]?.code, 'no-distance', name);
    if (made.status !== 'ok') continue;
    ok++;
    const slow = outlineDistance(tube, 60, y, z - 12, z + 12);
    let least = Infinity;
    for (let i = 0; i <= 250; i++) for (let j = 0; j <= 40; j++) {
      const p = made.carrier!.evaluate('back', j / 40, 0.2 + (0.5 * i) / 250).point;
      // Only what may touch is worth the slow search.
      if (Math.abs(p[2] - z) < 10 && Math.hypot(p[0] - 60, p[1] - y) < 16 + high + 0.01) least = Math.min(least, slow(p));
    }
    assert.ok(least >= -MARKS.restingDepth, `${name}: ${least}`);
  }
  assert.ok(ok >= 3, String(ok));
});

test('no distance at the root is no answer, not a refusal', () => {
  const nowhere: Vec3 = [NaN, NaN, NaN], mute: Obstacle = { part: 'mute', facetError: 0, clearance: () => NaN, foot: () => ({ point: nowhere, normal: nowhere, curvature: [NaN, NaN] }) };
  const good = carrierObstacle(stem(18, 1, 0)), ahead: Obstacle = { ...good, clearance: (p) => (p[0] > 5 && p[0] < 20 ? NaN : good.clearance(p)) };
  for (const on of [mute, ahead]) {
    const made = makeLeaf(specOf({}, LONG), on);
    assert.deepEqual([made.status, made.issues[0].code], ['numerical-failure', 'no-distance']);
  }
});

test('a leaf that only touches, without any wrap, has a mesh', () => {
  const on = carrierObstacle(stem(18, 1.4, 45));
  for (const wrap of [0, 0.001]) {
    const { leaf } = solved(specOf({ route: { wrap } }, LONG), on), mesh = leaf.tessellate(1);
    assert.ok(mesh.indices.length > 0);
  }
});

test('a refusal at the very edge of the blade is a refusal, not an exception', () => {
  // Overstretched right at the margin, where rounding once put u at -1.1e-16.
  const request = {
    base: { position: [-3.274876056239009, 1.4011089666746557, -3.583444422110915], yaw: -10.520338558126241, pitch: 10.046215362846851, roll: -2.441344258841127, lockDirection: true },
    route: { wrap: 140.3568732831627, face: 'back', approachWindow: 9.994119387120008 },
    controls: { cup: 0.09220908861607313, tipBend: 51.79224852472544, curlLeft: 30.432907175272703, curlRight: -15.250200144946575, rootBend: 0, roll: -11.420002821832895, looseTip: 24.035102700581774 },
    sampling: { stations: 220, across: 12 },
  }, fixture = {
    blade: { length: 168.88754276325926, maxWidth: 33.10897823376581, thickness: 1.1090021564625203 },
    branch: { length: 400, radius: 12.782650168053806, center: [72.94575678068213, -10.679038356989622, 4.366948497481644], yaw: -21.994032070506364, tilt: -12.928267205134034, taper: 0, bend: 0 },
  };
  const made = makeLeaf(specOf(request, fixture), branchObstacle(study.normalize(request, fixture).fixture.branch, true));
  assert.deepEqual([made.status, made.issues[0].code], ['infeasible', 'overstretched']);
  assert.ok(made.issues[0].at!.every(Number.isFinite));
});

test('a column count that does not fit the section is refused, and the others give finite shapes', () => {
  const on = carrierObstacle(stem(18, 1, 0)), at = (across: number) => makeLeaf({ ...specOf({}, LONG), sampling: { across } }, on);
  for (const across of [2, 4, 6, 8, 12]) assert.ok(at(across).carrier!.lattice.middle.every(Number.isFinite), String(across));
  assert.deepEqual([at(10).status, at(10).issues[0].code], ['invalid-input', 'out-of-range']);
});

test('the same input gives the same bytes, whatever was built before', () => {
  const build = () => solved(specOf({}, LONG), carrierObstacle(stem(18, 1.4, 45))).leaf.tessellate(1), a = build();
  makeLeaf(specOf({ route: { wrap: 60 } }, {}), carrierObstacle(stem(18, 2.4, 0)));
  assert.deepEqual(build(), a);
});

test('the carrier agrees with itself: tangents, normals, curvature and lattice', () => {
  const { leaf } = solved(specOf({ controls: { tipBend: 60, roll: 30, curlLeft: 40 } }, LONG), carrierObstacle(stem(18, 1.4, 45))), r = random(4), e = 1e-6;
  const { stations: S, across: A } = leaf.lattice, cells = { front: [A, S], back: [A, S], left: [1, S], right: [1, S], root: [A, 1], tip: [A, 1] };
  for (const [chart, [nu, nv]] of Object.entries(cells)) for (let k = 0; k < 60; k++) {
    // Inside a cell of the lattice, where second derivatives exist.
    const u = (Math.floor(r() * nu) + 0.2 + 0.6 * r()) / nu, v = (Math.floor(r() * nv) + 0.2 + 0.6 * r()) / nv, s = leaf.evaluate(chart, u, v);
    const [a, b, c, d] = [[u + e, v], [u - e, v], [u, v + e], [u, v - e]].map(([x, y]) => leaf.evaluate(chart, x, y));
    const du = mul(sub(a.point, b.point), 1 / (2 * e)), dv = mul(sub(c.point, d.point), 1 / (2 * e));
    assert.ok(len(sub(du, s.du)) < 1e-4 * (1 + len(s.du)) && len(sub(dv, s.dv)) < 1e-4 * (1 + len(s.dv)), `${chart} ${u} ${v}`);
    assert.ok(Math.abs(len(s.normal) - 1) < 1e-12 && Math.abs(dot(s.normal, unit(s.du))) < 1e-9 && Math.abs(dot(s.normal, unit(s.dv))) < 1e-9);
    // Trace and determinant of the turning normal give the two curvatures, whatever u and v are.
    const nuv = [mul(sub(a.normal, b.normal), 1 / (2 * e)), mul(sub(c.normal, d.normal), 1 / (2 * e))], area = cross(s.du, s.dv), g = dot(area, area);
    const mean = -(dot(cross(nuv[0], s.dv), area) + dot(cross(s.du, nuv[1]), area)) / g, gauss = dot(cross(nuv[0], nuv[1]), area) / g;
    assert.ok(Math.abs(mean - s.curvature[0] - s.curvature[1]) < 2e-3 && Math.abs(gauss - s.curvature[0] * s.curvature[1]) < 2e-3, `${chart} ${u} ${v}: ${mean} ${gauss} for ${s.curvature}`);
  }
  const faces = facesOf(leaf.lattice), sheet = (S + 1) * (A + 1);
  for (const [chart, g] of [['front', 0], ['back', 1]] as const) for (const i of [0, 77, S]) for (let j = 0; j <= A; j++) {
    const k = 3 * (g * sheet + i * (A + 1) + j);
    assert.ok(len(sub(leaf.evaluate(chart, 1 - j / A, i / S).point, [faces[k], faces[k + 1], faces[k + 2]])) < 1e-9);
  }
  assert.equal(leaf.held('front', 0.5, 0), 1);
  assert.equal(leaf.held('tip', 0.5, 0.5), 0);
});

test('its mesh is valid by itself at coarse and fine edges', () => {
  const support = stem(18, 2.4, 0, 0.3, -400), { leaf } = solved(specOf({ controls: { tipBend: 60, curlLeft: 60, curlRight: 60 } }, LONG), carrierObstacle(stem(18, 2.4, 0)));
  for (const edge of [0.25, 1, 3]) {
    const v = verdict(leaf, support, edge, 8);
    assert.deepEqual([v.valid, v.state], [true, 'apart'], `edge ${edge}: ${v.failed.join(' ')}`);
  }
});

test('refusals name the part, the place and the amount', () => {
  const on = carrierObstacle(stem(18, 1, 0)), first = (spec: LeafSpec) => { const m = makeLeaf(spec, on); assert.equal(m.carrier, undefined); return { status: m.status, ...m.issues[0] }; };
  const short = first(specOf({}, { blade: { length: 100 } }));
  assert.deepEqual([short.status, short.code, short.parts, short.unit], ['infeasible', 'length-shortage', ['leaf', 'stem'], 'mm']);
  assert.ok(short.at && short.observed === 100 && short.limit! > 100);
  assert.equal(first(specOf({ base: { position: [60, -10, 0] } }, LONG)).code, 'root-inside-support');
  assert.equal(first(specOf({ limits: { minBendRadius: 30 } }, LONG)).code, 'bend-too-tight');
  const clip = first(specOf({ response: { margins: 'rigid' }, controls: { cup: -40 } }, LONG));
  assert.equal(clip.code, 'margin-clip');
  assert.ok(clip.observed! > MARKS.restingDepth);
  const bad = makeLeaf({ ...specOf({}, LONG), blade: { length: 5, wide: 3 } as object, route: { wrap: 400 } }, on);
  assert.equal(bad.status, 'invalid-input');
  assert.deepEqual(bad.issues.map((i) => i.code).sort(), ['out-of-range', 'out-of-range', 'out-of-range', 'unknown-field']);
  assert.equal(makeLeaf(specOf({}, LONG, 'stem'), on).issues[0].code, 'same-part');
});

test('an obstacle that gives no answer never ends in ok', () => {
  const good = carrierObstacle(stem(18, 1, 0)), lost = (p: Vec3) => p[0] > 62 && p[1] > -3;
  const silent: Obstacle = { ...good, clearance: (p) => (lost(p) ? NaN : good.clearance(p)) };
  assert.notEqual(makeLeaf(specOf({}, LONG), silent).status, 'ok');
  const footless: Obstacle = { ...good, foot: (p) => (lost(p) ? { point: [NaN, NaN, NaN], normal: [NaN, NaN, NaN], curvature: [NaN, NaN] } : good.foot(p)) };
  assert.equal(makeLeaf(specOf({}, LONG), footless).status, 'numerical-failure');
});
