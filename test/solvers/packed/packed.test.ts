import assert from 'node:assert/strict';
import { test } from 'node:test';
import { check } from '../../../src/check/index.ts';
import type { DetailLayer, SurfacePoint, Vec3 } from '../../../src/contract/types.ts';
import { applyRelief, repose } from '../../../src/mesh/index.ts';
import { BACK, FRONT, RIM, defaultRequest, makePacked, mergeRequest, twoSheetRequest, type Packed, type PackedRequest } from '../../../src/solvers/packed/index.ts';
import { build } from '../../../vendor/study/bud/core/index.js';
import { add, cross, dot, len, mul, random, sub, unit } from '../../support.ts';
import { measure, partsOf, petalMesh, radius, veined } from './measure.ts';
import { sample } from './patterns.ts';import { veins } from './veins.ts';

const ok = (made: ReturnType<typeof makePacked>): Packed => {
  if (made.status !== 'ok') throw new Error(JSON.stringify(made.issues));
  return made;
};
const near = (a: number, b: number, tolerance: number, what: string) => assert.ok(Math.abs(a - b) <= tolerance, `${what}: ${a} against ${b}`);
/**
 * Least gap a mesh of this edge may show. The solver keeps the clearance to 0.01 mm on the smooth surface;
 * flat facets cut into the rest by up to edge^2 / 8R, here with R = 4 mm, about the radius of a closed tip.
 */
const leastGap = (clearance: number, edge: number): number => clearance - 0.01 - (edge * edge) / 32;
const bytes = (a: Float64Array) => Buffer.from(a.buffer, a.byteOffset, a.byteLength);

/** The default flower with an outer whorl of three broad green leaves around it. */
function withLeaves(): PackedRequest {
  const request = defaultRequest(), [outer] = request.rings;
  request.base.radiusX = request.base.radiusY = 8.6;
  request.rings.unshift({
    ...structuredClone(outer), id: 'leaf', count: 3, radius: 7.9, angularOffset: 17,
    petal: { length: 30, width: 19, thickness: 0.6, baseWidth: 10, attachLength: 2.5, taper: 1.3 },
    closed: { bellyRadius: 13, bellyPosition: 0.36, tipRadius: 8, cup: 0, edgeRoll: 0 },
    open: { angle: 95, recurve: 20, recurveStart: 0.5, cup: 10, edgeRoll: 0 },
    schedule: { start: 0, duration: 0.6, easing: 'smooth' },
  });
  return request;
}

test('without relief every position is the prototype\'s, bit for bit', () => {
  const edited = mergeRequest(defaultRequest(), {
    base: { radiusX: 8, radiusY: 7 },
    petals: { R0P1: { tipCurl: 30, cup: 12 }, R1P2: { edgeRoll: 20, sideBias: 0.3, thickness: 0.6 }, R2P4: { lengthScale: 1.1, azimuthShift: 6 } },
  });
  const swapped = mergeRequest(defaultRequest(), { orderExceptions: [{ above: 'R0P1', below: 'R0P0', sMin: 0, sMax: 1 }] });
  for (const [name, request, openings] of [
    ['default', defaultRequest(), Array.from({ length: 21 }, (_, i) => i / 20)],
    ['two petals', twoSheetRequest(), [0, 0.5, 1]], ['edited', edited, [0, 0.35, 1]], ['swapped', swapped, [0, 0.6]],
  ] as const) {
    const bare = ok(makePacked(request)), flat = ok(makePacked(request, veined(0, request)));
    for (const opening of openings) {
      const expected = build(request, { opening }) as { status: string; mesh: { positions: Float64Array; indices: Uint32Array } };
      for (const bud of [bare, flat]) {
        const { solution } = bud.pose(opening);
        assert.ok(bytes(solution.positions).equals(bytes(expected.mesh.positions)), `${name} at ${opening}`);
        assert.equal(solution.status, expected.status, `${name} at ${opening}`);
        assert.deepEqual(bud.indices, expected.mesh.indices);
      }
    }
  }
});

