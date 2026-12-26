// The verifier itself is tested: a socket assembled by hand here (no core involved) must pass,
// and each planted fault must be reported by the check that is meant to catch it.
import test from 'node:test';
import assert from 'node:assert/strict';
import * as M from '../verify/measure.js';
import { check, facts, weight } from '../verify/checks.js';
import { transferTube } from '../fixtures/generate-transfer.js';

const N = 60, R = 26, r = 6, FRAME = { origin: [0, 0, 0], u: [1, 0, 0], v: [0, -1, 0], n: [0, 0, -1] };
const world = (u, v, n) => [u, -v, -n];
function handPanel() {
  const P = [], T = [], mats = [], radii = [R, 28, 30.5, 33.5, 37, 41, 46, 52], id = (j, i) => j * N + ((i + N) % N), D = [4, 7];
  radii.forEach((q, j) => { for (let i = 0; i < N; i++) { const a = (2 * Math.PI * i) / N; P.push(world(q * Math.cos(a), q * Math.sin(a), j === D[0] && i === D[1] ? 1.5 : 0)); } });
  for (let j = 0; j + 1 < radii.length; j++) for (let i = 0; i < N; i++) for (const t of [[id(j, i), id(j, i + 1), id(j + 1, i)], [id(j, i + 1), id(j + 1, i + 1), id(j + 1, i)]]) { T.push(t); mats.push(t.includes(id(...D)) ? 2 : 1); }
  const ids = P.map((_, i) => i + 1), ring = (j) => Array.from({ length: N }, (_, i) => ids[id(j, i)]);
  return { units: 'mm', positions: P.flat(), triangles: T.flat(), vertexIds: ids, triangleMaterialIds: mats, loops: { aperture: { vertexIds: ring(0), seamId: 1 }, perimeter: { vertexIds: ring(radii.length - 1) } }, frame: FRAME, regions: { dimple: { materialId: 2, centerId: ids[id(...D)] } }, installation: { type: 'box', halfU: 42, halfV: 42, depth: 112 } };
}
function assemble() {
  const panel = handPanel(), tube = transferTube(), nP = panel.vertexIds.length, P = panel.positions.slice(), T = panel.triangles.slice(), ids = panel.vertexIds.slice(), mats = panel.triangleMaterialIds.slice();
  const ap = Array.from({ length: N }, (_, i) => i), at3 = (i) => tube.positions.slice(3 * i, 3 * i + 3), K = 8, W = 9; let prev = ap, next = 50000;
  const strip = (a, b, m) => { for (let i = 0; i < N; i++) { const k = (i + 1) % N; T.push(a[i], b[i], a[k], a[k], b[i], b[k]); mats.push(m, m); } };
  for (let j = 1; j <= K + W - 1; j++) { const ring = []; for (let i = 0; i < N; i++) { const a = (2 * Math.PI * i) / N, b = (Math.min(j, K) * Math.PI) / 2 / K, q = R - r * Math.sin(b); let p = world(q * Math.cos(a), q * Math.sin(a), r * (1 - Math.cos(b)));
      if (j > K) { const s = (j - K) / W, e = at3(i), t0 = [0, 0, -14], t1 = M.mul(M.unit(M.sub(at3(i + N), e)), 14), h = [2 * s ** 3 - 3 * s * s + 1, s ** 3 - 2 * s * s + s, 3 * s * s - 2 * s ** 3, s ** 3 - s * s]; p = p.map((x, k) => h[0] * x + h[1] * t0[k] + h[2] * e[k] + h[3] * t1[k]); }
      ring.push(ids.length); ids.push(next++); P.push(...p); } strip(prev, ring, j <= K ? 10 : 11); prev = ring; }
  const off = ids.length; ids.push(...tube.vertexIds); P.push(...tube.positions); strip(prev, Array.from({ length: N }, (_, i) => off + i), 11);
  T.push(...tube.triangles.map((i) => i + off)); mats.push(...tube.triangleMaterialIds);
  const F = facts(panel, tube), request = { width: 34, length: 27, sideBias: 3, tiltDeg: 10, adapterRadius: r, blendLength: 30, heldStation: 40, response: 1, flex: { amplitude: 0, rockDeg: 0 }, sampling: 1 };
  return { F, off, nP, snap: { request, positions: P, triangles: T, vertexIds: ids, triangleMaterialIds: mats, parentage: { idMap: null } } };
}
const names = (m) => m.fails.map((f) => f.check);
const copy = (s) => JSON.parse(JSON.stringify(s));

