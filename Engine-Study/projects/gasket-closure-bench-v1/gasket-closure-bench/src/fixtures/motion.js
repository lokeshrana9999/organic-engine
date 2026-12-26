// Motion fixtures. Heights are dyadic, so first-touch times follow from simple
// fractions. Every `expected` block was written from these fractions first.
// t runs from 0 to 1.

import { D, facing, linspace } from './mesh.js';

const LINEAR = { type: 'linear' };
const lerp = (a, b, t) => a + (b - a) * t;

/**
 * `at(t)` builds the mesh at time t with fixed connectivity. Meshes are built
 * on first use, so listing the fixtures stays cheap.
 */
function moving(id, title, description, { at, times = [0, 1], motion, expected }) {
  let frames = null;
  const get = () => (frames ??= times.map((t) => ({ t, snapshot: at(t) })));
  return {
    id, title, description, category: 'motion', expected,
    make: () => at(times[0]),
    interval: {
      motion,
      get frames() { return get(); },
      get snapshot0() { return get()[0].snapshot; },
      get snapshot1() { return get()[get().length - 1].snapshot; },
    },
    at,
  };
}

const odd = linspace(-D, D, 15); // no row at s = 0
const dome = (s, t) => 0.6 * s * s + 1.5 * t * t;
const offRow = [-0.1, -0.055, -0.03, 0.014, 0.06, 0.1]; // no column at t = 0

// Steep roof above a flatter one. The steep ridge meets the flat slope first.
const ROOFS = { steep: 1, flat: 0.5, apexA: -0.05, apexB: 0.05, travel: 0.625 };
const contactShift = (ROOFS.apexB - ROOFS.apexA) / ROOFS.flat; // 0.2
const roofPass = (id) => (t) => facing({
  name: id,
  A: { sNodes: linspace(-0.3, 0.3, 9), radius: 0.1, lift: (s, u) => ROOFS.steep * Math.abs(u), offset: [0, ROOFS.apexA, lerp(-ROOFS.travel, ROOFS.travel, t)] },
  B: { landT: linspace(-0.2, 0.2, 6), radius: 0.08, lift: (s, u) => ROOFS.flat * Math.abs(u), offset: [0, ROOFS.apexB, 0] },
});

// Rotation of side A about an axis parallel to t through the start of the seam.
export const SWING = { angle: (8 * Math.PI) / 180, pivot: [-D, 0.4], lift: 0.18 };
const swing = (id) => (t) => {
  const s = facing({ name: id, A: { offset: [0, SWING.lift, 0] } });
  const p = s.arrays.positions.data;
  const moved = new Set();
  s.arrays.materialIds.data.forEach((m, i) => { if (m < 10) for (let k = 0; k < 3; k++) moved.add(s.arrays.indices.data[3 * i + k]); });
  const c = Math.cos(-SWING.angle * t), q = Math.sin(-SWING.angle * t);
  for (const v of moved) {
    const x = p[3 * v] - SWING.pivot[0], y = p[3 * v + 1] - SWING.pivot[1];
    p[3 * v] = SWING.pivot[0] + c * x - q * y;
    p[3 * v + 1] = SWING.pivot[1] + q * x + c * y;
  }
  return s;
};
// Linear interpolation of r(t) with |r''| <= R w^2 is off by at most R w^2 / 8.
const SWING_REACH = Math.hypot(2 * D, 0.4);
export const SWING_DEVIATION = (SWING_REACH * SWING.angle ** 2) / 8;

const lowering = (id) => (t) => facing({ name: id, A: { offset: [0, lerp(0.3, 0.05, t), lerp(-0.1, 0.1, t)] } });
// 0.25 open, closed during the hold, 0.25 open again.
const holdHeight = (t) => (t <= 0.25 ? 1 - 4 * t : t <= 0.75 ? 0 : 4 * t - 3) / 4;

