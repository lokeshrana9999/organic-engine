import { readFileSync, writeFileSync } from 'node:fs';
const f = new URL('./lib.ts', import.meta.url); let s = readFileSync(f, 'utf8');
s = s.slice(0, s.indexOf('/**\n * Cut the mesh by the plane'));
s = s.replace('const J = section(T, N, next, id, t, u, i, j, p, q, radius);', 'const fit = jumpAcross(m, unit(sub(q, p)), unit(add(N[t], N[u])), t, u); const J = fit.jump - fit.err; if (blendy || seam) rawJump = Math.max(rawJump, fit.jump); if (fit.few) unread++;');
s = s.replace('const over: number[] = [];', `const over: number[] = []; let rawJump = 0, unread = 0;
  const VN = new Map<number, V>(); for (let t = 0; t < nt; t++) { const a = len(cross(sub(T[t][1], T[t][0]), sub(T[t][2], T[t][0]))); for (let k = 0; k < 3; k++) VN.set(id(3 * t + k), add(VN.get(id(3 * t + k)) ?? [0, 0, 0], mul(N[t], a))); }
  /** One curved patch per side of the edge, each fitted to that side's own points only; the slopes they give at the edge are compared. */
  const jumpAcross = (m: V, along: V, up: V, t: number, u: number) => {
    const out = cross(along, up);
    const side = (start: number, sign: number) => {
      const list = [start], had = new Set(list), pts = new Map<number, V>();
      for (let n = 0; n < list.length && n < 400; n++) {
        const x = list[n]; let any = false;
        for (let k = 0; k < 3; k++) { const v = id(3 * x + k), d = sub(T[x][k], m), o = sign * dot(d, out); if (o < -1e-9 || dot(unit(VN.get(v)!), up) < 0.5) continue; any = true; pts.set(v, [o, dot(d, along), dot(d, up)]); }
        if (!any || pts.size >= 14) { if (pts.size >= 14) break; continue; }
        for (let k = 0; k < 3; k++) { const y = next[3 * x + k]; if (y >= 0 && !had.has(y) && y !== t && y !== u && dot(N[y], up) > 0.5) { had.add(y); list.push(y); } }
      }
      const P = [...pts.values()]; if (P.length < 8) return undefined;
      const h = Math.max(...P.map((p) => Math.hypot(p[0], p[1]))), rows = P.map(([x, y]) => [1, x / h, y / h, (x / h) ** 2, (x * y) / h / h, (y / h) ** 2]), z = P.map((p) => p[2] / h);
      const c = solve(rows, z); if (!c) return undefined;
      const res = Math.sqrt(rows.reduce((q, r, i) => q + (r.reduce((a, b, k) => a + b * c[k], 0) - z[i]) ** 2, 0) / Math.max(1, P.length - 6)), wide = Math.max(...P.map((p) => p[0])) / h;
      return { slope: Math.atan(c[1]) * DEG, err: 2 * Math.atan(res / wide) * DEG };
    };
    const a = side(t, -1), b = side(u, 1); if (!a || !b) return { jump: 0, err: 0, few: true };
    return { jump: Math.abs(a.slope + b.slope), err: a.err + b.err, few: false };
  };`);
s = s.replace('edgesOver5: over.length });', `edgesOver5: over.length, rawJumpDeg: rawJump, edgesUnread: unread });
  let bn = 0; for (let v = 0; v < nv; v++) if (mesh.vertexChart[v] === NO) bn = Math.max(bn, ang(VN.get(mesh.pointId[v])!, at(mesh.surfaceNormals, v))); R.blendNormalOffDeg = bn;`);
s += `function solve(A: number[][], z: number[]): number[] | undefined {
  // QR by Gram-Schmidt, twice
  const n = A[0].length, Q = Array.from({ length: n }, (_, k) => A.map((r) => r[k])), R = Array.from({ length: n }, () => new Array(n).fill(0));
  for (let k = 0; k < n; k++) { const l0 = Math.hypot(...Q[k]); for (let r = 0; r < 2; r++) for (let j = 0; j < k; j++) { const d = Q[k].reduce((s, x, i) => s + x * Q[j][i], 0); R[j][k] += d; Q[k] = Q[k].map((x, i) => x - d * Q[j][i]); } const l = Math.hypot(...Q[k]); if (l < 1e-3 * l0) return undefined; R[k][k] = l; Q[k] = Q[k].map((x) => x / l); }
  const y = Q.map((q) => q.reduce((s, x, i) => s + x * z[i], 0)), c = new Array(n).fill(0);
  for (let k = n - 1; k >= 0; k--) c[k] = (y[k] - R[k].reduce((s, x, j) => (j > k ? s + x * c[j] : s), 0)) / R[k][k];
  return c;
}
`;
writeFileSync(f, s);
