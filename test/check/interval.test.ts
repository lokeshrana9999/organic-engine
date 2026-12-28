import assert from 'node:assert/strict';
import { test } from 'node:test';
import { check, checkClip, checkCurve, checkInterval } from '../../src/check/index.ts';
import type { CheckItem, CheckSubject, Vec3 } from '../../src/contract/types.ts';
import { random, sub } from '../support.ts';
import { box, insideOut, shift, subject, turnZ } from './interval-fixtures.ts';
import type { Move, Shape } from './interval-fixtures.ts';

const passes = (r: CheckItem) => {
  assert.equal(r.outcome, 'pass', JSON.stringify(r));
  assert.equal(r.measured.certifiedShare, 1);
  assert.equal(r.issues.length, 0);
  assert.ok(!('firstBlockedTime' in r.measured) && !('firstUndecidedTime' in r.measured));
};
const failsAt = (r: CheckItem, time: number, tolerance: number, code: string) => {
  assert.equal(r.outcome, 'fail', JSON.stringify(r));
  assert.ok(Math.abs(r.measured.firstBlockedTime - time) <= tolerance, `blocked at ${r.measured.firstBlockedTime}, expected ${time}`);
  assert.ok(r.measured.certifiedShare <= r.measured.firstBlockedTime);
  assert.equal(r.issues[0].code, code);
};
/** The shapes as they are, and after the moves. */
const interval = (shapes: Shape[], move: Record<string, Move>, contacts: [string, string][] = []) => {
  const c = contacts.map(([a, b]) => ({ a, b }));
  return checkInterval(subject(shapes, c), subject(shapes, c, move));
};

const sheet = box('sheet', [-10, -10, 0], [10, 10, 0.2], [8, 8, 1]);

test('a fast thin blade through a sheet fails, although both end poses are clear', () => {
  const blade = box('blade', [1.3, 0.7, 5], [1.35, 3, 6], [1, 2, 1]);
  const down = { blade: shift([0, 0, -11.5]) };
  passes(interval([sheet, blade], {}));
  passes(checkInterval(subject([sheet, blade], [], down), subject([sheet, blade], [], down)));
  const r = interval([sheet, blade], down);
  failsAt(r, 4.8 / 11.5, 1e-5, 'penetration');
  assert.deepEqual([...r.issues[0].parts].sort(), ['blade', 'sheet']);
  assert.ok(Math.abs(r.issues[0].at![2] - 0.2) < 3, 'the place is near the sheet');
  assert.ok(r.issues[0].witnesses!.length >= 2);
});

test('the same blade passing 0.001 mm beside the sheet passes', () => {
  const blade = box('blade', [10.001, 0.7, 5], [10.05, 3, 6], [1, 2, 1]);
  passes(interval([sheet, blade], { blade: shift([0, 0, -11.5]) }));
});

test('identical frames: a clear mesh passes, a crossing one fails at time 0', () => {
  passes(interval([sheet, box('cube', [0, 0, 1], [2, 2, 3])], {}));
  failsAt(interval([sheet, box('cube', [0.1, 0.1, -1], [2, 2, 3])], {}), 0, 0, 'penetration');
});

test('an orbit made of straight segments is judged by the segments, not by the circle', () => {
  // The block's inner face is 5 mm from the axis. A chord comes closer: 5 cos(step / 2).
  const post = box('post', [-3.2, -3.2, -1], [3.2, 3.2, 1], [4, 4, 1]); // reaches 4.525 mm at its corners
  const block = box('block', [5, -0.2, -0.5], [6, 0.2, 0.5]);
  const clip = (steps: number) => checkClip(Array.from({ length: steps + 1 }, (_, k) => ({
    time: 2 * k, subject: subject([post, block], [], { block: turnZ((2 * Math.PI * k) / steps) }),
  })));
  const fine = clip(12);
  passes(fine.item);
  assert.equal(fine.blocked, undefined);
  assert.equal(fine.item.measured.certifiedIntervals, 12);
  const coarse = clip(4); // chords pass 3.54 mm from the axis, through the corners
  assert.equal(coarse.item.outcome, 'fail');
  assert.deepEqual(coarse.blocked, { from: 0, to: 2 });
  assert.ok(coarse.item.measured.firstBlockedTime > 0 && coarse.item.measured.firstBlockedTime < 1);
});

