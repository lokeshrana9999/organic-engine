// Checks the fault library's meshes by direct arithmetic. The inspector is not involved.
import test from 'node:test';
import assert from 'node:assert/strict';
import { fixtures, getFixture } from '../../src/fixtures/index.js';
import { compareReport } from '../../src/fixtures/expect.js';
import { validateSnapshot, serializeSnapshot, loadSnapshot } from '../../src/core/snapshot.js';
import { read, topology, volume, piercings, planarContact, mergeIntervals, floodLeaks, dot } from './fixtures-geometry.js';

const A = { band: 1, border: 2 }, B = { band: 11, border: 12 };
const load = (id) => { const snapshot = getFixture(id).make(); return { snapshot, mesh: read(snapshot) }; };
const contactOf = (mesh) => planarContact(mesh, A.band, B.band);
const covered = (polys) => mergeIntervals(polys.map(({ poly }) => [Math.min(...poly.map((p) => p[0])) + 0.5, Math.max(...poly.map((p) => p[0])) + 0.5]));
const total = (polys) => polys.reduce((s, p) => s + p.area, 0);
const near = (a, b, tol = 1e-9, what = '') => assert.ok(Math.abs(a - b) <= tol, `${what} ${a} is not ${b} +- ${tol}`);
const heights = (mesh, materials, pick) => mesh.tris.filter((t) => materials.includes(t.m)).flatMap((t) => t.P).filter(pick ?? (() => true)).map((p) => p[1]);

const REQUIRED = `separation first-point-contact edge-line-contact finite-strip finite-strip-unequal finite-strip-curved20
  finite-strip-curved20-unequal penetration deep-penetration hairpin-closed hairpin-inverted detached-loop false-bridge false-bridge-gap
  endpoint-leak-thin endpoint-leak-hairline duplicate-faces sub-tolerance-gap below-floor-gap welded staggered-patches corner-touch-patches
  forbidden-border-contact flipped-side middle-pinhole motion-vertex-face motion-edge-edge motion-intermediate-crossing motion-onset-release
  motion-clear motion-undeclared-nonlinear motion-bounded-nonlinear`.split(/\s+/);

const SHEETS = new Set(['middle-pinhole', 'corner-touch-patches', 'duplicate-indexed']);
const NOT_SIMPLE = { welded: 'shared A/B faces', 'duplicate-faces': 'open copies', 'duplicate-indexed': 'triangles listed twice' };

test('library is complete and every entry is well formed', () => {
  const ids = fixtures.map((f) => f.id);
  assert.equal(new Set(ids).size, ids.length);
  for (const id of REQUIRED) assert.ok(ids.includes(id), id);
  for (const f of fixtures) {
    assert.ok(f.title && f.description && f.expected.verdict && f.expected.notes, f.id);
    for (const alt of f.expected.alternatives ?? []) assert.ok(alt.reason, f.id);
    const s = f.make();
    assert.ok(validateSnapshot(s));
    assert.equal(s.name, f.id);
    assert.deepEqual(loadSnapshot(JSON.stringify(serializeSnapshot(s))).arrays, s.arrays, f.id);
  }
  assert.throws(() => getFixture('nope'), /unknown fixture/);
});

test('solids are watertight, consistently wound and face outwards', () => {
  for (const f of fixtures) {
    if (f.id in NOT_SIMPLE) continue;
    const mesh = read(f.make());
    const t = topology(mesh);
    assert.equal(t.nonManifold, 0, f.id);
    assert.equal(t.inconsistent, 0, f.id);
    assert.equal(t.degenerate, 0, f.id);
    assert.equal(t.unused, 0, f.id);
    assert.equal(t.boundary > 0, SHEETS.has(f.id), `${f.id} boundary`);
    if (SHEETS.has(f.id)) continue;
    const side = (lo, hi) => volume(mesh.tris.filter((x) => x.m >= lo && x.m < hi));
    if (f.id.startsWith('hairpin')) { assert.equal(t.components, 1); assert.ok(volume(mesh.tris) > 0.1); continue; }
    assert.ok(side(1, 10) * (f.id === 'flipped-side' ? -1 : 1) > 0.02, `${f.id} volume A`);
    assert.ok(side(11, 20) > 0.02, `${f.id} volume B`);
    if (side(30, 40) !== 0) assert.ok(volume(mesh.tris.filter((x) => x.m === 30 || x.m === 31 || (x.m === 1 && f.id === 'detached-loop'))) !== 0);
  }
  assert.ok(volume(read(getFixture('false-bridge').make()).tris.filter((t) => t.m === 30)) > 0);
});

