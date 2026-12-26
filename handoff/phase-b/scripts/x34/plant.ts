// Loads a saved fillet mesh and puts a crease of `kink` degrees along the seam between its two parts.
import { readFileSync } from 'node:fs';
import { deserialize } from 'node:v8';
export type V = [number, number, number];
export function load(file: string): { subject: any; fillet: number; turn: number } { return deserialize(readFileSync(file)); }
export function honest(s: any): any {
  const home = s.mesh.positions.slice(), n = home.length / 3;
  return { ...s, resolve: (_: string, __: string, u: number) => { const i = Math.round(u * n); return [home[3 * i], home[3 * i + 1], home[3 * i + 2]]; } };
}
export function planted(s: any, kink: number, cap: number): any {
  if (!kink) return honest(s);
  const m = s.mesh, P = m.positions, n = P.length / 3, side = new Uint8Array(n), T = m.indices;
  for (let i = 0; i < T.length; i++) side[T[i]] |= 1 << m.trianglePart[(i / 3) | 0];
  const seam: [number, number][] = [];
  for (let i = 0; i < T.length; i++) { const a = T[i], b = T[i % 3 === 2 ? i - 2 : i + 1]; if (side[a] === 3 && side[b] === 3 && m.trianglePart[(i / 3) | 0] === 0) seam.push([a, b]); }
  const out = P.slice(), t = Math.tan((kink * Math.PI) / 180);
  for (let v = 0; v < n; v++) {
    if (side[v] !== 2) continue;
    let best = cap;
    for (const [a, b] of seam) {
      const e = [0, 1, 2].map((k) => P[3 * b + k] - P[3 * a + k]), d = [0, 1, 2].map((k) => P[3 * v + k] - P[3 * a + k]);
      const x = Math.min(1, Math.max(0, (d[0] * e[0] + d[1] * e[1] + d[2] * e[2]) / (e[0] ** 2 + e[1] ** 2 + e[2] ** 2 || 1)));
      best = Math.min(best, Math.hypot(d[0] - x * e[0], d[1] - x * e[1], d[2] - x * e[2]));
    }
    for (let k = 0; k < 3; k++) out[3 * v + k] += m.surfaceNormals[3 * v + k] * t * best;
  }
  return honest({ ...s, mesh: { ...m, positions: out } });
}
