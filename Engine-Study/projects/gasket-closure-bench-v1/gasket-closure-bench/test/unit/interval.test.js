import test from 'node:test';
import assert from 'node:assert/strict';
import { inspectInterval, inspectTrajectory } from '../../src/inspect/interval.js';
import { defaultPolicy, transformSnapshot, reverseEnumeration } from '../../src/core/snapshot.js';
import { LINEAR, mesh, moved, triangle, sheet, box, checkTiling } from './interval-helpers.js';

const FLOOR = [[-1, 0, -1], [0, 0, 1.5], [1, 0, -1]];               // normal +y
const DOWN = [[-0.5, 0, -0.5], [0.5, 0, -0.5], [0, 0, 0.5]];        // normal -y
const SPIKE = [[0, 0, 0], [0.1, 1, 0], [-0.1, 1, 0.1]];             // tip down
const both = (a, options) => mesh([triangle(a, 1), triangle(FLOOR, 2)], options);
const states = (r) => r.segments.map((s) => s.state);
const run = (a0, a1, options, motion = LINEAR) => {
  const r = inspectInterval(both(a0, options), both(a1, options), undefined, motion);
  checkTiling(assert, r);
  return r;
};
const holds = (bracket, t) => assert.ok(bracket[0] <= t && t <= bracket[1] && bracket[1] - bracket[0] < 1e-5, `${t} not in ${bracket}`);

test('vertex through face: clear, then crossing, with the event time bracketed', () => {
  const r = run(moved(SPIKE, [0, 1, 0]), moved(SPIKE, [0, -0.5, 0]));
  assert.equal(r.verdict, 'fault');
  assert.deepEqual(states(r), ['clear', 'crossing']);
  const [e] = r.events;
  assert.equal(e.type, 'onset');
  assert.equal(e.kind, 'vertex-face');
  assert.deepEqual(e.vertices, [0, 3, 4, 5]);
  holds(e.bracket, 2 / 3);
  assert.deepEqual(r.segments[1].witnesses[0].triangles, [0, 1]);
});

test('edge through edge is reported as edge-edge', () => {
  const upper = triangle([[-1, 0, 0], [1, 0, 0], [0, 1, 0.1]], 1), lower = triangle([[0, 0, -1], [0, 0, 1], [0.1, -1, 0]], 2);
  const at = (y) => mesh([{ ...upper, points: moved(upper.points, [0.05, y, 0.03]) }, lower]);
  const r = inspectInterval(at(0.5), at(-0.25), undefined, LINEAR);
  checkTiling(assert, r);
  assert.deepEqual(states(r), ['clear', 'crossing']);
  assert.equal(r.events[0].kind, 'edge-edge');
  assert.deepEqual([...r.events[0].vertices].sort(), [0, 1, 3, 4]);
  holds(r.events[0].bracket, 2 / 3);
});

test('clear endpoints with a crossing in the middle, also for very fast motion', () => {
  for (const reach of [2, 200, 20000]) {
    const r = run(moved(SPIKE, [0, reach, 0]), moved(SPIKE, [0, -reach * 1.1, 0]));
    assert.equal(r.verdict, 'fault', `reach ${reach}`);
    assert.deepEqual(states(r), ['clear', 'crossing', 'clear']);
    assert.deepEqual(r.events.map((e) => e.type), ['onset', 'release']);
    holds(r.events[0].bracket, reach / (2.1 * reach));
  }
});

test('parallel sheets that pass through each other are a crossing, although no instant shows one', () => {
  for (const low of [-1, -2, -0.3]) { // meeting at a dyadic and at non-dyadic times
    const r = run(moved(DOWN, [0, 1, 0]), moved(DOWN, [0, low, 0]));
    assert.equal(r.verdict, 'fault');
    assert.deepEqual(states(r), ['clear', 'crossing', 'clear']);
    assert.equal(r.segments[1].code, 'pass-through');
    holds(r.events[0].bracket, 1 / (1 - low));
  }
  // Identical triangles: no vertex is ever strictly inside the other face.
  const twin = [FLOOR[0], FLOOR[2], FLOOR[1]];
  assert.equal(run(moved(twin, [0, 1, 0]), moved(twin, [0, -2, 0])).verdict, 'fault');
});

