// Reduced squeeze flow: a potential on a fixed cell grid and the velocity field derived from it.
// The grid belongs to the rest sample, not to its mesh level, so refinement only changes sampling.

import { smoothMinShare } from './press.js';

const CELL = 2.5;          // mm, target cell size
const HALO = 11;           // cells around the footprint; the potential falls to zero across them
const RISE_LENGTH = 34;    // mm, how far material travels sideways before an open top lifts
const SPREAD_GAIN = 1.1;   // log-ratio of conductance at full sideways preference
const STOP_REACH = 2.5;    // free bulge aimed at a stop, relative to its gap
const GAP_POWER = 2;       // thin gaps resist sideways flow: conductance grows with height to this power
const THINNEST = 0.1;      // mm; past the sample a tilted press plane can run below the support
const STOP_UPDATES = 4;    // passes that match the outflow at stopped sides to their gaps
const LEAK = 1e-5;         // 1/mm², keeps the system definite when nothing can move

const SIDES = ['left', 'right', 'front', 'back'];

/** Cell grid with faces exactly on the sample's bounding sides. */
export function flowGrid(box) {
  const nxCore = Math.round((box.max[0] - box.min[0]) / CELL), nyCore = Math.round((box.max[1] - box.min[1]) / CELL);
  const dx = (box.max[0] - box.min[0]) / nxCore, dy = (box.max[1] - box.min[1]) / nyCore;
  return {
    nx: nxCore + 2 * HALO, ny: nyCore + 2 * HALO, dx, dy,
    x0: box.min[0] - HALO * dx, y0: box.min[1] - HALO * dy,
    // Face index of each bounding side.
    sides: { left: HALO, right: HALO + nxCore, front: HALO, back: HALO + nyCore },
  };
}

/** In-place banded Cholesky (lower band, row-major, width bw+1) and solve. */
function solveBanded(band, rhs, n, bw) {
  const w = bw + 1;
  for (let i = 0; i < n; i++) {
    const ri = i * w + bw;            // position of the diagonal in row i
    const first = Math.max(0, i - bw);
    let diagonal = band[ri], y = rhs[i];
    for (let j = first; j < i; j++) {
      const rj = j * w + bw;
      let sum = band[ri + j - i];
      const from = Math.max(first, j - bw);
      for (let k = from; k < j; k++) sum -= band[ri + k - i] * band[rj + k - j];
      sum *= band[rj];                // the stored diagonal is already inverted
      band[ri + j - i] = sum;
      diagonal -= sum * sum;
      y -= sum * rhs[j];
    }
    band[ri] = 1 / Math.sqrt(diagonal);
    rhs[i] = y * band[ri];
  }
  for (let i = n - 1; i >= 0; i--) {
    const ri = i * w + bw;
    const value = rhs[i] * band[ri];
    rhs[i] = value;
    for (let j = Math.max(0, i - bw); j < i; j++) rhs[j] -= band[ri + j - i] * value;
  }
  return rhs;
}

/** div(A grad φ) − (κ + σ) φ = −q, with face conductance scaled by `open` past a stopped side. */
function solvePotential(grid, source, sink, { gx, gy }) {
  const { nx, ny, dx, dy } = grid;
  const n = nx * ny, bw = ny, w = bw + 1;
  const band = new Float64Array(n * w), rhs = Float64Array.from(source);
  const wx = 1 / (dx * dx), wy = 1 / (dy * dy);
  for (let i = 0; i < nx; i++) for (let j = 0; j < ny; j++) {
    const c = i * ny + j, f = i * (ny + 1) + j;
    const low = wx * gx[c], high = wx * gx[c + ny], front = wy * gy[f], back = wy * gy[f + 1];
    if (i > 0) band[c * w] = -low;
    if (j > 0) band[c * w + bw - 1] = -front;
    band[c * w + bw] = sink[c] + LEAK + low + high + front + back;
  }
  return solveBanded(band, rhs, n, bw);
}