test('21 openings with 0.45 mm of relief: the checker finds nothing, and the bud grows by at most 10%', () => {
  const layers = veined(0.45), bud = ok(makePacked(defaultRequest(), layers)), bare = ok(makePacked(defaultRequest()));
  for (let i = 0; i <= 20; i++) {
    const opening = i / 20, m = measure(bud, opening, layers, 0.9);
    assert.equal(m.solver, 'ok', JSON.stringify(m));
    assert.equal(m.valid, true, JSON.stringify(m));
    assert.equal(m.selfCrossing.crossingPairs, 0);
    assert.equal(m.receptacle, 0);
    // Stricter than leastGap: before gaps were measured, 0.025 mm was left at 90%.
    assert.ok(m.gap >= 0.036, `gap at ${opening}: ${m.gap}`);
    const before = radius(bare.pose(opening).solution.positions, bare.receptacle.vertex);
    assert.ok(m.radius <= 1.1 * before && m.radiusWithRelief <= 1.1 * before, `radius at ${opening}: ${m.radius}, ${m.radiusWithRelief}, bare ${before}`);
  }
});

// The rules on the height field alone called all of these ok while faces met between the nodes of the grid:
// gaps of 0 to 0.004 mm, crossing or not depending on the mesh.
test('narrow relief and other flowers keep their clearance, whatever the mesh', () => {
  for (const [name, opening] of [['dense', 0], ['seven', 0], ['flower13', 0], ['flower14', 0], ['bumps3', 0.3]] as const) {
    const { request, layers } = sample(name), bud = ok(makePacked(request, layers));
    for (const edge of [0.9, 0.6, 0.45]) {
      const m = measure(bud, opening, layers, edge);
      assert.equal(m.solver, 'ok', `${name}: ${JSON.stringify(m)}`);
      assert.equal(m.valid, true, `${name}: ${JSON.stringify(m)}`);
      assert.ok(m.gap >= leastGap(request.clearance, edge), `${name} at edge ${edge}: gap ${m.gap}, asked for ${request.clearance}`);
    }
  }
});

test('a gap the solver cannot keep is reported, with its size', () => {
  // Local room throughout: these are cases that even room would solve.
  const local = { room: 'local' } as const;
  const layers = veined(0.45), loose = mergeRequest(defaultRequest(), { fit: { enabled: false } });
  const { status, issues } = ok(makePacked(loose, layers)).pose(0), gap = issues.find((i) => i.code === 'gap-too-small');
  assert.equal(status, 'infeasible');
  assert.ok(gap && gap.parts.length === 2 && gap.at && gap.observed! < 0.05 && gap.limit === 0.06 && gap.unit === 'mm', JSON.stringify(issues));
  // The dense veins fit when the solver may take its time, and not in a single pass.
  const { layers: dense } = sample('dense'), hasty = mergeRequest(defaultRequest(), { fit: { iterations: 1 } });
  const rushed = ok(makePacked(hasty, dense, local)).pose(0);
  assert.equal(rushed.status, 'numerical-failure');
  assert.ok(rushed.issues.some((i) => i.code === 'gap-too-small' && i.observed! < 0.05), JSON.stringify(rushed.issues));
  // A face raised as a whole has no room where the petals are held.
  const { layers: plateau } = sample('plateau'), full = ok(makePacked(defaultRequest(), plateau, local)).pose(0);
  assert.notEqual(full.status, 'ok');
});

