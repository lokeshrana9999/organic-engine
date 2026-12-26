// Locally generated fixtures. No file or network input.
import { mad, cross, unit, dot } from './math.js';

/** World points of a closed profile r(m) -> [toward mark, 90 degrees counterclockwise about the tangent]. */
export function flangeFrom({ origin, tangent, up = [0, 0, 1], profile, samples = 64, rollDeg = 0 }) {
  const T = unit(tangent), side = Math.abs(dot(T, unit(up))) > 0.99 ? [1, 0, 0] : up;
  const N0 = unit(mad(side, T, -dot(side, T))), B0 = cross(T, N0), a = (rollDeg * Math.PI) / 180;
  const N = mad(N0.map((v) => v * Math.cos(a)), B0, Math.sin(a)), B = cross(T, N);
  return { origin: origin.slice(), tangent: T, mark: 0, loop: Array.from({ length: samples }, (_, j) => { const [p, q] = profile(j / samples); return mad(mad(origin, N, p), B, q); }) };
}
export const circle = (perimeter) => (m) => {
  const r = perimeter / (2 * Math.PI), a = 2 * Math.PI * m;
  return [r * Math.cos(a), r * Math.sin(a)];
};
/** The brief's starting fixture: flanges 10 apart, perimeter 4, a beam halfway along. */
export function defaultFixture() {
  return {
    schema: 'duct-fixture/1',
    flanges: {
      inlet: flangeFrom({ origin: [0, 0, 0], tangent: [1, 0, 0], profile: circle(4) }),
      outlet: flangeFrom({ origin: [10, 0, 0], tangent: [1, 0, 0], profile: circle(4) }),
    },
    obstacle: { name: 'beam', center: [5, 0, 0.5], size: [0.8, 5, 0.9], yawDeg: 0 },
  };
}
/** Move a flange rigidly without changing its loop shape. */
export function moveFlange(flange, origin) {
  const d = origin.map((v, i) => v - flange.origin[i]);
  return { ...flange, origin: origin.slice(), loop: flange.loop.map((p) => p.map((v, i) => v + d[i])) };
}