/** Conductance of the x-faces (nx+1 × ny) and y-faces (nx × ny+1); zero on the outer border. */
function faceConductance({ nx, ny, sides }, mobility, ax, ay, open) {
  const gx = new Float64Array((nx + 1) * ny), gy = new Float64Array(nx * (ny + 1));
  for (let i = 1; i < nx; i++) {
    const a = ax * (i <= sides.left ? open.left : i >= sides.right ? open.right : 1);
    for (let j = 0; j < ny; j++) gx[i * ny + j] = (a * (mobility[i * ny + j] + mobility[(i - 1) * ny + j])) / 2;
  }
  for (let j = 1; j < ny; j++) {
    const a = ay * (j <= sides.front ? open.front : j >= sides.back ? open.back : 1);
    for (let i = 0; i < nx; i++) gy[i * (ny + 1) + j] = (a * (mobility[i * ny + j] + mobility[i * ny + j - 1])) / 2;
  }
  return { gx, gy };
}

/**
 * Zero potential on the outer border, written as an extra sink in the border cells. Between the sample
 * and the border nothing is lost, so material that leaves the footprint keeps moving with it.
 */
function borderOutlet({ nx, ny, dx, dy }, mobility, ax, ay, open) {
  const outlet = new Float64Array(nx * ny);
  const wx = (2 * ax) / (dx * dx), wy = (2 * ay) / (dy * dy);
  for (let j = 0; j < ny; j++) {
    outlet[j] += wx * open.left * mobility[j];
    outlet[(nx - 1) * ny + j] += wx * open.right * mobility[(nx - 1) * ny + j];
  }
  for (let i = 0; i < nx; i++) {
    outlet[i * ny] += wy * open.front * mobility[i * ny];
    outlet[i * ny + ny - 1] += wy * open.back * mobility[i * ny + ny - 1];
  }
  return outlet;
}

/** Velocities on the same faces, positive along +X and +Y; the border repeats its inner neighbour. */
function faceVelocity({ nx, ny, dx, dy }, phi, { gx, gy }) {
  const vx = new Float64Array(gx.length), vy = new Float64Array(gy.length);
  for (let i = 1; i < nx; i++) for (let j = 0; j < ny; j++) {
    const f = i * ny + j;
    vx[f] = (gx[f] * (phi[f - ny] - phi[f])) / dx;
  }
  for (let i = 0; i < nx; i++) for (let j = 1; j < ny; j++) {
    const f = i * (ny + 1) + j, c = i * ny + j;
    vy[f] = (gy[f] * (phi[c - 1] - phi[c])) / dy;
  }
  for (let j = 0; j < ny; j++) { vx[j] = vx[ny + j]; vx[nx * ny + j] = vx[(nx - 1) * ny + j]; }
  for (let i = 0; i < nx; i++) { vy[i * (ny + 1)] = vy[i * (ny + 1) + 1]; vy[i * (ny + 1) + ny] = vy[i * (ny + 1) + ny - 1]; }
  return { vx, vy };
}

/** Largest outward speed through a bounding side, next to material. */
function sideSpeed(grid, { vx, vy }, cover, side) {
  const { nx, ny, sides } = grid;
  const face = sides[side];
  let top = 0;
  if (side === 'left' || side === 'right') {
    const inner = side === 'left' ? face : face - 1, sign = side === 'left' ? -1 : 1;
    for (let j = 0; j < ny; j++) if (cover[inner * ny + j] > 0) top = Math.max(top, sign * vx[face * ny + j]);
  } else {
    const inner = side === 'front' ? face : face - 1, sign = side === 'front' ? -1 : 1;
    for (let i = 0; i < nx; i++) if (cover[i * ny + inner] > 0) top = Math.max(top, sign * vy[i * (ny + 1) + face]);
  }
  return top;
}

/**
 * Continues the field behind a closed side as a mirror image. The interpolated normal velocity is then
 * zero on the side itself, and material slides along it as fast as the material next to it. The normal
 * part fades out as soon as the side lets a noticeable flow through.
 */
