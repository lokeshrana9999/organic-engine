import test from 'node:test';
import assert from 'node:assert/strict';
import * as core from '../../src/core/index.js';
import { D, scene, octahedron, tetrahedron, fan, fixtureFile, dist, vec } from './helpers.mjs';

const fixtures = { scene, octahedron, tetrahedron, fan, sleeve: fixtureFile('transfer-sleeve.json') };

// Independent global Loop subdivision straight from the rules, keyed by dyadic anchors of the root faces.
function denseLoop(topo, levels) {
  let P = Array.from({ length: topo.nV }, (_, v) => vec(topo.pos, v)), F = [], tag = Array.from(topo.isCorner);
  for (let f = 0; f < topo.nF; f++) F.push({ v: [0, 1, 2].map((c) => topo.tri[3 * f + c]), root: f, b: [[D, 0, 0], [0, D, 0], [0, 0, D]] });
  for (let l = 0; l < levels; l++) {
    const edges = new Map(), key = (a, b) => (a < b ? `${a},${b}` : `${b},${a}`), nb = P.map(() => new Set()), rim = P.map(() => []);
    for (const t of F) for (let k = 0; k < 3; k++) {
      const a = t.v[k], b = t.v[(k + 1) % 3], c = t.v[(k + 2) % 3], e = edges.get(key(a, b)) ?? { a, b, opp: [] };
      e.opp.push(c); edges.set(key(a, b), e); nb[a].add(b); nb[b].add(a);
    }
    for (const e of edges.values()) if (e.opp.length === 1) { rim[e.a].push(e.b); rim[e.b].push(e.a); }
    const Q = P.map((p, v) => {
      if (tag[v]) return p;
      if (rim[v].length) return p.map((x, c) => 0.75 * x + 0.125 * (P[rim[v][0]][c] + P[rim[v][1]][c]));
      const n = nb[v].size, w = (0.625 - (0.375 + 0.25 * Math.cos(2 * Math.PI / n)) ** 2) / n;
      return p.map((x, c) => (1 - n * w) * x + w * [...nb[v]].reduce((s, u) => s + P[u][c], 0));
    });
    for (const e of edges.values()) {
      e.i = Q.length;
      Q.push(P[e.a].map((x, c) => (e.opp.length === 1 ? 0.5 * (x + P[e.b][c]) : 0.375 * (x + P[e.b][c]) + 0.125 * (P[e.opp[0]][c] + P[e.opp[1]][c]))));
    }
    const G = [];
    for (const t of F) {
      const m = [0, 1, 2].map((k) => edges.get(key(t.v[k], t.v[(k + 1) % 3])).i), h = [0, 1, 2].map((k) => t.b[k].map((x, c) => (x + t.b[(k + 1) % 3][c]) / 2));
      for (let k = 0; k < 3; k++) G.push({ v: [t.v[k], m[k], m[(k + 2) % 3]], root: t.root, b: [t.b[k], h[k], h[(k + 2) % 3]] });
      G.push({ v: m, root: t.root, b: h });
    }
    P = Q; F = G; tag = P.map((_, v) => tag[v] ?? 0);
  }
  return { P, F };
}

