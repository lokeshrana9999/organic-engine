// Writes the transfer fixture: examples/transfer.json and examples/transfer-unadapted.json.
// Uses no core code, so the shapes cannot lean on what the core finds convenient.
// Run: node scripts/generate-transfer.mjs
import { writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('..', import.meta.url)), TAU = 2 * Math.PI;
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const unit = (a) => { const l = Math.hypot(...a); return a.map((v) => v / l); };

/** Plane axes at right angles to `tangent`: P leans to world up, and P, Q, tangent are right-handed. */
function axes(tangent) {
  const T = unit(tangent), P = unit([0, 0, 1].map((v, i) => v - T[2] * T[i]));
  return { T, P, Q: cross(T, P) };
}
const place = (origin, { P, Q }, [p, q]) => origin.map((v, i) => v + p * P[i] + q * Q[i]);
const perimeter = (pts) => pts.reduce((L, a, i) => { const b = pts[(i + 1) % pts.length]; return L + Math.hypot(...a.map((v, k) => v - b[k])); }, 0);

/** Lopsided duct mouth in polar form. Four harmonics with unrelated phases leave no axis of symmetry. */
const mouth = (a) => { const r = 0.7 * (1 + 0.13 * Math.cos(a - 0.5) + 0.1 * Math.cos(2 * a + 1.9) + 0.045 * Math.cos(3 * a - 0.8) + 0.015 * Math.sin(5 * a + 0.3)); return [r * Math.cos(a), r * Math.sin(a)]; };
/** 47 ordered samples whose spacing varies by roughly three to one. */
const unevenAngles = Array.from({ length: 47 }, (_, i) => { const u = i / 47; return TAU * u + 0.38 * Math.sin(TAU * u + 0.7) + 0.09 * Math.sin(3 * TAU * u); });

/** 64 samples at equal arc length on an ellipse, starting on its short half-axis. */
function evenEllipse(short, long, n = 64) {
  const fine = 200000, at = (t) => [short * Math.cos(t), long * Math.sin(t)], out = [at(0)];
  let total = 0, run = 0, last = at(0);
  for (let i = 1; i <= fine; i++) { const x = at((TAU * i) / fine); total += Math.hypot(x[0] - last[0], x[1] - last[1]); last = x; }
  last = at(0);
  for (let i = 1; i <= fine && out.length < n; i++) { const x = at((TAU * i) / fine); run += Math.hypot(x[0] - last[0], x[1] - last[1]); last = x; if (run >= (out.length * total) / n) out.push(x); }
  return out;
}

const ROLL = 37, inletAxes = axes([1, 0, 0]), outletAxes = axes([0.95, 0.16, -0.22]), inletOrigin = [0, 0, 0], outletOrigin = [10.2, 2.3, 1.1];
const c = Math.cos((ROLL * Math.PI) / 180), s = Math.sin((ROLL * Math.PI) / 180);
export const fixture = {
  schema: 'duct-fixture/1',
  flanges: {
    inlet: { origin: inletOrigin, tangent: inletAxes.T, mark: 0, loop: unevenAngles.map((a) => place(inletOrigin, inletAxes, mouth(a))) },
    outlet: { origin: outletOrigin, tangent: outletAxes.T, mark: 0, loop: evenEllipse(0.62, 0.8).map(([p, q]) => place(outletOrigin, outletAxes, [c * p - s * q, s * p + c * q])) },
  },
  obstacle: { name: 'joist', center: [5.1, 1.1, 2.4], size: [0.7, 4, 0.8], yawDeg: 15 },
};
const nice = (v) => Number(v.toFixed(2)), P0 = nice(perimeter(fixture.flanges.inlet.loop)), P1 = nice(perimeter(fixture.flanges.outlet.loop));
const station = (at, p, aspect = 1) => ({ s: at, perimeter: p, aspect, roundness: 1, offsets: [0, 0, 0, 0] });
export const request = {
  schema: 'duct-request/1', units: 'du',
  // The handles sit on opposite sides of the line between the flanges: an S-bend.
  route: { handles: [[3.4, -0.15, -0.35], [6.8, 2.35, 1.5]], tangentLengths: [1.1, 1.1], lengthLock: { enabled: false, target: 11, direction: [0, 0, -1] } },
  stations: [station(0, P0), station(0.35, 4.5, 1.2), station(0.6, 4.5, 1.3), station(0.85, 4.5, 1.2), station(1, P1)],
  hold: 'perimeter', twist: { stationsDeg: [0, 0, 0, 0, 0] }, outlet: { mode: 'open' },
  adapters: { inlet: { resample: 'arc-length', order: null, station: 'from-loop' }, outlet: { resample: null, order: null, station: 'from-loop', phase: 'twist' } },
  requirements: { clearance: 0.1, minArea: null }, sampling: { stations: 80, around: 64 },
};

export function writeTransfer() {
  const none = { inlet: { resample: null, order: null, station: null }, outlet: { resample: null, order: null, station: null, phase: null } };
  const write = (name, v) => writeFileSync(`${root}/examples/${name}.json`, `${JSON.stringify({ schema: 'duct-example/1', name, ...v }, null, 1)}\n`);
  write('transfer', { description: `Asymmetric 47-sample inlet, 64-sample elliptical outlet rolled ${ROLL} degrees and tilted, S-bend route, explicit adapters.`, request, fixture, expect: { status: 'ok', goals: { clearance: 'pass', perimeter: 'pass' } } });
  write('transfer-unadapted', { description: 'The same request with every adapter removed. It must come back as a diagnosed unsupported request.', request: { ...request, adapters: none }, fixture, expect: { status: 'unsupported' } });
  console.log(`Wrote examples/transfer.json and examples/transfer-unadapted.json (inlet 47 samples, perimeter ${P0}; outlet 64 samples, perimeter ${P1}, roll ${ROLL} deg).`);
}
if (process.argv[1] === fileURLToPath(import.meta.url)) writeTransfer();
