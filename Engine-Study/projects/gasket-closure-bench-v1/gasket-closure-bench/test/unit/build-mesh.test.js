import test from 'node:test';
import assert from 'node:assert/strict';
import { build, DEFAULT_REQUEST, LIMITS, clearTopologyCache } from '../../src/build/index.js';
import { serializeSnapshot, loadSnapshot } from '../../src/core/snapshot.js';
import { audit, findCrossings, meshOf, materialId, sameArray } from './build-helpers.js';

const POSES = [
  ['default', {}, {}],
  ['open', { approach: 0 }, {}],
  ['full approach', { approach: 1 }, {}],
  ['curved closed', { approach: 0.75, offset: 0.006, skewDeg: 0.4 }, { kind: 'curved20' }],
  ['taper leak', { taper: 0.012 }, {}],
  ['strong crown, open', { approach: 0.1, crown: 0.04, taper: -0.01 }, { kind: 'curved20' }],
  ['large skew and offset, open', { approach: 0.2, skewDeg: 5, offset: 0.03 }, { kind: 'curved20' }],
  ['unequal segments', { segmentsA: 32, segmentsB: 52, approach: 0.8 }, { kind: 'curved20' }],
  ['coarse', { segmentsA: 8, segmentsB: 12, bandSegments: 4 }, {}],
  ['sampling 2', { segmentsA: 16, segmentsB: 24, sampling: 2 }, { kind: 'curved20' }],
];
const must = (request, fixture) => { const r = build(request, fixture); assert.equal(r.status, 'ok', r.message); return r; };

for (const [name, request, fixture] of POSES) {
  test(`closed genus-1 solid without crossings: ${name}`, () => {
    const { snapshot } = must(request, fixture);
    const a = audit(snapshot);
    assert.deepEqual([a.euler, a.unused, a.unmatched, a.repeated], [0, 0, 0, 0]);
    assert.ok(a.volume > 0.01, `volume ${a.volume}`);
    assert.ok(a.minArea > 1e-6, `smallest triangle ${a.minArea}`);
    assert.ok(a.worstAspect < 16, `aspect ${a.worstAspect}`);
    assert.ok(a.sharpest > -0.5, `fold ${a.sharpest}`);
    assert.deepEqual(findCrossings(snapshot), []);
  });
}

test('seeded mixed requests: every accepted pose is a clean solid, every other one is refused as infeasible', () => {
  let seed = 7, accepted = 0, refused = 0;
  const random = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  const pick = (key, cells) => LIMITS[key].min + LIMITS[key].step * Math.floor(random() * cells);
  while (accepted < 40) {
    const request = { segmentsA: pick('segmentsA', 8), segmentsB: pick('segmentsB', 8), bandSegments: pick('bandSegments', 5) };
    for (const key of ['approach', 'skewDeg', 'taper', 'crown', 'offset']) request[key] = LIMITS[key].min + random() * (LIMITS[key].max - LIMITS[key].min);
    const r = build(request, { kind: random() < 0.5 ? 'flat' : 'curved20' });
    if (!r.ok) { assert.equal(r.status, 'infeasible', r.message); refused++; continue; }
    accepted++;
    const a = audit(r.snapshot), where = JSON.stringify(request);
    assert.deepEqual([a.euler, a.unmatched, a.repeated], [0, 0, 0], where);
    assert.ok(a.volume > 0.01 && a.minArea > 1e-6 && a.sharpest > -0.5, where);
    assert.equal(findCrossings(r.snapshot).length, 0, where);
  }
  assert.ok(refused > 0);
});

test('the crossing check itself sees a planted crossing', () => {
  const { snapshot } = must({ segmentsA: 16, segmentsB: 16, approach: 0.2 }, {});
  const p = snapshot.arrays.positions.data, i = snapshot.arrays.indices.data;
  const t = snapshot.arrays.materialIds.data.indexOf(materialId(snapshot, 'A.band'));
  p[3 * i[3 * t] + 1] = -0.03;
  assert.ok(findCrossings(snapshot).length > 0);
});

test('default mesh size and contact patch', () => {
  const { snapshot, achieved } = must();
  const n = snapshot.arrays.indices.data.length / 3;
  assert.ok(n >= 8000 && n <= 14000, `${n} triangles`);
  assert.equal(achieved.minFrontGap.value, 0);
  const full = must({ approach: 1 }).achieved;
  assert.ok(full.contactWidthMin.value > 0.05, 'six of eight band cells');
  assert.ok(must({ approach: 0 }).achieved.minFrontGap.value > 0.019);
});