// Local room alone refused every one of these flowers, most of them after pushing petals 38 mm away, although
// a clearance larger by the relief's height holds them all.
test('relief that local room cannot hold gets even room, and never a wider bud than that', () => {
  for (const [name, amplitude] of [['lengthwise', 0.44], ['slanted', 0.44], ['front', 0.3], ['low', 0.1], ['low', 0.2], ['low', 0.44], ['plateau', 0.45]] as const) {
    const { request, layers } = sample(name, amplitude), bud = ok(makePacked(request, layers)), where = `${name} ${amplitude}`;
    const m = measure(bud, 0, layers, 0.6), said = JSON.stringify(m);
    assert.equal(m.solver, 'ok', `${where}: ${said}`);
    assert.equal(m.room, 'even', where);
    assert.equal(m.valid, true, `${where}: ${said}`);
    assert.equal(m.receptacle, 0, where);
    assert.ok(m.gap >= leastGap(request.clearance, 0.6), `${where}: gap ${m.gap}`);
    const alone = ok(makePacked(request, layers, { room: 'local' })).pose(0);
    assert.equal(alone.status, 'infeasible', where);
    assert.ok(alone.solution.push < 2 * request.fit.maxOffset, `${where}: pushed ${alone.solution.push} mm`);
  }
});

test('where both kinds of room work, the slimmer bud is taken', () => {
  for (const [name, amplitude] of [['veins', 0.45], ['lengthwise', 0.2], ['slanted', 0.3]] as const) {
    const { request, layers } = sample(name, amplitude), size = (room?: 'local' | 'even') => {
      const bud = ok(makePacked(request, layers, { room })), pose = bud.pose(0);
      assert.equal(pose.status, 'ok');
      return radius(pose.solution.positions, bud.receptacle.vertex);
    };
    assert.equal(size(), Math.min(size('local'), size('even')), name);
  }
});

test('a fit past its budget is given up at once, and says so', () => {
  const { request, layers } = sample('low', 0.2), { status, issues, solution } = ok(makePacked(request, layers, { room: 'local' })).pose(0);
  assert.equal(status, 'infeasible');
  assert.equal(solution.fit.stopped, true);
  // Only causes: these ridges also start too near the attachment. Crossings and gaps of the unfinished pose are left out.
  assert.deepEqual(issues.map((i) => i.code), ['no-room', 'relief-at-root'], JSON.stringify(issues));
  assert.ok(issues[0].observed! > 5 && issues[0].observed! < 7 && issues[0].limit === 5 && issues[0].message.includes('given up'), JSON.stringify(issues));
  // A wall of 2 mm fits neither way. The reason for both is given.
  const { layers: wall } = sample('plateau', 2), pose = ok(makePacked(defaultRequest(), wall)).pose(0);
  assert.notEqual(pose.status, 'ok');
  assert.match(pose.issues[0].hint!, /Even room for the tallest relief does not help either/);
});

test('one bud keeps one kind of room, so attachments stay put from pose to pose', () => {
  const { request, layers } = sample('low', 0.2), bud = ok(makePacked(request, layers)), first = bud.pose(0.6), other = ok(makePacked(request, layers));
  assert.equal(first.room, 'even');
  for (const opening of [0, 0.25, 1]) {
    const pose = bud.pose(opening);
    assert.equal(pose.room, 'even');
    pose.carriers.forEach((c, k) => {
      for (const chart of [FRONT, BACK, RIM]) for (let i = 0; i <= 20; i++) for (let j = 0; j <= 40; j++) {
        if (c.held(chart, i / 20, j / 40) < 1) continue;
        assert.ok(len(sub(c.evaluate(chart, i / 20, j / 40).point, first.carriers[k].evaluate(chart, i / 20, j / 40).point)) < 1e-9, `${c.part} ${chart} ${i} ${j} at ${opening}`);
      }
    });
  }
  // The choice is made at the first pose, whichever that is.
  assert.ok(bytes(bud.pose(0.6).solution.positions).equals(bytes(other.pose(0.6).solution.positions)));
});