test('leaving a face contact to the wrong side is a crossing, to the right side a release', () => {
  const wrong = run(DOWN, moved(DOWN, [0, -1, 0]));
  assert.equal(wrong.verdict, 'fault');
  assert.equal(wrong.segments[0].code, 'coplanar-side-flip');
  const right = run(DOWN, moved(DOWN, [0, 1, 0]));
  assert.equal(right.verdict, 'allowed-contact');
  assert.deepEqual(states(right), ['allowed-contact', 'clear']);
  assert.equal(right.events[0].type, 'release');
});

test('onset, then rest, over two keyframe intervals', () => {
  const frame = (t, y) => ({ t, snapshot: both(moved(DOWN, [0, y, 0])) });
  const r = inspectTrajectory([frame(0, 0.5), frame(2, 0), frame(5, 0)], undefined, LINEAR);
  checkTiling(assert, r, 0, 5);
  assert.equal(r.verdict, 'allowed-contact');
  assert.deepEqual(states(r), ['clear', 'allowed-contact']);
  assert.equal(r.events.length, 1);
  assert.equal(r.events[0].type, 'onset');
  assert.equal(r.events[0].bracket[1], 2);
  assert.ok(2 - r.segments[1].t0 < 1e-5);
});

test('vertices of one front reach the contact plane in different intervals and rest there', () => {
  // y = max(0, h(x) - t) is linear between the times where a row reaches zero.
  const rows = [0, 0.25, 0.5, 0.75, 1];
  const part = (t) => mesh([
    sheet({ x: [0, 1], z: [0, 1], nx: 4, nz: 3, up: false, material: 1, height: (x) => Math.max(0, x - t) }),
    sheet({ x: [0, 1], z: [0, 1], nx: 5, nz: 2, up: true, material: 2 }),
  ]);
  const r = inspectTrajectory(rows.map((t) => ({ t, snapshot: part(t) })), undefined, LINEAR);
  checkTiling(assert, r);
  assert.equal(r.verdict, 'allowed-contact');
  assert.deepEqual(states(r), ['allowed-contact']);
  assert.ok(r.events.some((e) => e.type === 'onset'));
  assert.ok(!r.events.some((e) => e.type === 'release'));
});

test('sliding in the contact plane: onset and release inside one interval', () => {
  const r = run(moved(DOWN, [0, 0, -4]), moved(DOWN, [0, 0, 4]));
  assert.equal(r.verdict, 'allowed-contact');
  assert.deepEqual(states(r), ['clear', 'allowed-contact', 'clear']);
  assert.deepEqual(r.events.map((e) => e.type), ['onset', 'release']);
});

test('several contacts of one moving part in one interval', () => {
  const pads = [0, 3, 6].map((x) => sheet({ x: [x, x + 1], nx: 1, nz: 1, material: 2 }));
  const at = (x) => mesh([sheet({ x: [x, x + 1], nx: 1, nz: 1, up: false, material: 1 }), ...pads]);
  const r = inspectInterval(at(-2), at(9), undefined, LINEAR);
  checkTiling(assert, r);
  assert.deepEqual(states(r), ['clear', 'allowed-contact', 'clear', 'allowed-contact', 'clear', 'allowed-contact', 'clear']);
  const f = inspectInterval(at(-2), at(9), { ...defaultPolicy(at(0)), allowedPairs: [] }, LINEAR);
  assert.deepEqual(states(f).filter((s) => s === 'invalid-coincidence').length, 3);
  assert.equal(f.verdict, 'fault');
});

test('tangential graze: exact at a dyadic time, never clear otherwise', () => {
  // The tip slides in the plane y = 0 over the corner of the floor triangle at x = 1.
  for (const [x0, x1] of [[-1, 1], [-1, 2]]) {
    const tip = (x) => moved(SPIKE, [x, 0, 1.5 + x]); // passes (0, 0, 1.5) diagonally
    const r = run(tip(x0), tip(x1));
    assert.notEqual(r.verdict, 'clear');
    assert.notEqual(r.verdict, 'fault');
    const forbidden = run(tip(x0), tip(x1), { allowed: [] });
    assert.notEqual(forbidden.verdict, 'clear');
    assert.notEqual(forbidden.verdict, 'allowed-contact');
  }
});

test('resting contact between unequal tessellations, and a certified approach', () => {
  const at = (y, x = 0) => mesh([sheet({ x: [-1 + x, 1 + x], y, nx: 5, nz: 3, up: false, material: 1 }), sheet({ nx: 4, nz: 7, material: 2 })]);
  const near = inspectInterval(at(1), at(0.001), undefined, LINEAR);
  assert.equal(near.verdict, 'clear');
  const rest = inspectInterval(at(0), at(0, 0.013), undefined, LINEAR);
  checkTiling(assert, rest);
  assert.equal(rest.verdict, 'allowed-contact');
  assert.equal(rest.segments.length, 1);
  assert.equal(rest.segments[0].code, 'contact');
  assert.ok(rest.segments[0].witnesses.length > 0);
});

