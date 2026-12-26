// The declared primary scalars: one base design, one range and one setter each.
import { defaultRequest, defaultFixture, moveFlange, toSnapshot, loadSnapshot, STATUS } from '../core/index.js';

export const VOCABULARY = new Set(Object.values(STATUS));
export const clone = (v) => JSON.parse(JSON.stringify(v));

/** Bypass bend, no length lock, seam turned into the outlet mark so spatial routes stay buildable. */
export function baseDesign() {
  const request = clone(defaultRequest()), fixture = clone(defaultFixture());
  request.route.handles = [[3.4, 0, -1.1], [6.6, 0, -1.1]]; request.route.tangentLengths = [1.1, 1.1];
  request.adapters.outlet.phase = 'twist';
  return { request, fixture };
}
const cover = (d) => { d.request.outlet.mode = 'cover'; return d.request.outlet.cover; };
const mid = (d) => d.request.stations[2];
const sectors = ['crown', 'right', 'floor', 'left'];

export const SCALARS = [
  { id: 'handle1.x', lo: 2.4, hi: 4.6, set: (d, v) => { d.request.route.handles[0][0] = v; } },
  { id: 'handle1.y', lo: -1.5, hi: 1.5, set: (d, v) => { d.request.route.handles[0][1] = v; } },
  { id: 'handle1.z', lo: -2.4, hi: 0.6, set: (d, v) => { d.request.route.handles[0][2] = v; } },
  { id: 'handle2.z', lo: -2.4, hi: 0.6, set: (d, v) => { d.request.route.handles[1][2] = v; } },
  { id: 'tangent.inlet', lo: 0.3, hi: 3, set: (d, v) => { d.request.route.tangentLengths[0] = v; } },
  { id: 'tangent.outlet', lo: 0.3, hi: 3, set: (d, v) => { d.request.route.tangentLengths[1] = v; } },
  { id: 'length.target', lo: 9.6, hi: 12.5, set: (d, v) => { Object.assign(d.request.route.lengthLock, { enabled: true, target: v }); } },
  { id: 'obstacle.z', lo: -2, hi: 1.6, set: (d, v) => { d.fixture.obstacle.center[2] = v; } },
  { id: 'clearance', lo: 0, hi: 1, set: (d, v) => { d.request.requirements.clearance = v; } },
  { id: 's60.perimeter', lo: 2.5, hi: 6, set: (d, v) => { mid(d).perimeter = v; } },
  { id: 's60.aspect', lo: 0.3, hi: 5, set: (d, v) => { mid(d).aspect = v; } },
  { id: 's60.roundness', lo: 0.3, hi: 1, set: (d, v) => { mid(d).roundness = v; } },
  ...sectors.map((name, k) => ({ id: `s60.offset.${name}`, lo: -0.35, hi: 0.35, set: (d, v) => { mid(d).offsets[k] = v; } })),
  { id: 's60.twist', lo: -90, hi: 90, set: (d, v) => { d.request.twist.stationsDeg[2] = v; } },
  { id: 'outlet.y', lo: -1.5, hi: 1.5, set: (d, v) => { const f = d.fixture.flanges; f.outlet = moveFlange(f.outlet, [f.outlet.origin[0], v, f.outlet.origin[2]]); } },
  { id: 'outlet.z', lo: -1.5, hi: 1.5, set: (d, v) => { const f = d.fixture.flanges; f.outlet = moveFlange(f.outlet, [f.outlet.origin[0], f.outlet.origin[1], v]); } },
  { id: 'cover.offset', lo: 0.1, hi: 1.5, set: (d, v) => { cover(d).offset = v; } },
  { id: 'cover.tiltN', lo: -40, hi: 40, set: (d, v) => { cover(d).tiltDeg[0] = v; } },
  { id: 'cover.tiltB', lo: -40, hi: 40, set: (d, v) => { cover(d).tiltDeg[1] = v; } },
  { id: 'cover.lateral', lo: -0.5, hi: 0.5, set: (d, v) => { cover(d).lateral[0] = v; } },
  { id: 'cover.shoulder', lo: 0.3, hi: 1.2, set: (d, v) => { cover(d).shoulderScale = v; } },
  { id: 'cover.closure', lo: 0.05, hi: 1, set: (d, v) => { cover(d).closureHeight = v; } },
];
/** Two-valued, so it joins the pairs; its sweep toggles the mode along the aspect range. */
export const HOLD = { id: 'hold', lo: 'perimeter', hi: 'area', set: (d, v) => { d.request.hold = v; } };

/** Sweep only: both handles cross the straight line while the length is locked, where two mirror routes fit. */
export const BOTH_HANDLES = { id: 'handles.z', lo: -0.8, hi: 0.8, set: (d, v) => { d.request.route.handles.forEach((h) => { h[2] = v; }); } };

export const SWEEPS = [
  ...SCALARS.map((s) => ({ id: s.id, scalar: s.id })),
  { id: 's60.aspect | hold=area', scalar: 's60.aspect', prepare: (d) => { d.request.hold = 'area'; } },
  { id: 'hold toggled along s60.aspect', scalar: 's60.aspect', toggle: true },
  { id: 'handle1.z | length locked 10.6', scalar: 'handle1.z', prepare: (d) => Object.assign(d.request.route.lengthLock, { enabled: true, target: 10.6 }) },
  { id: 'both handles z | length locked 10.6', scalar: 'handles.z', prepare: (d) => Object.assign(d.request.route.lengthLock, { enabled: true, target: 10.6 }) },
  { id: 'outlet.z | length locked 10.6', scalar: 'outlet.z', prepare: (d) => Object.assign(d.request.route.lengthLock, { enabled: true, target: 10.6 }) },
];

/** Every measurement goes through the exported text, never through the live result. */
export const exportOf = (result, fixture) => loadSnapshot(JSON.stringify(toSnapshot(result, fixture)));