for (const [name, fx] of Object.entries(fixtures)) {
  test(`limit positions are what repeated subdivision converges to: ${name}`, () => {
    const topo = core.importFixture(fx).topology, S = core.createSurface(topo);
    const small = topo.nF > 20;
    const err = (levels) => {
      const { P, F } = denseLoop(topo, levels), step = D / 2;
      let worst = 0, n = 0;
      // compare only level <= 1 anchors: the same points at every depth
      for (const t of F) for (let k = 0; k < 3; k++) if (t.b[k].every((x) => x % step === 0)) { worst = Math.max(worst, dist(P[t.v[k]], S.evaluate({ face: t.root, bary: t.b[k] }).p)); n++; }
      assert.ok(n > 0);
      return worst;
    };
    const [a, b] = small ? [err(2), err(4)] : [err(4), err(6)];
    // second-order convergence would be exactly 16 over two levels at regular points; irregular ones are a little slower
    assert.ok(b < a / 6 && b < 1e-2, `level errors ${a} -> ${b}`);
  });

  test(`normals match finite differences of the surface: ${name}`, () => {
    const topo = core.importFixture(fx).topology, S = core.createSurface(topo);
    const angle = (f, b, h) => {
      const e = S.evaluate({ face: f, bary: b });
      // chords inside this root, so borders and corners are one-sided
      const c = b.indexOf(Math.max(...b)), n = (c + 1) % 3, p = (c + 2) % 3, q1 = [...b], q2 = [...b];
      q1[c] -= h; q1[n] += h; q2[c] -= h; q2[p] += h;
      const u = S.evaluate({ face: f, bary: q1 }).p.map((x, i) => x - e.p[i]), v = S.evaluate({ face: f, bary: q2 }).p.map((x, i) => x - e.p[i]);
      const m = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]], l = Math.hypot(...m);
      return Math.acos(Math.min(1, (m[0] * e.n[0] + m[1] * e.n[1] + m[2] * e.n[2]) / l)) * 180 / Math.PI;
    };
    for (let f = 0; f < topo.nF; f += Math.max(1, Math.floor(topo.nF / 40))) for (const b of [[2048, 2048, 4096], [4096, 4096, 0], [1024, 5120, 2048], [8000, 100, 92], [D, 0, 0], [0, D, 0]]) {
      const c = b.indexOf(D), v = c < 0 ? -1 : topo.tri[3 * f + c], a = angle(f, b, 2);
      // At untagged border vertices with four or more faces two subdivision modes shrink almost alike (ratio about 0.9
      // per halving), so chords turn into the tangent plane very slowly. There we test for convergence, not for an angle.
      if (v >= 0 && topo.isBorder[v] && topo.rings[v].ring.length > 4) assert.ok(angle(f, b, 1) < 0.8 * angle(f, b, 8), `no convergence at vertex ${v}, face ${f}`);
      else assert.ok(a < 1, `face ${f} bary ${b}: ${a} deg`);
    }
  });
}

test('uniform and adaptive meshes agree bit for bit at shared anchors', () => {
  const topo = core.importFixture(scene).topology, S = core.createSurface(topo);
  const ad = core.refineAdaptive({ topology: topo, evaluate: (a) => S.evaluate(a), budget: 9000 }).forest.toMesh();
  const at = new Map(); for (let v = 0; v < ad.anchorId.length; v++) at.set(ad.anchorId[v], v);
  for (const level of [2, 4]) {
    const u = core.subdivideUniform(topo, level);
    let shared = 0;
    for (let v = 0; v < u.anchorId.length; v++) {
      const w = at.get(u.anchorId[v]); if (w === undefined) continue;
      shared++;
      for (let c = 0; c < 3; c++) { assert.equal(u.rest[3 * v + c], ad.rest[3 * w + c]); assert.equal(u.restNormals[3 * v + c], ad.restNormals[3 * w + c]); }
    }
    assert.ok(shared > 500, `${shared} shared anchors`);
  }
});

test('tagged corners interpolate, untagged border vertices follow the cubic rule', () => {
  const topo = core.importFixture(scene).topology, S = core.createSurface(topo);
  let corners = 0;
  for (let v = 0; v < topo.nV; v++) {
    const b = [0, 0, 0]; b[topo.vertCorner[v]] = D;
    const p = S.evaluate({ face: topo.vertFace[v], bary: b }).p, q = vec(topo.pos, v);
    if (topo.isCorner[v]) { corners++; assert.deepEqual(p, q); } else if (topo.isBorder[v]) {
      const r = topo.rings[v].ring, x = vec(topo.pos, r[0]), y = vec(topo.pos, r[r.length - 1]);
      assert.ok(dist(p, q.map((z, c) => (4 * z + x[c] + y[c]) / 6)) < 1e-14);
    }
  }
  assert.equal(corners, 16);
});

test('anchors on shared edges and vertices have one identity', () => {
  const topo = core.importFixture(scene).topology, S = core.createSurface(topo);
  for (let f = 0; f < topo.nF; f++) for (let e = 0; e < 3; e++) {
    const g = topo.adj[3 * f + e]; if (g < 0) continue;
    const ge = topo.adjEdge[3 * f + e], a = [0, 0, 0], b = [0, 0, 0];
    a[e] = 3000; a[(e + 1) % 3] = 5192; b[(ge + 1) % 3] = 3000; b[ge] = 5192;
    const x = S.evaluate({ face: f, bary: a }), y = S.evaluate({ face: g, bary: b });
    assert.deepEqual(x, y); assert.equal(x.anchor.face, Math.min(f, g));
  }
  assert.throws(() => S.evaluate({ face: 0, bary: [1, 2, 3] }), RangeError);
});