export const motionFixtures = [
  moving('motion-vertex-face', 'Tip pushes into a face', 'A domed profile moves straight down. Its tip first touches the flat side and then goes through it.', {
    at: (t) => facing({ name: 'motion-vertex-face', A: { lift: dome, offset: [0, lerp(0.1875, -0.0625, t), 0] }, B: { sNodes: odd, landT: offRow } }),
    motion: LINEAR,
    expected: { verdict: 'fault', states: ['clear', 'crossing'], events: [{ type: 'onset', t: 0.75, kind: 'vertex-face' }], notes: 'Tip height 0.1875 - 0.25 t reaches 0 at t = 0.75, above the inside of a triangle of B.' },
  }),

  moving('motion-edge-edge', 'Two ridges cross', 'Two crossed ridges approach each other. Edge meets edge, away from all corners, then they cut into each other.', {
    at: (t) => facing({
      name: 'motion-edge-edge',
      A: { sNodes: odd, lift: (s, u) => 1.5 * u * u, offset: [0, lerp(0.125, -0.125, t), 0] },
      B: { landT: linspace(-0.1, 0.1, 5), lift: (s) => 0.6 * s * s },
    }),
    motion: LINEAR,
    expected: { verdict: 'fault', states: ['clear', 'crossing'], events: [{ type: 'onset', t: 0.5, kind: 'edge-edge' }], notes: 'The ridge of A runs along s, the ridge of B along t. Both are level; heights meet at t = 0.5 over s = t = 0, inside both edges.' },
  }),

  moving('motion-intermediate-crossing', 'Clear at both ends, collision between', 'One profile passes sideways through the other. Start and end positions are both clear, so only the motion shows the collision.', {
    at: roofPass('motion-intermediate-crossing'),
    motion: LINEAR,
    expected: {
      verdict: 'fault', states: ['clear', 'crossing', 'clear'],
      events: [{ type: 'onset', t: (ROOFS.travel - contactShift) / (2 * ROOFS.travel) }, { type: 'release', t: (ROOFS.travel + contactShift) / (2 * ROOFS.travel) }],
      notes: 'Ridges overlap in height by 0.1. The steep ridge of A meets the slope 0.5 of B at a side shift of 0.2, so contact lasts from t = 0.34 to t = 0.66.',
    },
  }),

  moving('motion-onset-release', 'Close, hold, open', 'The profiles close exactly, stay closed for a while, and open again. All contact is intended.', {
    at: (t) => facing({ name: 'motion-onset-release', A: { offset: [0, holdHeight(t), 0] } }),
    times: [0, 0.25, 0.75, 1],
    motion: LINEAR,
    expected: { verdict: 'allowed-contact', states: ['clear', 'allowed-contact', 'clear'], events: [{ type: 'onset', t: 0.25 }, { type: 'release', t: 0.75 }], notes: 'Gap 0.25 - t until t = 0.25, exactly 0 until t = 0.75, then t - 0.75.' },
  }),

  moving('motion-graze', 'Touch for a single instant', 'A tip slides over a ridge and touches it for one instant only. Both ends are clear.', {
    at: (t) => facing({
      name: 'motion-graze',
      A: { lift: dome, offset: [0, 0, lerp(-0.5, 0.5, t)] },
      B: { sNodes: odd, lift: (s, u) => Math.abs(u) / 4 },
    }),
    motion: LINEAR,
    expected: {
      verdict: 'allowed-contact', states: ['clear'], events: [{ type: 'onset', t: 0.5 }],
      alternatives: [{ verdict: 'unresolved', reason: 'The touch lasts for a single instant. A test that brackets time in intervals of positive length may honestly refuse a verdict; "clear" would be wrong.' }],
      notes: 'The tip moves in the plane y = 0. The ridge of B reaches y = 0 only at t = 0 across, so they meet at time 0.5 exactly.',
    },
  }),

  moving('motion-clear', 'Approach that stays clear', 'One profile comes closer and slides sideways, but never touches.', {
    at: lowering('motion-clear'),
    motion: LINEAR,
    expected: { verdict: 'clear', states: ['clear'], events: [], notes: 'All of A stays above y = 0.05, all of B below y = 0.' },
  }),

  moving('motion-undeclared-nonlinear', 'Unknown motion between clear frames', 'Two clear positions are given, but the motion between them follows an unknown curve. Clear frames alone do not prove a clear path.', {
    at: lowering('motion-undeclared-nonlinear'),
    motion: { type: 'nonlinear' },
    expected: { verdict: 'unresolved', states: ['unresolved'], codes: ['motion-not-declared'], events: [], notes: 'Same frames as motion-clear. No bound on the deviation from a straight line is given.' },
  }),

  moving('motion-bounded-nonlinear', 'Rotation with a known deviation', 'One profile swings about a pivot. Its curved path stays close to a straight line, and the bound is small enough to prove it clear.', {
    at: swing('motion-bounded-nonlinear'),
    motion: { type: 'bounded', deviation: SWING_DEVIATION },
    expected: { verdict: 'clear', states: ['clear'], events: [], notes: 'Swing of 8 degrees with reach 1.08: deviation at most R w^2 / 8 = 0.0026. The gap never falls below 0.04.' },
  }),

  moving('motion-bounded-too-loose', 'Deviation bound too large', 'The motion looks clear on the straight line, but the stated deviation is larger than the remaining gap.', {
    at: lowering('motion-bounded-too-loose'),
    motion: { type: 'bounded', deviation: 0.1 },
    expected: {
      verdict: 'unresolved', states: ['clear', 'unresolved'], events: [],
      alternatives: [{ states: ['unresolved'], reason: 'Splitting off the safe first part is a refinement. Leaving the whole interval undecided is coarser but not wrong.' }],
      notes: 'Each vertex may stray by 0.1 while the final gap is 0.05. The start gap of 0.3 is still safe.',
    },
  }),
];