function closeSide({ vx, vy, rise }, { nx, ny, sides }, side, open) {
  const face = sides[side], low = side === 'left' || side === 'front';
  const normal = (1 - open) ** 8, along = (1 - open) ** 2;
  const blend = (field, out, back, sign, amount) => { field[out] += amount * (sign * field[back] - field[out]); };
  for (let k = 1; k <= HALO; k++) {
    const faceOut = low ? face - k : face + k, faceBack = low ? face + k : face - k;
    const cellOut = low ? face - k : face + k - 1, cellBack = low ? face + k - 1 : face - k;
    if (side === 'left' || side === 'right') {
      for (let j = 0; j < ny; j++) {
        blend(vx, faceOut * ny + j, faceBack * ny + j, -1, normal);
        blend(rise, cellOut * ny + j, cellBack * ny + j, 1, along);
      }
      for (let j = 0; j <= ny; j++) blend(vy, cellOut * (ny + 1) + j, cellBack * (ny + 1) + j, 1, along);
    } else {
      for (let i = 0; i < nx; i++) {
        blend(vy, i * (ny + 1) + faceOut, i * (ny + 1) + faceBack, -1, normal);
        blend(rise, i * ny + cellOut, i * ny + cellBack, 1, along);
      }
      for (let i = 0; i <= nx; i++) blend(vx, i * ny + cellOut, i * ny + cellBack, 1, along);
    }
  }
}

/**
 * Velocity field for one pose, or null when nothing drives a flow.
 * `deficit` is the volume (mm³) that sideways flow and lift have to refill. The field is normalised so
 * that unit flow time refills it to first order; the exact scale is found on the mesh later.
 * A negative deficit asks for denser material than the press alone leaves. The flow then runs inward:
 * all columns narrow evenly and keep their height, so contact is held and no stop is involved.
 * `swell` > 0 (log of a target above the rest volume) lets every column grow evenly as well.
 * `reach` is the longest flow time of any layer at unit flow scale; the returned `sideTravel` is the
 * largest movement expected at a side.
 */
export function solveFlow(rest, { press, blend, request, reach, deficit, swell }) {
  const { grid, cover, cellHeight } = rest;
  const { nx, ny, dx, dy, x0, y0 } = grid;
  const n = nx * ny, inward = deficit < 0;
  const ax = Math.exp((-SPREAD_GAIN * request.spread) / 2), ay = 1 / ax;
  const source = new Float64Array(n), sink = new Float64Array(n), lift = new Float64Array(n);
  const held = new Float64Array(n), mobility = new Float64Array(n);
  let driven = false;
  for (let i = 0; i < nx; i++) for (let j = 0; j < ny; j++) {
    const c = i * ny + j;
    const height = cellHeight[c];
    const limit = press.drapeAt(x0 + (i + 0.5) * dx, y0 + (j + 0.5) * dy);
    const { value: left, share } = smoothMinShare(height, limit, blend);
    const value = Math.max(THINNEST, left);
    held[c] = value; // height left under the press
    // Saturating at twice the value under the press centre: an uncovered end is easier to flow through,
    // but it must not draw the whole sample out through itself.
    const relative = (value / press.z0) ** GAP_POWER;
    mobility[c] = (2 * relative) / (1 + relative);
    // Where the press does not hold the top down, pushed material may lift it instead of flowing on.
    lift[c] = inward ? 0 : share / RISE_LENGTH ** 2;
    sink[c] = cover[c] * lift[c];
    source[c] = cover[c] * (inward ? 1 : Math.log(height / value) + swell);
    if (source[c] > 0) driven = true;
  }

  if (!driven) return null;

  const open = { left: 1, right: 1, front: 1, back: 1 };
  const solve = () => {
    const conductance = faceConductance(grid, mobility, ax, ay, open);
    const drain = borderOutlet(grid, mobility, ax, ay, open);
    for (let c = 0; c < n; c++) drain[c] += sink[c];
    const phi = solvePotential(grid, source, drain, conductance);
    let refill = 0;
    for (let c = 0; c < n; c++) refill += (inward ? source[c] : drain[c] * phi[c]) * held[c] * dx * dy;
    for (let c = 0; c < n; c++) phi[c] *= Math.abs(deficit) / refill;
    return { phi, ...faceVelocity(grid, phi, conductance) };
  };
  let field = solve();

  // A stop only acts on the flow once the free bulge would reach it. The outflow is then cut to a
  // little over the gap, so the bulge arrives and flattens instead of piling up behind the stop.
  // Outflow grows at most with the square root of openness, so squaring the ratio never undershoots.
  // A fixed number of continuous updates keeps the result a continuous function of the request.
  const enabled = inward ? [] : SIDES.filter((side) => request.stops[side].enabled);
  for (let step = 0; step < STOP_UPDATES; step++) {
    let changed = false;
    for (const side of enabled) {
      const goal = STOP_REACH * request.stops[side].gap;
      if (goal === 0 && open[side] === 0) continue; // closed already; no outflow left to compare
      const outflow = reach * sideSpeed(grid, field, cover, side);
      const next = outflow > 0 ? Math.min(1, open[side] * (goal / outflow) ** 2) : 1;
      changed ||= next !== open[side];
      open[side] = next;
    }
    if (!changed) break;
    field = solve();
  }

  const sideTravel = reach * Math.max(...SIDES.map((side) => sideSpeed(grid, field, cover, side)));
  const flow = { grid, sideTravel, vx: field.vx, vy: field.vy, rise: lift.map((rate, c) => rate * field.phi[c]) };
  for (const side of enabled) closeSide(flow, grid, side, open[side]);
  if (inward) for (const field of [flow.vx, flow.vy]) for (let f = 0; f < field.length; f++) field[f] = -field[f];
  return flow;
}

