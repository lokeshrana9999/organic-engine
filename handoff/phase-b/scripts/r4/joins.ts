// Fourth review, joins. Truth: dihedral angles computed here from the triangles, never by the checker.
import { check } from 'file:///E:/projects/personal/engine/src/check/index.ts';
import { subject, turned, type Piece } from 'file:///E:/projects/personal/engine/test/check/shapes.ts';

type V = [number, number, number];
const sub = (a: any, b: any): V => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const cr = (a: V, b: V): V => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const un = (a: V): V => { const l = Math.hypot(...a); return [a[0] / l, a[1] / l, a[2] / l]; };
export const honest = (s: any): any => {
  const P = s.mesh.positions, n = P.length / 3;
  const uv = Float64Array.from({ length: 2 * n }, (_, i) => (i % 2 ? 0 : i / 2 / n));
  return { ...s, mesh: { ...s.mesh, uv }, resolve: (_p: any, _c: any, u: number) => { const v = Math.round(u * n); return [P[3 * v], P[3 * v + 1], P[3 * v + 2]]; } };
};
/** Largest dihedral over edges that `pick` accepts (both end points given, same: both triangles one part). */
export function dihedral(s: any, pick: (p: V, q: V, seam: boolean) => boolean): { max: number; n: number } {
  const m = s.mesh, at = (i: number): V => [m.positions[3 * i], m.positions[3 * i + 1], m.positions[3 * i + 2]];
  const edges = new Map<string, number>(); let max = 0, n = 0;
  const nor = (t: number): V => un(cr(sub(at(m.indices[3 * t + 1]), at(m.indices[3 * t])), sub(at(m.indices[3 * t + 2]), at(m.indices[3 * t]))));
  for (let t = 0; t < m.indices.length / 3; t++) for (let k = 0; k < 3; k++) {
    const a = m.indices[3 * t + k], b = m.indices[3 * t + (k + 1) % 3], key = [Math.min(a, b), Math.max(a, b)].join();
    const o = edges.get(key);
    if (o === undefined) { edges.set(key, t); continue; }
    if (!pick(at(a), at(b), m.trianglePart[t] !== m.trianglePart[o])) continue;
    const x = nor(t), y = nor(o); n++;
    max = Math.max(max, Math.acos(Math.max(-1, Math.min(1, x[0] * y[0] + x[1] * y[1] + x[2] * y[2]))) * 180 / Math.PI);
  }
  return { max, n };
}
const say = (what: string, s: any, truth: any): void => {
  const r = check(s), bad = r.items.filter((i) => i.outcome !== 'pass' && i.outcome !== 'skipped').map((i) => `${i.name}:${i.outcome}:${i.issues.map((x) => `${x.code}${x.observed ? ' ' + x.observed.toFixed(2) : ''}`).join('/')}`);
  console.log(r.valid ? 'ACCEPTED' : 'refused ', what, 'truth', JSON.stringify(truth), 'joinMeasured', JSON.stringify(r.items.find((i) => i.name === 'join')?.measured), bad.join(' | '));
};

// J1: a seam laid along a step whose line goes on as part a's own step.
function cubes(cells: (x: number, y: number, z: number) => string | null, nx: number, ny: number, nz: number, h: number): Piece[] {
  const out: Record<string, Piece> = { a: { name: 'a', points: [], triangles: [] }, b: { name: 'b', points: [], triangles: [] } };
  const get = (c: number[]) => (c[0] < 0 || c[1] < 0 || c[2] < 0 || c[0] >= nx || c[1] >= ny || c[2] >= nz ? null : cells(c[0], c[1], c[2]));
  for (let x = 0; x < nx; x++) for (let y = 0; y < ny; y++) for (let z = 0; z < nz; z++) {
    const p = get([x, y, z]); if (!p) continue;
    for (let k = 0; k < 3; k++) for (const s of [0, 1]) {
      const c = [x, y, z]; c[k] += s ? 1 : -1; if (get(c)) continue;
      const g = (a: number, b: number): V => { const q = [x, y, z]; q[k] += s; q[(k + 1) % 3] += a; q[(k + 2) % 3] += b; return q.map((v) => v * h) as V; };
      const quad = [g(0, 0), g(1, 0), g(1, 1), g(0, 1)]; if (!s) quad.reverse();
      const o = out[p].points.length; out[p].points.push(...quad); out[p].triangles.push([o, o + 1, o + 2], [o, o + 2, o + 3]);
    }
  }
  return [out.a, out.b];
}
for (const goesOn of [true, false]) for (const lookup of [true, false]) {
  const cell = (x: number, y: number, z: number): string | null => (z < 4 ? 'a' : x < 5 && y < 10 ? 'b' : x < 5 && goesOn ? 'a' : null);
  let s: any = subject(cubes(cell, 10, 20, 8, 1), { fused: [['a', 'b']], joins: [{ a: 'a', b: 'b', radius: 4 }] });
  if (lookup) s = honest(s);
  say(`J1 step ${goesOn ? 'goes on past the join' : 'only at the join (control)'} lookup=${lookup}`, s, dihedral(s, (_p, _q, seam) => seam));
}

