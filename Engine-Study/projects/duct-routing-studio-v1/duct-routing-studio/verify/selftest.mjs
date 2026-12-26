// The measuring tools are tested first, on shapes with known answers.
import * as M from './measure.mjs';
import { recorder } from './recorder.mjs';
import { prng } from './prng.mjs';

/** Tube along `path(s)` with a round section, in the same exported layout as a snapshot mesh. */
export function tube(path, radius, nS, nM, { flip = false } = {}) {
  const X = [], I = [], rest = [], ring = (i, j) => i * nM + (j % nM);
  for (let i = 0; i <= nS; i++) {
    const { p, T, N } = path(i / nS), B = M.cross(T, N);
    for (let j = 0; j < nM; j++) {
      const a = (2 * Math.PI * j) / nM;
      X.push(...M.add(p, M.add(M.scale(N, radius * Math.cos(a)), M.scale(B, radius * Math.sin(a))))); rest.push(i / nS, j / nM);
    }
  }
  for (let i = 0; i < nS; i++) for (let j = 0; j < nM; j++) { const a = ring(i, j), b = ring(i, j + 1), c = ring(i + 1, j + 1), d = ring(i + 1, j); I.push(a, b, c, a, c, d); }
  if (flip) [I[0], I[1]] = [I[1], I[0]];
  const seq = (f) => Uint32Array.from({ length: nM }, (_, j) => f(j));
  return { positions: Float64Array.from(X), indices: Uint32Array.from(I), triangleRegions: new Uint32Array(I.length / 3).fill(1), rest: Float64Array.from(rest),
    boundaryLoops: [{ name: 'inlet', component: 'duct', vertices: seq((j) => ring(0, j)) }, { name: 'outlet', component: 'duct', vertices: seq((j) => ring(nS, (nM - j) % nM)) }], declared: { components: 1, boundaryLoops: 2 } };
}
export const straight = (L, origin = [0, 0, 0]) => (s) => ({ p: M.add(origin, [L * s, 0, 0]), T: [1, 0, 0], N: [0, 0, 1] });
const join = (a, b) => { const n = a.positions.length / 3; return { positions: Float64Array.from([...a.positions, ...b.positions]), indices: Uint32Array.from([...a.indices, ...Array.from(b.indices, (i) => i + n)]), triangleRegions: Uint32Array.from([...a.triangleRegions, ...b.triangleRegions]), boundaryLoops: [] }; };