/**
 * Samples (vx, vy, rise rate) with quadratic B-splines, so velocities are C1 and shading is clean.
 * Outside the grid the border value continues.
 */
export function sampleFlow(flow, x, y, out) {
  const { grid: { nx, ny, dx, dy, x0, y0 }, vx, vy, rise } = flow;
  const u = Math.max(0, Math.min(nx, (x - x0) / dx)), v = Math.max(0, Math.min(ny, (y - y0) / dy));

  // Cell-centred stencil (index i holds the value at i + 1/2) and face-centred stencil (value at i).
  let ic = Math.floor(u), jc = Math.floor(v);
  const uc = u - ic, vc = v - jc;
  let iF = Math.floor(u + 0.5), jF = Math.floor(v + 0.5);
  const uf = u + 0.5 - iF, vf = v + 0.5 - jF;
  ic--; jc--; iF--; jF--;
  const cx0 = 0.5 * (1 - uc) * (1 - uc), cx2 = 0.5 * uc * uc, cx1 = 1 - cx0 - cx2;
  const cy0 = 0.5 * (1 - vc) * (1 - vc), cy2 = 0.5 * vc * vc, cy1 = 1 - cy0 - cy2;
  const fx0 = 0.5 * (1 - uf) * (1 - uf), fx2 = 0.5 * uf * uf, fx1 = 1 - fx0 - fx2;
  const fy0 = 0.5 * (1 - vf) * (1 - vf), fy2 = 0.5 * vf * vf, fy1 = 1 - fy0 - fy2;

  let sx = 0, sy = 0, sr = 0;
  for (let a = 0; a < 3; a++) {
    const wc = a === 0 ? cx0 : a === 1 ? cx1 : cx2, wf = a === 0 ? fx0 : a === 1 ? fx1 : fx2;
    let i = ic + a; i = i < 0 ? 0 : i >= nx ? nx - 1 : i;
    let k = iF + a; k = k < 0 ? 0 : k > nx ? nx : k;
    for (let b = 0; b < 3; b++) {
      const zc = b === 0 ? cy0 : b === 1 ? cy1 : cy2, zf = b === 0 ? fy0 : b === 1 ? fy1 : fy2;
      let j = jc + b; j = j < 0 ? 0 : j >= ny ? ny - 1 : j;
      let l = jF + b; l = l < 0 ? 0 : l > ny ? ny : l;
      sx += wf * zc * vx[k * ny + j];
      sy += wc * zf * vy[i * (ny + 1) + l];
      sr += wc * zc * rise[i * ny + j];
    }
  }
  out[0] = sx; out[1] = sy; out[2] = sr;
}
