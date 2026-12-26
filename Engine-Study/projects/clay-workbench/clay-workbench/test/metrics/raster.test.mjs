import { test } from 'node:test';
import assert from 'node:assert/strict';
import { projectPoint, cameraRay, cameraBasis, renderIds, silhouetteDeviation, createTriangleIndex } from '../../src/metrics/index.js';
import { grid, join, sphere, move, flip, ortho, persp, rng, mesh } from './shapes.mjs';

const square = (x0, x1, y0, y1, z = 0, n = 1) => grid(n, n, [x0, x1], [y0, y1], (x, y) => [x, y, z]);

test('projection: centre, axes, fov edge, behind the eye, ray round trip', () => {
  for (const c of [ortho(), persp()]) {
    assert.deepEqual(projectPoint(c, [0, 0, 0]), [720, 500, 10]);
    assert.ok(projectPoint(c, [1, 0, 0])[0] > 720 && projectPoint(c, [0, 1, 0])[1] < 500);
  }
  assert.ok(Math.abs(projectPoint(persp(), [0, 10 * Math.tan(20 * Math.PI / 180), 0])[1]) < 1e-9);
  const b = projectPoint(persp(), [0, 0, 11]);
  assert.ok(Number.isNaN(b[0]) && b[2] === -1);
  const r = rng(3);
  for (const c of [ortho({ position: [3, 4, 5] }), persp({ position: [3, 4, 5], target: [0.2, 0, 1] })]) for (let i = 0; i < 50; i++) {
    const x = r() * 1440, y = r() * 1000, { origin: o, direction: d } = cameraRay(c, x, y), t = 1 + 9 * r();
    const q = projectPoint(c, o.map((v, k) => v + d[k] * t));
    assert.ok(Math.abs(q[0] - x) < 1e-8 && Math.abs(q[1] - y) < 1e-8);
  }
  assert.throws(() => cameraBasis(ortho({ up: [0, 0, 1] })), RangeError);
  assert.throws(() => cameraBasis(persp({ fovY: undefined })), RangeError);
});

test('raster: exact sample counts, no cracks, depth and occlusion', () => {
  // 2x2 du at 100 px/du = 200x200 px; subdividing or skewing the triangulation must not change coverage.
  for (const n of [1, 7, 30]) {
    const im = renderIds(square(-1, 1, -1, 1, 0, n), ortho());
    assert.equal(im.id.reduce((s, v) => s + (v === 0), 0), 40000);
  }
  const m = join(square(-1, 1, -1, 1, 0), square(0, 2, -1, 1, 1)), im = renderIds(m, persp(), { labels: m.labels, supersample: 2 });
  assert.equal(im.width, 2880); assert.equal(im.scale, 2);
  const at = (x, y, z) => { const p = projectPoint(persp(), [x, y, z]); return Math.floor(p[1] * 2) * 2880 + Math.floor(p[0] * 2); };
  assert.equal(im.id[at(0.5, 0, 1)], 1); assert.equal(im.id[at(-0.5, 0, 0)], 0); assert.equal(im.id[0], -1);
  assert.ok(Math.abs(im.depth[at(0.5, 0, 1)] - 9) < 1e-5 && Math.abs(im.depth[at(-0.5, 0, 0)] - 10) < 1e-5);
  assert.equal(im.depth[0], Infinity);
  const back = renderIds(flip(square(-1, 1, -1, 1)), ortho());
  assert.equal(back.id.reduce((s, v) => s + (v === 0), 0), 40000);
});

test('raster agrees with ray casting on a tilted closed mesh', () => {
  const m = join(sphere(3, 1.3), move(sphere(3, 0.7), [1, 0.4, 1])), c = persp({ position: [4, 3, 6], width: 360, height: 250 });
  const im = renderIds(m, c, { labels: m.labels }), ix = createTriangleIndex(m);
  let bad = 0;
  for (let y = 0; y < 250; y += 3) for (let x = 0; x < 360; x += 3) {
    const r = cameraRay(c, x + 0.5, y + 0.5), h = ix.raycast(r.origin, r.direction)[0];
    if ((h ? m.labels[h.triangle] : -1) !== im.id[y * 360 + x]) bad++;
  }
  assert.equal(bad, 0);
});

test('near plane: a floor running behind the eye is clipped, not folded over', () => {
  const floor = grid(3, 3, [-50, 50], [-50, 50], (x, z) => [x, -1, -z]);
  const c = persp({ position: [0, 0, 0], target: [0, 0, -1], width: 200, height: 200, fovY: 90, near: 0.01 });
  const im = renderIds(floor, c);
  assert.ok(im.clippedTriangles > 0);
  for (let x = 0; x < 200; x++) {
    assert.equal(im.id[50 * 200 + x], -1); // above the horizon
    assert.equal(im.id[199 * 200 + x], 0);
  }
  // Depth of the floor at a row: y = -1 at tan(angle) = (row - 100)/100.
  assert.ok(Math.abs(im.depth[199 * 200 + 100] - 100 / 99.5) < 1e-5);
  const behind = renderIds(move(floor, [0, 0, 200]), c);
  assert.equal(behind.drawnTriangles, 0);
  assert.ok(renderIds(floor, ortho({ position: [0, 0, 0], target: [0, 0, -1] })).clippedTriangles > 0);
});

