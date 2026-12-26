// Checks the transfer meshes with exact integer arithmetic. The inspector is not involved.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { loadSnapshot, serializeSnapshot } from '../../src/core/snapshot.js';
import { generateTransfer, expectedCases, SHAPE } from '../../transfer/generate-transfer.mjs';
import { read, topology, volume, piercings, clip, mergeIntervals, cross, dot, sub } from './fixtures-geometry.js';

const LIP_A = 71, LIP_B = 23;
const cases = expectedCases();
const folder = new URL('../../examples/transfer/', import.meta.url);
const meshes = new Map();
const get = ({ file, parameters }) => {
  if (!meshes.has(file)) { const { snapshot } = generateTransfer(parameters); meshes.set(file, { snapshot, mesh: read(snapshot) }); }
  return meshes.get(file);
};

// Coordinates are multiples of 2^-48 (scale 1), so this conversion is exact and throws otherwise.
const toInt = (p, scale) => p.map((x) => BigInt(x * 2 ** (scale === 1 ? 48 : 41)));
function orient(a, b, c, d) {
  const u = b.map((x, i) => x - a[i]), v = c.map((x, i) => x - a[i]), w = d.map((x, i) => x - a[i]);
  return u[0] * (v[1] * w[2] - v[2] * w[1]) - u[1] * (v[0] * w[2] - v[2] * w[0]) + u[2] * (v[0] * w[1] - v[1] * w[0]);
}

/** Exactly coplanar, opposing, overlapping lip triangles, with the overlap polygon in 3D. */
function contacts(mesh, scale) {
  const pick = (m) => mesh.tris.filter((t) => t.m === m).map((t) => ({ ...t, I: t.P.map((p) => toInt(p, scale)), lo: [0, 1, 2].map((k) => Math.min(...t.P.map((p) => p[k]))), hi: [0, 1, 2].map((k) => Math.max(...t.P.map((p) => p[k]))) }));
  const A = pick(LIP_A), B = pick(LIP_B), out = [];
  for (const a of A) for (const b of B) {
    if ([0, 1, 2].some((k) => a.lo[k] > b.hi[k] || b.lo[k] > a.hi[k])) continue;
    if (dot(a.n, b.n) >= 0 || b.I.some((p) => orient(...a.I, p) !== 0n)) continue;
    const n = a.n.map((x) => x / Math.hypot(...a.n));
    const e = sub(a.P[1], a.P[0]).map((x, _, v) => x / Math.hypot(...v)), f = cross(n, e);
    const flat = (P) => P.map((p) => [dot(sub(p, a.P[0]), e), dot(sub(p, a.P[0]), f)]);
    const poly = clip(flat(a.P), flat(b.P));
    let area = 0;
    for (let i = 1; i + 1 < poly.length; i++) area += Math.abs((poly[i][0] - poly[0][0]) * (poly[i + 1][1] - poly[0][1]) - (poly[i][1] - poly[0][1]) * (poly[i + 1][0] - poly[0][0])) / 2;
    if (area > 1e-12 * scale * scale) out.push({ a, b, area, points: poly.map(([x, y]) => a.P[0].map((c, i) => c + x * e[i] + y * f[i])) });
  }
  return out;
}

/** Seam coordinate by the contract's formula between station planes. */
function seam(stations) {
  const at = [0];
  for (let i = 1; i < stations.length; i++) at.push(at[i - 1] + Math.hypot(...sub(stations[i].p, stations[i - 1].p)));
  const planes = stations.map((st, i) => {
    const m = cross(st.across, st.normal), next = stations[i + 1] ?? st, prev = stations[i + 1] ? st : stations[i - 1];
    return { p: st.p, m: dot(m, sub(next.p, prev.p)) < 0 ? m.map((x) => -x) : m };
  });
  const height = (i, x) => dot(sub(x, planes[i].p), planes[i].m);
  return {
    length: at[at.length - 1],
    of(x) {
      let best = null;
      for (let i = 0; i + 1 < planes.length; i++) {
        const a = height(i, x), b = height(i + 1, x);
        const s = at[i] + (at[i + 1] - at[i]) * (a / (a - b));
        const far = Math.hypot(...sub(x, stations[i].p));
        if (a >= -1e-9 && b <= 1e-9 && (!best || far < best.far)) best = { s, far };
      }
      return best?.s;
    },
  };
}

test('files on disk equal a fresh run of the generator', () => {
  const stored = JSON.parse(readFileSync(new URL('expected.json', folder), 'utf8'));
  assert.deepEqual(stored.cases, JSON.parse(JSON.stringify(cases)));
  for (const c of cases) {
    const text = readFileSync(new URL(c.file, folder), 'utf8');
    assert.deepEqual(JSON.parse(text), JSON.parse(JSON.stringify(serializeSnapshot(get(c).snapshot))), c.file);
    assert.ok(loadSnapshot(text));
  }
});

test('two closed solids, no shared vertices, normals outwards', () => {
  for (const c of cases) {
    const { mesh } = get(c), t = topology(mesh);
    assert.deepEqual({ ...t }, { boundary: 0, nonManifold: 0, inconsistent: 0, components: 2, unused: 0, degenerate: 0 }, c.id);
    const lid = new Set([71, 64, 58, 59, 90, 45]);
    assert.ok(volume(mesh.tris.filter((x) => lid.has(x.m))) > 0.05 && volume(mesh.tris.filter((x) => !lid.has(x.m))) > 0.05);
  }
});