test('forbidden and same-orientation contact is an invalid coincidence', () => {
  const r = run(moved(DOWN, [0, 1, 0]), DOWN, { allowed: [] });
  assert.equal(r.verdict, 'fault');
  assert.equal(r.segments[1].state, 'invalid-coincidence');
  assert.equal(r.segments[1].code, 'forbidden-pair');
  const up = [DOWN[0], DOWN[2], DOWN[1]];
  const twin = run(moved(up, [0, 1, 0]), up);
  assert.equal(twin.segments[1].code, 'duplicate-same-orientation');
});

test('touching an allowed face from inside its material is not a contact', () => {
  const below = SPIKE.map(([x, y, z]) => [x, -y, z]);
  const r = run(moved(below, [0, -1, 0]), below);
  assert.equal(r.verdict, 'fault');
  assert.equal(r.segments[1].code, 'normal-not-opposing');
});

test('neighbours: a crease that folds through itself is found, a hinge may fold shut', () => {
  // Two triangles on the edge (0,0,+-1); b swings over from the right to the left side.
  const crease = (b, options) => mesh([{ points: [[0, 0, -1], [0, 0, 1], [-1, 0, 0], b], faces: [[0, 1, 2], [1, 0, 3]], material: [1, 2] }], options);
  const flat = inspectInterval(crease([1, 0, 0]), crease([1, 0.8, 0]), undefined, LINEAR);
  assert.equal(flat.verdict, 'clear');
  const through = inspectInterval(crease([-1, 1, 0]), crease([-1, -2, 0]), undefined, LINEAR);
  checkTiling(assert, through);
  assert.equal(through.verdict, 'fault');
  assert.deepEqual(states(through), ['clear', 'invalid-coincidence', 'clear']);
  assert.equal(through.segments[1].code, 'adjacent-inversion');
  holds(through.events[0].bracket, 1 / 3);
  // The front sides close on each other: the faces' normals point into the gap.
  const front = [1, -1].map((y) => ({ y, b: [-1, y, 0] })).find(({ b }) => {
    const r = inspectInterval(crease(b, { allowed: [], hinge: [[1, 2]] }), crease([-1, 0, 0], { allowed: [], hinge: [[1, 2]] }), undefined, LINEAR);
    return r.verdict === 'allowed-contact';
  });
  assert.ok(front, 'one of the two directions is the outside');
  const back = inspectInterval(crease([-1, -front.y, 0], { allowed: [], hinge: [[1, 2]] }), crease([-1, 0, 0], { allowed: [], hinge: [[1, 2]] }), undefined, LINEAR);
  assert.equal(back.verdict, 'fault', 'folding shut through the material is no hinge contact');
  const passes = inspectInterval(crease(front.b, { allowed: [], hinge: [[1, 2]] }), crease([-1, -front.y, 0], { allowed: [], hinge: [[1, 2]] }), undefined, LINEAR);
  assert.equal(passes.verdict, 'fault', 'a hinge must not fold through');
  const strict = inspectInterval(crease(front.b), crease([-1, 0, 0]), undefined, LINEAR);
  assert.equal(strict.segments.at(-1).code, 'adjacent-inversion');
});

test('neighbours with one shared vertex can cross too', () => {
  const fan = (y) => mesh([{ points: [[0, 0, 0], [1, 0, -1], [1, 0, 1], [2, y, 0], [2, y + 0.1, 0.5]], faces: [[0, 2, 1], [0, 3, 4]], material: 1 }]);
  const r = inspectInterval(fan(1), fan(-1), undefined, LINEAR);
  checkTiling(assert, r);
  assert.equal(r.verdict, 'fault');
  assert.equal(r.segments[0].state, 'clear');
  assert.equal(inspectInterval(fan(1), fan(0.1), undefined, LINEAR).verdict, 'clear');
});