test('declared contacts may slide while they stay within the resting mark', () => {
  const slab = box('slab', [-10, -10, -1], [10, 10, 0], [6, 6, 1]);
  const at = (depth: number) => box('foot', [-3, -3, -depth], [3, 3, 2], [3, 3, 1]);
  const slide = { foot: shift([5, 1.3, 0]) };
  for (const depth of [-0.005, 0, 0.01, 0.019]) passes(interval([slab, at(depth)], slide, [['slab', 'foot']]));
  passes(interval([slab, at(0.01)], { foot: turnZ(0.4) }, [['foot', 'slab']]));
  passes(interval([slab, at(0.01)], { foot: (p) => turnZ(1)([p[0], p[1], p[2]]), slab: turnZ(1) }, [['foot', 'slab']]));
  passes(interval([slab, at(0)], { foot: shift([14, 0, 0]) }, [['foot', 'slab']])); // slides off the rim
  const deep = interval([slab, at(0.03)], slide, [['slab', 'foot']]);
  failsAt(deep, 0, 0, 'penetration');
  assert.ok(Math.abs(deep.issues[0].observed! - 0.03) < 1e-9);
  assert.equal(deep.issues[0].limit, 0.02);
});

test('a contact that sinks in is blocked when it passes the resting mark', () => {
  const slab = box('slab', [-10, -10, -1], [10, 10, 0], [6, 6, 1]);
  const foot = box('foot', [-3, -3, 0], [3, 3, 2], [3, 3, 1]);
  failsAt(interval([slab, foot], { foot: shift([1, 0, -0.05]) }, [['slab', 'foot']]), 0.4, 1e-3, 'penetration');
  // A foot so coarse that every vertex belongs to a triangle near the contact.
  const coarse = interval([slab, box('foot', [-3, -3, -0.01], [3, 3, 2])], { foot: shift([1, 0, -0.05]) }, [['slab', 'foot']]);
  failsAt(coarse, 0.2, 1e-3, 'penetration');
  assert.ok(coarse.measured.certifiedShare > 0.199);
  // In and out again between two resting poses: a declared contact is no licence to pass through.
  const pass = interval([box('slab', [-10, -10, -0.2], [10, 10, 0], [6, 6, 1]), foot], { foot: shift([0, 0, -2.2]) }, [['slab', 'foot']]);
  failsAt(pass, 0.02 / 2.2, 1e-3, 'penetration');
});

test('a fine mesh sinking deep into a contact fails, although each triangle pair overlaps little', () => {
  const slab = box('slab', [-1, -1, -1], [1, 1, 0], [30, 30, 1]);
  const dome = box('dome', [-0.5, -0.5, 0], [0.5, 0.5, 1], [24, 24, 1]);
  const round: Move = ([x, y, z]) => [x, y, z === 0 ? 0.6 * (x * x + y * y) : z];
  const shapes = [slab, { ...dome, positions: moved(dome, round) }];
  const r = interval(shapes, { dome: shift([0, 0, -0.1]) }, [['slab', 'dome']]);
  assert.equal(r.outcome, 'fail', JSON.stringify(r));
  assert.ok(r.measured.firstBlockedTime >= 0.2 && r.measured.firstBlockedTime < 0.4, String(r.measured.firstBlockedTime));
  assert.ok(r.issues[0].observed! > 0.02);
  passes(interval(shapes, { dome: shift([0.2, 0, -0.008]) }, [['slab', 'dome']]));
});

test('the motion check never fails a contact that the still check calls resting', () => {
  // Two bars with their edges crossing at right angles. The push that separates them equals the sink,
  // but no point lies deeper than sink / sqrt(2): it is measured square to a 45 degree face.
  const tilt = (along: 0 | 1, z: number): Move => (p) => {
    const across = p[1 - along], c = Math.SQRT1_2;
    const y = c * (across - p[2]), h = c * (across + p[2]) + z;
    return along === 0 ? [p[0], y, h] : [y, p[1], h];
  };
  const low = box('low', [-5, -1, -1], [5, 1, 1]), high = box('high', [-1, -5, -1], [1, 5, 1]);
  const pose = (sink: number) => subject([low, high], [{ a: 'low', b: 'high' }], { low: tilt(0, 0), high: tilt(1, 2 * Math.SQRT2 - sink) });
  for (const [sink, state, outcomes] of [[0.01, 'resting', ['pass']], [0.025, 'resting', ['pass', 'unresolved']], [0.035, 'fault', ['fail']]] as const) {
    const s = pose(sink), found = check(s).contacts[0], r = checkInterval(s, s);
    assert.equal(found.state, state, JSON.stringify(found));
    if (state === 'resting') assert.ok(Math.abs(found.depth - sink * Math.SQRT1_2) < 1e-4, `depth ${found.depth} at ${sink}`);
    assert.ok((outcomes as readonly string[]).includes(r.outcome), `${sink}: ${JSON.stringify(r)}`);
  }
});