test('a sound hand-made socket passes every measurement', () => {
  const { snap, F } = assemble(), m = check(snap, F); assert.deepEqual(m.fails, []);
  assert.equal(m.obs.topology.euler, 0); assert.ok(m.obs.lumen.open); assert.ok(Math.abs(m.obs.values.adapterRadius.measured - r) < 0.06); assert.equal(m.obs.selfIntersections, 0);
});
const faults = {
  'pinned vertices at rest': ({ s, F }) => { const i = s.vertexIds.indexOf(F.perimeter[5]); s.positions[3 * i + 2] += 1e-7; },
  'held vertices at rest': ({ s, F }) => { const i = s.vertexIds.indexOf(F.outlet[5]); s.positions[3 * i] += 1e-5; },
  'edits decay by the blend length': ({ s, F }) => { const k = F.tube.stations.findIndex((x) => x >= 30 && x < 40), i = s.vertexIds.indexOf(F.tube.vertexIds[k]); s.positions[3 * i] += 1e-3; },
  'measured width': ({ s }) => { s.request.width = 34.5; },
  'measured length': ({ s }) => { s.request.length = 27.4; },
  'measured adapterRadius': ({ s }) => { s.request.adapterRadius = 6.2; },
  'one component': ({ s }) => { const b = s.vertexIds.length, c = [3, 0, -30], q = [[4, 0, 0], [-4, 0, 0], [0, 4, 0], [0, 0, 0.5]]; for (const d of q) s.positions.push(...c.map((x, k) => x + d[k])); s.vertexIds.push(900001, 900002, 900003, 900004); for (const t of [[0, 1, 2], [0, 3, 1], [1, 3, 2], [2, 3, 0]]) { s.triangles.push(...t.map((x) => x + b)); s.triangleMaterialIds.push(11); } },
  'two faces per interior edge': ({ s, off }) => { const c = s.vertexIds.length; s.vertexIds.push(900001); s.positions.push(3, 0, -27); for (let i = 0; i < N; i++) { s.triangles.push(off + ((i + 1) % N), off + i, c); s.triangleMaterialIds.push(20); } },
  'exactly the expected boundaries': ({ s }) => { const t = s.triangleMaterialIds.indexOf(11); s.triangles.splice(3 * t, 3); s.triangleMaterialIds.splice(t, 1); },
  'consistent orientation': ({ s }) => { const t = 3 * s.triangleMaterialIds.indexOf(11); [s.triangles[t], s.triangles[t + 1]] = [s.triangles[t + 1], s.triangles[t]]; },
  'dimple keeps its depth': ({ s, F }) => { const i = s.vertexIds.indexOf(F.panel.regions.dimple.centerId); s.positions[3 * i + 2] += 0.2; },
  'inside the installation envelope': ({ F }) => { F.panel.installation = { type: 'box', halfU: 20, halfV: 42, depth: 112 }; },
  'incoming tangent inside the tube\'s cone': ({ F }) => { F.tube.incomingTangent.maxAngleDeg = 2; F.tube.incomingTangent.axis = [0, 0, -1]; },
  'clear radius along the route': ({ F }) => { F.tube.envelope.clearRadius = 15; },
  'no self-intersection': ({ s, F }) => { const i = s.vertexIds.indexOf(F.tube.vertexIds[60 * 3 + 4]); s.positions[3 * i] -= 40; },
  'triangle quality': ({ s, F }) => { const a = s.vertexIds.indexOf(F.tube.vertexIds[60 * 3 + 4]), b = s.vertexIds.indexOf(F.tube.vertexIds[60 * 3 + 5]); for (let k = 0; k < 3; k++) s.positions[3 * a + k] = s.positions[3 * b + k] + (k === 2 ? 0.01 : 0); },
};
for (const [want, damage] of Object.entries(faults)) test(`planted fault is caught: ${want}`, () => { const a = assemble(), s = copy(a.snap); damage({ ...a, s }); const m = check(s, a.F); assert.ok(names(m).includes(want), `only saw: ${names(m).join('; ') || 'nothing'}`); assert.ok(m.fails.every((f) => 'expected' in f && 'observed' in f)); });
test('blocked passage is caught without any topological fault on the outside', () => { const a = assemble(), s = copy(a.snap); faults['one component']({ ...a, s }); assert.ok(names(check(s, a.F)).includes('route through the socket is open')); });
test('documented response weight: ends, monotone', () => { assert.equal(weight(0, 20, 1.5), 1); assert.equal(weight(20, 20, 1.5), 0); assert.ok(Math.abs(weight(10, 20, 1) - 0.5) < 1e-12); });