test('relief as tall as a bend is reported before it is applied', () => {
  const { request, layers } = sample('cones1'), tried = ok(makePacked(request, layers, { room: 'local' })), local = tried.pose(0.4);
  assert.equal(local.status, 'unverified');
  const tall = local.issues.filter((i) => i.code === 'relief-taller-than-bend');
  assert.ok(tall.length && tall.length === local.issues.length && tall.every((i) => i.observed! >= 1 && i.limit === 1 && i.at), JSON.stringify(local.issues));
  assert.throws(() => petalMesh(local, layers, 0.3), /relief-folds/);
  // Further closed, one petal bends tighter than half its own thickness: that is a refusal, relief or not.
  const closer = tried.pose(0.22);
  assert.equal(closer.status, 'infeasible');
  assert.ok(closer.issues.some((i) => i.code === 'too-thick-for-bend' && i.observed! > 1), JSON.stringify(closer.issues));
  // Even room leaves the petals smooth enough for the same cones.
  const bud = ok(makePacked(request, layers));
  for (const opening of [0, 0.22]) for (const edge of [0.6, 0.3]) {
    const m = measure(bud, opening, layers, edge);
    assert.equal(m.solver, 'ok');
    assert.equal(m.valid, true, JSON.stringify(m));
  }
});

test('a petal that turns over in a small spot is found', () => {
  const { request, layers } = sample('wild'), pose = ok(makePacked(request, layers, { room: 'local' })).pose(0), inner = pose.carriers.find((c) => c.part === 'R2P0')!;
  assert.throws(() => inner.tessellate(0.6), { name: 'IssueError' });
  assert.equal(pose.status, 'infeasible');
  assert.ok(pose.issues.some((i) => i.code === 'too-thick-for-bend' && i.parts[0] === 'R2P0' && i.observed! > 1), JSON.stringify(pose.issues));
});

test('the same relief on a bud that was not told about it crosses', () => {
  const layers = veined(0.45), m = measure(ok(makePacked(defaultRequest())), 0, layers, 0.9);
  assert.equal(m.valid, false);
  assert.ok(m.selfCrossing.crossingPairs > 1000, `${m.selfCrossing.crossingPairs} crossings`);
});

test('leaves around the petals, and relief on both faces', () => {
  const request = withLeaves(), layers = partsOf(request).flatMap((id): DetailLayer[] =>
    (id.startsWith('leaf') ? [veins(id, 0.3), veins(id, 0.15, 'front')] : [veins(id, 0.15), veins(id, 0.1, 'front')]));
  const bud = ok(makePacked(request, layers));
  assert.deepEqual(bud.parts.slice(0, 3), ['leafP0', 'leafP1', 'leafP2']);
  for (const opening of [0, 0.25, 0.6, 1]) {
    const m = measure(bud, opening, layers, 0.9);
    assert.equal(m.valid, true, JSON.stringify(m));
    assert.equal(m.receptacle, 0);
  }
});

test('relief with an order exception keeps the new order free of crossings', () => {
  const request = defaultRequest(), layers = veined(0.2, request);
  request.orderExceptions = [{ above: 'R0P1', below: 'R0P0', sMin: 0, sMax: 1 }];
  const bud = ok(makePacked(request, layers));
  for (const opening of [0, 0.5, 1]) {
    const m = measure(bud, opening, layers, 0.9);
    assert.equal(m.valid, true, JSON.stringify(m));
  }
});

test('the bound is asked for once, before any pose, and the height never', () => {
  let asked = 0;
  const layers = veined(0.3).map((l): DetailLayer => ({ ...l, bound: (r) => { asked++; return l.bound(r); }, height: () => assert.fail('the solver looked at a height') }));
  const bud = ok(makePacked(defaultRequest(), layers)), before = asked;
  assert.ok(before > 0);
  bud.pose(0);
  bud.pose(1);
  assert.equal(asked, before);
});

test('the test relief keeps its own promise', () => {
  const next = random(7);
  for (const layer of [veins('a', 0.45), veins('a', 0.45, 'front')]) for (let i = 0; i < 4000; i++) {
    const chart = next() < 0.5 ? FRONT : BACK, a = next(), b = next(), size = next() * 0.2;
    const u: [number, number] = [a * (1 - size), a * (1 - size) + size], v: [number, number] = [b * (1 - size), b * (1 - size) + size];
    const { h } = layer.height(chart, u[0] + (u[1] - u[0]) * next(), v[0] + (v[1] - v[0]) * next());
    assert.ok(Math.abs(h) <= layer.bound({ chart, u, v }), `${h} at ${chart} ${u} ${v}`);
  }
});