test('touching without a declaration fails', () => {
  const slab = box('slab', [-10, -10, -1], [10, 10, 0]);
  failsAt(interval([slab, box('foot', [-3, -3, 1], [3, 3, 2])], { foot: shift([0, 0, -1]) }), 1, 1e-5, 'penetration');
});

test('two declared copies in the same place do not pass', () => {
  const r = interval([box('a', [0, 0, 0], [1, 1, 1]), box('b', [0, 0, 0], [1, 1, 1])], {}, [['a', 'b']]);
  assert.equal(r.outcome, 'fail', JSON.stringify(r));
});

test('a sheet folding through itself fails, through a neighbour and further along', () => {
  // Two triangles on a shared edge whose tips swap sides: folded shut exactly halfway.
  const wing: Shape = { name: 'wing', closed: false, positions: [0, 0, 0, 0, 1, 0, -1, 0.5, 1, 1, 0.5, 1], indices: [0, 1, 2, 1, 0, 3] };
  failsAt(interval([wing], { wing: (p) => [-p[0], p[1], p[2]] }), 0.5, 1e-5, 'self-crossing');
  passes(interval([wing], { wing: (p) => [0.01 * p[0], p[1], p[2]] }));

  // A closed strip bent back over itself in a half circle; its far end then swings down
  // through its own start. The two layers face each other across 2.8 mm.
  const strip = box('strip', [0, 0, 0], [16, 2, 0.1], [16, 2, 1]);
  const R = 1.5, hook: Move = ([s, y, h]) => {
    const phi = Math.min(Math.PI, Math.max(0, (s - 6) / R)), past = Math.max(0, s - 6 - Math.PI * R);
    return [Math.min(s, 6) + (R - h) * Math.sin(phi) - past, y, R - (R - h) * Math.cos(phi)];
  };
  const hooked = { ...strip, positions: moved(strip, hook) };
  const tipDown = (d: number): Move => ([x, y, z]) => (x < 5 && z > 2 ? [x, y, z - d] : [x, y, z]);
  passes(interval([hooked], { strip: tipDown(2.5) }));
  const r = interval([hooked], { strip: tipDown(5) });
  failsAt(r, 2.8 / 5, 1e-5, 'self-crossing');
  assert.deepEqual(r.issues[0].parts, ['strip']);
});

test('joined parts share vertices: bending passes, and a declared contact between them does not excuse a fold', () => {
  const bar = subject([box('stem', [0, 0, 0], [8, 1, 1], [8, 1, 1])]);
  const parts = [bar.mesh.parts[0], { ...bar.mesh.parts[0], name: 'leaf' }];
  const x = (t: number) => Math.min(...[0, 1, 2].map((k) => bar.mesh.positions[3 * bar.mesh.indices[3 * t + k]]));
  const joined: CheckSubject = { ...bar, contacts: [{ a: 'stem', b: 'leaf' }], mesh: { ...bar.mesh, parts, trianglePart: bar.mesh.trianglePart.map((_, t) => (x(t) >= 4 ? 1 : 0)) } };
  const bent = (f: Move): CheckSubject => ({ ...joined, mesh: { ...joined.mesh, positions: Float64Array.from(moved({ name: '', positions: [...joined.mesh.positions], indices: [] }, f)) } });
  passes(checkInterval(joined, bent((p) => [p[0], p[1], p[2] + 0.05 * p[0] * p[0]])));
  // The leaf is pushed back through the stem it grows from.
  const r = checkInterval(joined, bent((p) => (p[0] > 4 ? [8 - p[0], p[1], p[2]] : p)));
  assert.equal(r.outcome, 'fail', JSON.stringify(r));
});

