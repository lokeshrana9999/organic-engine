// Orthographic line drawing shared by the elevation panel and the option comparison.
import { boxCorners } from '../core/index.js';
import { sv } from './dom.js';

/** Plane axes as world indices: horizontal, vertical, and the one that points along the view. */
export const PLANES = { side: { u: 0, v: 2, w: 1 }, plan: { u: 0, v: 1, w: 2 } };

/** Uniform scale that fits world bounds [u0, v0, u1, v1] into a pixel box, with v pointing up. */
export function fitProjection(bounds, width, height, pad) {
  const [u0, v0, u1, v1] = bounds, k = Math.min((width - pad.left - pad.right) / (u1 - u0), (height - pad.top - pad.bottom) / (v1 - v0));
  const cx = pad.left + (width - pad.left - pad.right) / 2, cy = pad.top + (height - pad.top - pad.bottom) / 2;
  return { k, X: (u) => cx + (u - (u0 + u1) / 2) * k, Y: (v) => cy - (v - (v0 + v1) / 2) * k };
}
export function boundsOf(points, { u, v }) {
  const b = [Infinity, Infinity, -Infinity, -Infinity];
  for (const p of points) { b[0] = Math.min(b[0], p[u]); b[1] = Math.min(b[1], p[v]); b[2] = Math.max(b[2], p[u]); b[3] = Math.max(b[3], p[v]); }
  return b;
}
export const joinBounds = (a, b) => [Math.min(a[0], b[0]), Math.min(a[1], b[1]), Math.max(a[2], b[2]), Math.max(a[3], b[3])];
export const pathOf = (points, close = false) => `M${points.map((p) => `${p[0].toFixed(2)} ${p[1].toFixed(2)}`).join('L')}${close ? 'Z' : ''}`;

/** Convex outline of 2D points, counterclockwise. */
function hull(points) {
  const p = points.slice().sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  const half = (list) => {
    const out = [];
    for (const x of list) {
      while (out.length > 1) {
        const a = out[out.length - 2], b = out[out.length - 1];
        if ((b[0] - a[0]) * (x[1] - a[1]) - (b[1] - a[1]) * (x[0] - a[0]) > 0) break;
        out.pop();
      }
      out.push(x);
    }
    return out.slice(0, -1);
  };
  return [...half(p), ...half(p.reverse())];
}

/** Outer edges of the mesh in projection: for each ring, the vertices furthest to either side of the route. */
function silhouette(mesh, { u, v }) {
  const { positions: x, topology: { nM, coverBase, vertexCount, covered }, frames } = mesh, left = [], right = [];
  frames.forEach((f, i) => {
    let du = f.tangent[u], dv = f.tangent[v];
    if (Math.hypot(du, dv) < 1e-6) { du = 1; dv = 0; }
    let lo = Infinity, hi = -Infinity, a = 0, b = 0;
    for (let j = i * nM; j < (i + 1) * nM; j++) {
      const side = x[3 * j + v] * du - x[3 * j + u] * dv;
      if (side < lo) { lo = side; a = j; }
      if (side > hi) { hi = side; b = j; }
    }
    left.push([x[3 * b + u], x[3 * b + v]]); right.push([x[3 * a + u], x[3 * a + v]]);
  });
  const cover = [];
  if (covered) for (let i = coverBase; i < vertexCount; i++) cover.push([x[3 * i + u], x[3 * i + v]]);
  return { left, right, cover: covered ? hull(cover) : null, centre: frames.map((f) => [f.position[u], f.position[v]]) };
}

/** SVG nodes for one duct. `kind` picks the stylesheet class: duct or ghost. */
export function drawDuct(mesh, plane, { X, Y }, kind) {
  const px = (list) => list.map(([a, b]) => [X(a), Y(b)]), s = silhouette(mesh, plane), left = px(s.left), right = px(s.right);
  return [
    kind === 'duct' && sv('path', { class: 'duct-fill', d: pathOf([...left, ...right.slice().reverse()], true) }),
    s.cover && sv('path', { class: `${kind}-cover`, d: pathOf(px(s.cover), true) }),
    sv('path', { class: `${kind}-edge`, d: `${pathOf(left)}${pathOf(right)}` }),
    sv('path', { class: `${kind}-edge`, d: `${pathOf([left[0], right[0]])}${pathOf([left.at(-1), right.at(-1)])}` }),
    sv('path', { class: `${kind}-centre`, d: pathOf(px(s.centre)) }),
  ].filter(Boolean);
}

export function beamPath(box, { u, v }, { X, Y }) {
  return pathOf(hull(boxCorners(box).map((c) => [X(c[u]), Y(c[v])])), true);
}

/** Point of an oriented box surface nearest to a world point, from inside or outside. */
export function nearestOnBox(box, x) {
  const a = ((box.yawDeg ?? 0) * Math.PI) / 180, c = Math.cos(a), s = Math.sin(a), half = box.size.map((d) => d / 2);
  const dx = x[0] - box.center[0], dy = x[1] - box.center[1], r = [c * dx + s * dy, c * dy - s * dx, x[2] - box.center[2]];
  const over = r.map((d, i) => Math.abs(d) - half[i]);
  if (Math.max(...over) > 0) r.forEach((d, i) => { r[i] = Math.min(half[i], Math.max(-half[i], d)); });
  else { const i = over.indexOf(Math.max(...over)); r[i] = (Math.sign(r[i]) || 1) * half[i]; }
  return [box.center[0] + c * r[0] - s * r[1], box.center[1] + s * r[0] + c * r[1], box.center[2] + r[2]];
}

/**
 * The clearance witness of the design on display. It is only meaningful against the beam it was measured
 * with, so nothing is returned once a refused edit has moved the beam.
 */
export function clearanceWitness(app) {
  const { result, fixture } = app.valid, goal = result.goals.find((g) => g.name === 'clearance');
  if (!goal || JSON.stringify(fixture.obstacle) !== JSON.stringify(app.doc.fixture.obstacle)) return null;
  const from = goal.witness.position;
  return { from, to: nearestOnBox(fixture.obstacle, from), value: goal.achieved, required: goal.requested, failed: goal.verdict !== 'pass' };
}