test('contact is the literal zero on both sides, with separate vertices and materials', () => {
  for (const kind of ['flat', 'curved20']) {
    const { snapshot } = must({ approach: 0.8 }, { kind });
    const m = meshOf(snapshot), mat = snapshot.arrays.materialIds.data;
    const side = new Map(snapshot.materials.map((x) => [x.id, x.side]));
    const span = new Set(snapshot.seal.surfaceA.concat(snapshot.seal.surfaceB));
    const seen = { A: new Set(), B: new Set() };
    let flatA = 0, flatB = 0;
    for (let t = 0; t < m.count; t++) {
      const s = side.get(mat[t]);
      for (const [, y] of m.corners(t)) {
        assert.ok(!Object.is(y, -0));
        if (s === 'A') assert.ok(y >= 0); else if (s === 'B') assert.ok(y <= 0);
      }
      if (!span.has(mat[t])) continue;
      m.tri(t).forEach((v) => seen[s].add(v));
      if (m.corners(t).every((c) => c[1] === 0)) s === 'A' ? flatA++ : flatB++;
    }
    assert.ok(flatA > 300 && flatB > 300);
    assert.equal([...seen.A].filter((v) => seen.B.has(v)).length, 0);
  }
});

test('protected border never reaches the mating plane in an accepted pose', () => {
  for (const approach of [0.5, 0.7, 0.9, 1]) {
    const { snapshot, achieved } = must({ approach });
    const m = meshOf(snapshot), mat = snapshot.arrays.materialIds.data;
    const border = [materialId(snapshot, 'A.border'), materialId(snapshot, 'B.border')];
    for (let t = 0; t < m.count; t++) if (border.includes(mat[t])) for (const c of m.corners(t)) assert.ok(Math.abs(c[1]) > 1e-3);
    assert.ok(achieved.borderClearance.value > 1e-3);
  }
});

test('rows exist at the ends, quarters and centre of the span on both sides', () => {
  for (const segments of [8, 28, 48]) {
    const { snapshot } = must({ segmentsA: segments, segmentsB: 20 });
    const rest = snapshot.arrays.restCoordinates.data, idx = snapshot.arrays.indices.data, mat = snapshot.arrays.materialIds.data;
    for (const name of ['A.band', 'B.band']) {
      const rows = new Set(), id = materialId(snapshot, name);
      mat.forEach((x, t) => { if (x === id) for (let k = 0; k < 3; k++) rows.add(rest[3 * idx[3 * t + k]]); });
      for (const s of [-0.5, -0.25, 0, 0.25, 0.5]) assert.ok(rows.has(s), `${name} s=${s}`);
    }
  }
});

test('loops follow mesh edges with the declared material on the left', () => {
  const { snapshot } = must({ segmentsA: 16, segmentsB: 24 }, { kind: 'curved20' });
  const m = meshOf(snapshot), left = new Map(), mat = snapshot.arrays.materialIds.data;
  const name = new Map(snapshot.materials.map((x) => [x.id, x.name]));
  for (let t = 0; t < m.count; t++) { const v = m.tri(t); for (let k = 0; k < 3; k++) left.set(`${v[k]},${v[(k + 1) % 3]}`, name.get(mat[t])); }
  const expected = {
    'rim-inside': ['A.inside', 'B.inside', 'post'], 'rim-outside': ['A.outside', 'B.outside', 'post'],
    'seal-outline-A': ['A.band', 'A.border'], 'seal-outline-B': ['B.band', 'B.border'],
    'band-outline-A': ['A.band'], 'band-outline-B': ['B.band'], 'crease-start': ['A.join'], 'crease-end': ['A.join'],
  };
  assert.deepEqual(snapshot.loops.map((l) => l.id).sort(), Object.keys(expected).sort());
  for (const l of snapshot.loops) {
    const n = l.vertices.length;
    assert.equal(new Set(l.vertices).size, n);
    for (let i = 0; i < (l.closed ? n : n - 1); i++) {
      const owner = left.get(`${l.vertices[i]},${l.vertices[(i + 1) % n]}`);
      assert.ok(expected[l.id].includes(owner), `${l.id}: ${owner}`);
    }
  }
});

test('stations sit on the vertex rows and the end planes contain the span end vertices', () => {
  for (const kind of ['flat', 'curved20']) {
    const { snapshot } = must({ segmentsA: 32, segmentsB: 48, offset: 0.004 }, { kind });
    const st = snapshot.seal.stations, m = meshOf(snapshot);
    assert.equal(st.length, 49);
    for (const [station, s] of [[st[0], -0.5], [st.at(-1), 0.5]]) {
      const along = [station.across[2], 0, -station.across[0]];
      const rest = snapshot.arrays.restCoordinates.data;
      const span = new Set(snapshot.loops.filter((l) => l.id.startsWith('seal-outline')).flatMap((l) => l.vertices));
      let n = 0;
      for (const v of span) if (rest[3 * v] === s) {
        const d = m.point(v).map((x, k) => x - station.p[k]);
        assert.ok(Math.abs(d[0] * along[0] + d[2] * along[2]) < 1e-15);
        n++;
      }
      assert.equal(n, 2 * 19);
    }
  }
});