export function selfTests({ quick }) {
  const r = recorder('measurement self-tests'), rand = prng(20260101);

  // Regular 64-gon prism: perimeter and area are known in closed form.
  const R = 4 / (2 * Math.PI), n = 64, cyl = tube(straight(10), R, 80, n), rings = M.ringsOf(cyl), P = 2 * n * R * Math.sin(Math.PI / n), A = 0.5 * n * R * R * Math.sin((2 * Math.PI) / n);
  r.check('cylinder gives 81 rings', rings.length === 81);
  r.near('cylinder ring perimeter', rings[40].perimeter, P, 1e-12);
  r.near('cylinder ring area', rings[40].area, A, 1e-12);
  r.near('cylinder centreline length', M.polylineLength(M.centreline(rings)), 10, 1e-12);
  r.near('cylinder axial advance', M.axialAdvance(rings).min, 1, 1e-9);
  const cut = M.sectionAt(cyl, [3.33, 0, 0], [1, 0, 0]);
  r.near('square cut perimeter', cut.perimeter, P, 1e-9); r.near('square cut area', cut.area, A, 1e-9);
  const tilt = Math.PI / 5, oblique = M.sectionAt(cyl, [5, 0, 0], [Math.cos(tilt), 0, Math.sin(tilt)]);
  r.near('oblique cut area = A / cos', oblique.area, A / Math.cos(tilt), 1e-9);
  r.check('square cut runs counterclockwise about its plane normal', cut.normal[0] > 0.999);
  const torus = tube((s) => { const a = 1.5 * Math.PI * s; return { p: [3 * Math.cos(a), 3 * Math.sin(a), 0], T: [-Math.sin(a), Math.cos(a), 0], N: [0, 0, 1] }; }, 0.5, 120, 32);
  const twice = M.cutMesh(torus, [0, 0.01, 0], [0, 1, 0]);
  r.check('a plane across a 270 degree elbow gives two loops', twice.loopCount === 2 && twice.openChains === 0, { observed: twice.loopCount });
  r.near('elbow inner advance = 1 - r/R', M.axialAdvance(M.ringsOf(torus)).min, 1 - 0.5 / 3, 2e-3);

  const top = M.auditTopology(cyl);
  r.check('cylinder topology passes, Euler 0', top.ok && top.euler === 0, { observed: top.problems });
  r.check('one flipped triangle is caught', !M.auditTopology(tube(straight(10), R, 8, 16, { flip: true })).ok);
  const wrongLoop = tube(straight(10), R, 8, 16); wrongLoop.boundaryLoops[1].vertices.reverse();
  r.check('a reversed declared loop is caught', M.auditTopology(wrongLoop).problems.some((p) => p.includes('runs against')));
  const hole = tube(straight(10), R, 8, 16); hole.indices = hole.indices.slice(3); hole.triangleRegions = hole.triangleRegions.slice(1);
  r.check('a missing triangle is caught', !M.auditTopology(hole).ok);
  const fan = { positions: Float64Array.from([0, 0, 0, ...Array.from({ length: 64 }, (_, i) => [Math.cos(i / 32 * Math.PI), Math.sin(i / 32 * Math.PI), 0]).flat()]), indices: Uint32Array.from(Array.from({ length: 64 }, (_, i) => [0, 1 + i, 1 + ((i + 1) % 64)]).flat()), triangleRegions: new Uint32Array(64).fill(4) };
  r.check('a fan apex is visible as valence 64', M.triangleQuality(fan).maxValence === 64);

  // Triangle to box: against dense sampling of the triangle with the point distance.
  const sdf = (x, h) => { const o = x.map((v, k) => Math.abs(v) - h[k]), out = Math.hypot(...o.map((v) => Math.max(v, 0))); return out > 0 ? out : Math.max(...o); };
  let worstOut = 0, worstIn = 0, wrongSide = 0, inside = 0;
  const N = quick ? 60 : 120, trials = quick ? 120 : 200;
  for (let q = 0; q < trials; q++) {
    const h = [rand.between(0.2, 1), rand.between(0.2, 1), rand.between(0.2, 1)], c = [0, 1, 2].map(() => rand.between(-1.6, 1.6)), tri = [0, 1, 2].map(() => c.map((v) => v + rand.between(-0.7, 0.7)));
    const exact = M.triangleBoxDistance(tri, h);
    let sampled = Infinity;
    for (let i = 0; i <= N; i++) for (let j = 0; j <= N - i; j++) sampled = Math.min(sampled, sdf([0, 1, 2].map((k) => tri[0][k] + ((tri[1][k] - tri[0][k]) * i + (tri[2][k] - tri[0][k]) * j) / N), h));
    // The distance is 1-Lipschitz, so a sample grid can only be high by at most its spacing.
    const slack = Math.max(M.norm(M.sub(tri[1], tri[0])), M.norm(M.sub(tri[2], tri[0]))) / N;
    if (exact > sampled + 1e-9 || sampled - exact > slack) wrongSide++;
    if (exact > 0) worstOut = Math.max(worstOut, sampled - exact); else { inside++; worstIn = Math.max(worstIn, sampled - exact); }
  }
  r.check(`triangle-box distance agrees with dense sampling on ${trials} random pairs (${inside} intersecting)`, wrongSide === 0 && inside > 10, { observed: { wrongSide, worstOut, worstIn } });
  const box = { center: [5, 0.2, 1.5], size: [1, 1, 0.5], yawDeg: 30 };
  r.near('cylinder to box above it', M.meshBoxDistance(cyl, box).value, 1.25 - R, 1e-9);
  r.near('box yaw turns about +z', M.triangleBoxDistance([[2, 0, 0], [2, 1e-6, 0], [2, 0, 1e-6]].map(M.toBoxFrame({ center: [0, 0, 0], size: [2, 0.2, 1], yawDeg: 90 })), [1, 0.1, 0.5]), 1.9, 1e-5);
  r.check('box inside the tube is seen as enclosed', M.boxInsideDuct(cyl, { center: [5, 0, 0], size: [0.2, 0.2, 0.2] }) === 'enclosed');
  r.check('rod through both open ends is seen', M.boxInsideDuct(cyl, { center: [-8, 0, 0], size: [40, 0.1, 0.1] }) === 'through an open end');
  r.check('box outside the tube is not enclosed', M.boxInsideDuct(cyl, box) === null);

  const cross = (d) => join(cyl, tube((s) => ({ p: [5, d, 10 * s - 5], T: [0, 0, 1], N: [1, 0, 0] }), R, 60, 48));
  r.check('two crossing tubes intersect', M.selfIntersections(cross(0)).count > 100);
  r.check('two separated tubes do not', M.selfIntersections(cross(1.4)).count === 0);
  r.check('a plain cylinder does not', M.selfIntersections(cyl).count === 0);
  const flatPair = [[[0, 0, 0], [1, 0, 0], [0, 1, 0]], [[0.2, 0.2, 0], [1.2, 0.2, 0], [0.2, 1.2, 0]]];
  r.check('coplanar overlap is reported as coplanar', M.triangleTriangle(...flatPair)?.coplanar === true);
  // Broad phase against brute force on a random soup.
  const soup = { positions: Float64Array.from({ length: 9 * 250 }, (_, i) => rand.next() * 0.35 + ((Math.floor(i / 9) * 7919 + (i % 3) * 104729) % 100) / 60), indices: Uint32Array.from({ length: 750 }, (_, i) => i) };
  let brute = 0;
  const tri = (t) => [0, 1, 2].map((k) => M.vertexAt(soup.positions, 3 * t + k));
  for (let a = 0; a < 250; a++) for (let b = a + 1; b < 250; b++) { const h = M.triangleTriangle(tri(a), tri(b)); if (h && !h.coplanar) brute++; }
  r.check('grid search finds the same crossings as brute force', M.selfIntersections(soup).count === brute && brute > 50, { observed: M.selfIntersections(soup).count, expected: brute });
  return r;
}