test('only the crossing fixtures have triangles that pierce each other', () => {
  const crossing = new Set(['penetration', 'deep-penetration']);
  for (const f of fixtures) {
    if (f.id === 'penetration-aligned') continue; // edges meet edges; checked below by heights
    const hits = piercings(read(f.make()));
    assert.equal(hits.length > 0, crossing.has(f.id), `${f.id}: ${hits.length} piercings`);
  }
});

test('A and B never share a vertex, except across a declared join or when welded', () => {
  for (const f of fixtures) {
    const { tris } = read(f.make());
    const used = (lo, hi) => new Set(tris.filter((t) => t.m >= lo && t.m < hi).flatMap((t) => t.v));
    const b = used(11, 20);
    const shared = [...used(1, 10)].filter((v) => b.has(v)).length;
    assert.equal(shared > 0, f.id === 'welded' || f.id.startsWith('hairpin'), `${f.id}: ${shared}`);
  }
});

test('contact area and covered stations match the expectation', () => {
  for (const f of fixtures.filter((x) => x.category === 'static' && !x.id.includes('curved20'))) {
    const c = f.expected.coverage;
    if (!c) continue;
    const polys = contactOf(read(f.make()));
    const spans = covered(polys);
    if (c.fraction) near(spans.reduce((s, [a, b]) => s + b - a, 0), c.fraction.value, c.fraction.tol, `${f.id} fraction`);
    if (c.totalArea) near(total(polys), c.totalArea.value, c.totalArea.tol, `${f.id} area`);
    if (c.endpoints) {
      assert.equal(spans.length > 0 && spans[0][0] < 1e-9, c.endpoints.start, `${f.id} start`);
      assert.equal(spans.length > 0 && spans[spans.length - 1][1] > 1 - 1e-9, c.endpoints.end, `${f.id} end`);
    }
    if (c.interruption) {
      const gaps = mergeIntervals([[-1, 0], ...spans, [1, 2]]).map(([, b], i, all) => [b, all[i + 1]?.[0]]).filter((g) => g[1] !== undefined);
      assert.ok(gaps.some(([a, b]) => Math.abs(a - c.interruption.s[0]) < 1e-9 && Math.abs(b - c.interruption.s[1]) < 1e-9), `${f.id} ${JSON.stringify(gaps)}`);
    }
  }
});

test('path expectation agrees with a flood fill over sample points', () => {
  // Off-grid samples, plus some within the narrow slits and grooves.
  const s = Array.from({ length: 211 }, (_, i) => -0.5 + (i + 0.37) / 211).concat([0.4999, 0.49995, 0.0171, 0.0197, 0.0229]).sort((a, b) => a - b);
  const t = Array.from({ length: 83 }, (_, i) => -0.13 + (0.26 * (i + 0.41)) / 83);
  for (const f of fixtures.filter((x) => x.category === 'static' && !x.id.includes('curved20'))) {
    const want = f.expected.path?.status;
    if (want !== 'sealed' && want !== 'leak') continue;
    assert.equal(floodLeaks(contactOf(read(f.make())), s, t), want === 'leak', f.id);
  }
});

test('curved strips: identical end lines, exact mating plane, expected overlap', () => {
  for (const id of ['finite-strip-curved20', 'finite-strip-curved20-unequal']) {
    const { snapshot, mesh } = load(id);
    const polys = contactOf(mesh);
    near(total(polys), getFixture(id).expected.coverage.totalArea.value, getFixture(id).expected.coverage.totalArea.tol, id);
    const { stations } = snapshot.seal;
    for (const st of [stations[0], stations[stations.length - 1]]) {
      const onPlane = (m) => new Set(mesh.tris.filter((x) => x.m === m).flatMap((x) => x.P)
        .filter((p) => p[1] === 0 && Math.abs((p[0] - st.p[0]) * st.across[2] - (p[2] - st.p[2]) * st.across[0]) < 1e-12).map((p) => p.join()));
      assert.equal(onPlane(A.band).size, 7);
      assert.deepEqual(onPlane(A.band), onPlane(B.band));
    }
    // Contact runs without a break over the full 20 degrees.
    const angle = (p) => Math.atan2(p[0], p[1] + 9 / Math.PI) /* seam radius 1 / (20 degrees) */;
    const spans = mergeIntervals(polys.map(({ poly }) => [Math.min(...poly.map(angle)), Math.max(...poly.map(angle))]));
    assert.equal(spans.length, 1);
    near(spans[0][1] - spans[0][0], Math.PI / 9, 1e-9);
  }
  // Unequal chords can only lose area against the finer side.
  assert.ok(total(contactOf(load('finite-strip-curved20-unequal').mesh)) < total(contactOf(load('finite-strip-curved20').mesh)));
});

