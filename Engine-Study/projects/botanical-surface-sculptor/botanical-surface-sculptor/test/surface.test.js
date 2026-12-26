import test from 'node:test';
import assert from 'node:assert/strict';
import { defaultFixture, defaultLayer, defaultRequest, flatPatchFixture, heartFixture } from '../src/core/index.js';
import { RestMap, evaluateRest } from '../src/core/restmap.js';
import { evaluateBase } from '../src/core/surface.js';
import { evaluateAt } from '../src/core/build.js';
import { resolveRequest } from '../src/core/schema.js';
import { Curve } from '../src/core/curve.js';
import { near } from './helpers.js';

const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const unit = (a) => { const l = Math.hypot(...a); return a.map((q) => q / l); };
const at = (array, i) => Array.from(array.subarray(3 * i, 3 * i + 3));

test('outline curves keep their maximum and pass through their knots', () => {
  for (const fixture of [defaultFixture(), heartFixture()]) for (const side of ['left', 'right']) {
    const knots = fixture.outline[side].width, curve = new Curve(knots);
    for (const [u, f] of knots) near(curve.eval(u), f, 1e-12);
    for (let i = 0; i <= 1000; i++) { const f = curve.eval(i / 1000); assert.ok(f >= 0 && f <= 1, `width ${f} at ${i}`); }
  }
});

test('fullness reshapes each half and preserves its widest value', () => {
  const f = defaultFixture();
  for (const fullness of [-1, -0.4, 0.5, 1]) {
    const map = new RestMap({ ...f.form, fullnessLeft: fullness }, f.outline, f.stem, 'blade'); let widest = 0, area = 0, right = 0;
    for (let i = 0; i <= 2000; i++) { map.left.eval(i / 2000); widest = Math.max(widest, map.left.w); area += map.left.w; map.right.eval(i / 2000); right += map.right.w; }
    near(widest, 23, 1e-9, 'widest');
    assert.ok(fullness > 0 ? area > right : area < right, 'fuller means more area');
  }
});

test('rows never cross on either leaf, so every rest point has one address', () => {
  for (const f of [defaultFixture(), heartFixture()]) {
    const map = new RestMap(f.form, f.outline, f.stem, f.kind); let least = Infinity;
    for (let i = 0; i < 1000; i++) for (let j = 0; j <= 20; j++) for (const s of [1, -1]) {
      map.eval(i / 1000, (s * j) / 20, s);
      least = Math.min(least, (map.xu * map.yv - map.xv * map.yu) / map.yv / map.length);
    }
    assert.ok(least > 0.05, `${f.id}: smallest relative row spacing ${least}`);
    for (const [u, v] of [[0.03, 0.7], [0.1, -0.95], [0.4, 0.2], [0.9, -0.5]]) {
      map.eval(u, v); const back = map.locate(map.x, map.y);
      near(back[0], u, 1e-9, 'u'); near(back[1], v, 1e-9, 'v');
    }
  }
});

test('the midrib table agrees with direct integration of the turning angles', () => {
  const f = defaultFixture(), form = { ...f.form, tipCurl: 150, arch: 60, bend: 30 }, map = new RestMap(form, f.outline, f.stem, 'blade');
  const RAD = Math.PI / 180, T = (x) => {
    const s = x / 100, t = Math.max(0, (s - 0.6) / 0.4), th = RAD * (60 * (0.5 - s) + 150 * (2 * t ** 3 - t ** 4)), ph = RAD * 30 * s;
    return [Math.cos(th) * Math.cos(ph), Math.cos(th) * Math.sin(ph), Math.sin(th)];
  };
  for (const u of [0.13, 0.61803, 0.877, 1]) {
    const N = 20000, sum = [0, 0, 0], h = (100 * u) / N; // Simpson
    for (let i = 0; i <= N; i++) { const w = i === 0 || i === N ? 1 : i % 2 ? 4 : 2, t = T(i * h); for (let k = 0; k < 3; k++) sum[k] += (w * h * t[k]) / 3; }
    const p = evaluateBase('blade', form, evaluateRest(map, Float64Array.of(u, 0))).positions;
    for (let k = 0; k < 3; k++) near(p[k], sum[k], 1e-9, `M(${u})[${k}]`);
  }
});