test('two parts swapping places: straight through fails, around each other passes', () => {
  const a = box('a', [-5, -1, -1], [-3, 1, 1], [2, 2, 2]), b = box('b', [3, -1, -1], [5, 1, 1], [2, 2, 2]);
  failsAt(interval([a, b], { a: shift([8, 0, 0]), b: shift([-8, 0, 0]) }), 6 / 16, 1e-5, 'penetration');
  const steps = 8;
  const round = checkClip(Array.from({ length: steps + 1 }, (_, k) => {
    const phi = (Math.PI * k) / steps, d = (s: number) => shift([s * 4 * (1 - Math.cos(phi)), -s * 4 * Math.sin(phi), 0]);
    return { time: k / steps, subject: subject([a, b], [], { a: d(1), b: d(-1) }) };
  }));
  passes(round.item);
});

test('a body inside another fails even though no surfaces meet; a seed in a cavity passes', () => {
  const shell = box('shell', [-5, -5, -5], [5, 5, 5], [2, 2, 2]), seed = box('seed', [-1, -1, -1], [1, 1, 1]);
  const move = { seed: shift([1, 0, 0]) };
  failsAt(interval([shell, seed], move), 0, 0, 'penetration');
  passes(interval([shell, insideOut(box('shell', [-4, -4, -4], [4, 4, 4])), seed], move));
});

test('a uv seam is one surface, and a seam that comes apart is refused', () => {
  const cube = box('cube', [0, 0, 0], [1, 1, 1]);
  // Give every triangle its own copies of its corners, tied together by point id.
  const split: Shape = { name: 'cube', positions: cube.indices.flatMap((v) => cube.positions.slice(3 * v, 3 * v + 3)), indices: cube.indices.map((_, i) => i), pointId: cube.indices };
  passes(interval([split], { cube: turnZ(0.3) }));
  let n = 0;
  const torn = interval([split], { cube: (p) => (n++ === 0 ? [p[0] - 0.1, p[1], p[2]] : p) });
  assert.equal(torn.outcome, 'fail');
  assert.equal(torn.issues[0].code, 'seam-open');
});

test('changed connectivity, parts or declarations fail with a clear issue', () => {
  const cube = box('cube', [0, 0, 0], [1, 1, 1]), base = subject([cube]);
  const code = (to: CheckSubject) => { const r = checkInterval(base, to); assert.equal(r.outcome, 'fail'); return r.issues.map((i) => i.code); };
  assert.ok(code(subject([box('cube', [0, 0, 0], [1, 1, 1], [2, 1, 1])])).includes('connectivity-changed'));
  assert.ok(code(subject([{ ...cube, name: 'other' }])).includes('parts-changed'));
  assert.deepEqual(code({ ...base, joins: [{ a: 'cube', b: 'cube', radius: 1 }] }), ['declarations-changed']);
  // As in the still check, a contact is between two different parts that exist.
  for (const b of ['cube', 'ghost']) {
    const s = subject([cube], [{ a: 'cube', b }]);
    assert.deepEqual(checkInterval(s, s).issues.map((i) => i.code), ['bad-declaration']);
  }
  const nan = subject([cube]);
  nan.mesh.positions[4] = NaN;
  assert.deepEqual(code(nan), ['bad-mesh']);
});

test('running out of time or work is unresolved, never a pass', () => {
  const shapes = [sheet, box('cube', [0, 0, 1], [2, 2, 3])];
  for (const options of [{ maxMs: 0 }, { maxPieces: 10 }]) {
    const r = checkInterval(subject(shapes), subject(shapes), options);
    assert.equal(r.outcome, 'unresolved', JSON.stringify(options));
    assert.equal(r.measured.certifiedShare, 0);
    assert.equal(r.measured.firstUndecidedTime, 0);
  }
  assert.equal(checkClip([0, 1, 2].map((time) => ({ time, subject: subject(shapes) })), { maxMs: 0 }).item.outcome, 'unresolved');
});

