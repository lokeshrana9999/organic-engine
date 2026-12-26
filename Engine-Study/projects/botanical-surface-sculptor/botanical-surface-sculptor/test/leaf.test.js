import test from 'node:test';
import assert from 'node:assert/strict';
import {
  JUNCTION_POWER, bakeShadingDetail, build, defaultFixture, defaultLayer, defaultRequest, duplicateLayer, heartFixture, locate, sectionMesh,
} from '../src/core/index.js';
import { near, sameArray } from './helpers.js';

const fixture = defaultFixture(), base = build(defaultRequest(fixture), fixture);
const fast = (change) => { const r = defaultRequest(fixture); r.checks.selfIntersection = false; change?.(r); return r; };
const layerOf = (r, type) => r.layers.find((l) => l.type === type);
const paths = (result, id = 'veins') => Object.fromEntries(result.networks[id].paths.map((p) => [p.id, p]));

test('the default leaf is valid, in size range and fully sampled', () => {
  assert.equal(base.status, 'valid'); assert.deepEqual(base.diagnostics, []); assert.equal(base.ok, true); assert.equal(base.rejected, null);
  const n = base.mesh.height.length;
  assert.ok(n > 30000 && n < 60000, `${n} vertices`);
  near(base.metrics.length.achieved, 100, 1e-3); near(base.metrics.widthLeft.achieved + base.metrics.widthRight.achieved, 46, 1e-9);
  assert.ok(base.mesh.undersampled.every((f) => f === 0));
  assert.equal(base.networks.veins.paths.length, 15);
});

for (const [name, result, f] of [['ovate', base, fixture], ['heart', build(defaultRequest(heartFixture()), heartFixture()), heartFixture()]]) test(`${name} mesh: manifold, one ccw boundary, no slivers, midpoint parentage, unique IDs`, () => {
  assert.equal(result.status, 'valid', result.diagnostics.map((d) => d.message).join());
  const m = result.mesh, T = m.indices, n = m.height.length, X = m.rest, directed = new Set(); let least = 180;
  for (let t = 0; t < T.length; t += 3) for (let k = 0; k < 3; k++) {
    const a = T[t + k], b = T[t + ((k + 1) % 3)], c = T[t + ((k + 2) % 3)], key = a * n + b;
    assert.ok(!directed.has(key), 'each directed edge is used once'); directed.add(key);
    const ux = X[2 * b] - X[2 * a], uy = X[2 * b + 1] - X[2 * a + 1], vx = X[2 * c] - X[2 * a], vy = X[2 * c + 1] - X[2 * a + 1];
    least = Math.min(least, (Math.atan2(ux * vy - uy * vx, ux * vx + uy * vy) * 180) / Math.PI);
  }
  assert.ok(least > 5, `smallest rest angle ${least}`);
  const border = [...directed].filter((key) => !directed.has((key % n) * n + Math.floor(key / n)));
  assert.equal(m.boundaryLoops.length, 1); assert.equal(m.boundaryLoops[0].closed, true); assert.equal(m.boundaryLoops[0].vertices.length, border.length);
  const loop = m.boundaryLoops[0].vertices; let area = 0;
  loop.forEach((a, i) => { const b = loop[(i + 1) % loop.length]; assert.ok(directed.has(a * n + b)); area += X[2 * a] * X[2 * b + 1] - X[2 * b] * X[2 * a + 1]; });
  assert.ok(area > 0, 'counter-clockwise seen from +Z');
  assert.equal(n - directed.size / 2 - border.length / 2 + T.length / 3, 1, 'a disc');
  assert.equal(new Set(m.anchorIds).size, n);
  let refined = 0;
  for (let i = 0; i < n; i++) {
    const p = m.parentage[2 * i], q = m.parentage[2 * i + 1];
    if (p === 0xffffffff) { assert.equal(q, p); continue; }
    refined++; assert.ok(p < i && q < i);
    near(m.addresses[2 * i], (m.addresses[2 * p] + m.addresses[2 * q]) / 2, 1e-15);
    if (m.addresses[2 * p] < 1 && m.addresses[2 * q] < 1) near(m.addresses[2 * i + 1], (m.addresses[2 * p + 1] + m.addresses[2 * q + 1]) / 2, 1e-15);
  }
  assert.ok(refined > n / 2);
  assert.equal(result.landmarks.length, 10);
  for (const l of result.landmarks) { // every landmark sits on a vertex of its own
    const i = m.addresses.findIndex((u, k) => k % 2 === 0 && Math.abs(u - l.address.u) < 1e-12 && Math.abs(m.addresses[k + 1] - l.address.v) < 1e-12) / 2;
    assert.ok(i >= 0, `${l.id} is a vertex`);
    for (let k = 0; k < 3; k++) near(l.position[k], m.positions[3 * i + k], 1e-9, l.id);
  }
  assert.ok(f.landmarks.every((l, i) => result.landmarks[i].address.u === l.address.u));
});

