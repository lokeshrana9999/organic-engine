import test from 'node:test';
import assert from 'node:assert/strict';
import { createSample, rebindAnchors, sampleKinds, validateMesh, selfIntersections, boundingBox } from '../core/index.js';
import { sample } from './helpers.mjs';

function smallestAngle(p, indices) {
  let least = Infinity;
  for (let t = 0; t < indices.length; t += 3) for (let e = 0; e < 3; e++) {
    const [a, b, c] = [0, 1, 2].map((k) => 3 * indices[t + ((e + k) % 3)]);
    const u = [0, 1, 2].map((k) => p[b + k] - p[a + k]), v = [0, 1, 2].map((k) => p[c + k] - p[a + k]);
    const dot = u[0] * v[0] + u[1] * v[1] + u[2] * v[2];
    least = Math.min(least, Math.acos(dot / (Math.hypot(...u) * Math.hypot(...v))));
  }
  return (least * 180) / Math.PI;
}

test('samples are closed, outward, free of slivers and self-intersections', () => {
  for (const kind of sampleKinds) for (const level of [0, 1]) {
    const { positions, indices } = sample(kind, level).mesh;
    const report = validateMesh(positions, indices);
    assert.ok(report.ok, `${kind} ${level}: ${JSON.stringify(report.checks.filter((c) => c.status !== 'pass'))}`);
    assert.ok(smallestAngle(positions, indices) > 15, `${kind}: ${smallestAngle(positions, indices)}`);
    assert.equal(selfIntersections(positions, indices).count, 0);
  }
});

test('rounded block is 80 × 50 × 30 mm with 6 mm radii everywhere', () => {
  for (const level of [0, 1]) {
    const { positions: p } = sample('rounded-block', level).mesh;
    const { min, max } = boundingBox(p);
    [-40, -25, 0].forEach((v, k) => assert.ok(Math.abs(min[k] - v) < 1e-12));
    [40, 25, 30].forEach((v, k) => assert.ok(Math.abs(max[k] - v) < 1e-12));
    for (let i = 0; i < p.length; i += 3) {
      const d = Math.hypot(Math.max(0, Math.abs(p[i]) - 34), Math.max(0, Math.abs(p[i + 1]) - 19), Math.max(0, Math.abs(p[i + 2] - 15) - 9));
      assert.ok(Math.abs(d - 6) < 1e-9, `vertex ${i / 3} is ${d} mm from the core box`);
    }
  }
});

test('pear lies flat, is about 80 mm long and clearly thinner at one end', () => {
  const { positions: p } = sample('pear').mesh;
  const { min, max } = boundingBox(p);
  assert.ok(Math.abs(max[0] - min[0] - 80) < 1e-9 && min[2] === 0);
  const top = (lo, hi) => { let z = 0; for (let i = 0; i < p.length; i += 3) if (p[i] > lo && p[i] < hi) z = Math.max(z, p[i + 2]); return z; };
  assert.ok(top(-30, -15) > 29 && top(20, 30) < 21);
});

test('refinement keeps vertices and IDs, and four children cover each parent', () => {
  for (const kind of sampleKinds) {
    const coarse = sample(kind, 0), fine = sample(kind, 1);
    const n = coarse.mesh.positions.length;
    assert.deepEqual(fine.mesh.positions.subarray(0, n), coarse.mesh.positions);
    assert.deepEqual(fine.mesh.materialIds.subarray(0, n / 3), coarse.mesh.materialIds);
    const { parentTriangles, parentFixture } = fine.refinement;
    assert.equal(parentFixture, coarse.id);
    const corners = new Map();
    parentTriangles.forEach((parent, t) => {
      const kept = [0, 1, 2].map((e) => fine.mesh.indices[3 * t + e]).filter((v) => v < n / 3);
      corners.set(parent, [...(corners.get(parent) ?? []), ...kept]);
      assert.equal(fine.mesh.regionIds[t], coarse.mesh.regionIds[parent]);
    });
    for (const [parent, kept] of corners) {
      assert.deepEqual(kept, Array.from(coarse.mesh.indices.subarray(3 * parent, 3 * parent + 3)));
    }
  }
});

test('anchors sit on the top and all four sides and keep their identity through a rebind', () => {
  const at = (fixture, anchor) => [0, 1, 2].map((k) => anchor.bary.reduce(
    (sum, w, e) => sum + w * fixture.mesh.positions[3 * fixture.mesh.indices[3 * anchor.triangle + e] + k], 0));
  for (const kind of sampleKinds) {
    const coarse = sample(kind, 0), fine = sample(kind, 1);
    assert.deepEqual([...new Set(coarse.anchors.map((a) => a.group))].sort(), ['back', 'front', 'left', 'right', 'top']);
    assert.equal(new Set(coarse.anchors.map((a) => a.id)).size, coarse.anchors.length);
    const { table, anchors } = rebindAnchors(coarse, fine);
    assert.deepEqual(anchors, fine.anchors);
    table.forEach((row, i) => {
      assert.equal(row.id, coarse.anchors[i].id);
      assert.ok(Math.min(...row.to.bary) >= -1e-9);
      // The finer surface is closer to the true one, so the point may move by the facet sag only.
      const p = at(coarse, coarse.anchors[i]), q = at(fine, anchors[i]);
      assert.ok(Math.hypot(...p.map((v, k) => v - q[k])) < 0.2, row.id);
    });
  }
  assert.throws(() => rebindAnchors(sample('pear', 0), sample('rounded-block', 1)));
});

test('unknown kinds and levels are rejected', () => {
  assert.throws(() => createSample('cube'));
  assert.throws(() => createSample('toString'));
  assert.throws(() => createSample('pear', { level: 1.5 }));
});