test('a clip needs increasing times and reports in its own time', () => {
  const cube = box('cube', [0, 0, 1], [2, 2, 3]), pose = (z: number) => subject([sheet, cube], [], { cube: shift([0.1, 0.1, z]) });
  assert.equal(checkClip([{ time: 0, subject: pose(0) }]).item.outcome, 'fail');
  assert.equal(checkClip([{ time: 1, subject: pose(0) }, { time: 1, subject: pose(1) }]).item.issues[0].code, 'bad-frames');
  const r = checkClip([{ time: 10, subject: pose(1) }, { time: 20, subject: pose(0) }, { time: 30, subject: pose(-1.6) }]);
  assert.deepEqual(r.blocked, { from: 20, to: 30 });
  assert.ok(Math.abs(r.item.measured.firstBlockedTime - 25) < 1e-3);
  assert.ok(Math.abs(r.item.measured.certifiedShare - 0.75) < 1e-3);
});

test('the same input gives the same answer', () => {
  const run = () => interval([sheet, box('blade', [1.3, 0.7, 5], [1.35, 3, 6])], { blade: shift([0.3, 0, -11.5]) });
  assert.deepEqual(run(), run());
});

// ---------------------------------------------------------------- against dense sampling

const moved = (s: Shape, f: Move) => { const out: number[] = []; for (let i = 0; i < s.positions.length; i += 3) out.push(...f([s.positions[i], s.positions[i + 1], s.positions[i + 2]])); return out; };
const det = (a: Vec3, b: Vec3, c: Vec3) => a[0] * (b[1] * c[2] - b[2] * c[1]) + a[1] * (b[2] * c[0] - b[0] * c[2]) + a[2] * (b[0] * c[1] - b[1] * c[0]);

/** Does segment pq cross triangle abc? Written apart from the checker on purpose. */
function pierces(p: Vec3, q: Vec3, a: Vec3, b: Vec3, c: Vec3): boolean {
  const side = (x: Vec3) => det(sub(b, a), sub(c, a), sub(x, a));
  if (side(p) * side(q) >= 0) return false;
  const d = sub(q, p), s = [det(d, sub(a, p), sub(b, p)), det(d, sub(b, p), sub(c, p)), det(d, sub(c, p), sub(a, p))];
  return s.every((x) => x > 0) || s.every((x) => x < 0);
}

test('random moving tetrahedra: nothing that dense sampling catches is ever passed', () => {
  const rnd = random(7), counts = { pass: 0, fail: 0, unresolved: 0, skipped: 0 };
  const faces = [0, 2, 1, 0, 1, 3, 1, 2, 3, 2, 0, 3];
  for (let n = 0; n < 150; n++) {
    const tetra = (name: string, x: number): Shape => {
      const p = Array.from({ length: 4 }, (): Vec3 => [x + 2 * rnd(), 2 * rnd(), 2 * rnd()]);
      const flip = det(sub(p[1], p[0]), sub(p[2], p[0]), sub(p[3], p[0])) < 0;
      return { name, positions: (flip ? [p[1], p[0], p[2], p[3]] : p).flat(), indices: faces };
    };
    const a = tetra('a', 0), b = tetra('b', 2.2);
    const goA = turnZ(2 * rnd() - 1, [1, 1, 1]), jump: Vec3 = [-5 * rnd(), 5 * rnd() - 2.5, 5 * rnd() - 2.5];
    const s0 = subject([a, b]), s1 = subject([a, b], [], { a: goA, b: shift(jump) });
    const r = checkInterval(s0, s1);
    counts[r.outcome]++;
    let hit = Infinity;
    for (let k = 0; k <= 200 && hit === Infinity; k++) {
      const u = k / 200, at = (v: number): Vec3 => [0, 1, 2].map((c) => (1 - u) * s0.mesh.positions[3 * v + c] + u * s1.mesh.positions[3 * v + c]) as unknown as Vec3;
      for (const [e, f] of [[0, 4], [4, 0]]) for (const [i, j] of [[0, 1], [0, 2], [0, 3], [1, 2], [1, 3], [2, 3]]) for (let t = 0; t < 12; t += 3) {
        if (pierces(at(e + i), at(e + j), at(f + faces[t]), at(f + faces[t + 1]), at(f + faces[t + 2]))) hit = Math.min(hit, u);
      }
    }
    if (hit < Infinity) {
      assert.notEqual(r.outcome, 'pass', `case ${n} crosses at ${hit}`);
      assert.ok(r.measured.certifiedShare <= hit + 1e-9, `case ${n}: certified to ${r.measured.certifiedShare}, crossing seen at ${hit}`);
    }
  }
  assert.ok(counts.pass > 20 && counts.fail > 20, JSON.stringify(counts));
  assert.equal(counts.unresolved, 0);
});

