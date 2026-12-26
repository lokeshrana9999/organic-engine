// Verifier's own helpers: build a contract subject from plain triangle lists. Shares nothing with the builder's test code.
export const ROOT = "file:///E:/projects/personal/engine/", OLD = "file:///C:/Users/lokes/AppData/Local/Temp/claude/s/622419409127/scratchpad/x34/old/";
export const { check, checkInterval, checkClip } = await import(OLD + "src/check/index.ts");
const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
export function rng(seed) { let s = seed >>> 0 || 1; return () => { s ^= s << 13; s >>>= 0; s ^= s >>> 17; s ^= s << 5; s >>>= 0; return s / 4294967296; }; }
/** parts: {name, P: [[x,y,z]], T: [[a,b,c]], closed, kind}. Points shared between parts when `weld` names them. */
export function make(parts, contacts = [], more = {}) {
  const pos = [], idx = [], tp = [], vp = [];
  parts.forEach((p, k) => {
    const o = pos.length / 3;
    for (const q of p.P) { pos.push(...q); vp.push(k); }
    for (const t of p.T) { idx.push(t[0] + o, t[1] + o, t[2] + o); tp.push(k); }
  });
  const n = vp.length, N = new Float64Array(3 * n), at = (v) => [pos[3 * v], pos[3 * v + 1], pos[3 * v + 2]];
  for (let i = 0; i < idx.length; i += 3) { const [a, b, c] = [at(idx[i]), at(idx[i + 1]), at(idx[i + 2])], m = cross(sub(b, a), sub(c, a)); for (let k = 0; k < 3; k++) for (let j = 0; j < 3; j++) N[3 * idx[i + k] + j] += m[j]; }
  for (let v = 0; v < n; v++) { const l = Math.hypot(N[3 * v], N[3 * v + 1], N[3 * v + 2]) || 1; for (let j = 0; j < 3; j++) N[3 * v + j] /= l; if (!N[3 * v] && !N[3 * v + 1] && !N[3 * v + 2]) N[3 * v + 2] = 1; }
  return {
    mesh: { units: 'mm', parts: parts.map((p) => ({ name: p.name, kind: p.kind ?? 'bulk', closed: p.closed ?? true, charts: [{ id: 'c', periodic: [false, false], restSize: [1, 1] }] })),
      positions: Float64Array.from(pos), indices: Uint32Array.from(idx), trianglePart: Uint16Array.from(tp), vertexPart: Uint16Array.from(vp), vertexChart: new Uint16Array(n), uv: new Float64Array(2 * n).fill(0.5),
      pointId: Uint32Array.from({ length: n }, (_, i) => i), surfaceNormals: N, relief: new Float64Array(n), bend: new Float64Array(n) },
    contacts: contacts.map(([a, b]) => ({ a, b })), joins: [], ...more };
}
export const flatPart = (name, m, closed = true) => ({ name, closed, P: Array.from({ length: m.positions.length / 3 }, (_, i) => [m.positions[3 * i], m.positions[3 * i + 1], m.positions[3 * i + 2]]), T: Array.from({ length: m.indices.length / 3 }, (_, i) => [m.indices[3 * i], m.indices[3 * i + 1], m.indices[3 * i + 2]]) });
export const bad = (r) => r.items.filter((i) => i.outcome !== 'pass' && i.outcome !== 'skipped').map((i) => `${i.name}:${i.outcome}:${[...new Set(i.issues.map((x) => x.code))].join('+')}`).join(' ');
export const brief = (r) => `${r.valid ? 'VALID' : 'refused'} ${r.contacts.map((c) => `${c.state}(${c.depth.toExponential(2)})`).join(',')} ${bad(r)}`;