test('silhouette: identical is zero, known shifts are measured exactly on the sample grid', () => {
  const c = ortho(); // 100 px per du
  const a = square(-1, 1, -1, 1, 0, 9);
  const zero = silhouetteDeviation(a, square(-1, 1, -1, 1, 0, 4), c);
  assert.deepEqual([zero.maxPx, zero.p95Px, zero.changedPixels, zero.witness, zero.status], [0, 0, 0, null, 'ok']);
  assert.equal(zero.resolutionPx, 0.5);
  for (const px of [0.5, 1, 3, 12.5]) {
    const r = silhouetteDeviation(a, move(a, [px / 100, 0, 0]), c);
    assert.equal(r.maxPx, px); assert.equal(r.lowerBound, false);
    assert.equal(r.changedPixels, 2 * 200 * Math.ceil(px));
  }
  // Diagonal shift: a moved corner is sqrt(2) shifts away from the old outline.
  for (const px of [0.2, 0.7, 1.3]) for (const ss of [2, 4]) {
    const r = silhouetteDeviation(a, move(a, [px / 100, px / 100, 0]), c, { supersample: ss });
    assert.ok(Math.abs(r.maxPx - px * Math.SQRT2) <= r.uncertaintyPx + 1e-9, `${px} ${ss} ${r.maxPx}`);
  }
});

test('silhouette: a notch in the reference only is found by the other direction too', () => {
  const c = ortho(), full = square(-1, 1, -1, 1, 0, 40), notch = { positions: full.positions, indices: full.indices.filter((_, i) => { const q = Math.floor(i / 6); return !(q >= 1580 && q < 1582); }) };
  const r = silhouetteDeviation(full, notch, c), s = silhouetteDeviation(notch, full, c);
  assert.ok(Math.abs(r.maxPx - 5) <= 0.8, String(r.maxPx)); assert.equal(r.maxPx, s.maxPx);
  assert.equal(r.witness.direction, 'refToTest' === s.witness.direction ? 'testToRef' : 'refToTest');
});

test('silhouette: occlusion contours count, depth order matters', () => {
  const back = square(-2, 2, -2, 2, 0), front = square(-1, 1, -1, 1, 1);
  const a = join(back, front), b = join(back, move(front, [0.04, 0, 0])), c = ortho();
  const r = silhouetteDeviation(a, b, c, { labelsRef: a.labels, labelsTest: b.labels });
  assert.equal(r.maxPx, 4);
  assert.equal(silhouetteDeviation(a, b, c).maxPx, 0); // one label: the inner contour is invisible by definition
  const hidden = join(back, move(front, [0, 0, -2]));
  const h = silhouetteDeviation(a, hidden, c, { labelsRef: a.labels, labelsTest: hidden.labels });
  assert.ok(h.lowerBound); assert.deepEqual(h.missingLabels, [1]); assert.equal(h.maxPx, 64);
});

test('silhouette: beyond the window is a flagged lower bound; empty views do not pass', () => {
  const c = ortho(), a = square(-1, 1, -1, 1);
  const r = silhouetteDeviation(a, move(a, [3, 0, 0]), c, { searchPx: 8 });
  assert.ok(r.lowerBound && r.maxPx === 8 && r.witness.lowerBound && r.unmatched > 0);
  assert.equal(silhouetteDeviation(a, move(a, [0.3, 0, 0]), c, { searchPx: 32 }).maxPx, 30);
  const off = move(a, [100, 0, 0]), e = silhouetteDeviation(off, off, c);
  assert.equal(e.status, 'empty'); assert.equal(e.maxPx <= 1, false);
  const gone = silhouetteDeviation(a, off, c);
  assert.ok(gone.lowerBound && gone.maxPx === 64);
  const wall = square(-100, 100, -100, 100);
  assert.ok(silhouetteDeviation(wall, off, c).lowerBound);
  assert.ok(silhouetteDeviation(wall, wall, c).touchesFrame);
});

test('silhouette of a coarser sphere matches the analytic radius loss', () => {
  const c = ortho(), fine = sphere(6, 3), coarse = sphere(3, 3);
  // Largest inward gap of the coarse outline: chord sagitta of the edges on the equator, 32 segments.
  const expected = 300 * (1 - Math.cos(Math.PI / 32));
  const r = silhouetteDeviation(fine, coarse, c, { supersample: 4 });
  assert.ok(Math.abs(r.maxPx - expected) <= r.uncertaintyPx, `${r.maxPx} vs ${expected}`);
});

test('invalid arguments are rejected', () => {
  const a = square(0, 1, 0, 1);
  assert.throws(() => renderIds(a, ortho(), { labels: [0] }), RangeError);
  assert.throws(() => renderIds(a, ortho(), { labels: [-1, 0] }), RangeError);
  assert.throws(() => silhouetteDeviation(a, a, ortho(), { supersample: 1.5 }), RangeError);
  assert.throws(() => renderIds({}, ortho()), TypeError);
  assert.throws(() => renderIds(mesh([[0, 0, 0]], []), persp({ near: 0 })), RangeError);
});