test('base normals and tangents match finite differences of the base surface', () => {
  const e = 1e-5;
  for (const f of [defaultFixture(), heartFixture(), { ...flatPatchFixture(), form: { ...flatPatchFixture().form, bendAngle: 140, bendDirection: 35 } }]) {
    const form = f.kind === 'blade' ? { ...f.form, waviness: 3, tipCurl: 90, cupping: 35, widthRight: 40 } : f.form;
    const map = new RestMap(form, f.outline, f.stem, f.kind);
    for (const [u, v] of [[0.1, 0.6], [0.3, -0.95], [0.55, 0.4], [0.85, -0.7], [0.93, 0.9]]) {
      map.eval(u, v); const { x, y } = map, near4 = [[x + e, y], [x - e, y], [x, y + e], [x, y - e]].flatMap(([a, b]) => map.locate(a, b));
      const s = evaluateBase(f.kind, form, evaluateRest(map, Float64Array.of(u, v, ...near4)));
      const dx = [0, 1, 2].map((k) => (s.positions[3 + k] - s.positions[6 + k]) / (2 * e)), dy = [0, 1, 2].map((k) => (s.positions[9 + k] - s.positions[12 + k]) / (2 * e));
      const n = unit(cross(dx, dy));
      for (let k = 0; k < 3; k++) { near(s.sx[k], dx[k], 1e-4, `${f.id} S_x`); near(s.sy[k], dy[k], 1e-4, `${f.id} S_y`); near(s.normals[k], n[k], 1e-4, `${f.id} N`); }
    }
  }
});

test('displaced normals match finite differences of the displaced surface', () => {
  const fixture = defaultFixture(), request = defaultRequest(fixture), e = 1e-4;
  Object.assign(request.form, { widthRight: 34, tipCurl: 70 });
  request.layers[2].carrier = 'geometry';
  const dab = defaultLayer('strokes'); dab.blend = 'max'; dab.params.strokes = [{ id: 'a', points: [[0.3, -0.3], [0.5, -0.4], [0.6, -0.2]], radius: 4, height: 1 }]; dab.mask.uRange = [0.2, 0.55];
  request.layers.push(dab);
  const { form, map, reference, layers } = resolveRequest(request, fixture), ref = { map: new RestMap(reference.form, reference.outline, reference.stem, 'blade'), warp: null };
  const env = { kind: 'blade', form, map, reference: ref, layers }; let worst = 0;
  for (let i = 0; i < 300; i++) {
    const u = 0.02 + 0.95 * ((i * 0.618034) % 1), v = 1.9 * ((i * 0.754877) % 1) - 0.95;
    map.eval(u, v); const { x, y } = map, around = [[x + e, y], [x - e, y], [x, y + e], [x, y - e]].map(([a, b]) => map.locate(a, b));
    if (around.some((q) => !q)) continue;
    const s = evaluateAt([u, v, ...around.flat()], env), d = (a, b) => [0, 1, 2].map((k) => s.positions[3 * a + k] - s.positions[3 * b + k]);
    const n = unit(cross(d(1, 2), d(3, 4))), m = at(s.normals, 0);
    worst = Math.max(worst, Math.acos(Math.min(1, n[0] * m[0] + n[1] * m[1] + n[2] * m[2])) * (180 / Math.PI));
  }
  assert.ok(worst < 1.5, `largest angle ${worst} deg`);
});

test('the surface is continuous and smooth across the midrib when the halves differ', () => {
  const fixture = defaultFixture(), request = defaultRequest(fixture);
  Object.assign(request.form, { widthRight: 46, fullnessLeft: -0.8 }); request.layers = [request.layers[0]]; request.layers[0].strength = 2;
  const { form, map, reference, layers } = resolveRequest(request, fixture), env = { kind: 'blade', form, map, reference: { map: new RestMap(reference.form, reference.outline, reference.stem, 'blade'), warp: null }, layers };
  for (let i = 1; i < 100; i++) {
    const e = 1e-7, s = evaluateAt([i / 100, e, i / 100, -e], env);
    near(Math.hypot(...[0, 1, 2].map((k) => s.positions[k] - s.positions[3 + k])), 0, 1e-4, `gap at u=${i / 100}`);
  }
});