// J2: a bare 90 degree corner rounded in steps under 1 degree over far less than 2% of the radius, beside the seam.
for (const lookup of [true, false]) for (const [steps, width] of [[95, 0.02], [95, 0.05], [95, 0.09], [30, 0.05]] as const) for (const collar of [0.5, 1, 2]) {
  const rho = width / (Math.PI / 2), arc = Array.from({ length: steps + 1 }, (_, i): [number, number] => { const a = (i / steps) * Math.PI / 2; return [5 + rho - rho * Math.sin(a), rho - rho * Math.cos(a)]; });
  const low = turned('stem', [[20, -10], [20, 0], [14, 0], [10, 0], [7.5, 0], ...arc, [5, rho + (collar - rho) / 2], [5, collar]], 32, true, false);
  const high = turned('twig', [[5, collar], [5, collar + 0.5], [5, collar + 1], [5, 6], [5, 9], [5, 12]], 32, false, true);
  let s: any = subject([low, high], { joins: [{ a: 'stem', b: 'twig', radius: 5 }], fused: [['stem', 'twig']] });
  if (lookup) s = honest(s);
  say(`J2 90deg in ${steps} steps over ${width} mm (${(width / 5 * 100).toFixed(1)}% of radius), ${collar} mm from seam, lookup=${lookup}`, s, { turnDeg: 90, over: width });
}

// J4: the crease runs round the join in a zigzag steeper than 45 degrees to the seam.
for (const lookup of [true, false]) for (const kink of [15, 30, 60]) for (const teeth of [16, 24]) {
  const n = 2 * teeth, R = 5, flare = Math.tan(kink * Math.PI / 180);
  const ring = (r: (i: number) => number, z: (i: number) => number): V[] => Array.from({ length: n }, (_, i) => [r(i) * Math.cos(2 * Math.PI * i / n), r(i) * Math.sin(2 * Math.PI * i / n), z(i)]);
  const zig = (i: number): number => (i % 2 ? -0.4 : -1.9);
  const build = (name: string, rings: V[][], capLow: boolean, capHigh: boolean): Piece => {
    const points = rings.flat(), triangles: [number, number, number][] = [];
    for (let j = 0; j + 1 < rings.length; j++) for (let i = 0; i < n; i++) { const a = j * n + i, b = j * n + (i + 1) % n; triangles.push([a, b, b + n], [a, b + n, a + n]); }
    if (capLow) { const o = points.length; points.push([0, 0, rings[0][0][2]]); for (let i = 0; i < n; i++) triangles.push([(i + 1) % n, i, o]); }
    if (capHigh) { const o = points.length, q = (rings.length - 1) * n; points.push([0, 0, rings[rings.length - 1][0][2]]); for (let i = 0; i < n; i++) triangles.push([q + i, q + (i + 1) % n, o]); }
    return { name, points, triangles };
  };
  // Below the zigzag the surface flares out about it.
  const below = (d: number) => ring((i) => R + flare * d, (i) => zig(i) - d);
  const flatRing = ring(() => R + flare * 8, () => -10);
  const low = build('stem', [flatRing, below(4), below(2), below(1), ring(() => R, zig), ring(() => R, () => 0)], true, false);
  const high = build('twig', [0, 1, 2, 4, 7, 10].map((z) => ring(() => R, () => z)), false, true);
  let s: any = subject([low, high], { joins: [{ a: 'stem', b: 'twig', radius: 5 }], fused: [['stem', 'twig']] });
  if (lookup) s = honest(s);
  const isZig = (p: V) => Math.abs(Math.hypot(p[0], p[1]) - R) < 1e-6 && (Math.abs(p[2] + 0.4) < 1e-6 || Math.abs(p[2] + 1.9) < 1e-6);
  say(`J4 zigzag crease, kink ${kink}, ${teeth} teeth, lookup=${lookup}`, s, dihedral(s, (p, q) => isZig(p) && isZig(q) && p[2] !== q[2]));
}
