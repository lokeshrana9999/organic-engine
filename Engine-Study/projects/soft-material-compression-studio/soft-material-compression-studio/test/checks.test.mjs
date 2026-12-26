// Every check must be able to fail. Broken inputs here are built on purpose.
import test from 'node:test';
import assert from 'node:assert/strict';
import { build, damageFixture, defaultRequest, prepare, selfIntersections, signedVolume, validateMesh } from '../core/index.js';
import { facetPenetration, verifyPose } from '../core/verify.js';
import { box, checkOf, merge, pose, sample } from './helpers.mjs';

test('a missing triangle is caught with its three open edges and no volume claim', () => {
  const damaged = damageFixture(sample('rounded-block'), 1000);
  const lost = sample('rounded-block').mesh.indices.slice(3000, 3003);
  const report = validateMesh(damaged.mesh.positions, damaged.mesh.indices);
  const closed = report.checks.find((c) => c.id === 'closed');
  assert.equal(closed.status, 'fail');
  assert.equal(closed.observed, 3);
  assert.deepEqual(new Set(closed.witnesses.flat()), new Set(lost));
  assert.equal(report.checks.find((c) => c.id === 'outward').status, 'skipped');
  assert.equal(report.boundaryLoops.length, 1);
  assert.equal(prepare(damaged).ok, false);
  const result = build(defaultRequest(), damaged);
  assert.equal(result.status, 'invalid-input');
  assert.equal(result.failure.code, 'mesh-closed');
  assert.equal(result.mesh, null);
});

test('a rest mesh must be one piece, not cross itself and stand on the support', () => {
  const block = sample('rounded-block');
  const refuse = (mesh, code) => {
    const result = build(defaultRequest(), { ...block, id: code, mesh: { ...block.mesh, ...mesh } });
    assert.equal(result.status, 'invalid-input');
    assert.equal(result.failure.code, code);
    assert.equal(result.mesh, null);
    assert.equal(checkOf(result, code.slice(5)).status, 'fail');
    return result.failure;
  };
  const shellFrom = block.mesh.indices.length / 3;
  for (const shell of [box([-5, -5, 10], [5, 5, 20]), box([30, -5, 10], [60, 5, 20])]) {
    const { witnesses, message } = refuse(merge(block.mesh, shell), 'mesh-connected');
    assert.deepEqual(witnesses, Array.from({ length: 12 }, (_, t) => shellFrom + t));
    assert.match(message, /2 separate pieces/);
  }

  const move = (z) => {
    const positions = block.mesh.positions.slice();
    let top = 0;
    for (let i = 0; i < positions.length; i += 3) if (positions[i + 2] === 30 && Math.hypot(positions[i], positions[i + 1]) < 2) top = i;
    positions[top + 2] = z;
    return { positions, vertex: top / 3 };
  };
  const below = move(-1);
  assert.deepEqual(refuse({ positions: below.positions }, 'mesh-on-support').witnesses, [below.vertex]);
  // Pushed out through a side wall instead: nothing is below the support, but the surface crosses itself.
  const across = move(15);
  across.positions[3 * across.vertex] = 60;
  const { witnesses } = refuse({ positions: across.positions }, 'mesh-self-intersection');
  const corners = (t) => block.mesh.indices.subarray(3 * t, 3 * t + 3);
  assert.ok(witnesses.length > 0 && witnesses.every((pair) => pair.some((t) => corners(t).includes(across.vertex))));
});

test('flipped, duplicated, collapsed and inside-out triangles are caught', () => {
  const { positions, indices } = sample('rounded-block').mesh;
  const failing = (mesh) => validateMesh(positions, mesh).checks.filter((c) => c.status === 'fail').map((c) => c.id);
  const flipped = indices.slice();
  [flipped[31], flipped[32]] = [flipped[32], flipped[31]];
  assert.ok(failing(flipped).includes('oriented'));
  assert.ok(failing(Uint32Array.from([...indices, ...indices.subarray(0, 3)])).includes('manifold'));
  assert.ok(failing(indices.slice().reverse()).includes('outward'));
  const collapsed = positions.slice();
  collapsed.set(positions.subarray(3 * indices[1], 3 * indices[1] + 3), 3 * indices[0]);
  assert.equal(validateMesh(collapsed, indices).checks.find((c) => c.id === 'degenerate').status, 'fail');
  assert.equal(validateMesh(positions, Uint32Array.from([0, 1, 1e6])).ok, false);
});

test('real crossings are found and touching neighbours are not', () => {
  const crossing = merge(box([0, 0, 0], [10, 10, 10]), box([7, 3, 3], [15, 6, 6]));
  assert.ok(selfIntersections(crossing.positions, crossing.indices).count > 0);
  // Symmetric boxes: every crossing passes exactly through vertices, edges and coplanar faces.
  const symmetric = merge(box([-5, -5, -5], [5, 5, 5]), box([-10, -5, -2], [10, 5, 2]));
  assert.ok(selfIntersections(symmetric.positions, symmetric.indices).count > 0);
  const apart = merge(box([0, 0, 0], [10, 10, 10]), box([10.001, 0, 0], [15, 6, 6]));
  assert.equal(selfIntersections(apart.positions, apart.indices).count, 0);
  const plain = box([0, 0, 0], [1, 2, 3]);
  assert.equal(selfIntersections(plain.positions, plain.indices).count, 0);
});