test('a petal is an exact surface: derivatives, normals and curvature agree with its points', () => {
  const bud = ok(makePacked(defaultRequest())), next = random(11);
  for (const opening of [0, 0.4, 1]) for (const k of [0, 6, 15]) {
    const c = bud.pose(opening).carriers[k];
    for (let i = 0; i < 120; i++) {
      const chart = [FRONT, BACK, RIM][i % 3], u = 0.02 + 0.96 * next(), v = 0.02 + 0.96 * next(), e = 1e-5;
      const at = (a: number, b: number): SurfacePoint => c.evaluate(chart, a, b), s = at(u, v), where = `${c.part} ${chart} ${u} ${v} at ${opening}`;
      const slope = (f: (x: number) => Vec3) => mul(sub(f(e), f(-e)), 1 / (2 * e));
      const du = slope((x) => at(u + x, v).point), dv = slope((x) => at(u, v + x).point);
      near(len(s.normal), 1, 1e-12, where);
      // A stretch of the rim that spans two pieces has a jump in speed, so there only directions agree.
      const joint = chart === RIM && len(sub(at(u + e, v).du, at(u - e, v).du)) > 0.02 * len(s.du);
      if (!joint) for (const [a, b] of [[du, s.du], [dv, s.dv]] as const) assert.ok(len(sub(a, b)) <= 1e-3 * (1 + len(b)), `${where}: ${a} against ${b}`);
      near(dot(unit(du), s.normal), 0, 1e-4, where);
      near(dot(unit(dv), s.normal), 0, 1e-4, where);
      if (chart === RIM) continue;
      // Shape operator from the normals: its trace is the sum of the curvatures.
      const nu = slope((x) => at(u + x, v).normal), nv = slope((x) => at(u, v + x).normal), E = dot(s.du, s.du), F = dot(s.du, s.dv), G = dot(s.dv, s.dv);
      const L = -dot(nu, s.du), M = -dot(nu, s.dv), N = -dot(nv, s.dv), twice = (L * G - 2 * M * F + N * E) / (E * G - F * F);
      near(s.curvature[0] + s.curvature[1], twice, 2e-3 * (1 + Math.abs(twice)), `${where} curvature`);
      assert.ok(s.curvature[0] >= s.curvature[1]);
    }
  }
});

test('charts meet, front faces the axis, and u = 0 is the counter-clockwise margin', () => {
  const c = ok(makePacked(defaultRequest())).pose(0.2).carriers[0];
  const front = c.evaluate(FRONT, 0.5, 0.4), out: Vec3 = unit([front.point[0], front.point[1], 0]);
  assert.ok(dot(front.normal, out) < -0.5);
  assert.ok(dot(c.evaluate(BACK, 0.5, 0.4).normal, out) > 0.5);
  assert.ok(cross(out, c.evaluate(FRONT, 0.1, 0.4).point)[2] > 0);
  near(len(sub(front.point, c.evaluate(BACK, 0.5, 0.4).point)), 0.5, 1e-12, 'thickness');
  const next = random(3);
  for (let i = 0; i < 200; i++) {
    const u = next(), a = c.evaluate(RIM, u, 0), b = c.evaluate(RIM, u, 1);
    assert.ok(len(add(a.normal, b.normal)) < 1e-9);
    near(len(sub(a.point, b.point)), 0.5, 1e-9, 'rim width');
  }
  assert.ok(len(sub(c.evaluate(RIM, 0, 0.3).point, c.evaluate(RIM, 1, 0.3).point)) < 1e-9);
  assert.ok(len(sub(c.evaluate(RIM, 0, 0).point, c.evaluate(FRONT, 0.5, 0).point)) < 1e-9);
});

