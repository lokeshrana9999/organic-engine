import test from 'node:test';
import assert from 'node:assert/strict';
import * as core from '../../src/core/index.js';
import { D, sheet, scene, near, fixtureFile, octahedron } from './helpers.mjs';

const setup = (fx, level = 3) => { const topo = core.importFixture(fx).topology, surface = core.createSurface(topo); return { topo, surface, support: core.createSupport(surface, level) }; };
const anchors = function* (topo, n, grid = 16) { let k = 0; for (let f = 0; f < topo.nF; f++) for (let i = 0; i <= grid; i++) for (let j = 0; i + j <= grid; j++) if (k++ % n === 0) yield { face: f, bary: [D - (i + j) * D / grid, i * D / grid, j * D / grid] }; };

test('flat sheet: distance equals the planar distance to the path, whatever the triangulation', () => {
  const { topo, surface, support } = setup(sheet(5, 4, (i, j) => [i * 0.3 + 0.02 * j, j * 0.25, 0]));
  const at = (face, bary) => ({ face, bary }), a = at(3, [0.2, 0.5, 0.3]), b = at(30, [0.6, 0.1, 0.3]);
  const P = (q) => surface.evaluate({ face: q.face, bary: q.bary.map((x) => Math.round(x * D)) }).p, pa = support.toPoint(...Object.values(support.locate(a.face, a.bary))), pb = support.toPoint(...Object.values(support.locate(b.face, b.bary)));
  const f = core.distanceField(support, [a, b], { reach: 0.4 });
  const L = Math.hypot(pb[0] - pa[0], pb[1] - pa[1]);
  assert.ok(Math.abs(f.length - L) < 1e-10); assert.ok(P(a));
  let n = 0, worst = 0;
  for (const q of anchors(topo, 3)) {
    const p = surface.evaluate(q).p, t = Math.max(0, Math.min(1, ((p[0] - pa[0]) * (pb[0] - pa[0]) + (p[1] - pa[1]) * (pb[1] - pa[1])) / L / L));
    const d = Math.hypot(p[0] - pa[0] - t * (pb[0] - pa[0]), p[1] - pa[1] - t * (pb[1] - pa[1])), g = f.distance(q);
    if (d < 0.399) { n++; worst = Math.max(worst, Math.abs(g - d)); } else if (d > 0.401) assert.equal(g, Infinity);
  }
  assert.ok(n > 500); assert.ok(worst < 1e-9, `worst ${worst}`);
});

// Hairpin strip without any bow: developable, so the distance is known exactly from the arc length of its profile.
const hairpin = () => {
  const prof = [[0, 0.06], [0.2, 0.06], [0.4, 0.06], [0.55, 0.06]];
  for (let k = 0; k <= 5; k++) { const t = Math.PI / 2 - k * Math.PI / 5; prof.push([0.65 + 0.064 * Math.cos(t), 0.064 * Math.sin(t)]); }
  prof.push([0.55, -0.06], [0.4, -0.06], [0.2, -0.06], [0, -0.06]);
  return sheet(prof.length - 1, 4, (i, j) => [prof[i][0], j * 0.2, prof[i][1]]);
};
test('fold: distance follows the bend, not the gap', () => {
  const { topo, surface, support } = setup(hairpin());
  // arc length along the profile, integrated finely on the limit surface at y = 0.4
  const row = 2, nu = 13, prof = [];
  for (let i = 0; i < nu; i++) for (let k = 0; k < 256; k++) prof.push(surface.evaluate({ face: 2 * (row * nu + i), bary: [D - k * 32, k * 32, 0] }).p);
  const s = [0]; for (let i = 1; i < prof.length; i++) s.push(s[i - 1] + Math.hypot(prof[i][0] - prof[i - 1][0], prof[i][2] - prof[i - 1][2]));
  const src = 3 * 256 + 100, a = { face: 2 * (row * nu + 3), bary: [1 - 100 / 256, 100 / 256, 0] };
  const f = core.distanceField(support, [a], { reach: 0.35 });
  let worst = 0, behind = 0;
  for (let i = 0; i < prof.length; i += 16) {
    const q = { face: 2 * (row * nu + Math.floor(i / 256)), bary: [D - (i % 256) * 32, (i % 256) * 32, 0] }, want = Math.abs(s[i] - s[src]);
    if (want < 0.34) worst = Math.max(worst, Math.abs(f.distance(q) - want));
    if (prof[i][2] < -0.05 && want < 0.34) behind++;
    // the point straight behind the source is 0.12 du away through the air but far along the clay
    if (want > 0.36) assert.equal(f.distance(q), Infinity);
  }
  assert.ok(behind >= 3); assert.ok(worst < 2e-3, `worst ${worst}`);
});