test('surfaces that cross exactly along coincident edges', () => {
  const slope = (k, up, material, x = 0) => sheet({ x: [x - 1, x + 1], up, material, height: (_, z) => k * z });
  const crossed = (x) => mesh([slope(1, false, 1, x), slope(-1, true, 2, x)]);
  const r = inspectInterval(crossed(0), crossed(0.25), undefined, LINEAR);
  assert.equal(r.verdict, 'fault', 'every triangle pair only touches, the surfaces still cross');
  // A sharp ridge standing in a flat groove touches along the same kind of edge.
  const vee = (k, up, material) => sheet({ up, material, height: (_, z) => k * Math.abs(z) });
  const nested = mesh([vee(2, false, 1), vee(1, true, 2)]);
  const ok = inspectInterval(nested, nested, undefined, LINEAR);
  assert.equal(ok.verdict, 'allowed-contact');
});

test('closed solids: allowed face contact, then sliding, then lifting', () => {
  const at = (p) => mesh([box([0, 0, 0], [1, 1, 1], 2), box([0.25 + p[0], 1 + p[1], 0.3 + p[2]], [0.75 + p[0], 2 + p[1], 0.8 + p[2]], 1)]);
  const path = [[0, 1, 0], [0, 0, 0], [0.1, 0, 0.1], [0.1, 0.5, 0.1]].map((p, t) => ({ t, snapshot: at(p) }));
  const r = inspectTrajectory(path, undefined, LINEAR);
  checkTiling(assert, r, 0, 3);
  assert.deepEqual(states(r), ['clear', 'allowed-contact', 'clear']);
  const deep = inspectInterval(at([0, 1, 0]), at([0, -0.5, 0]), undefined, LINEAR);
  assert.equal(deep.verdict, 'fault');
  assert.deepEqual(states(deep), ['clear', 'crossing']);
});

test('rotation approximated by a line: the declared deviation is honoured', () => {
  const angle = 0.2, turned = (a) => SPIKE.map(([x, y, z]) => [x * Math.cos(a) - y * Math.sin(a), x * Math.sin(a) + y * Math.cos(a) + 0.2, z]);
  const deviation = (Math.hypot(0.1, 1.2) * angle ** 2) / 8;
  assert.equal(run(turned(0), turned(angle), {}, { type: 'bounded', deviation }).verdict, 'clear');
  const loose = run(turned(0), turned(angle), {}, { type: 'bounded', deviation: 0.15 });
  assert.equal(loose.verdict, 'unresolved');
  assert.ok(loose.segments.some((s) => s.code === 'deviation-band'));
  // Exact contact on the line proves nothing when the path may stray.
  assert.equal(run(DOWN, DOWN, {}, { type: 'bounded', deviation: 1e-6 }).verdict, 'unresolved');
  // A deep crossing and a pass-through survive a small deviation.
  assert.equal(run(moved(SPIKE, [0, 1, 0]), moved(SPIKE, [0, -0.5, 0]), {}, { type: 'bounded', deviation: 1e-3 }).verdict, 'fault');
  assert.equal(run(moved(DOWN, [0, 1, 0]), moved(DOWN, [0, -1, 0]), {}, { type: 'bounded', deviation: 1e-3 }).verdict, 'fault');
  assert.equal(run(DOWN, DOWN, {}, { type: 'bounded', deviation: 0 }).verdict, 'allowed-contact');
});

test('undeclared or malformed motion is never judged', () => {
  for (const motion of [undefined, null, {}, { type: 'nonlinear' }, { type: 'bounded' }, { type: 'bounded', deviation: -1 }, { type: 'bounded', deviation: NaN }]) {
    const r = run(moved(DOWN, [0, 2, 0]), moved(DOWN, [0, 1, 0]), {}, motion ?? null);
    assert.equal(r.verdict, 'unresolved');
    assert.equal(r.segments[0].code, 'motion-not-declared');
    assert.equal(r.reasons[0].code, 'motion-not-declared');
  }
});

test('bad frames give an error result, not an exception', () => {
  const a = both(DOWN), b = mesh([triangle(DOWN, 1)]), c = mesh([triangle(DOWN, 2), triangle(FLOOR, 1)]);
  const flipped = mesh([triangle(DOWN, 1), { points: FLOOR, faces: [[0, 2, 1]], material: 2 }]);
  for (const other of [b, c, flipped]) {
    const r = inspectInterval(a, other, undefined, LINEAR);
    assert.equal(r.verdict, 'unresolved');
    assert.equal(r.error.code, 'connectivity-mismatch');
    checkTiling(assert, r);
  }
  assert.equal(inspectTrajectory([{ t: 0, snapshot: a }], undefined, LINEAR).error.code, 'bad-frames');
  assert.equal(inspectTrajectory([{ t: 1, snapshot: a }, { t: 1, snapshot: a }], undefined, LINEAR).error.code, 'bad-frames');
});