/** Closed grid tube along a path function: ring(j,i) => point. rings j=0..nj, sides ni, fan caps. */
export function tube(name, ni, nj, f, capA, capB) {
  const P = [], T = [];
  for (let j = 0; j <= nj; j++) for (let i = 0; i < ni; i++) P.push(f(i / ni, j / nj));
  for (let j = 0; j < nj; j++) for (let i = 0; i < ni; i++) { const a = j * ni + i, b = j * ni + ((i + 1) % ni); T.push([a, b, b + ni], [a, b + ni, a + ni]); }
  const cap = (j, c, up) => { const o = P.push(c) - 1; for (let i = 0; i < ni; i++) { const a = j * ni + i, b = j * ni + ((i + 1) % ni); T.push(up ? [a, b, o] : [b, a, o]); } };
  cap(0, capA, false); cap(nj, capB, true);
  return { name, P, T };
}
/** Thin closed slab: a grid nu x nv, outer side f(u,v,1), inner side f(u,v,0). Facing: outer along du x dv. */
export function shell(name, nu, nv, f) {
  const P = [], T = [], id = (i, j, s) => s * (nu + 1) * (nv + 1) + j * (nu + 1) + i;
  for (const s of [0, 1]) for (let j = 0; j <= nv; j++) for (let i = 0; i <= nu; i++) P.push(f(i / nu, j / nv, s));
  for (let j = 0; j < nv; j++) for (let i = 0; i < nu; i++) {
    const a = [i, j], b = [i + 1, j], c = [i + 1, j + 1], d = [i, j + 1];
    T.push([id(...a, 1), id(...b, 1), id(...c, 1)], [id(...a, 1), id(...c, 1), id(...d, 1)], [id(...a, 0), id(...c, 0), id(...b, 0)], [id(...a, 0), id(...d, 0), id(...c, 0)]);
  }
  const wall = (p, q) => T.push([id(...p, 0), id(...q, 0), id(...q, 1)], [id(...p, 0), id(...q, 1), id(...p, 1)]);
  for (let i = 0; i < nu; i++) { wall([i, 0], [i + 1, 0]); wall([i + 1, nv], [i, nv]); }
  for (let j = 0; j < nv; j++) { wall([nu, j], [nu, j + 1]); wall([0, j + 1], [0, j]); }
  return { name, P, T };
}
/** Own count of triangle pairs of one mesh that properly pass through each other (edge pierces the inside of a face by a clear margin). */
export function crossings(P, I, skip = () => false) {
  const nt = I.length / 3, v = (t, k) => { const o = 3 * I[3 * t + k]; return [P[o], P[o + 1], P[o + 2]]; }, lo = [], hi = [];
  let size = 0;
  for (let t = 0; t < nt; t++) { const A = [v(t, 0), v(t, 1), v(t, 2)]; lo.push([0, 1, 2].map((j) => Math.min(A[0][j], A[1][j], A[2][j]))); hi.push([0, 1, 2].map((j) => Math.max(A[0][j], A[1][j], A[2][j]))); size += Math.max(hi[t][0] - lo[t][0], hi[t][1] - lo[t][1], hi[t][2] - lo[t][2]); }
  const cell = 1.5 * size / nt, grid = new Map(), pierce = (e, f, p, q) => {
    const a = v(f, 0), b = v(f, 1), c = v(f, 2), n = cross(sub(b, a), sub(c, a)), hp = n[0] * (p[0] - a[0]) + n[1] * (p[1] - a[1]) + n[2] * (p[2] - a[2]), hq = n[0] * (q[0] - a[0]) + n[1] * (q[1] - a[1]) + n[2] * (q[2] - a[2]), l = Math.hypot(...n);
    if (!(hp * hq < 0) || Math.min(Math.abs(hp), Math.abs(hq)) < 1e-9 * l) return false;
    const s = hp / (hp - hq), x = [0, 1, 2].map((j) => p[j] + s * (q[j] - p[j]));
    return [[a, b], [b, c], [c, a]].every(([g, h]) => { const m = cross(sub(h, g), sub(x, g)); return m[0] * n[0] + m[1] * n[1] + m[2] * n[2] > 1e-9 * l * l; });
  };
  const seen = new Set(), pairs = [];
  for (let t = 0; t < nt; t++) for (let x = Math.floor(lo[t][0] / cell); x <= hi[t][0] / cell; x++) for (let y = Math.floor(lo[t][1] / cell); y <= hi[t][1] / cell; y++) for (let z = Math.floor(lo[t][2] / cell); z <= hi[t][2] / cell; z++) {
    const k = `${x},${y},${z}`, g = grid.get(k); if (!g) { grid.set(k, [t]); continue; }
    for (const u of g) {
      if ([0, 1, 2].some((j) => lo[t][j] > hi[u][j] || lo[u][j] > hi[t][j]) || skip(t, u)) continue;
      const own = [0, 1, 2].map((q) => I[3 * t + q]); if ([0, 1, 2].some((q) => own.includes(I[3 * u + q]))) continue;
      const key = u * nt + t; if (seen.has(key)) continue; seen.add(key);
      if ([0, 1, 2].some((q) => pierce(t, u, v(t, q), v(t, (q + 1) % 3)) || pierce(u, t, v(u, q), v(u, (q + 1) % 3)))) pairs.push([u, t]);
    }
    g.push(t);
  }
  return pairs;
}