test('distance is continuous across support faces', () => {
  // On doubly curved clay the unfolding depends slightly on its route; bound the resulting jump in du.
  const { topo, support } = setup(scene), s = core.presets.groove.strokes[0];
  const f = core.distanceField(support, s.points, { reach: s.radius * 1.2, cornerRadius: s.cornerRadius, spacing: s.spacing });
  let worst = 0, n = 0;
  for (let r = 0; r < 96; r++) for (const c of [1000, 3500]) {
    let p0 = null, p1 = null;
    for (let t = 0; t <= D - c; t += 4) {
      const d = f.distance({ face: r, bary: [c, t, D - c - t] });
      if (d < 0.004 || d > s.radius) { p0 = p1 = null; continue; }
      if (p1 !== null) { worst = Math.max(worst, Math.abs(d - 2 * p0 + p1)); n++; }
      p1 = p0; p0 = d;
    }
  }
  assert.ok(n > 5000); assert.ok(worst < 1.2e-5, `second difference ${worst}`);
  assert.ok(topo.nF === 262);
});

test('paths: closed surfaces, gaps and borders', () => {
  const { support } = setup(scene), panel = near(scene, [0, 0, 0.2], 2), fold = near(scene, [2, 0.8, 0.06], 3);
  const gap = core.tracePath(support, panel, fold);
  assert.equal(gap.status, 'infeasible'); assert.equal(gap.code, 'path-crosses-components');
  const ok = core.tracePath(support, near(scene, [-2, 0, 0]), panel);
  assert.equal(ok.status, 'ok'); assert.ok(ok.length > 2 && ok.length < 2.1);
  // an L-shaped sheet: the straight line would cut the notch
  const L = sheet(4, 4, (i, j) => [i, j, 0]); L.faces = L.faces.filter((_, k) => !(k % 4 >= 2 && k >= 8)); L.corners = [];
  const used = new Set(L.faces.flat()), map = new Map([...used].sort((a, b) => a - b).map((v, i) => [v, i])); L.vertices = L.vertices.filter((_, v) => used.has(v)); L.faces = L.faces.map((f) => f.map((v) => map.get(v)));
  const s2 = setup(L).support, r = core.tracePath(s2, { face: 7, bary: [0.3, 0.3, 0.4] }, { face: 2 * (L.faces.length - 1) + 1, bary: [0.3, 0.3, 0.4] });
  assert.equal(r.status, 'infeasible'); assert.equal(r.code, 'path-leaves-surface'); assert.equal(r.witnesses.length, 1);
  const o = setup(octahedron, 4).support, across = core.tracePath(o, { face: 0, bary: [0.3, 0.3, 0.4] }, { face: 6, bary: [0.3, 0.3, 0.4] });
  assert.equal(across.status, 'ok');
  const sl = setup(fixtureFile('transfer-sleeve.json')).support, seam = core.tracePath(sl, { face: 0, bary: [0.4, 0.3, 0.3] }, { face: 40, bary: [0.4, 0.3, 0.3] });
  assert.equal(seam.status, 'ok');
});

test('reach holds on the doubly curved bend', () => {
  // This vertex is 0.30233 du from the source by a path pulled tight on the level 5 triangles (scripts/verify/reach.mjs).
  const r = core.build({ ...core.defaultRequest(scene), strokes: [{ id: 'b', kind: 'stamp', stamp: 'dimple', points: [near(scene, [2.39, 0.825, 0.5])], radius: 0.3, strength: 0.012, falloff: 1, spacing: 0.1 }] }, scene);
  const m = r.meshes.eval, v = m.anchorId.indexOf(9357676939);
  assert.ok(v >= 0); assert.ok(m.height.some((h) => h !== 0)); assert.equal(m.height[v], 0);
});

test('a short step between two points on the edge of a support cell closes', () => {
  // Pointer samples can land exactly on an edge, one step apart. The path used to leave through that edge and get lost.
  const { support } = setup(scene), step = 1e-6;
  for (let face = 0; face < 60; face++) for (const b of [[7 / 24, 2 / 24, 15 / 24], [5 / 24, 4 / 24, 15 / 24], [0.5, 0.25, 0.25], [0.375, 0, 0.625]]) {
    const to = [b[0] - step, b[1] + step, b[2]], r = core.tracePath(support, { face, bary: b }, { face, bary: to });
    assert.equal(r.status, 'ok', `${face} ${b}: ${r.message}`);
    const back = core.tracePath(support, { face, bary: to }, { face, bary: b });
    assert.equal(back.status, 'ok'); assert.ok(Math.abs(back.length - r.length) < 1e-12);
  }
});