test('curved fixture keeps the reference arc length and the mating plane', () => {
  const flat = must({}, {}).snapshot, curved = must({}, { kind: 'curved20' }).snapshot;
  const a = flat.arrays.positions.data, b = curved.arrays.positions.data;
  for (let v = 1; v < a.length; v += 3) assert.ok(Object.is(a[v], b[v]));
  const st = curved.seal.stations, R = 1 / ((20 * Math.PI) / 180);
  const angle = Math.atan2(st.at(-1).p[0], st.at(-1).p[2] + R) - Math.atan2(st[0].p[0], st[0].p[2] + R);
  assert.ok(Math.abs(angle * R - 1) < 1e-14);
});

test('build is deterministic, with or without a cached topology', () => {
  const request = { approach: 0.63, taper: 0.004, skewDeg: 0.5, segmentsB: 40 };
  const first = JSON.stringify(serializeSnapshot(must(request, { kind: 'curved20' }).snapshot));
  const second = JSON.stringify(serializeSnapshot(must(request, { kind: 'curved20' }).snapshot));
  clearTopologyCache();
  assert.equal(first, second);
  assert.equal(first, JSON.stringify(serializeSnapshot(must(request, { kind: 'curved20' }).snapshot)));
  assert.equal(JSON.stringify(serializeSnapshot(loadSnapshot(first))), first);
});

test('editing a returned snapshot does not reach the next build', () => {
  const one = must().snapshot, before = one.arrays.indices.data[0];
  one.arrays.indices.data[0] = 77; one.arrays.restCoordinates.data[0] = 9; one.loops[0].vertices[0] = 5; one.materials[0].id = 99;
  const two = must().snapshot;
  assert.equal(two.arrays.indices.data[0], before);
  assert.notEqual(two.arrays.restCoordinates.data[0], 9);
  assert.equal(two.materials[0].id, 1);
});

test('scale multiplies every length and nothing else', () => {
  const request = { approach: 0.8, taper: 0.002, offset: 0.004 };
  const a = must(request, { kind: 'curved20' }), b = must(request, { kind: 'curved20', scale: 100 });
  const p = a.snapshot.arrays.positions.data, q = b.snapshot.arrays.positions.data;
  for (let i = 0; i < p.length; i++) assert.ok(Math.abs(q[i] - 100 * p[i]) < 1e-13 * 100);
  assert.equal(b.snapshot.referenceHalfWidth, 50);
  assert.ok(sameArray(a.snapshot.arrays.indices.data, b.snapshot.arrays.indices.data));
  assert.ok(Math.abs(b.achieved.contactWidthMin.value - 100 * a.achieved.contactWidthMin.value) < 1e-11);
  assert.equal(b.requested.taper.value, 0.002);
  assert.ok(Math.abs(b.requested.taper.scaledValue - 0.2) < 1e-15);
});

test('sampling 2 contains the coarse mesh and names a parent for every triangle', () => {
  const request = { segmentsA: 16, segmentsB: 24 };
  const coarse = must(request).snapshot, fine = must({ ...request, sampling: 2 }).snapshot;
  assert.ok(coarse.arrays.refinementParents.data.every((x) => x === -1));
  assert.equal(fine.arrays.indices.data.length, 4 * coarse.arrays.indices.data.length);
  const key = (s, v) => s.arrays.restCoordinates.data.slice(3 * v, 3 * v + 3).join();
  const fineRest = new Set(Array.from({ length: fine.arrays.anchorIds.data.length }, (_, v) => key(fine, v)));
  const nv = coarse.arrays.anchorIds.data.length;
  for (let v = 0; v < nv; v++) assert.ok(fineRest.has(key(coarse, v)));
  // Four children each, same material, and their corner set covers the three parent corners.
  const children = new Map();
  fine.arrays.refinementParents.data.forEach((p, t) => children.set(p, [...(children.get(p) ?? []), t]));
  coarse.arrays.triangleIds.data.forEach((id, t) => {
    const c = children.get(id);
    assert.equal(c?.length, 4);
    const corners = new Set(c.flatMap((x) => meshOf(fine).tri(x).map((v) => key(fine, v))));
    assert.equal(corners.size, 6);
    for (const v of meshOf(coarse).tri(t)) assert.ok(corners.has(key(coarse, v)));
    for (const x of c) assert.equal(fine.arrays.materialIds.data[x], coarse.arrays.materialIds.data[t]);
  });
});