test('a warm edit equals a cold build on the same connectivity, bit for bit', () => {
  const edits = [
    (r) => { r.form.widthRight = 46; r.form.tipCurl = 80; }, (r) => { layerOf(r, 'veins').strength = 0.7; }, (r) => { layerOf(r, 'undulation').params.wavelength = 17; },
    (r) => { layerOf(r, 'veins').params.angle = 55; layerOf(r, 'veins').mask.sides = ['L']; }, (r) => { r.form.length = 120; r.form.fullnessLeft = 0.6; }, () => {},
  ];
  let warm = base;
  for (const edit of edits) {
    const r = fast(edit); warm = build(r, fixture, { previous: warm, freeze: true });
    // The same mesh handed over without any cache, as after loading a snapshot.
    const cold = build(r, fixture, { previous: { mesh: base.mesh }, freeze: true });
    assert.equal(warm.mesh.topologyId, base.mesh.topologyId); assert.equal(warm.rebinds, null); assert.equal(cold.status, warm.status);
    for (const key of ['positions', 'basePositions', 'normals', 'height', 'rest', 'undersampled', 'anchorIds']) sameArray(warm.mesh[key], cold.mesh[key], key);
    assert.deepEqual(warm.landmarks, cold.landmarks); assert.deepEqual(warm.metrics, cold.metrics); assert.deepEqual(warm.diagnostics, cold.diagnostics);
  }
  sameArray(warm.mesh.positions, base.mesh.positions, 'undo');
  sameArray(build(fast(), fixture).mesh.positions, base.mesh.positions, 'fresh build');
});

test('rebinds count vertices and motifs when connectivity changes, and IDs keep their address', () => {
  const next = build(fast((r) => { layerOf(r, 'veins').params.count = 9; }), fixture, { previous: base }), old = new Map([...base.mesh.anchorIds].map((id, i) => [id, i]));
  let kept = 0;
  next.mesh.anchorIds.forEach((id, i) => { const j = old.get(id); if (j === undefined) return; kept++; assert.equal(next.mesh.addresses[2 * i], base.mesh.addresses[2 * j]); assert.equal(next.mesh.addresses[2 * i + 1], base.mesh.addresses[2 * j + 1]); });
  assert.deepEqual(next.rebinds.vertices, { added: next.mesh.height.length - kept, removed: base.mesh.height.length - kept, kept });
  assert.ok(kept > 1000);
  assert.deepEqual(next.rebinds.motifs.added, ['veins:L08', 'veins:L09', 'veins:R08', 'veins:R09']); assert.deepEqual(next.rebinds.motifs.removed, []);
});

test('painting one half: exact zero outside the mask and on the stem, landmarks keep their address, undo is exact', () => {
  const painted = (r) => { const s = defaultLayer('strokes'); s.mask.sides = ['L']; s.params.strokes = [{ id: 'a', points: [[0.3, 0.25], [0.42, 0.02], [0.5, 0.3]], radius: 4, height: 1 }, { id: 'b', points: [[0, 0.3], [0.05, 0]], radius: 6, height: -1 }]; r.layers = [s]; };
  const before = build(fast(painted), fixture), after = build(fast((r) => { painted(r); r.form.widthRight = 46; r.form.tipCurl = 110; }), fixture, { previous: before, freeze: true });
  for (const { mesh: m } of [before, after]) {
    let moved = 0;
    for (let i = 0; i < m.height.length; i++) {
      const outside = m.addresses[2 * i] <= 0 || m.addresses[2 * i + 1] <= 0;
      if (!outside) { if (m.height[i] !== 0) moved++; continue; }
      assert.equal(m.height[i], 0);
      for (let k = 0; k < 3; k++) assert.equal(m.positions[3 * i + k], m.basePositions[3 * i + k]);
    }
    assert.ok(moved > 200);
  }
  assert.deepEqual(after.landmarks.map((l) => l.address), before.landmarks.map((l) => l.address));
  // The left half keeps its rest layout, so its painted heights do not change at all.
  sameArray(after.mesh.height, before.mesh.height, 'height');
  sameArray(build(fast(painted), fixture, { previous: after, freeze: true }).mesh.positions, before.mesh.positions, 'undo');
});

