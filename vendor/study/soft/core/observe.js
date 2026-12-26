// Everything the result reports about a pose is read back from the deformed triangles here.

import { edgePoints } from './measure.js';
import { patchLoops } from './topology.js';

/** A triangle touches a surface when all three corners are this close to it. */
export const CONTACT_TOLERANCE = 0.05; // mm

const STATIONS = 41;
const FACING_ANGLE = 25; // degrees

export function displacementFields(rest, current, indices) {
  const n = rest.length / 3;
  const displacement = new Float64Array(3 * n), displacementMagnitude = new Float64Array(n);
  for (let i = 0; i < 3 * n; i++) displacement[i] = current[i] - rest[i];
  for (let i = 0; i < n; i++) displacementMagnitude[i] = Math.sqrt(displacement[3 * i] ** 2 + displacement[3 * i + 1] ** 2 + displacement[3 * i + 2] ** 2);

  // Per-triangle surface stretch, averaged to vertices by rest area.
  const arealStrain = new Float64Array(n), maxStretch = new Float64Array(n), weight = new Float64Array(n);
  const metric = (p, a, b, c) => {
    const ux = p[b] - p[a], uy = p[b + 1] - p[a + 1], uz = p[b + 2] - p[a + 2];
    const vx = p[c] - p[a], vy = p[c + 1] - p[a + 1], vz = p[c + 2] - p[a + 2];
    return [ux * ux + uy * uy + uz * uz, ux * vx + uy * vy + uz * vz, vx * vx + vy * vy + vz * vz];
  };
  for (let t = 0; t < indices.length; t += 3) {
    const a = indices[t], b = indices[t + 1], c = indices[t + 2];
    const [E, F, G] = metric(rest, 3 * a, 3 * b, 3 * c), [e, f, g] = metric(current, 3 * a, 3 * b, 3 * c);
    const det = E * G - F * F;
    const area = Math.sqrt(det) / 2;
    const areaRatio = Math.sqrt(Math.max(0, e * g - f * f) / det);
    // Eigenvalues of (rest metric)⁻¹ (current metric) are the squared principal stretches.
    const half = (G * e - 2 * F * f + E * g) / det / 2;
    const stretch = Math.sqrt(half + Math.sqrt(Math.max(0, half * half - areaRatio * areaRatio)));
    for (const v of [a, b, c]) {
      arealStrain[v] += area * (areaRatio - 1);
      maxStretch[v] += area * stretch;
      weight[v] += area;
    }
  }
  for (let i = 0; i < n; i++) { arealStrain[i] /= weight[i]; maxStretch[i] /= weight[i]; }
  return { displacement, displacementMagnitude, arealStrain, maxStretch };
}

/** Material points on triangles: rest, current and displacement. */
export function trackAnchors(fixture, current) {
  const { positions, indices } = fixture.mesh;
  const m = fixture.anchors.length;
  const out = { ids: fixture.anchors.map((a) => a.id), rest: new Float64Array(3 * m), current: new Float64Array(3 * m), displacement: new Float64Array(3 * m), magnitude: new Float64Array(m) };
  fixture.anchors.forEach(({ triangle, bary }, i) => {
    for (let k = 0; k < 3; k++) {
      let r = 0, c = 0;
      for (let e = 0; e < 3; e++) {
        const v = 3 * indices[3 * triangle + e] + k;
        r += bary[e] * positions[v];
        c += bary[e] * current[v];
      }
      out.rest[3 * i + k] = r;
      out.current[3 * i + k] = c;
      out.displacement[3 * i + k] = c - r;
    }
    out.magnitude[i] = Math.hypot(out.displacement[3 * i], out.displacement[3 * i + 1], out.displacement[3 * i + 2]);
  });
  return out;
}

export function trackSections(sections, rest, current) {
  return sections.map(({ label, restX, loops }) => ({
    label, restX, loops: loops.map((loop) => ({ rest: edgePoints(loop, rest), current: edgePoints(loop, current) })),
  }));
}

function normalOf(p, indices, t) {
  const a = 3 * indices[3 * t], b = 3 * indices[3 * t + 1], c = 3 * indices[3 * t + 2];
  const ux = p[b] - p[a], uy = p[b + 1] - p[a + 1], uz = p[b + 2] - p[a + 2];
  const vx = p[c] - p[a], vy = p[c + 1] - p[a + 1], vz = p[c + 2] - p[a + 2];
  return [(uy * vz - uz * vy) / 2, (uz * vx - ux * vz) / 2, (ux * vy - uy * vx) / 2];
}

