// Seeded variations of the default flower: sizes, counts, angles, thickness, directions, petal edits.
import { B, rng } from './lib.ts';
export function randomRequest(seed: number): any {
  const x = rng(seed * 7919 + 13), q: any = B.defaultRequest(), span = (a: number, b: number) => a + (b - a) * x();
  const size = span(0.85, 1.2);
  q.apexLean = { amount: span(0, 3.5), direction: Math.round(span(0, 360)) };
  q.clearance = [0.04, 0.06, 0.1][Math.floor(3 * x())];
  for (const r of q.rings) {
    r.count = Math.max(3, r.count + Math.floor(span(-2, 3)));
    r.overlapDirection = x() < 0.3 ? -1 : 1;
    r.angularOffset += Math.round(span(0, 60));
    r.petal.length *= size * span(0.93, 1.07); r.petal.width *= size * span(0.85, 1.15); r.petal.thickness = +span(0.35, 0.6).toFixed(2);
    r.closed.bellyRadius *= size; r.open.angle += span(-15, 15); r.open.cup = span(5, 25);
  }
  q.base.radiusX *= 1.05; q.base.radiusY *= 1.05;
  if (x() < 0.5) q.petals = { R0P1: { lengthScale: span(0.9, 1.15), cup: span(-15, 15) }, R1P2: { edgeRoll: span(-20, 20), sideBias: span(-0.3, 0.3) } };
  return q;
}
