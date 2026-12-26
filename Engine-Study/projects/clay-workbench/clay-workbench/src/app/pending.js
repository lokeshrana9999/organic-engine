import * as THREE from 'three';
import { profile, shoulderWidth, isRing } from '../core/profiles.js';

export const MAX_STROKES = 24;
const WIDTH = 2048;

// Strokes that are being painted or built are shaded per pixel from their centrelines. The mesh under a new stroke is
// still too coarse to carry it, so displacing its vertices would show jagged patches; the finished mesh replaces this.
export function createPending(uniforms) {
  const data = new Float32Array(WIDTH * 2 * 4), texture = new THREE.DataTexture(data, WIDTH, 2, THREE.RGBAFormat, THREE.FloatType);
  texture.needsUpdate = true;
  uniforms.uPend.value = texture;

  // list: [{ stroke, points: [{ p, n }], component }], newest last.
  return function show(list) {
    const shown = list.slice(-MAX_STROKES), room = Math.floor(WIDTH / Math.max(1, shown.length));
    let at = 0;
    shown.forEach(({ stroke, points, component }, i) => {
      const dots = stroke.kind === 'stamp', first = at;
      let line = dots ? alongLine(points, stroke.spacing) : points;
      if (line.length > room) line = Array.from({ length: room }, (_, k) => line[Math.round(k * (line.length - 1) / (room - 1))]);
      const box = new THREE.Box3();
      line.forEach(({ p, n }, k) => {
        box.expandByPoint(p);
        data.set([p.x, p.y, p.z, dots || k === 0 ? 1 : 0], 4 * at);
        data.set([n.x, n.y, n.z, 0], 4 * (WIDTH + at));
        at++;
      });
      const centre = box.getCenter(new THREE.Vector3()), f = profile(stroke), mid = f(isRing(stroke) ? 0.62 * stroke.radius : 0);
      uniforms.uPendRange.value[i].set(first, at, component, isRing(stroke) ? 1 : 0);
      uniforms.uPendShape.value[i].set(stroke.radius, shoulderWidth(stroke), Math.sign(mid) * stroke.strength, 0);
      uniforms.uPendBall.value[i].set(centre.x, centre.y, centre.z, box.max.distanceTo(box.min) / 2 + stroke.radius);
    });
    uniforms.uPendCount.value = shown.length;
    if (shown.length) texture.needsUpdate = true;
  };
}

// Points every `spacing` along a polyline, as the core places its dabs.
function alongLine(points, spacing) {
  const out = [points[0]];
  let left = spacing;
  for (let i = 1; i < points.length; i++) {
    const a = points[i - 1], b = points[i], len = a.p.distanceTo(b.p);
    let s = left;
    for (; s <= len; s += spacing) out.push({ p: a.p.clone().lerp(b.p, s / len), n: a.n.clone().lerp(b.n, s / len).normalize() });
    left = s - len;
  }
  return out;
}

export const pendingUniforms = () => {
  const rows = () => Array.from({ length: MAX_STROKES }, () => new THREE.Vector4());
  return { uPend: { value: null }, uPendCount: { value: 0 }, uPendRange: { value: rows() }, uPendShape: { value: rows() }, uPendBall: { value: rows() } };
};

export const pendingDeclare = `
  uniform highp sampler2D uPend; uniform int uPendCount;
  uniform vec4 uPendRange[${MAX_STROKES}], uPendShape[${MAX_STROKES}], uPendBall[${MAX_STROKES}];
  // Slope of the pending strokes along the surface (xyz) and how deep the pixel lies in a groove, 0 to 1 (w).
  vec4 pendingRelief(vec3 n) {
    vec4 sum = vec4(0.0);
    for (int s = 0; s < uPendCount; s++) {
      if (distance(vWorld, uPendBall[s].xyz) > uPendBall[s].w || abs(vComp - uPendRange[s].z) > 0.5) continue;
      float r = uPendShape[s].x, w = uPendShape[s].y, amp = uPendShape[s].z, best = r;
      vec3 away = vec3(0.0), prev = vec3(0.0);
      for (int i = int(uPendRange[s].x); i < int(uPendRange[s].y); i++) {
        vec4 q = texelFetch(uPend, ivec2(i, 0), 0);
        vec3 near = q.xyz;
        if (q.w < 0.5) { vec3 e = prev - q.xyz; near += e * clamp(dot(vWorld - q.xyz, e) / max(dot(e, e), 1e-12), 0.0, 1.0); }
        prev = q.xyz;
        vec3 v = vWorld - near;
        float d = length(v);
        if (d < best && dot(texelFetch(uPend, ivec2(i, 1), 0).xyz, n) > 0.1) { best = d; away = v; }
      }
      if (best >= r) continue;
      bool ring = uPendRange[s].w > 0.5;
      float c = 0.62 * r, t = clamp(ring ? 1.0 - abs(best - c) / w : (r - best) / w, 0.0, 1.0);
      float slope = amp * 30.0 * t * t * (1.0 - t) * (1.0 - t) / w * (ring && best < c ? 1.0 : -1.0);
      away -= n * dot(away, n);
      sum.xyz += slope * away / max(length(away), 1e-6);
      if (amp < 0.0) sum.w = max(sum.w, t * t * t * (10.0 + t * (6.0 * t - 15.0)));
    }
    return sum;
  }`;

export const pendingShade = `
  if (uPendCount > 0) {
    vec3 front = normalize(vWorldN);
    vec4 relief = pendingRelief(front);
    if (dot(relief.xyz, relief.xyz) > 0.0) normal = normalize((viewMatrix * vec4(normalize(front - relief.xyz), 0.0)).xyz) * (gl_FrontFacing ? 1.0 : -1.0);
    diffuseColor.rgb *= 1.0 - 0.16 * relief.w;
  }`;
