// The deformation map: rest points → pressed points for any flow scale.

import { sampleFlow } from './flow.js';
import { smoothMinShare } from './press.js';

const STEP = 0.5; // flow time per Runge-Kutta step; displacement gradients stay well below 1 per step

/** How far the top is drawn in from the widest layer, relative to the widest layer's own movement. */
const DRAW_IN = { pinned: 0.29, slide: 0.19 };
const DRAW_IN_LIMIT = 0.25; // largest draw-in as a fraction of the height under the press

/**
 * Sideways flow time by relative height t, with unit mean over the column.
 * `travel` is the largest sideways movement expected at the sides. A long travel does not deepen the
 * barrel without end: past a quarter of the pressed height the layers move on together, which also keeps
 * steep rims from turning over.
 */
export function layerProfile(base, travel, height) {
  const free = DRAW_IN[base] * travel, limit = DRAW_IN_LIMIT * height;
  const drawIn = DRAW_IN[base] / (1 + (free / limit) ** 4) ** 0.25;
  if (base === 'slide') {
    const a = drawIn / (1 - drawIn / 3);
    return { at: (t) => 1 + a * (4 * t * (1 - t) - 2 / 3), max: 1 + a / 3 };
  }
  // Parabola through zero at the fixed base, widest at relative height m.
  const m = 1 / (1 + Math.sqrt(drawIn)), mean = (m - 1 / 3) / m ** 2;
  return { at: (t) => (t * (2 * m - t)) / m ** 2 / mean, max: 1 / mean };
}

const STOP_DEPTH = 24; // mm of material behind a stop that shares the lost movement

/**
 * Movement toward a stop for a point that rests `depth` behind the side the stop faces.
 * On that side the move saturates at the gap, so a bulge arrives, flattens and never passes. The
 * movement lost there is taken back gradually over the material behind it. The fade length grows with
 * the lost movement; with u = depth / length the fade satisfies 1 − w(u) ≤ 9u/8, which keeps every
 * deeper point short of the stop as well.
 */
function moveTowardStop(move, gap, depth) {
  if (move <= 0) return move;
  const allowed = gap > 0 ? gap / (1 + (gap / move) ** 8) ** 0.125 : 0;
  const lost = move - allowed;
  const u = depth / (STOP_DEPTH + 1.2 * lost);
  return u >= 1 ? move : move - lost * (1 - u) * (1 - u) * (1 + 2 * u);
}

/**
 * A map for a fixed set of rest points; with `flow` null only heights change.
 * `at(scale, out)` writes positions. Flow paths are traced once and extended when a larger scale is
 * asked for, so the volume search stays cheap.
 */
export function createMap(points, column, { flow, press, blend, profile, stops, box }) {
  const n = points.length / 3;
  const time = new Float64Array(n), share = new Float64Array(n);
  for (let i = 0; i < n; i++) {
    share[i] = points[3 * i + 2] / column[i];
    time[i] = profile.at(share[i]);
  }
  // Each path keeps x, y, rise and their rates at every step for Hermite interpolation in time.
  let capacity = 0, paths = new Float64Array(0);
  const steps = new Int32Array(n);
  const rate = new Float64Array(3);

  const grow = (needed) => {
    if (needed <= capacity) return;
    const wider = new Float64Array(n * (needed + 1) * 6);
    for (let i = 0; i < n; i++) {
      const to = i * (needed + 1) * 6;
      if (capacity) wider.set(paths.subarray(i * (capacity + 1) * 6, (i + 1) * (capacity + 1) * 6), to);
      else {
        sampleFlow(flow, points[3 * i], points[3 * i + 1], rate);
        wider[to] = points[3 * i]; wider[to + 1] = points[3 * i + 1];
        wider[to + 3] = rate[0]; wider[to + 4] = rate[1]; wider[to + 5] = rate[2];
      }
    }
    capacity = needed;
    paths = wider;
  };

  const extend = (i, needed) => {
    for (let k = steps[i]; k < needed; k++) {
      const p = (i * (capacity + 1) + k) * 6;
      const x = paths[p], y = paths[p + 1];
      const ax = paths[p + 3], ay = paths[p + 4], ar = paths[p + 5];
      sampleFlow(flow, x + (STEP / 2) * ax, y + (STEP / 2) * ay, rate);
      const bx = rate[0], by = rate[1], br = rate[2];
      sampleFlow(flow, x + (STEP / 2) * bx, y + (STEP / 2) * by, rate);
      const cx = rate[0], cy = rate[1], cr = rate[2];
      sampleFlow(flow, x + STEP * cx, y + STEP * cy, rate);
      const nextX = x + (STEP / 6) * (ax + 2 * bx + 2 * cx + rate[0]);
      const nextY = y + (STEP / 6) * (ay + 2 * by + 2 * cy + rate[1]);
      paths[p + 6] = nextX;
      paths[p + 7] = nextY;
      paths[p + 8] = paths[p + 2] + (STEP / 6) * (ar + 2 * br + 2 * cr + rate[2]);
      sampleFlow(flow, nextX, nextY, rate);
      paths[p + 9] = rate[0]; paths[p + 10] = rate[1]; paths[p + 11] = rate[2];
    }
    steps[i] = needed;
  };

  const at = (scale, out) => {
    let longest = 0;
    for (let i = 0; i < n; i++) if (time[i] > longest) longest = time[i];
    grow(flow ? Math.max(1, Math.ceil((scale * longest) / STEP)) : 0);
    for (let i = 0; i < n; i++) {
      const X = points[3 * i], Y = points[3 * i + 1], Z = points[3 * i + 2];
      let moveX = 0, moveY = 0, rise = 0;
      const t = scale * time[i];
      if (flow && t > 0) {
        const needed = Math.ceil(t / STEP);
        if (steps[i] < needed) extend(i, needed);
        const k = needed - 1, u = t / STEP - k;
        const p = (i * (capacity + 1) + k) * 6;
        const u2 = u * u, h01 = u2 * (3 - 2 * u), h00 = 1 - h01;
        const h10 = STEP * u * (1 - u) * (1 - u), h11 = STEP * u2 * (u - 1);
        moveX = h00 * paths[p] + h10 * paths[p + 3] + h01 * paths[p + 6] + h11 * paths[p + 9] - X;
        moveY = h00 * paths[p + 1] + h10 * paths[p + 4] + h01 * paths[p + 7] + h11 * paths[p + 10] - Y;
        rise = h00 * paths[p + 2] + h10 * paths[p + 5] + h01 * paths[p + 8] + h11 * paths[p + 11];
        if (stops.right.enabled) moveX = moveTowardStop(moveX, stops.right.gap, box.max[0] - X);
        if (stops.left.enabled) moveX = -moveTowardStop(-moveX, stops.left.gap, X - box.min[0]);
        if (stops.back.enabled) moveY = moveTowardStop(moveY, stops.back.gap, box.max[1] - Y);
        if (stops.front.enabled) moveY = -moveTowardStop(-moveY, stops.front.gap, Y - box.min[1]);
      }
      const x = X + moveX, y = Y + moveY;
      const height = column[i];
      const { value } = smoothMinShare(height * Math.exp(rise), press.drapeAt(x, y), blend);
      out[3 * i] = x;
      out[3 * i + 1] = y;
      // Written as a change of Z so that an untouched column returns its rest height exactly.
      out[3 * i + 2] = Z + share[i] * (value - height);
    }
    return out;
  };
  return { at };
}
