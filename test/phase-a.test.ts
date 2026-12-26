// Phase A as one whole: shapes from the carriers, one mesh, relief, a declared resting contact, the
// checker's verdict, and a certified motion. Heights are found with the library's own measuring
// tools, never with the checker, so its verdict is not used to build what it judges.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { makeBulk, makeSheet, makeTube, type Made } from '../src/carriers/index.ts';
import { check, checkClip } from '../src/check/index.ts';
import { MARKS, PLANT_CAPS, type Carrier, type CheckReport, type CheckSubject, type DetailLayer, type Mesh, type Vec3 } from '../src/contract/types.ts';
import { applyRelief, assemble, repose, surfaceLookup, type MeshResult } from '../src/mesh/index.ts';
import { SHAPES, built } from './carriers/shapes.ts';
import { crossings, pairs } from './library/truth.ts';
import { random } from './support.ts';

const EDGE = 2;
const CONTACTS = [{ a: 'stem', b: 'leaf' }];
const ok = (r: MeshResult): Mesh => {
  assert.equal(r.status, 'ok', JSON.stringify(r.issues));
  return r.mesh!;
};
const show = (r: CheckReport): string => JSON.stringify([r.items.map((i) => [i.name, i.outcome, i.measured, i.issues]), r.contacts]);
const valid = (s: CheckSubject): CheckReport => {
  const r = check(s);
  assert.equal(r.valid, true, show(r));
  return r;
};

/** A stem that arches over, with the leaf lying across its top. */
const stem = built(makeTube({ part: 'stem', points: [[-40, 0, 0], [-15, 1, 14], [12, -1, 15], [40, 0, 4]], radius: [[0, 3.5], [0.5, 3], [1, 2]] }));
const leafAt = (z: number, droop: number): Carrier => built(makeSheet({
  part: 'leaf', length: 50, width: [[0.35, 20], [0.7, 14]], thickness: 0.4,
  base: { position: [0, -22, z], direction: [0, 1, 0.3], facing: [0, -0.3, 1] }, bend: -droop, cup: -25, twist: 6,
}));

const layer = (id: string, part: string, size: number, wavelength: number, height: (chart: string, u: number, v: number) => number): DetailLayer =>
  ({ id, part, wavelength, bound: () => size, height: (chart, u, v) => ({ h: height(chart, u, v), slope: [0, 0] }) });
const layers = [
  // Ribs along the stem, gone at both ends.
  layer('ribs', 'stem', 0.12, 5, (_, u, v) => 0.12 * Math.cos(10 * Math.PI * u) * Math.sin(Math.PI * v) ** 2),
  // Veins on both faces of the leaf, gone at its outline.
  layer('veins', 'leaf', 0.05, 6, (chart, u, v) => (chart === 'rim' ? 0 : 0.05 * Math.cos(24 * v) * (1 - (1 - 2 * u) ** 2) * (1 - (2 * v - 1) ** 2))),
];

const START = 40, DROOP = 60;
const rest = ((): Mesh => {
  const leaf = leafAt(START, DROOP), flat = ok(assemble([stem.tessellate(EDGE), leaf.tessellate(EDGE)]));
  return ok(applyRelief(ok(applyRelief(flat, layers[0], stem)), layers[1], leaf));
})();
/** The scene with the leaf at height z, on the same triangles at every height and droop. */
const scene = (z: number, droop = DROOP): CheckSubject => {
  const leaf = leafAt(z, droop);
  return { mesh: ok(repose(rest, leaf)), contacts: CONTACTS, joins: [], resolve: surfaceLookup([stem, leaf], layers) };
};
/** The height at which something coming down first crosses what is below it. The step must be thinner than either. */
function firstTouch(crosses: (z: number) => boolean, from: number, step: number): number {
  let above = from;
  assert.equal(crosses(above), false);
  while (!crosses(above - step)) {
    above -= step;
    assert.ok(above > -from, 'the two never met');
  }
  let below = above - step;
  while (above - below > 1e-5) {
    const mid = (above + below) / 2;
    if (crosses(mid)) below = mid; else above = mid;
  }
  return above;
}
const touchingHeight = (droop: number): number => firstTouch((z) => crossings(scene(z, droop)).between.has('0|1'), START, 0.3);
const touch = touchingHeight(DROOP);

