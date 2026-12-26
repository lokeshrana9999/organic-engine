// Small vector and mesh helpers for the editor. Display only: nothing here feeds the core.
import * as THREE from 'three';

export const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
export const add = (a, b, s = 1) => [a[0] + b[0] * s, a[1] + b[1] * s, a[2] + b[2] * s];
export const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
export const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
export const length = (a) => Math.hypot(a[0], a[1], a[2]);
export const normalize = (a) => { const l = length(a) || 1; return [a[0] / l, a[1] / l, a[2] / l]; };
export const at = (positions, i) => [positions[3 * i], positions[3 * i + 1], positions[3 * i + 2]];

/** Rotates vector a about unit axis k by angle (radians). */
export function rotate(a, k, angle) {
  const c = Math.cos(angle), s = Math.sin(angle), x = cross(k, a), d = dot(k, a) * (1 - c);
  return [0, 1, 2].map((i) => a[i] * c + x[i] * s + k[i] * d);
}

/** Signed area vector direction and centroid of a closed loop of points. */
export function loopPlane(points) {
  let n = [0, 0, 0], c = [0, 0, 0], total = 0;
  for (let i = 0; i < points.length; i++) {
    const a = points[i], b = points[(i + 1) % points.length], l = length(sub(b, a));
    n = add(n, cross(a, b), 0.5);
    c = add(c, add(a, b), l / 2);
    total += l;
  }
  return { normal: normalize(n), centroid: c.map((x) => x / (total || 1)), perimeter: total };
}

/** Unique undirected edges of a triangle list as a flat index array. */
export function uniqueEdges(triangles, vertexCount) {
  const seen = new Set(), out = [];
  for (let t = 0; t < triangles.length; t += 3) {
    for (let k = 0; k < 3; k++) {
      const a = triangles[t + k], b = triangles[t + ((k + 1) % 3)];
      const key = a < b ? a * vertexCount + b : b * vertexCount + a;
      if (!seen.has(key)) { seen.add(key); out.push(a, b); }
    }
  }
  return out;
}

export function edgeSet(triangles, vertexCount) {
  const set = new Set();
  for (let t = 0; t < triangles.length; t += 3) {
    for (let k = 0; k < 3; k++) {
      const a = triangles[t + k], b = triangles[t + ((k + 1) % 3)];
      set.add(Math.min(a, b) * vertexCount + Math.max(a, b));
    }
  }
  return { has: (a, b) => set.has(Math.min(a, b) * vertexCount + Math.max(a, b)) };
}

/** Area-weighted smooth vertex normals from Float64 positions. */
export function smoothNormals(positions, triangles, out = new Float32Array(positions.length)) {
  const acc = new Float64Array(positions.length);
  for (let t = 0; t < triangles.length; t += 3) {
    const a = 3 * triangles[t], b = 3 * triangles[t + 1], c = 3 * triangles[t + 2];
    const ux = positions[b] - positions[a], uy = positions[b + 1] - positions[a + 1], uz = positions[b + 2] - positions[a + 2];
    const vx = positions[c] - positions[a], vy = positions[c + 1] - positions[a + 1], vz = positions[c + 2] - positions[a + 2];
    const nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
    for (const i of [a, b, c]) { acc[i] += nx; acc[i + 1] += ny; acc[i + 2] += nz; }
  }
  for (let i = 0; i < acc.length; i += 3) {
    const l = Math.hypot(acc[i], acc[i + 1], acc[i + 2]) || 1;
    out[i] = acc[i] / l; out[i + 1] = acc[i + 1] / l; out[i + 2] = acc[i + 2] / l;
  }
  return out;
}

/** Un-indexed geometry whose normals are smooth except across edges sharper than the crease angle. */
export function creasedGeometry(positions, triangles, creaseDeg = 35) {
  const count = triangles.length / 3, face = new Float64Array(triangles.length);
  const fan = Array.from({ length: positions.length / 3 }, () => []);
  for (let t = 0; t < count; t++) {
    const [a, b, c] = [0, 1, 2].map((k) => at(positions, triangles[3 * t + k]));
    face.set(cross(sub(b, a), sub(c, a)), 3 * t);
    for (let k = 0; k < 3; k++) fan[triangles[3 * t + k]].push(t);
  }
  const limit = Math.cos((creaseDeg * Math.PI) / 180);
  const pos = new Float32Array(triangles.length * 3), nor = new Float32Array(triangles.length * 3);
  for (let t = 0; t < count; t++) {
    const f = [face[3 * t], face[3 * t + 1], face[3 * t + 2]], unit = normalize(f);
    for (let k = 0; k < 3; k++) {
      const v = triangles[3 * t + k];
      let n = [0, 0, 0];
      for (const o of fan[v]) {
        const g = [face[3 * o], face[3 * o + 1], face[3 * o + 2]];
        if (dot(normalize(g), unit) >= limit) n = add(n, g);
      }
      pos.set(at(positions, v), 9 * t + 3 * k);
      nor.set(normalize(length(n) ? n : unit), 9 * t + 3 * k);
    }
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  geometry.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
  return geometry;
}

/** All hits of an infinite line with a mesh, sorted along the direction. */
export function lineHits(positions, triangles, origin, dir) {
  const hits = [];
  for (let t = 0; t < triangles.length / 3; t++) {
    const [a, b, c] = [0, 1, 2].map((k) => at(positions, triangles[3 * t + k]));
    const e1 = sub(b, a), e2 = sub(c, a), p = cross(dir, e2), det = dot(e1, p);
    if (Math.abs(det) < 1e-12) continue;
    const s = sub(origin, a), u = dot(s, p) / det;
    if (u < 0 || u > 1) continue;
    const q = cross(s, e1), v = dot(dir, q) / det;
    if (v < 0 || u + v > 1) continue;
    const distance = dot(e2, q) / det;
    hits.push({ triangle: t, distance, point: add(origin, dir, distance) });
  }
  return hits.sort((x, y) => x.distance - y.distance);
}

export function boundsOf(positions) {
  const min = [Infinity, Infinity, Infinity], max = [-Infinity, -Infinity, -Infinity];
  for (let i = 0; i < positions.length; i++) {
    const v = positions[i], k = i % 3;
    if (v < min[k]) min[k] = v;
    if (v > max[k]) max[k] = v;
  }
  const center = min.map((v, k) => (v + max[k]) / 2);
  return { min, max, center, radius: length(sub(max, min)) / 2 || 1 };
}