test('seeds, overrides and counts change only what they should', () => {
  const varied = (more) => fast((r) => { layerOf(r, 'veins').params.spacingVariation = 0.8; layerOf(r, 'grain').carrier = 'geometry'; layerOf(r, 'grain').params.wavelength = 5; more?.(r); });
  const a = build(varied(), fixture), frozen = { previous: a, freeze: true };
  const grain = build(varied((r) => { layerOf(r, 'grain').seed = 99; }), fixture, frozen);
  assert.deepEqual(grain.networks, a.networks); sameArray(grain.mesh.layerHeights.veins, a.mesh.layerHeights.veins, 'veins');
  assert.ok(grain.mesh.layerHeights.grain.some((h, i) => h !== a.mesh.layerHeights.grain[i]));
  const one = build(varied((r) => { layerOf(r, 'veins').params.overrides = { 'veins:L03': { angle: 60, height: 0.9 } }; }), fixture, frozen);
  for (const [id, p] of Object.entries(paths(a))) (id === 'veins:L03' ? assert.notDeepEqual : assert.deepEqual)(paths(one)[id], p, id);
  const seed = build(varied((r) => { layerOf(r, 'veins').seed = 2; }), fixture, frozen);
  assert.deepEqual(Object.keys(paths(seed)), Object.keys(paths(a))); assert.notDeepEqual(paths(seed), paths(a));
  // Adding branches leaves the randomness of the others alone.
  assert.equal(build(varied((r) => { layerOf(r, 'veins').params.count = 0; }), fixture, frozen).networks.veins.paths.length, 1);
});

test('locks: a longer leaf keeps the number of motifs or their spacing', () => {
  const run = (lock, length) => build(fast((r) => { layerOf(r, 'veins').lock = lock; r.form.length = length; }), fixture);
  const count = run('count', 150), spacing = run('spacing', 150), start = run('spacing', 100);
  assert.equal(count.metrics['veins.count'].achieved, 7); near(count.metrics['veins.spacing'].achieved, 1.5 * base.metrics['veins.spacing'].achieved, 1e-9);
  assert.equal(start.metrics['veins.count'].achieved, 7); near(spacing.metrics['veins.spacing'].achieved, start.metrics['veins.spacing'].achieved, 1e-9);
  assert.ok(spacing.metrics['veins.count'].achieved >= 10, `${spacing.metrics['veins.count'].achieved} per half`);
  assert.ok(Object.keys(paths(start)).every((id) => id in paths(spacing)), 'IDs are kept');
});

test('branches stop before the margin unless told to reach it', () => {
  const r = build(fast((q) => { layerOf(q, 'veins').params.overrides = { 'veins:R04': { reachesMargin: true } }; }), fixture);
  for (const p of r.networks.veins.paths) {
    const end = Math.abs(p.points.at(-1)[1]);
    if (p.id === 'veins:R04') { assert.ok(end > 1 - 1e-9); assert.equal(p.reachesMargin, true); } else assert.ok(end <= 0.88 + 1e-9, `${p.id} ends at ${end}`);
  }
  let atMargin = 0;
  for (let i = 0; i < r.mesh.height.length; i++) if (r.mesh.addresses[2 * i + 1] === -1) atMargin = Math.max(atMargin, r.mesh.layerHeights.veins[i]);
  assert.ok(atMargin > 0.1, 'relief arrives at the margin');
});

test('junction overshoot stays within n^(1/6) of the tallest vein, at every vertex', () => {
  const only = (ids) => build(fast((r) => { r.layers = [layerOf(r, 'veins')]; r.layers[0].params.overrides = Object.fromEntries(base.networks.veins.paths.filter((p) => !ids.includes(p.id)).map((p) => [p.id, { hidden: true }])); }), fixture, { previous: base, freeze: true }).mesh.height;
  const all = build(fast((r) => { r.layers = [layerOf(r, 'veins')]; }), fixture, { previous: base, freeze: true }).mesh.height;
  const pair = only(['veins:midrib', 'veins:L04']); let worst = 0;
  for (let i = 0; i < pair.length; i++) if (pair[i] > 0) { assert.ok(all[i] >= pair[i] - 1e-12); worst = Math.max(worst, pair[i]); }
  assert.ok(worst <= 0.63 * 2 ** (1 / JUNCTION_POWER));
  const m = base.metrics['veins.junctionOvershoot'];
  assert.ok(m.achieved > 1.05 && m.achieved <= m.requested + 1e-12, `${m.achieved} of ${m.requested}`);
});