/** Contact patches on the press, the support and each enabled stop. */
export function contactPatches(positions, indices, heightAt, stopPlanes) {
  const n = positions.length / 3;
  const patch = (gapAt, axis, sign) => {
    const near = new Uint8Array(n);
    for (let i = 0; i < n; i++) near[i] = Math.abs(gapAt(3 * i)) <= CONTACT_TOLERANCE ? 1 : 0;
    const triangles = [];
    let areaMm2 = 0;
    for (let t = 0; t < indices.length / 3; t++) {
      if (!near[indices[3 * t]] || !near[indices[3 * t + 1]] || !near[indices[3 * t + 2]]) continue;
      const normal = normalOf(positions, indices, t);
      if (sign * normal[axis] <= 0) continue;
      triangles.push(t);
      areaMm2 += Math.hypot(...normal);
    }
    return { areaMm2, triangles: Uint32Array.from(triangles), loops: patchLoops(indices, triangles, n) };
  };
  const p = positions;
  const contact = {
    top: patch((i) => p[i + 2] - heightAt(p[i], p[i + 1]), 2, 1),
    base: patch((i) => p[i + 2], 2, -1),
  };
  for (const [side, axis, sign] of [['left', 0, -1], ['right', 0, 1], ['front', 1, -1], ['back', 1, 1]]) {
    contact[side] = stopPlanes[side] === null
      ? { areaMm2: 0, triangles: new Uint32Array(0), loops: [] }
      : patch((i) => p[i + axis] - stopPlanes[side], axis, sign);
  }
  return contact;
}

/**
 * Rest surface that faces a side (outward normal within FACING_ANGLE of the side direction), cut at
 * fixed stations along the side: every point where a station crosses a mesh edge of that surface.
 * Displacement is linear along edges and across triangles, so these points hold its extremes.
 */
export function facingMaterial(positions, indices, box) {
  const least = Math.cos((FACING_ANGLE * Math.PI) / 180);
  const out = {};
  for (const [side, axis, sign] of [['left', 0, -1], ['right', 0, 1], ['front', 1, -1], ['back', 1, 1]]) {
    const along = 1 - axis;
    const lo = box.min[along], step = (box.max[along] - lo) / (STATIONS + 1);
    const stations = Array.from({ length: STATIONS }, (_, s) => lo + (s + 1) * step);
    const crossings = stations.map(() => []);
    for (let t = 0; t < indices.length / 3; t++) {
      const normal = normalOf(positions, indices, t);
      if (sign * normal[axis] < least * Math.hypot(...normal)) continue;
      for (let e = 0; e < 3; e++) {
        let a = indices[3 * t + e], b = indices[3 * t + ((e + 1) % 3)];
        if (positions[3 * a + along] > positions[3 * b + along]) [a, b] = [b, a];
        const from = positions[3 * a + along], to = positions[3 * b + along];
        if (from === to) continue; // the other two edges cover this one's ends
        const first = Math.max(0, Math.ceil((from - lo) / step) - 1), last = Math.min(STATIONS - 1, Math.floor((to - lo) / step) - 1);
        for (let s = first; s <= last; s++) {
          const f = Math.max(0, Math.min(1, (stations[s] - from) / (to - from))); // guards one ulp of rounding
          crossings[s].push({ a, b, f });
        }
      }
    }
    out[side] = { axis, sign, stations, crossings };
  }
  return out;
}

/**
 * Bulge of each side: how far the material facing it has moved outward (mm). A profile entry is the
 * largest movement at one rest station, or null where no material faces the side; max, z and at are
 * null when that holds for the whole side.
 */
export function sideBulges(facing, rest, current) {
  const out = {};
  for (const [side, { axis, sign, stations, crossings }] of Object.entries(facing)) {
    let best = null;
    const outward = crossings.map((points) => {
      let most = null;
      for (const point of points) {
        const a = 3 * point.a + axis, b = 3 * point.b + axis;
        const before = rest[a] + point.f * (rest[b] - rest[a]), now = current[a] + point.f * (current[b] - current[a]);
        const moved = sign > 0 ? now - before : before - now;
        if (most === null || moved > most) most = moved;
        if (!best || moved > best.moved) best = { moved, point };
      }
      return most;
    });
    const at = best && [0, 1, 2].map((k) => {
      const { a, b, f } = best.point;
      return current[3 * a + k] + f * (current[3 * b + k] - current[3 * a + k]);
    });
    out[side] = { max: best && best.moved, z: at && at[2], at, profile: { along: [...stations], outward } };
  }
  return out;
}

/** Vertical extent of material above (x, y): {top, bottom} or null when the column misses. */
export function columnAt(positions, indices, x, y) {
  let top = -Infinity, bottom = Infinity;
  for (let t = 0; t < indices.length; t += 3) {
    const a = 3 * indices[t], b = 3 * indices[t + 1], c = 3 * indices[t + 2];
    const ax = positions[a] - x, bx = positions[b] - x, cx = positions[c] - x;
    if ((ax > 0 && bx > 0 && cx > 0) || (ax < 0 && bx < 0 && cx < 0)) continue;
    const ay = positions[a + 1] - y, by = positions[b + 1] - y, cy = positions[c + 1] - y;
    const wa = bx * cy - by * cx, wb = cx * ay - cy * ax, wc = ax * by - ay * bx;
    const sum = wa + wb + wc;
    if (Math.abs(sum) < 1e-12) continue;
    const u = wa / sum, v = wb / sum, w = wc / sum;
    if (u < -1e-9 || v < -1e-9 || w < -1e-9) continue;
    const z = u * positions[a + 2] + v * positions[b + 2] + w * positions[c + 2];
    if (z > top) top = z;
    if (z < bottom) bottom = z;
  }
  return top > -Infinity ? { top, bottom } : null;
}