test('contact, defect range and route follow from exact coplanarity', () => {
  for (const c of cases.filter((x) => !x.policy)) {
    const { snapshot, mesh } = get(c), { scale } = c.parameters;
    const found = contacts(mesh, scale);
    const { of, length } = seam(snapshot.seal.stations);
    const spans = mergeIntervals(found.map(({ points }) => { const s = points.map(of); assert.ok(s.every(Number.isFinite)); return [Math.min(...s), Math.max(...s)]; }), 1e-6 * scale);
    assert.ok(spans[0][0] < 1e-9 * scale && spans[spans.length - 1][1] > length - 1e-9 * scale, `${c.id} ends`);

    // Every lip triangle of A is either covered completely or not at all.
    const cover = new Map();
    for (const { a, area } of found) cover.set(a.i, (cover.get(a.i) ?? 0) + area);
    for (const [i, area] of cover) assert.ok(Math.abs(area / (Math.hypot(...mesh.tris[i].n) / 2) - 1) < 1e-6, `${c.id} triangle ${i}`);

    const { defect } = c.expected;
    if (!defect) { assert.equal(spans.length, 1, c.id); } else {
      assert.equal(spans.length, 2, `${c.id} ${JSON.stringify(spans)}`);
      assert.ok(Math.abs(spans[0][1] - defect.s[0]) < defect.tol && Math.abs(spans[1][0] - defect.s[1]) < defect.tol, `${c.id} ${spans[0][1]} ${spans[1][0]} vs ${defect.s}`);
    }
    // Walk over free triangles of side A from the inner to the outer flank.
    const seal = new Set(snapshot.seal.surfaceA), byEdge = new Map();
    for (const t of mesh.tris) for (let k = 0; k < 3; k++) {
      const key = [t.v[k], t.v[(k + 1) % 3]].sort().join();
      byEdge.set(key, [...(byEdge.get(key) ?? []), t]);
    }
    const next = (t) => [0, 1, 2].flatMap((k) => byEdge.get([t.v[k], t.v[(k + 1) % 3]].sort().join())).filter((x) => x !== t);
    const free = (t) => seal.has(t.m) && !cover.has(t.i);
    const queue = mesh.tris.filter((t) => free(t) && next(t).some((x) => x.m === 58)), seen = new Set(queue);
    let leaks = false;
    while (queue.length) {
      const t = queue.pop();
      for (const x of next(t)) { if (x.m === 59) leaks = true; if (free(x) && !seen.has(x)) { seen.add(x); queue.push(x); } }
    }
    assert.equal(leaks, c.id !== 'corner-closed', `${c.id} route`);
  }
});

test('only the crossing variant cuts through the other side, and only in the corner', () => {
  for (const c of cases) {
    const { mesh, snapshot } = get(c);
    const hits = piercings(mesh, 1e-9 * c.parameters.scale);
    assert.equal(hits.length > 0, c.id === 'corner-crossing', c.id);
    const { of } = seam(snapshot.seal.stations);
    for (const [i, j] of hits) {
      const lid = [i, j].map((k) => mesh.tris[k]).find((t) => t.m === LIP_A);
      const { s, tol } = c.expected.defect;
      for (const p of lid.P) assert.ok(of(p) > s[0] - tol && of(p) < s[1] + tol, `${of(p)}`);
    }
  }
});

test('the sheet is curved, the two sides are cut differently, the slit is much narrower than the mesh', () => {
  const { mesh } = get(cases[0]);
  const normals = mesh.tris.filter((t) => t.m === LIP_B).map((t) => t.n.map((x) => x / Math.hypot(...t.n)));
  assert.ok(normals.some((a) => normals.some((b) => dot(a, b) < Math.cos((15 * Math.PI) / 180))), 'lip normals spread by more than 15 degrees');
  const keys = (m) => new Set(mesh.tris.filter((t) => t.m === m).map((t) => t.P.map((p) => p.join()).sort().join('|')));
  const a = keys(LIP_A), b = keys(LIP_B), same = [...a].filter((k) => b.has(k)).length;
  assert.ok(same < 0.6 * Math.min(a.size, b.size), `${same} of ${a.size}/${b.size} triangles coincide as a whole`);
  const { width } = cases.find((c) => c.id === 'corner-defect').expected.defect;
  assert.ok(width < SHAPE.spacing / 4 && width > 100 * 5e-6);
});

test('hairline gap is positive and below the measurement uncertainty', () => {
  const closed = get(cases[0]).snapshot.arrays.positions.data;
  const open = get(cases.find((c) => c.id === 'corner-hairline')).snapshot.arrays.positions.data;
  const moved = [];
  for (let i = 0; i < closed.length; i += 3) { const d = Math.hypot(...[0, 1, 2].map((k) => open[i + k] - closed[i + k])); if (d) moved.push(d); }
  assert.ok(moved.length > 10);
  assert.ok(moved.every((d) => d > 1e-7 && d < 5.1e-7), `${Math.min(...moved)} ${Math.max(...moved)}`);
});
