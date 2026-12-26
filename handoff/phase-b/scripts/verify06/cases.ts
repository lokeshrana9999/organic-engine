// The generator of round.ts, shared, so single cases can be looked at.
import * as L from './lib.ts';
const D = Math.PI / 180;
export const wrap = (desc: any, axis: boolean): any => {
  const b = L.study.createBranch(desc);
  const o: any = { part: 'branch', facetError: 0, clearance: (p: any) => b.clearance(p), foot: (p: any) => { const f = b.foot(p); return { point: L.add(p, f.n, -f.d), normal: f.n, curvature: [0, 0] }; } };
  if (axis) o.axis = (p: any) => b.frameAt(b.foot(p).u).t;
  return o;
};
export const rot = (v: any, ax: number, deg: number) => { const c = Math.cos(deg * D), s = Math.sin(deg * D), i = (ax + 1) % 3, j = (ax + 2) % 3, o = [...v]; o[i] = v[i] * c - v[j] * s; o[j] = v[i] * s + v[j] * c; return o as any; };
export const spec = (q: any): any => {
  const { request: r, fixture: f } = q, pl = (v: any) => rot(rot(rot(v, 0, r.base.roll), 2, r.base.pitch), 1, r.base.yaw);
  return { part: 'leaf', blade: f.blade, base: { position: r.base.position, direction: pl([1, 0, 0]), facing: pl([0, 1, 0]), locked: r.base.lockDirection }, controls: r.controls, route: r.route, response: r.response, limits: r.limits, sampling: { stations: r.sampling.stations, across: r.sampling.across } };
};
/** `odd` allows section counts that do not divide 24 (across 10). */
export function draw(i: number, bent: boolean, odd = false) {
  const r = L.rng(i + 1), b = (x: number, y: number) => x + (y - x) * r(), face = r() < 0.6 ? 'back' : 'front', R = b(8, 28);
  const request: any = { base: { position: [b(-5, 5), b(-5, 5), b(-5, 5)], yaw: b(-25, 25), pitch: b(-12, 12), roll: b(-25, 25), lockDirection: r() < 0.6 }, route: { wrap: b(20, 220), face, approachWindow: b(6, 24) }, controls: { cup: b(-20, 40), tipBend: b(-60, 60), curlLeft: b(-40, 40), curlRight: b(-40, 40), rootBend: r() < 0.3 ? b(-15, 15) : 0, roll: b(-20, 20), looseTip: b(5, 30) }, sampling: { stations: 100 + 20 * Math.floor(r() * 12), across: 2 * (2 + Math.floor(r() * 5)) } };
  if (!odd && request.sampling.across === 10) request.sampling.across = 12;
  const fixture: any = { blade: { length: b(150, 260), maxWidth: b(8, 34), thickness: b(0.2, 1.2) }, branch: { length: 160, radius: R, center: [b(50, 85), (face === 'back' ? -1 : 1) * (R + b(-7, 7)), b(-10, 10)], yaw: b(-25, 25), tilt: b(-20, 20), taper: bent ? b(-0.03, 0.03) : 0, bend: bent ? b(-0.012, 0.012) : 0 } };
  return { request, fixture };
}
export const diff = (a: any, b: any) => { let m = a.length === b.length ? 0 : Infinity; for (let i = 0; i < a.length; i++) { const d = Math.abs(a[i] - b[i]); if (!(d <= m)) m = d; if (Number.isNaN(d)) return NaN; } return m; };
export const tubeOf = (f: any, half = 80, more = 0) => {
  const a = rot(rot([0, 0, 1], 0, f.branch.tilt), 1, f.branch.yaw), h = half + more;
  return (L.makeTube({ part: 'branch', points: [L.add(f.branch.center, a, -h), L.add(f.branch.center, a, h)], radius: f.branch.radius }) as any).carrier;
};