test('every carrier shape is valid by itself, addresses included', () => {
  for (const [name, make] of Object.entries(SHAPES)) {
    const c = make(), r = valid({ mesh: c.tessellate(3), contacts: [], joins: [], resolve: surfaceLookup([c]) });
    assert.equal(r.items.find((i) => i.name === 'address')!.measured.recoveredShare, 1, name);
  }
});

test('a leaf resting on a stem, both with relief, is valid as a finished plant', () => {
  const s = { ...scene(touch - 0.008), caps: PLANT_CAPS, bones: 0 }, r = valid(s);
  assert.ok(s.mesh.relief.some((h) => h > 0.04) && s.mesh.relief.some((h) => h < -0.04), 'the relief is really there');
  assert.deepEqual(r.contacts.map((c) => [c.a, c.b, c.state, c.declared]), [['stem', 'leaf', 'resting', true]]);
  assert.ok(r.contacts[0].depth > 0 && r.contacts[0].depth <= 0.008 + 1e-9, String(r.contacts[0].depth));
  assert.deepEqual(r.items.map((i) => [i.name, i.outcome]), [
    ['topology', 'pass'], ['self-crossing', 'pass'], ['fold', 'pass'], ['penetration', 'pass'], ['join', 'skipped'], ['address', 'pass'], ['caps', 'pass'],
  ]);
  assert.equal(r.items[5].measured.recoveredShare, 1);
  // The same place without the declaration is a fault: only declared parts may touch.
  assert.equal(check({ ...s, contacts: [] }).valid, false);
});

test('the same leaf pushed 0.05 mm too deep fails, with parts, place and amount', () => {
  const s = scene(touch - 0.05), r = check(s), wanted = pairs(s, crossings(s))[0].depth;
  assert.equal(r.valid, false);
  assert.deepEqual(r.items.filter((i) => i.outcome !== 'pass' && i.outcome !== 'skipped').map((i) => i.name), ['self-crossing', 'penetration']);
  const issue = r.items.find((i) => i.name === 'penetration')!.issues[0];
  assert.equal(issue.code, 'penetration');
  assert.deepEqual([...issue.parts].sort(), ['leaf', 'stem']);
  assert.ok(wanted > MARKS.restingDepth && issue.observed! > MARKS.restingDepth, `${issue.observed} against ${wanted}`);
  assert.ok(issue.at!.every(Number.isFinite) && issue.witnesses!.length > 0);
  assert.equal(r.contacts[0].state, 'fault');
});

test('the leaf drooping further on the stem is certified for every instant, and pressing it in is not', () => {
  const frames = [0, 1, 2, 3].map((k) => {
    const droop = DROOP + k;
    return { time: k / 10, subject: scene(touchingHeight(droop) - 0.008, droop) };
  });
  for (const f of frames) assert.equal(valid(f.subject).contacts[0].state, 'resting');
  const tip = (s: CheckSubject): Vec3 => s.resolve!('leaf', 'front', 0.5, 1)!;
  const a = tip(frames[0].subject), b = tip(frames[3].subject);
  assert.ok(Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]) > 0.5, 'the leaf really moves');

  const r = checkClip(frames);
  assert.equal(r.item.outcome, 'pass', JSON.stringify(r));
  assert.equal(r.blocked, undefined);
  assert.equal(r.item.measured.certifiedShare, 1);
  assert.equal(r.item.measured.certifiedIntervals, 3);

  const pressed = checkClip([...frames, { time: 0.4, subject: scene(touch - 0.2) }]);
  assert.equal(pressed.item.outcome, 'fail', JSON.stringify(pressed));
  assert.deepEqual(pressed.blocked, { from: 0.3, to: 0.4 });
  assert.equal(pressed.item.measured.certifiedIntervals, 3);
});