test('gap values, read back from the vertices', () => {
  const landA = (m) => Math.min(...heights(m, [A.band])), landB = (m) => Math.max(...heights(m, [B.band]));
  const gapOf = (id) => { const { mesh } = load(id); return landA(mesh) - landB(mesh); };
  near(gapOf('separation'), 0.08);
  near(gapOf('sub-tolerance-gap'), 5e-7, 1e-18);
  assert.equal(gapOf('below-floor-gap'), 1e-16);
  assert.equal(gapOf('finite-strip'), 0);
  assert.equal(getFixture('sub-tolerance-gap-measured').policy.mode, 'measured');
  const plug = heights(load('false-bridge-gap').mesh, [30]);
  near(Math.min(...plug), 5e-5, 1e-15);
  near(Math.max(...plug), 0.03 - 5e-5, 1e-15);
  assert.equal(planarContact(load('false-bridge-gap').mesh, A.band, 30, 0.03).length, 0);
});

test('foreign patch touches both sides with positive area', () => {
  const { mesh } = load('false-bridge');
  near(total(planarContact(mesh, 30, B.band, 0)), 0.1 * 0.2);
  near(total(planarContact(mesh, 30, A.band, 0.03)), 0.1 * 0.2);
});

test('first touches: one vertex inside a face, one full line', () => {
  const point = load('first-point-contact').mesh;
  const low = new Set(heights(point, [1, 2, 3, 4, 5, 6]).filter((y) => y <= 0));
  assert.deepEqual([...low], [0]);
  const tips = point.pts.filter((p, v) => p[1] === 0 && point.tris.some((t) => t.m === A.band && t.v.includes(v)));
  assert.deepEqual(tips, [[0, 0, 0]]);
  const holds = point.tris.filter((t) => t.m === B.band && t.P.every((p) => p[1] === 0)).filter(({ P }) => {
    const w = P.map(([x, , z], i) => { const [u, , v] = P[(i + 1) % 3]; return x * v - u * z; });
    return w.every((x) => x > 1e-6) || w.every((x) => x < -1e-6);
  });
  assert.equal(holds.length, 1, 'tip lies strictly inside one triangle');

  const line = load('edge-line-contact').mesh;
  const ridge = line.pts.filter((p, v) => p[1] === 0 && line.tris.some((t) => t.m === A.band && t.v.includes(v)));
  assert.equal(ridge.length, 17);
  assert.ok(ridge.every((p) => p[2] === 0));
  assert.ok(line.tris.filter((t) => t.m === A.band).every((t) => t.P.filter((p) => p[1] === 0).length < 3));
});

test('penetrations put material of A below the front of B', () => {
  assert.ok(Math.min(...heights(load('penetration').mesh, [A.band])) < -0.029);
  const aligned = load('penetration-aligned').mesh;
  const through = aligned.tris.filter((t) => t.m === A.band && t.P.every((p) => Math.abs(p[2]) <= 0.1)
    && t.P.some((p) => p[1] > 1e-4) && t.P.some((p) => p[1] < -1e-4));
  assert.ok(through.length >= 24, 'land triangles of A pass through the plane of B, over the land of B');
  const deep = load('deep-penetration').mesh;
  assert.ok(heights(deep, [A.band], (p) => Math.abs(p[2]) <= 0.06 + 1e-12).every((y) => y === -0.12));
  const flush = load('flush-penetration').mesh;
  assert.deepEqual(flush.pts.filter((p, v) => p[1] < 0 && flush.tris.some((t) => t.m === A.band && t.v.includes(v))), [[0, -0.01, 0]]);
});