test('random tilting contacts: a pass never hides an overlap deeper than the mark', () => {
  const rnd = random(11), counts = { pass: 0, fail: 0, unresolved: 0, skipped: 0 };
  const slab = box('slab', [-10, -10, -1], [10, 10, 0], [5, 5, 1]), foot = box('foot', [-2, -2, 0], [2, 2, 2], [2, 2, 1]);
  for (let n = 0; n < 60; n++) {
    const pose = (): Move => { const tilt = 0.01 * rnd(), turn = turnZ(rnd()), x = 4 * rnd(), dz = 0.05 * rnd() - 0.025; return (p) => { const q = turn(p); return [q[0] + x, q[1], q[2] + tilt * q[0] + dz]; }; };
    const c = [{ a: 'foot', b: 'slab' }];
    const s0 = subject([slab, foot], c, { foot: pose() }), s1 = subject([slab, foot], c, { foot: pose() });
    const r = checkInterval(s0, s1);
    counts[r.outcome]++;
    // Vertices move on lines, so the deepest one is deepest at one of the ends.
    let deepest = 0;
    for (const s of [s0, s1]) for (let v = slab.positions.length; v < s.mesh.positions.length; v += 3) deepest = Math.max(deepest, -s.mesh.positions[v + 2]);
    if (r.outcome === 'pass') assert.ok(deepest <= 0.02, `case ${n}: ${deepest}`);
    if (r.outcome === 'fail') assert.ok(deepest > 0.02, `case ${n}: ${deepest}`);
  }
  assert.ok(counts.pass > 5 && counts.fail > 5, JSON.stringify(counts));
  assert.equal(counts.unresolved, 0, JSON.stringify(counts));
});

test('random curves of tetrahedra: nothing that dense sampling catches is ever passed, and every crossing is inside a named stretch', () => {
  const rnd = random(23), counts = { pass: 0, fail: 0, unresolved: 0, skipped: 0 }, faces = [0, 2, 1, 0, 1, 3, 1, 2, 3, 2, 0, 3];
  for (let n = 0; n < 150; n++) {
    const tetra = (name: string, x: number): Shape => {
      const p = Array.from({ length: 4 }, (): Vec3 => [x + 2 * rnd(), 2 * rnd(), 2 * rnd()]), flip = det(sub(p[1], p[0]), sub(p[2], p[0]), sub(p[3], p[0])) < 0;
      return { name, positions: (flip ? [p[1], p[0], p[2], p[3]] : p).flat(), indices: faces };
    };
    const a = tetra('a', 0), b = tetra('b', 2.4), jump = (): Vec3 => [-3 * rnd(), 6 * rnd() - 3, 6 * rnd() - 3];
    const c = [subject([a, b]), ...[0.3, 0.6, 1].map((s) => subject([a, b], [], { a: turnZ(s * (2 * rnd() - 1), [1, 1, 1]), b: shift(jump()) }))], p = c.map((s) => s.mesh.positions);
    const r = checkCurve(c[0], c[3], { second: p[1], third: p[2] }), named = r.issues.flatMap((i) => i.during ?? []);
    counts[r.outcome]++;
    for (let k = 0; k <= 200; k++) {
      const u = k / 200, w = [(1 - u) ** 3, 3 * u * (1 - u) ** 2, 3 * u * u * (1 - u), u ** 3], at = (v: number): Vec3 => [0, 1, 2].map((x) => w.reduce((s, q, i) => s + q * p[i][3 * v + x], 0)) as unknown as Vec3;
      let hit = false;
      for (const [e, f] of [[0, 4], [4, 0]]) for (const [i, j] of [[0, 1], [0, 2], [0, 3], [1, 2], [1, 3], [2, 3]]) for (let t = 0; t < 12; t += 3) hit ||= pierces(at(e + i), at(e + j), at(f + faces[t]), at(f + faces[t + 1]), at(f + faces[t + 2]));
      if (hit) assert.ok(r.outcome === 'fail' && named.some(([x, y]) => x <= u && u <= y), `case ${n} crosses at ${u}: ${r.outcome} ${JSON.stringify(named)}`);
    }
  }
  assert.ok(counts.pass > 20 && counts.fail > 20, JSON.stringify(counts));
  assert.equal(counts.unresolved, 0, JSON.stringify(counts));
});
