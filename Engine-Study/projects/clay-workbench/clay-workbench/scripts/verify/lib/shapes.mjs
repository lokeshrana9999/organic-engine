// Analytic shapes with known answers, used only to test the measuring tools.
export const make = (V, T) => ({ positions: Float64Array.from(V.flat()), indices: Uint32Array.from(T.flat()) });
export function grid(nx, ny, f = (x, y) => [x, y, 0], { x0 = 0, x1 = 1, y0 = 0, y1 = 1 } = {}) {
  const V = [], T = []; for (let j = 0; j <= ny; j++) for (let i = 0; i <= nx; i++) V.push(f(x0 + (x1 - x0) * i / nx, y0 + (y1 - y0) * j / ny));
  const q = (i, j) => j * (nx + 1) + i; for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) T.push([q(i, j), q(i + 1, j), q(i + 1, j + 1)], [q(i, j), q(i + 1, j + 1), q(i, j + 1)]);
  return make(V, T);
}
export function sphere(n, R = 1) {
  const V = [[0, 0, R]], T = [], m = 2 * n; for (let j = 1; j < n; j++) for (let i = 0; i < m; i++) { const a = Math.PI * j / n, b = 2 * Math.PI * i / m; V.push([R * Math.sin(a) * Math.cos(b), R * Math.sin(a) * Math.sin(b), R * Math.cos(a)]); }
  V.push([0, 0, -R]); const q = (j, i) => 1 + (j - 1) * m + ((i + m) % m), last = V.length - 1;
  for (let i = 0; i < m; i++) { T.push([0, q(1, i), q(1, i + 1)], [last, q(n - 1, i + 1), q(n - 1, i)]); for (let j = 1; j < n - 1; j++) T.push([q(j, i), q(j + 1, i), q(j + 1, i + 1)], [q(j, i), q(j + 1, i + 1), q(j, i + 1)]); }
  return make(V, T);
}
export const merge = (...ms) => { const P = [], I = [], label = []; ms.forEach((m, k) => { const o = P.length / 3; for (const x of m.positions) P.push(x); for (const i of m.indices) I.push(i + o); for (let f = 0; f < m.indices.length / 3; f++) label.push(k + 1); }); return { positions: Float64Array.from(P), indices: Uint32Array.from(I), label }; };
// Unit square split into two roots, in the exported ClayMesh layout, displaced along +Z by height(p).
export function syntheticClay(n, height, D = 8192) {
  const V = [], T = [], q = (i, j) => j * (n + 1) + i; for (let j = 0; j <= n; j++) for (let i = 0; i <= n; i++) V.push([i / n, j / n, 0]);
  const bary = (r, [x, y]) => (r ? [1 - y, x, y - x] : [1 - x, x - y, y]).map(b => Math.round(b * D)), root = [], cb = [], uv = [];
  for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) for (const t of [[q(i, j), q(i + 1, j), q(i + 1, j + 1)], [q(i, j), q(i + 1, j + 1), q(i, j + 1)]]) { const c = t.reduce((s, v) => [s[0] + V[v][0], s[1] + V[v][1]], [0, 0]), r = c[1] > c[0] ? 1 : 0; T.push(t); root.push(r); for (const v of t) { cb.push(...bary(r, V[v])); uv.push(V[v][0], V[v][1]); } }
  const P = V.map(p => [p[0], p[1], height(p)]), F = T.length;
  return { positions: Float64Array.from(P.flat()), rest: Float64Array.from(V.flat()), indices: Uint32Array.from(T.flat()), cornerBary: Uint32Array.from(cb), faceRoot: Uint32Array.from(root), faceId: Float64Array.from({ length: F }, (_, i) => i), faceMaterial: Uint32Array.from(root, r => r + 1), faceRegion: new Uint32Array(F).fill(1), faceComponent: new Uint32Array(F), cornerUV: Float64Array.from(uv) };
}