test('a vertex pushed through the opposite wall is found', () => {
  const { positions, indices } = sample('rounded-block').mesh;
  const pushed = positions.slice();
  let top = 0;
  for (let i = 0; i < positions.length; i += 3) if (positions[i + 2] === 30 && Math.hypot(positions[i], positions[i + 1]) < 2) top = i;
  pushed[top + 2] = -1;
  const { count, pairs } = selfIntersections(pushed, indices);
  assert.ok(count > 0);
  assert.ok(pairs.some((pair) => pair.some((t) => [0, 1, 2].some((e) => indices[3 * t + e] === top / 3))));
});

test('a flat fold onto itself is found', () => {
  // Two triangles sharing a vertex, lying in one plane and overlapping.
  const positions = Float64Array.from([0, 0, 0, 4, 0, 0, 0, 4, 0, 3, 1, 0, 1, 3, 0]);
  assert.equal(selfIntersections(positions, Uint32Array.from([0, 1, 2, 0, 3, 4])).count, 1);
  const beside = Float64Array.from([0, 0, 0, 4, 0, 0, 0, 4, 0, -3, 1, 0, -1, 3, 0]);
  assert.equal(selfIntersections(beside, Uint32Array.from([0, 1, 2, 0, 3, 4])).count, 0);
});

/** Runs the pose checks on any map of the rounded block, the way build() does. */
function verifyMap(map, overrides = {}) {
  const fixture = sample('rounded-block'), rest = prepare(fixture);
  const mapPoints = (points) => {
    const out = new Float64Array(points.length);
    for (let i = 0; i < points.length; i += 3) out.set(map(points[i], points[i + 1], points[i + 2]), i);
    return out;
  };
  const { positions, indices } = fixture.mesh;
  const current = mapPoints(positions);
  const checks = verifyPose({
    rest: positions, current, indices, interior: rest.interior, topVertices: rest.topVertices, baseVertices: rest.baseVertices,
    heightAt: () => 30, stopPlanes: { left: null, right: null, front: null, back: null }, minThickness: 1,
    volume: signedVolume(current, indices), targetVolume: rest.volume, pinned: true, mapPoints, ...overrides,
  }, true);
  return { failed: checks.filter((c) => c.status === 'fail').map((c) => c.id), of: (id) => checks.find((c) => c.id === id) };
}

test('facet penetration is the true maximum over a flat triangle, wherever it lies', () => {
  const triangle = Float64Array.from([0, 0, 0.1, 9, 0, 0.1, 0, 9, 0.1]);
  const depth = (x0, y0) => facetPenetration(triangle, [0, 1, 2], (x, y) => (Math.hypot(x - x0, y - y0) ** 2) / 4).deepest;
  // Deepest point inside, on an edge and at a corner; none is a midpoint or the centroid.
  assert.ok(Math.abs(depth(1.3, 2.9) - 0.1) < 2e-4);
  assert.ok(Math.abs(depth(1.7, -0.4) - (0.1 - 0.04)) < 2e-4);
  assert.ok(Math.abs(depth(-0.2, -0.2) - (0.1 - 0.02)) < 2e-4);
  assert.equal(depth(-9, -9), 0);

  // A rounded press edge that crosses the facets close to one row of vertices.
  const request = { compression: 0.36, press: { x: -30, tiltDeg: 15 } };
  const coarse = pose(request);
  assert.equal(coarse.failure.code, 'check-press-facets');
  assert.ok(checkOf(coarse, 'press-facets').observed > 0.28);
  assert.match(coarse.failure.message, /finer mesh may resolve it/);
  const fine = pose(request, 'rounded-block', 1);
  assert.equal(fine.status, 'ok', fine.failure?.message);
});

test('pose checks pass on the rest shape and fail on each kind of damage', () => {
  assert.deepEqual(verifyMap((x, y, z) => [x, y, z]).failed, []);

  const lifted = verifyMap((x, y, z) => [x, y, z + 0.01]);
  assert.ok(lifted.failed.includes('press-penetration') && lifted.failed.includes('pinned-base'));
  assert.ok(verifyMap((x, y, z) => [x, y, z - 0.01]).failed.includes('support-penetration'));

  const wall = { left: null, right: 39.5, front: null, back: null };
  const crossed = verifyMap((x, y, z) => [x, y, z], { stopPlanes: wall });
  assert.deepEqual(crossed.failed, ['stop-right']);
  assert.ok(Math.abs(crossed.of('stop-right').observed - 0.5) < 1e-9);
  const { positions } = sample('rounded-block').mesh;
  assert.ok(crossed.of('stop-right').witnesses.every((v) => positions[3 * v] > 39.5));

  assert.ok(verifyMap((x, y, z) => [x, y, 0.9 * z]).failed.includes('volume'));
  assert.ok(verifyMap((x, y, z) => [x, y, 0.02 * z]).failed.includes('min-thickness'));
});

test('a map that folds the material is caught by both orientation checks', () => {
  const folded = verifyMap((x, y, z) => [x + 9 * Math.sin(x / 4) * (z / 30), y, z]);
  assert.ok(folded.failed.includes('inverted-faces') && folded.failed.includes('interior-orientation'));
  assert.ok(folded.of('inverted-faces').witnesses.length > 0);
  // A mirror image is closed and oriented as a mesh. Only the map shows it is inside out.
  assert.ok(verifyMap((x, y, z) => [-x, y, z]).failed.includes('interior-orientation'));
});

test('fast mode skips the expensive checks, says so, and gives the same shape', () => {
  const fast = pose({}, 'rounded-block', 0, { validation: 'fast' }), full = pose({});
  assert.equal(fast.verification, 'unverified');
  assert.equal(checkOf(fast, 'self-intersection').status, 'skipped');
  assert.equal(full.verification, 'verified');
  assert.ok(full.checks.every((c) => c.status === 'pass'));
  assert.deepEqual(fast.mesh.positions, full.mesh.positions);
});