test('stack: add, max and replace, order, solo, mute and exact sum of contributions', () => {
  const dab = (id, blend, height, v) => { const s = defaultLayer('strokes', id); s.blend = blend; s.mask.uRange = [0.2, 0.7]; s.params.strokes = [{ id: 'a', points: [[0.4, v]], radius: 5, height }]; return s; };
  const run = (layers) => build(fast((r) => { r.layers = layers; }), fixture, { previous: base, freeze: true }).mesh;
  const A = dab('a', 'add', 1, 0.3), B = dab('b', 'add', 0.6, 0.35), a = run([A]).height, b = run([B]).height;
  const add = run([A, B]), max = run([A, { ...B, blend: 'max' }]), rep = run([A, { ...B, blend: 'replace' }]), swapped = run([B, { ...A, blend: 'replace' }]);
  let differs = false;
  for (let i = 0; i < a.length; i++) {
    near(add.height[i], a[i] + b[i], 1e-12);
    if (max.addresses[2 * i] > 0.3 && max.addresses[2 * i] < 0.6) near(max.height[i], Math.max(a[i], b[i]), 1e-12);
    if (rep.addresses[2 * i] < 0.2) assert.equal(rep.height[i], a[i]);
    near(rep.layerHeights.a[i] + rep.layerHeights.b[i], rep.height[i], 1e-12);
    differs ||= rep.height[i] !== swapped.height[i];
  }
  assert.ok(differs, 'order matters for replace');
  sameArray(run([{ ...A, solo: true }, B]).height, a, 'solo'); sameArray(run([{ ...A, visible: false }, B]).height, b, 'mute');
  const plain = build(fast((r) => { r.layers = []; }), fixture);
  assert.ok(plain.ok && plain.mesh.height.every((h) => h === 0));
});

test('duplicating a layer renames its motifs', () => {
  const l = defaultLayer('veins'); l.params.overrides = { 'veins:L02': { angle: 50 } };
  const copy = duplicateLayer(l, 'fine'); assert.deepEqual(copy.params.overrides, { 'fine:L02': { angle: 50 } }); assert.deepEqual(l.params.overrides, { 'veins:L02': { angle: 50 } });
  const r = build(fast((q) => { q.layers = [l, copy]; }), fixture, { previous: base, freeze: true });
  assert.ok(paths(r, 'fine')['fine:L02'] && paths(r, 'veins')['veins:L02']);
});

test('direction turns patterns, veins and strokes', () => {
  for (const type of ['undulation', 'veins', 'strokes']) {
    const make = (direction) => fast((r) => { const l = defaultLayer(type); l.direction = direction; if (type === 'strokes') l.params.strokes = [{ id: 'a', points: [[0.4, 0.3], [0.5, 0.3]], radius: 3, height: 1 }]; r.layers = [l]; });
    const p = build(make(0), fixture, { previous: base, freeze: true }), q = build(make(25), fixture, { previous: base, freeze: true });
    assert.ok(p.mesh.height.some((h, i) => Math.abs(h - q.mesh.height[i]) > 0.05), type);
  }
  near(build(fast((r) => { layerOf(r, 'veins').direction = 20; }), fixture).metrics['veins.angle'].achieved, 60, 2);
});

test('shading layers never move a vertex; the bake holds them in mm', () => {
  const none = build(fast((r) => { r.layers = r.layers.filter((l) => l.type !== 'grain'); }), fixture);
  sameArray(none.mesh.positions, base.mesh.positions, 'positions');
  const bake = bakeShadingDetail(defaultRequest(fixture), fixture, { nu: 128, nv: 48 });
  const top = Math.max(...bake.left, ...bake.right); assert.ok(top > 0.01 && top <= 0.04); assert.deepEqual(bake.layers, ['grain']);
  assert.ok(bake.left.subarray(47 * 128).every((h) => h === 0), 'faded at the margin');
});

test('sections are chained, displaced or base, and locate inverts a pick', () => {
  const cut = sectionMesh(base.mesh, { origin: [50, 0, 0], normal: [1, 0, 0] }), flat = sectionMesh(base.mesh, { origin: [50, 0, 0], normal: [2, 0, 0] }, { base: true });
  assert.equal(cut.polylines.length, 1); assert.equal(flat.polylines.length, 1);
  for (let i = 0; i < cut.polylines[0].length; i += 3) near(cut.polylines[0][i], 50, 1e-9);
  const veined = build(fast((r) => { r.layers = [layerOf(r, 'veins')]; }), fixture, { previous: base, freeze: true }).mesh, plane = { origin: [50, 0, 0], normal: [1, 0, 0] };
  const top = (line) => { let z = -Infinity; for (let i = 0; i < line.length; i += 3) if (Math.abs(line[i + 1] - 2) < 0.3) z = Math.max(z, line[i + 2]); return z; };
  near(top(sectionMesh(veined, plane).polylines[0]) - top(sectionMesh(veined, plane, { base: true }).polylines[0]), 0.63 * (1 - 0.65 * (0.5 / 0.985)), 0.005, 'midrib relief at half length');
  const m = base.mesh, t = 12345, w = [0.2, 0.3, 0.5], got = locate(m, t, w);
  near(got.u, w.reduce((s, q, k) => s + q * m.addresses[2 * m.indices[3 * t + k]], 0), 1e-15); assert.equal(got.side, got.v > 0 ? 'L' : got.v < 0 ? 'R' : 'M');
});
