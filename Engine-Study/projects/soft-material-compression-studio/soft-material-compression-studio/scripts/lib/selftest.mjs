// The checkers must catch known-bad input and leave good input alone before their verdicts count.
import * as G from './geometry.mjs';
import { audit } from './audit.mjs';
import { evaluate, defaultRequest } from './run.mjs';
import { seeded } from './random.mjs';

function box([x0, y0, z0], [x1, y1, z1]) {
  return {
    p: [x0, y0, z0, x1, y0, z0, x1, y1, z0, x0, y1, z0, x0, y0, z1, x1, y0, z1, x1, y1, z1, x0, y1, z1],
    t: [0, 2, 1, 0, 3, 2, 4, 5, 6, 4, 6, 7, 0, 1, 5, 0, 5, 4, 1, 2, 6, 1, 6, 5, 2, 3, 7, 2, 7, 6, 3, 0, 4, 3, 4, 7],
  };
}
const join = (a, b) => ({ p: [...a.p, ...b.p], t: [...a.t, ...b.t.map((i) => i + a.p.length / 3)] });

/** Slow reference for the crossing test: does any edge of one triangle pass through the other? */
function pierces(A, B) {
  const sub = (a, b) => a.map((v, i) => v - b[i]), cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]], dot = (a, b) => a.reduce((s, v, i) => s + v * b[i], 0);
  const vol = (a, b, c, d) => dot(cross(sub(b, a), sub(c, a)), sub(d, a));
  const through = (p, q, T) => {
    if (vol(...T, p) * vol(...T, q) >= 0) return false;
    const s = [0, 1, 2].map((k) => Math.sign(vol(p, q, T[k], T[(k + 1) % 3])));
    return s[0] === s[1] && s[1] === s[2] && s[0] !== 0;
  };
  return [0, 1, 2].some((k) => through(A[k], A[(k + 1) % 3], B) || through(B[k], B[(k + 1) % 3], A));
}

