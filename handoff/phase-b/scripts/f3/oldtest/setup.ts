// Shared by the leaf tests: the vendored branch as a plain obstacle, the vendored request in the
// engine's words, stems of a given flatness, and a closest-point search that shares no code with the solver.
import type { Carrier, Obstacle, Vec3 } from 'file:///E:/projects/personal/engine/src/contract/types.ts';
import { makeBulk, makeTube } from 'file:///E:/projects/personal/engine/src/carriers/index.ts';
import type { LeafSpec, Support } from '../before/index.ts';
import { add, dot, len, mul, sub, unit } from 'file:///E:/projects/personal/engine/test/support.ts';
import * as vendored from 'file:///E:/projects/personal/engine/vendor/study/leaf/core/index.js';

/** The study in plain JavaScript; its inferred types are narrower than what it takes. */
export const study = vendored as any;

/** The study's analytic branch behind the contract's interface and nothing more. */
export function branchObstacle(description: object, withAxis: boolean): Support {
  const b = study.createBranch(description);
  const plain: Obstacle = {
    part: 'branch', facetError: 0,
    clearance: (p) => b.clearance(p),
    foot: (p) => {
      const f = b.foot(p);
      return { point: sub(p, mul(f.n, f.d)), normal: f.n, curvature: [NaN, NaN] };
    },
  };
  return withAxis ? { ...plain, axis: (p) => b.frameAt(b.foot(p).u).t } : plain;
}

/** The study's request and fixture, as a spec of this engine. Its root frame is T = x, N = y before turning. */
export function specOf(request: any, fixture: any, part = 'leaf'): LeafSpec {
  const q = study.normalize(request, fixture), base = q.request.base, D = Math.PI / 180;
  const turn = (v: Vec3, axis: 0 | 1 | 2, deg: number): Vec3 => {
    const c = Math.cos(deg * D), s = Math.sin(deg * D), i = (axis + 1) % 3, j = (axis + 2) % 3, out = [...v];
    out[i] = v[i] * c - v[j] * s;
    out[j] = v[i] * s + v[j] * c;
    return out as unknown as Vec3;
  };
  const place = (v: Vec3) => turn(turn(turn(v, 0, base.roll), 2, base.pitch), 1, base.yaw);
  const { stations, across } = q.request.sampling;
  return {
    part, blade: q.fixture.blade, base: { position: base.position, direction: place([1, 0, 0]), facing: place([0, 1, 0]), locked: base.lockDirection },
    controls: q.request.controls, route: q.request.route, response: q.request.response, limits: q.request.limits, sampling: { stations, across },
  };
}

/** Radii of an oval with the girth of a circle of radius r and the given ratio of its two axes. */
export function flattened(r: number, aspect: number): { long: number; short: number } {
  let sum = 0;
  for (let i = 0; i < 4096; i++) sum += Math.hypot(Math.sin((i * Math.PI) / 2048), Math.cos((i * Math.PI) / 2048) / aspect) / 4096;
  return { long: r / sum, short: r / sum / aspect };
}

/**
 * A straight stem along z, 140 mm long, whose surface passes `gap` under the root line y = 0 at x = 60.
 * `turn` is the angle in degrees between the oval's long axis and x. Moved up by `shift` mm. With the
 * face 'front' all of it is above the root line instead, and moved down.
 */
export function stem(r: number, aspect: number, turn: number, gap = 0.3, shift = 0, face: 'back' | 'front' = 'back'): Carrier {
  const { long, short } = flattened(r, aspect), a = (turn * Math.PI) / 180;
  const top = Math.hypot(long * Math.sin(a), short * Math.cos(a)), y = (shift - top - gap) * (face === 'back' ? 1 : -1);
  const made = makeTube({ part: 'stem', points: [[60, y, -70], [60, y, 70]], radius: long, oval: short / long, up: [Math.cos(a), Math.sin(a), 0] });
  if (made.status !== 'ok') throw new Error(made.issues[0].message);
  return made.carrier;
}

/** A stem that hooks back beside the leaf, so that its thin end, of radius `tip`, crosses the blade's plane at (x, 0, z). */
export function hooked(tip: number, x: number, z: number, wide: boolean): Carrier {
  return carrierOf(wide
    ? makeTube({ part: 'stem', points: [[130, -20.4, -110], [130, -20.4, 0], [128, -26, 70], [95, -75, 85], [x, -75, 40], [x, -45, z], [x, -15, z], [x, 15, z]], radius: [[0, 20], [0.4, 20], [0.55, 6], [0.72, tip], [1, tip]] })
    : makeTube({ part: 'stem', points: [[120, -20, -90], [120, -20, 0], [115, -24, 60], [70, -60, 70], [x, -50, z], [x, -20, z], [x, 25, z]], radius: [[0, 14], [0.3, 14], [0.5, 5], [0.65, Math.max(tip, 1)], [0.8, tip], [1, tip]] }));
}