test('IDs are unique, and side A keeps its own when only side B is re-segmented', () => {
  const one = must().snapshot, two = must({ segmentsB: 64 }).snapshot;
  for (const s of [one, two]) for (const name of ['anchorIds', 'triangleIds']) assert.equal(new Set(s.arrays[name].data).size, s.arrays[name].data.length);
  const bandA = (s) => [...s.arrays.triangleIds.data].filter((_, t) => s.arrays.materialIds.data[t] === materialId(s, 'A.band'));
  assert.deepEqual(bandA(one), bandA(two));
});

test('requests outside the feasible set are refused with a code, never clamped', () => {
  const cases = [
    [{ approach: 1.01 }, {}, 'infeasible', 'out-of-range'], [{ segmentsA: 50 }, {}, 'infeasible', 'off-step'],
    [{ bandSegments: 7 }, {}, 'infeasible', 'off-step'], [{ sampling: 3 }, {}, 'infeasible', 'out-of-range'],
    [{ approach: 1, taper: 0.02 }, {}, 'infeasible', 'over-compression'], [{ approach: 1, crown: 0.03 }, {}, 'infeasible', 'over-compression'],
    [{ offset: 0.03 }, {}, 'infeasible', 'patch-over-border'], [{ approach: 0, offset: 0.09 }, {}, 'infeasible', 'bands-miss'],
    [{ aproach: 0.5 }, {}, 'infeasible', 'unknown-parameter'], [{}, { kind: 'torus' }, 'infeasible', 'unknown-fixture'],
    [{}, { scale: 0 }, 'infeasible', 'out-of-range'], [{ taper: NaN }, {}, 'numerical-failure', 'non-finite-input'],
    [{ crown: Infinity }, {}, 'numerical-failure', 'non-finite-input'], [{ approach: '0.5' }, {}, 'numerical-failure', 'non-finite-input'],
    [{ approach: undefined }, {}, 'numerical-failure', 'non-finite-input'], [{}, { scale: NaN }, 'numerical-failure', 'non-finite-input'],
    [null, {}, 'infeasible', 'bad-request'],
  ];
  for (const [request, fixture, status, code] of cases) {
    const r = build(request, fixture);
    assert.deepEqual([r.ok, r.status, r.code, r.snapshot, r.achieved], [false, status, code, null, null], JSON.stringify(request));
    assert.ok(r.message.length > 10);
  }
  assert.equal(build({ approach: 1.01 }).requested.approach.value, 1.01);
  assert.equal(must({ approach: 0, taper: 0.04 }).achieved.minFrontGap.value, 0, 'an open end is a valid pose');
});

test('achieved values follow the finished mesh', () => {
  const r = must({ approach: 0.2, taper: 0.006, crown: 0.003, offset: 0.01, skewDeg: 2 }, { kind: 'curved20', scale: 10 }).achieved;
  const near = (x, want, eps = 1e-12) => assert.ok(Math.abs(x.value - want) < eps, `${x.label}: ${x.value} vs ${want}`);
  near(r.taper, 0.06); near(r.crown, 0.03); near(r.skewDeg, 2); near(r.lateralShiftCentre, 0.1);
  assert.ok(r.gapEnd.value > r.gapStart.value);
  for (const [key, x] of Object.entries(r)) assert.ok(x.label && x.unit, key);
  // A mesh moved after the build must not leak into, or be hidden by, the request echo.
  assert.equal(must().requested.approach.unit, '');
});

test('101-value sweeps forward and back give the same bits for each scalar', () => {
  const base = { segmentsA: 16, segmentsB: 20 };
  for (const kind of ['flat', 'curved20']) for (const key of ['approach', 'skewDeg', 'taper', 'crown', 'offset']) {
    const { min, max } = LIMITS[key], forward = [];
    const run = (i) => build({ ...base, [key]: min + ((max - min) * i) / 100 }, { kind });
    for (let i = 0; i <= 100; i++) forward.push(run(i));
    for (let i = 100; i >= 0; i--) {
      const r = run(i), f = forward[i];
      assert.deepEqual([r.status, r.code], [f.status, f.code]);
      if (r.ok) assert.ok(sameArray(r.snapshot.arrays.positions.data, f.snapshot.arrays.positions.data));
      else assert.equal(r.status, 'infeasible', r.message);
    }
    assert.ok(forward.some((r) => r.ok), key);
  }
});

test('gap closes monotonically with approach, first contact at 0.5 for an aligned seam', () => {
  let last = Infinity;
  for (let i = 0; i <= 100; i++) {
    const gap = must({ approach: i / 100 }).achieved.minFrontGap.value;
    assert.ok(gap <= last);
    assert.equal(gap === 0, i >= 50, `approach ${i / 100}: ${gap}`);
    last = gap;
  }
});

test('defaults are inside their limits', () => {
  for (const [key, v] of Object.entries(DEFAULT_REQUEST)) assert.ok(v >= LIMITS[key].min && v <= LIMITS[key].max && LIMITS[key].label && LIMITS[key].description);
});
