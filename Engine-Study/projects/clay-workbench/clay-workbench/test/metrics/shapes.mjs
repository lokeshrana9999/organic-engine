/** Analytic test shapes. Every generator is deterministic. */
export const mesh = (positions, indices) => ({ positions: Float64Array.from(positions.flat()), indices: Uint32Array.from(indices.flat()) });

/** nx x ny quad grid over [x0,x1] x [y0,y1]; f(x,y) -> [x,y,z]; faces +Z for an identity-like f. */
export function grid(nx, ny, [x0, x1] = [0, 1], [y0, y1] = [0, 1], f = (x, y) => [x, y, 0]) {
  const positions = new Float64Array(3 * (nx + 1) * (ny + 1)), indices = new Uint32Array(6 * nx * ny);
  let o = 0, k = 0;
  for (let j = 0; j <= ny; j++) for (let i = 0; i <= nx; i++) {
    const p = f(x0 + (x1 - x0) * i / nx, y0 + (y1 - y0) * j / ny);
    positions[o++] = p[0]; positions[o++] = p[1]; positions[o++] = p[2];
  }
  for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) {
    const a = j * (nx + 1) + i, b = a + 1, c = b + nx + 1, d = a + nx + 1;
    indices[k++] = a; indices[k++] = b; indices[k++] = c; indices[k++] = a; indices[k++] = c; indices[k++] = d;
  }
  return { positions, indices };
}

export function join(...parts) {
  const V = parts.reduce((s, m) => s + m.positions.length, 0), I = parts.reduce((s, m) => s + m.indices.length, 0);
  const positions = new Float64Array(V), indices = new Uint32Array(I), labels = new Uint32Array(I / 3);
  let v = 0, i = 0;
  parts.forEach((m, l) => {
    positions.set(m.positions, v);
    for (let k = 0; k < m.indices.length; k++) indices[i + k] = m.indices[k] + v / 3;
    labels.fill(l, i / 3, (i + m.indices.length) / 3);
    v += m.positions.length; i += m.indices.length;
  });
  return { positions, indices, labels };
}

/** Octahedron subdivided n times onto the sphere; outward CCW. */
export function sphere(n, r = 1, c = [0, 0, 0]) {
  let P = [[1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, -1, 0], [0, 0, 1], [0, 0, -1]];
  let T = [[0, 2, 4], [2, 1, 4], [1, 3, 4], [3, 0, 4], [2, 0, 5], [1, 2, 5], [3, 1, 5], [0, 3, 5]];
  for (let s = 0; s < n; s++) {
    const mid = new Map(), N = [];
    const m = (a, b) => {
      const k = a < b ? `${a},${b}` : `${b},${a}`;
      if (!mid.has(k)) {
        const p = [0, 1, 2].map((i) => P[a][i] + P[b][i]), l = Math.hypot(...p);
        mid.set(k, P.push(p.map((x) => x / l)) - 1);
      }
      return mid.get(k);
    };
    for (const [a, b, d] of T) { const x = m(a, b), y = m(b, d), z = m(d, a); N.push([a, x, z], [x, b, y], [z, y, d], [x, y, z]); }
    T = N;
  }
  return mesh(P.map((p) => p.map((x, i) => x * r + c[i])), T);
}

export const move = (m, d) => ({ ...m, positions: m.positions.map((x, i) => x + d[i % 3]) });
export const flip = (m) => { const indices = m.indices.slice(); for (let i = 0; i < indices.length; i += 3) { indices[i] = m.indices[i + 1]; indices[i + 1] = m.indices[i]; } return { ...m, indices }; };
/** Seeded generator so that random probes are reproducible. */
export function rng(seed) { let s = seed >>> 0; return () => { s = (s + 0x6d2b79f5) | 0; let t = Math.imul(s ^ (s >>> 15), 1 | s); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }

export const ortho = (o = {}) => ({ type: 'orthographic', position: [0, 0, 10], target: [0, 0, 0], up: [0, 1, 0], orthoHeight: 10, width: 1440, height: 1000, ...o });
export const persp = (o = {}) => ({ type: 'perspective', position: [0, 0, 10], target: [0, 0, 0], up: [0, 1, 0], fovY: 40, width: 1440, height: 1000, ...o });