test('hairpin crease: neighbours that share an edge lie on each other only when collapsed', () => {
  const folded = (id) => {
    const { tris } = load(id).mesh;
    let count = 0;
    for (const s of tris.filter((t) => t.m === 7)) for (const t of tris.filter((x) => x.m === 17)) {
      const common = s.v.filter((v) => t.v.includes(v)).length;
      if (common === 2 && dot(s.n, t.n) < -0.999 * Math.hypot(...s.n) * Math.hypot(...t.n)) count++;
    }
    return count;
  };
  assert.equal(folded('hairpin-closed'), 0);
  assert.equal(folded('hairpin-inverted'), 6);
  assert.equal(folded('hairpin-hinge'), 6);
  const hinge = (id) => load(id).snapshot.allowedPairs.filter((p) => p.hinge);
  assert.deepEqual(hinge('hairpin-hinge'), [{ a: 7, b: 17, hinge: true }]);
  assert.equal(hinge('hairpin-inverted').length, 0);
});

test('duplicates repeat positions and winding; welded sides share vertices', () => {
  const key = (P) => { const k = P.map((p) => p.join()); const i = k.indexOf([...k].sort()[0]); return [k[i], k[(i + 1) % 3], k[(i + 2) % 3]].join('|'); };
  for (const [id, sameIndex] of [['duplicate-faces', false], ['duplicate-indexed', true]]) {
    const { tris } = load(id).mesh;
    const seen = new Map();
    const pairs = [];
    for (const t of tris) { const k = key(t.P); if (seen.has(k)) pairs.push([seen.get(k), t]); seen.set(k, t); }
    assert.equal(pairs.length, 4 * 6 * 2, id);
    for (const [a, b] of pairs) { assert.equal(a.m, b.m); assert.equal(a.v.join() === b.v.join(), sameIndex); }
  }
  const { tris } = load('welded').mesh;
  const faces = new Set(tris.filter((t) => t.m === A.band).map((t) => [...t.v].sort().join()));
  assert.ok(tris.some((t) => t.m === B.band && t.v.every((v) => tris.some((x) => x.m === A.band && x.v.includes(v)))));
  assert.ok(faces.size > 0);
});

test('border contact and flipped side', () => {
  near(total(planarContact(load('forbidden-border-contact').mesh, A.border, B.border)), 2 * (0.1 - 0.2 / 3));
  const { tris } = load('flipped-side').mesh;
  const up = (m) => tris.filter((t) => t.m === m && t.P.every((p) => p[1] === 0)).map((t) => Math.sign(t.n[1]));
  assert.ok(up(A.band).length > 0 && [...up(A.band), ...up(B.band)].every((s) => s === 1));
});

test('patches at the corner share exactly one point', () => {
  const polys = contactOf(load('corner-touch-patches').mesh);
  const left = polys.filter(({ poly }) => poly.every((p) => p[1] <= 0)), right = polys.filter(({ poly }) => poly.every((p) => p[1] >= 0));
  assert.equal(left.length + right.length, polys.length);
  const keys = (list) => new Set(list.flatMap(({ poly }) => poly.map((p) => p.map((x) => x + 0).join())));
  assert.deepEqual([...keys(left)].filter((k) => keys(right).has(k)), ['0,0']);
  assert.ok(left.every(({ poly }) => poly.every((p) => p[0] <= 0)) && right.every(({ poly }) => poly.every((p) => p[0] >= 0)));
});

test('loops keep the seal surface on their left', () => {
  for (const id of ['finite-strip', 'middle-pinhole']) {
    const { snapshot, mesh } = load(id);
    const directed = new Map();
    for (const t of mesh.tris) for (let k = 0; k < 3; k++) directed.set(`${t.v[k]},${t.v[(k + 1) % 3]}`, t.m);
    assert.equal(snapshot.loops.length, 4);
    for (const l of snapshot.loops) for (let i = 0; i + 1 < l.vertices.length; i++) {
      assert.ok([A.border, B.border].includes(directed.get(`${l.vertices[i]},${l.vertices[i + 1]}`)), `${id} ${l.id}`);
    }
  }
});

test('compareReport lists mismatches and accepts only listed alternatives', () => {
  const { expected } = getFixture('edge-line-contact');
  const report = (path) => ({
    verdict: 'open', reasons: [], events: [{ code: 'edge-touch', class: 'allowed-contact' }], path: { status: path },
    counts: { crossing: 0, invalidCoincidence: 0 }, coverage: { fraction: 0, totalArea: 0, endpoints: { start: false, end: false } },
  });
  assert.deepEqual(compareReport(report('unresolved'), expected), []);
  assert.deepEqual(compareReport(report('leak'), expected), []);
  assert.deepEqual(compareReport(report('sealed'), expected).map((m) => m.field), ['path.status']);
  assert.equal(compareReport({ ...report('leak'), verdict: 'closed' }, expected)[0].field, 'verdict');
});