test('random pairs of shapes, lowered onto each other, are judged as they must be', () => {
  // Lifting the upper shape by `sink` ends all contact, so no point of it can lie deeper than that.
  for (let seed = 1; seed <= 9; seed++) {
    const next = random(seed), pick = (a: number, b: number) => a + (b - a) * next();
    const branch = built(makeTube({ part: 'low', points: [[-15, pick(-3, 3), pick(-3, 3)], [0, 0, 0], [15, pick(-3, 3), pick(-3, 3)]], radius: [[0, pick(1, 3)], [1, pick(1, 3)]] }));
    const x = pick(-5, 5), tilt = pick(-0.4, 0.4), bend = pick(-60, 20), edge = pick(1.2, 2.5);
    const make = (z: number): Made => [
      () => makeSheet({ part: 'high', length: 24, width: [[0.4, 12]], thickness: 0.3, base: { position: [x, -12, z], direction: [tilt, 1, 0], facing: [0, 0, 1] }, bend }),
      () => makeBulk({ part: 'high', spine: [[x - 3, 1, z], [x + 3, 1, z + tilt]], sections: [{ at: 0.5, width: 6, height: 5 }] }),
      () => makeTube({ part: 'high', points: [[x, -12, z + tilt], [x, 0, z], [x + 1, 12, z]], radius: 1.5 }),
    ][seed % 3]();
    const low = branch.tessellate(edge);
    const at = (z: number): CheckSubject => {
      const high = built(make(z));
      return { mesh: ok(assemble([low, high.tessellate(edge)])), contacts: [{ a: 'low', b: 'high' }], joins: [], resolve: surfaceLookup([branch, high]) };
    };
    const z = firstTouch((h) => crossings(at(h)).between.has('0|1'), 20, 0.25);
    const judge = (sink: number, state: string): void => {
      const s = at(z - sink), r = check(s), motion = checkClip([{ time: 0, subject: s }, { time: 1, subject: s }]).item.outcome;
      assert.equal(r.contacts[0].state, state, `seed ${seed}, sink ${sink}: ${show(r)}`);
      assert.equal(r.valid, state !== 'fault', `seed ${seed}, sink ${sink}: ${show(r)}`);
      assert.ok(r.contacts[0].depth <= Math.max(0, sink) + 1e-6);
      // A still clip agrees with the still check, or leaves it open; it never contradicts it.
      assert.ok(motion === (state === 'fault' ? 'fail' : 'pass') || (motion === 'unresolved' && sink > 0.01), `seed ${seed}, sink ${sink}: ${motion}`);
    };
    judge(-0.01, 'apart');
    judge(0.01, 'resting');
    judge(0.0195, 'resting');
    assert.ok(pairs(at(z - 0.4), crossings(at(z - 0.4)))[0].depth > MARKS.restingDepth, 'deep enough to be a fault');
    judge(0.4, 'fault');
  }
});

test('the scene is the same bytes every time', () => {
  assert.equal(check(scene(touch)).subjectHash, check(scene(touch)).subjectHash);
  assert.equal(touchingHeight(DROOP), touch);
});

test('repose moves only its own part and refuses what it cannot move', () => {
  const higher = scene(START + 5).mesh;
  for (let i = 0; i < rest.pointId.length; i++) {
    const lift = higher.positions[3 * i + 2] - rest.positions[3 * i + 2];
    if (rest.vertexPart[i] === 0) assert.equal(lift, 0);
    else assert.ok(Math.abs(lift - 5) < 1e-9);
  }
  const code = (r: MeshResult) => { assert.equal(r.status, 'invalid-input'); return r.issues[0].code; };
  assert.equal(code(repose(stem.tessellate(4), leafAt(START, DROOP))), 'unknown-part');
  const bulk = built(makeTube({ part: 'leaf', points: [[0, 0, 0], [0, 0, 9]], radius: 1 }));
  assert.equal(code(repose(rest, bulk)), 'wrong-part');
  const blended = { ...rest, vertexChart: rest.vertexChart.map((c, i) => (rest.vertexPart[i] === 1 && rest.uv[2 * i + 1] < 0.1 ? 0xffff : c)) };
  assert.equal(code(repose(blended, leafAt(START, DROOP))), 'joined-part');
});
