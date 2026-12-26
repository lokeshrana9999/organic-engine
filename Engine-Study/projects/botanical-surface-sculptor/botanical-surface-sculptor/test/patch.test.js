import test from 'node:test';
import assert from 'node:assert/strict';
import { build, defaultRequest, flatPatchFixture, sectionMesh } from '../src/core/index.js';
import { near, readProfile } from './helpers.js';

// Expected values from the declared profile, written out independently of the builder:
// path from x = 2 to 38 mm, width 1.6 -> 0.9, height 0.45 -> 0.25, half-height width 0.541196 W.
const expected = (x) => { const t = (x - 2) / 36; return { peak: 0.45 - 0.2 * t, width: 0.541196 * (1.6 - 0.7 * t) }; };

for (const bendAngle of [0, 120, -200]) test(`vein peak and half-height width within 2 % on a patch bent by ${bendAngle} deg`, () => {
  const fixture = flatPatchFixture(), request = defaultRequest(fixture);
  request.form.bendAngle = bendAngle;
  const { mesh, status } = build(request, fixture);
  assert.equal(status, 'valid');
  const k = (bendAngle * Math.PI) / 180 / 40;
  for (const x of [11.03, 20.4, 28.77]) {
    const a = k * (x - 20), origin = [20 + (k ? Math.sin(a) / k : x - 20), 0, k ? (1 - Math.cos(a)) / k : 0], normal = [Math.cos(a), 0, Math.sin(a)];
    const cut = sectionMesh(mesh, { origin, normal }), up = [-Math.sin(a), 0, Math.cos(a)];
    // The bent patch can meet the same plane twice: keep the piece at the cut itself.
    const line = cut.polylines.find((p) => Math.hypot(p[0] - origin[0], p[2] - origin[2]) < 1);
    const got = readProfile(line, (p) => (p[0] - origin[0]) * up[0] + (p[2] - origin[2]) * up[2], (p) => p[1]), want = expected(x);
    near(got.peak, want.peak, 0.02 * want.peak, `peak at x=${x}`);
    near(got.width, want.width, 0.02 * want.width, `width at x=${x}`);
    near(got.at, 0, 0.02, 'crest position');
  }
});

test('muting every layer gives the exact smooth baseline on the same mesh', () => {
  const fixture = flatPatchFixture(), request = defaultRequest(fixture), first = build(request, fixture);
  request.layers.forEach((l) => { l.visible = false; });
  const second = build(request, fixture, { previous: first });
  assert.equal(second.mesh.topologyId, first.mesh.topologyId);
  assert.ok(second.mesh.height.every((h) => h === 0));
  assert.ok(second.mesh.positions.every((p, i) => (i % 3 === 2 ? p === 0 : true)));
});