export function selftest() {
  const tests = [];
  const test = (name, ok, detail = '') => tests.push({ name, ok: Boolean(ok), detail: String(detail) });
  const near = (a, b, e = 1e-9) => Math.abs(a - b) <= e;

  const cube = box([0, 0, 0], [4, 3, 2]);
  test('box volume 24 by tetrahedra', near(G.tetraVolume(cube.p, cube.t), 24));
  test('box volume by oblique cuts', near(G.integrateSections(cube.p, cube.t, [1, 0.4, 0.7], 400).volume, 24, 0.01), G.integrateSections(cube.p, cube.t, [1, 0.4, 0.7], 400).volume);
  test('box cross-section areas 6, 8, 12', near(G.loopsArea(G.slice(cube.p, cube.t, 'x', 1.3).loops), 6) && near(G.loopsArea(G.slice(cube.p, cube.t, 'y', 1.3).loops), 8) && near(G.loopsArea(G.slice(cube.p, cube.t, 'z', 1.3).loops), 12));
  test('volume beyond a plane', near(G.volumeBeyond(cube.p, cube.t, 0, 3, 1), 6) && near(G.volumeBeyond(cube.p, cube.t, 1, 1, -1), 8));
  test('clean box passes every surface check', G.topology(cube.p, cube.t).ok && G.crossings(cube.p, cube.t).count === 0 && G.buriedFaces(cube.p, cube.t).length === 0);
  const hollow = join(cube, { p: box([1, 1, 0.5], [2, 2, 1]).p, t: box([1, 1, 0.5], [2, 2, 1]).t.map((v, i, t) => t[i - (i % 3) + [0, 2, 1][i % 3]]) });
  test('box with a cavity: volume 23.5, no buried face', near(G.tetraVolume(hollow.p, hollow.t), 23.5) && G.buriedFaces(hollow.p, hollow.t).length === 0);

  const holed = { p: cube.p, t: cube.t.slice(3) };
  test('missing triangle: edges unpaired and cuts open', !G.topology(holed.p, holed.t).ok && G.integrateSections(holed.p, holed.t, 'x', 8).open > 0, JSON.stringify(G.topology(holed.p, holed.t).issues));
  const flipped = { p: cube.p, t: [cube.t[0], cube.t[2], cube.t[1], ...cube.t.slice(3)] };
  test('flipped triangle: topology and buried-face checks', !G.topology(flipped.p, flipped.t).ok && G.buriedFaces(flipped.p, flipped.t).length > 0);
  const inverted = { p: cube.p, t: cube.t.map((v, i, t) => t[i - (i % 3) + [0, 2, 1][i % 3]]) };
  test('inside-out box: negative volume, all faces buried', near(G.tetraVolume(inverted.p, inverted.t), -24) && G.buriedFaces(inverted.p, inverted.t).length === 12);
  const crossing = join(cube, box([3.3, 1.1, 0.6], [5, 2, 1.4]));
  test('two crossing boxes', G.topology(crossing.p, crossing.t).ok && G.crossings(crossing.p, crossing.t).count > 0 && G.buriedFaces(crossing.p, crossing.t).length > 0, `${G.crossings(crossing.p, crossing.t).count} pairs`);
  const nested = join(cube, box([1, 1, 0.5], [2, 2, 1]));
  test('box buried in a box: no crossing, but buried faces', G.crossings(nested.p, nested.t).count === 0 && G.buriedFaces(nested.p, nested.t).length === 12);
  const touching = join(cube, box([4, 0, 0], [6, 3, 2]));
  const apart = join(cube, box([4.001, 0, 0], [6, 3, 2]));
  test('two shells on one shared wall are flagged, 0.001 mm apart they are not', G.crossings(touching.p, touching.t).count > 0 && G.crossings(apart.p, apart.t).count === 0);

  const rand = seeded(7);
  let disagree = 0, positive = 0;
  for (let i = 0; i < 20000; i++) {
    const T = () => [0, 1, 2].map(() => [rand.next(), rand.next(), rand.next()]);
    const [A, B] = [T(), T()], hit = pierces(A, B);
    positive += hit;
    if (hit !== G.overlapDepth(A, B, 1e-12) > 0) disagree++;
  }
  test('crossing test agrees with edge piercing on 20 000 random pairs', disagree === 0 && positive > 2000, `${positive} crossing, ${disagree} disagree`);

  // Small, targeted damage to a pose that the core accepted. Each must trip the named check.
  const request = defaultRequest({ compression: 0.3, press: { type: 'broad' }, stops: { left: { enabled: true, gap: 3 } } });
  const run = evaluate({ fixture: { kind: 'rounded-block', level: 0 }, request });
  test('undamaged pose passes', run.outcome === 'ok', run.observed ?? run.failed ?? '');
  if (run.mesh) {
    const { rest, mesh } = run;
    const n = mesh.positions.length / 3, at = (v, k) => mesh.positions[3 * v + k];
    const nearest = (x, y, z) => { let best = 0, d = Infinity; for (let v = 0; v < n; v++) { const e = Math.hypot(at(v, 0) - x, at(v, 1) - y, at(v, 2) - z); if (e < d) { d = e; best = v; } } return best; };
    const top = nearest(0, 0, 21), leftmost = Array.from({ length: n }, (_, v) => v).reduce((a, b) => (at(b, 0) < at(a, 0) ? b : a)), side = nearest(50, 0, 12);
    const shift = (v, by) => (p) => by.forEach((d, k) => { p[3 * v + k] += d; });
    const damage = [
      ['press-vertices', '0.01 mm into the press', shift(top, [0, 0, 0.01])],
      ['support', '0.01 mm through the support', shift(rest.base[5], [0, 0, -0.01])],
      ['stop-left', '0.05 mm past the stop', shift(leftmost, [-0.05, 0, 0])],
      ['pinned-base', 'a base point slips 0.01 mm', shift(rest.base[5], [0.01, 0, 0])],
      ['thickness', 'top pulled down to 0.5 mm', (p) => { p[3 * top + 2] = 0.5; }],
      ['volume', '2% too tall', (p) => { for (let i = 2; i < p.length; i += 3) p[i] *= 0.98; }],
      ['self-crossing', 'a side point pushed through the far side', shift(side, [-120, 0, 0])],
      ['inside-out-faces', 'the same point pushed far out of the other side', shift(side, [-320, 0, 0])],
      ['self-crossing', 'a point slid across its neighbours within the flat top', shift(top, [7, 0, 0])],
      ['degenerate', 'two points merged', (p, t) => { for (let k = 0; k < 3; k++) p[3 * t[0] + k] = p[3 * t[1] + k]; }],
      ['finite', 'a NaN coordinate', (p) => { p[10] = NaN; }],
      ['connectivity-frozen', 'two triangles swapped', (p, t) => { for (let k = 0; k < 3; k++) [t[k], t[300 + k]] = [t[300 + k], t[k]]; }],
    ];
    for (const [id, name, act] of damage) {
      const bad = { positions: mesh.positions.slice(), indices: mesh.indices.slice(), materialIds: mesh.materialIds };
      act(bad.positions, bad.indices);
      const { failed } = audit(bad, request, rest);
      test(`${id}: ${name}`, failed.includes(id), failed.join(', '));
    }
  }
  return { ok: tests.every((t) => t.ok), tests };
}