test('measured mode never certifies contact', () => {
  const s = both(DOWN), policy = defaultPolicy(s, { mode: 'measured' });
  const rest = inspectInterval(s, s, policy, LINEAR);
  assert.equal(rest.verdict, 'unresolved');
  assert.equal(rest.segments[0].code, 'sub-tolerance');
  assert.equal(inspectInterval(both(moved(DOWN, [0, 1, 0])), both(moved(DOWN, [0, 1e-3, 0])), policy, LINEAR).verdict, 'clear');
});

test('a gap below the numeric floor is neither clear nor contact', () => {
  const s = both(moved(DOWN, [0, 2 ** -52, 0]));
  const r = inspectInterval(s, s, undefined, LINEAR);
  assert.equal(r.verdict, 'unresolved');
  assert.equal(r.segments[0].code, 'below-floor');
});

test('scale by 100, reversed enumeration and reversed time keep the result', () => {
  const at = (x, y) => mesh([sheet({ x: [-1 + x, 1 + x], y, nx: 3, nz: 2, up: false, material: 1 }), sheet({ nx: 2, nz: 3, material: 2 }), box([3, 0.5, -0.5], [4, 1.5, 0.5], 1)], {});
  const cases = [[at(0, 1), at(0, 0)], [at(0, 0), at(5, 0)], [at(0, 1), at(3, 0.75)], [at(0, 1), at(0.3, -0.4)]];
  for (const [a, b] of cases) {
    const base = inspectInterval(a, b, undefined, LINEAR);
    checkTiling(assert, base);
    const near = (r, flip = false) => {
      checkTiling(assert, r);
      assert.equal(r.verdict, base.verdict);
      const list = flip ? r.segments.map((s) => ({ ...s, t0: 1 - s.t1, t1: 1 - s.t0 })).reverse() : r.segments;
      assert.deepEqual(list.map((s) => s.state), states(base));
      list.forEach((s, k) => assert.ok(Math.abs(s.t0 - base.segments[k].t0) < 1e-5));
    };
    const big = (s) => transformSnapshot(s, { scale: 100 });
    near(inspectInterval(big(a), big(b), undefined, LINEAR));
    near(inspectInterval(reverseEnumeration(a), reverseEnumeration(b), undefined, LINEAR));
    if (base.verdict !== 'fault') near(inspectInterval(b, a, undefined, LINEAR), true);
  }
});

test('rounding within the contact plane does not spoil a certified resting contact', () => {
  // Turned about y the plane y = 0 stays exact, but vertices that slide along the other
  // side's mesh lines miss them by one rounding error.
  const at = (z) => mesh([sheet({ z: [-1 + z, 1 + z], nx: 4, nz: 4, up: false, material: 1 }), sheet({ nx: 4, nz: 4, material: 2 })]);
  for (const scale of [1, 100]) {
    const turn = (s) => transformSnapshot(s, { scale, rotate: [[0, 1, 0], 20] });
    const r = inspectInterval(turn(at(0)), turn(at(0.3)), undefined, LINEAR);
    checkTiling(assert, r);
    assert.equal(r.verdict, 'allowed-contact');
    assert.equal(r.segments.length, 1);
    // The same rounding between forbidden parts is never waved through.
    assert.equal(inspectInterval(turn(at(0)), turn(at(0.3)), defaultPolicy(at(0), { allowedPairs: [] }), LINEAR).verdict, 'fault');
  }
});

test('input is not modified, provenance is not read, the report is plain JSON', () => {
  const a = both(moved(DOWN, [0, 1, 0])), b = both(DOWN);
  for (const s of [a, b]) Object.defineProperty(s, 'provenance', { get() { throw new Error('provenance was read'); }, enumerable: false });
  const before = JSON.stringify([...a.arrays.positions.data, ...b.arrays.positions.data]);
  const policy = Object.freeze(defaultPolicy(a));
  const r = inspectInterval(a, b, policy, LINEAR);
  assert.equal(JSON.stringify([...a.arrays.positions.data, ...b.arrays.positions.data]), before);
  const { stats, ...rest } = r;
  assert.deepEqual(JSON.parse(JSON.stringify(rest)), rest);
  assert.equal(r.schema, 'gasket-closure-interval');
});