/** Radius of a stem of radius r with rings at the given places: middle, height and width as shares of the length or mm. A height below 0 is a groove. */
export function ringed(r: number, length: number, rings: readonly (readonly [at: number, high: number, wide: number])[]): [number, number][] {
  return [[0, r], ...rings.flatMap(([at, high, wide]): [number, number][] => [[at - wide / 2 / length, r], [at, r + high], [at + wide / 2 / length, r]]), [1, r]];
}

/**
 * Signed distance to a straight round tube along z through (x, y), from points of its outline alone, 0.004 mm apart
 * between z0 and z1. Never less than the true distance, and within 1e-4 mm of it for points 0.05 mm away or more.
 */
export function outlineDistance(tube: Carrier, x: number, y: number, z0: number, z1: number): (p: Vec3) => number {
  const at = (v: number) => tube.evaluate('side', 0, v), place = (z: number): number => {
    let lo = 0, hi = 1;
    for (let k = 0; k < 50; k++) { const m = (lo + hi) / 2; if (at(m).point[2] < z) lo = m; else hi = m; }
    return lo;
  };
  const a = place(z0), b = place(z1), n = Math.ceil((z1 - z0) / 0.004), line = Array.from({ length: n + 1 }, (_, i) => {
    const s = at(a + ((b - a) * i) / n);
    return [Math.hypot(s.point[0] - x, s.point[1] - y), s.point[2], Math.hypot(s.normal[0], s.normal[1]), s.normal[2]];
  });
  return (p) => {
    const q = Math.hypot(p[0] - x, p[1] - y);
    let least = Infinity, best = line[0];
    for (const s of line) { const d = (s[0] - q) ** 2 + (s[1] - p[2]) ** 2; if (d < least) { least = d; best = s; } }
    return Math.sqrt(least) * ((q - best[0]) * best[2] + (p[2] - best[1]) * best[3] < 0 ? -1 : 1);
  };
}

export function carrierOf(made: ReturnType<typeof makeTube | typeof makeBulk>): Carrier {
  if (made.status !== 'ok') throw new Error(made.issues.map((i) => i.message).join(' '));
  return made.carrier;
}

/**
 * Signed distance from p to a carrier, from `evaluate` alone: the closest of a grid of samples, then
 * steps along the surface's own tangents, which stop just short of a pole. Slow and simple on purpose.
 */
export function measurer(carrier: Carrier): (p: Vec3) => number {
  const chart = carrier.charts[0].id, NU = 96, NV = 240, cloud: { u: number; v: number; p: Vec3 }[] = [];
  for (let i = 0; i < NV; i++) for (let j = 0; j < NU; j++) {
    const u = j / NU, v = (i + 0.5) / NV;
    cloud.push({ u, v, p: carrier.evaluate(chart, u, v).point });
  }
  return (p) => {
    let best = cloud[0], least = Infinity;
    for (const c of cloud) {
      const d = (c.p[0] - p[0]) ** 2 + (c.p[1] - p[1]) ** 2 + (c.p[2] - p[2]) ** 2;
      if (d < least) { least = d; best = c; }
    }
    let { u, v } = best, s = carrier.evaluate(chart, u, v), d = len(sub(p, s.point));
    for (let k = 0, damp = 1; k < 200 && damp > 1e-6; k++) {
      const off = sub(p, s.point), a = dot(s.du, s.du), b = dot(s.du, s.dv), c = dot(s.dv, s.dv), x = dot(off, s.du), y = dot(off, s.dv), det = a * c - b * b;
      const u2 = u + (damp * (c * x - b * y)) / det, v2 = Math.min(1 - 1e-9, Math.max(1e-9, v + (damp * (a * y - b * x)) / det));
      const next = carrier.evaluate(chart, u2 - Math.floor(u2), v2), e = len(sub(p, next.point));
      if (e < d - 1e-13) { u = u2; v = v2; s = next; d = e; } else damp /= 2;
    }
    return dot(sub(p, s.point), s.normal) < 0 ? -d : d;
  };
}

export { add, unit };