test('what is held does not move, with relief or without', () => {
  for (const layers of [[], veined(0.45)]) {
    const bud = ok(makePacked(defaultRequest(), layers)), first = bud.pose(0).carriers;
    let held = 0;
    for (const opening of [0.3, 0.77, 1]) bud.pose(opening).carriers.forEach((c, k) => {
      for (const chart of [FRONT, BACK, RIM]) for (let i = 0; i <= 40; i++) for (let j = 0; j <= 40; j++) {
        const u = i / 40, v = j / 40;
        if (c.held(chart, u, v) < 1) continue;
        held++;
        assert.ok(len(sub(c.evaluate(chart, u, v).point, first[k].evaluate(chart, u, v).point)) < 1e-9, `${c.part} ${chart} ${u} ${v}`);
      }
    });
    assert.ok(held > 1000);
  }
});

test('the same input gives the same bytes, in any order of poses', () => {
  const layers = veined(0.45), a = ok(makePacked(defaultRequest(), layers)), b = ok(makePacked(defaultRequest(), layers));
  a.pose(1);
  a.pose(0.3);
  const p = petalMesh(a.pose(0.1), layers, 1.2), q = petalMesh(b.pose(0.1), layers, 1.2);
  assert.ok(bytes(p.positions).equals(bytes(q.positions)));
  assert.deepEqual(p.indices, q.indices);
});

test('a pose stays as it was when the bud is posed again', () => {
  const bud = ok(makePacked(defaultRequest())), early = bud.pose(0).carriers[4], before = early.evaluate(BACK, 0.3, 0.6);
  bud.pose(1);
  assert.deepEqual(early.evaluate(BACK, 0.3, 0.6), before);
});

test('a mesh follows the opening on its own triangles', () => {
  const layers = veined(0.2), bud = ok(makePacked(defaultRequest(), layers)), [closed] = bud.pose(0).carriers, [open] = bud.pose(1).carriers;
  const raised = applyRelief(closed.tessellate(0.8), layers[0], closed);
  assert.equal(raised.status, 'ok');
  const moved = repose(raised.mesh!, open);
  assert.equal(moved.status, 'ok');
  assert.equal(check({ mesh: moved.mesh!, contacts: [], joins: [] }).valid, true);
});

test('refusals name what is wrong', () => {
  const codes = (made: ReturnType<typeof makePacked>) => (made.status === 'ok' ? [] : made.issues.map((i) => i.code));
  assert.deepEqual(codes(makePacked({ ...defaultRequest(), clearance: 2 })), ['out-of-range']);
  assert.deepEqual(codes(makePacked(defaultRequest(), [veins('R9P0', 0.1)])), ['unknown-part']);
  assert.deepEqual(codes(makePacked(defaultRequest(), [{ ...veins('R0P0', 0.1), bound: () => NaN }])), ['bad-bound']);
  assert.throws(() => ok(makePacked(defaultRequest())).pose(1.2), { name: 'IssueError' });
  const rooted: DetailLayer = { id: 'thick', part: 'R1P0', wavelength: 5, height: () => ({ h: 0.4, slope: [0, 0] }), bound: () => 0.4 };
  const { status, issues } = ok(makePacked(defaultRequest(), [rooted], { room: 'local' })).pose(0);
  assert.equal(status, 'infeasible');
  assert.ok(issues.some((i) => i.code === 'relief-at-root' && i.parts.includes('R1P0') && i.at && i.observed! < i.limit!), JSON.stringify(issues));
  const folded = ok(makePacked(twoSheetRequest())).pose(0);
  assert.equal(folded.status, 'infeasible');
  assert.ok(folded.issues.some((i) => i.code === 'too-thick-for-bend' && i.parts[0] === 'R0P0' && i.observed! > i.limit!));
  const tight = mergeRequest(defaultRequest(), { fit: { maxOffset: 0.5 } });
  assert.ok(ok(makePacked(tight, veined(0.45))).pose(0).issues.some((i) => i.unit === 'mm' && i.limit === 0.5 && i.parts.length > 0));
});
