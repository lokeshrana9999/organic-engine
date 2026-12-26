// Verifier's own measuring code. Shares nothing with the solver except Carrier.evaluate.
export const ROOT = 'file:///E:/projects/personal/engine/';
export const { makeTube, makeBulk } = await import(ROOT + 'src/carriers/index.ts');
export const { makeLeaf, carrierObstacle } = await import(ROOT + 'src/solvers/leaf/index.ts');
export const { assemble } = await import(ROOT + 'src/mesh/index.ts');
export const { check } = await import(ROOT + 'src/check/index.ts');
export type V = [number, number, number];
export const dot = (a: any, b: any) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
export const sub = (a: any, b: any): V => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
export function rng(seed: number) {
  let a = Math.imul(seed + 77, 2654435761) >>> 0;
  return () => { a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}
/** Signed distance to an ellipse, half axes a >= b, by bisection on the Lagrange multiplier. */
export function ellipse(x: number, y: number, a: number, b: number): number {
  if (Math.abs(a - b) < 1e-12) return Math.hypot(x, y) - a;
  x = Math.abs(x); y = Math.max(Math.abs(y), 1e-12);
  const g = (t: number) => ((a * x) / (t + a * a)) ** 2 + ((b * y) / (t + b * b)) ** 2 - 1;
  let lo = -b * b + b * y, hi = -b * b + Math.hypot(a * x, b * y) + a * a;
  for (let i = 0; i < 100; i++) { const m = (lo + hi) / 2; if (g(m) > 0) lo = m; else hi = m; }
  const t = (lo + hi) / 2, qx = (a * a * x) / (t + a * a), qy = (b * b * y) / (t + b * b), d = Math.hypot(x - qx, y - qy);
  return (x / a) ** 2 + (y / b) ** 2 < 1 ? -d : d;
}
export function ovalOf(r: number, aspect: number) {
  let s = 0; const n = 20000;
  for (let i = 0; i < n; i++) { const t = ((i + 0.5) * 2 * Math.PI) / n; s += Math.hypot(Math.sin(t), Math.cos(t) / aspect) / n; }
  return { a: r / s, b: r / s / aspect };
}
/** Straight elliptic stem along z whose surface is `gap` from the line y=0 at x=x0, and its exact distance. */
export function straight(r: number, aspect: number, deg: number, face: string, shift = 0, x0 = 60, gap = 0.3) {
  const { a, b } = ovalOf(r, aspect), t = (deg * Math.PI) / 180, top = Math.hypot(a * Math.sin(t), b * Math.cos(t)), y = (shift - top - gap) * (face === 'back' ? 1 : -1);
  const m = makeTube({ part: 'stem', points: [[x0, y, -80], [x0, y, 80]], radius: a, oval: b / a, up: [Math.cos(t), Math.sin(t), 0] });
  if (m.status !== 'ok') throw new Error(JSON.stringify(m.issues));
  return { a, b, carrier: m.carrier, dist: (p: any) => { const X = p[0] - x0, Y = p[1] - y; return ellipse(X * Math.cos(t) + Y * Math.sin(t), -X * Math.sin(t) + Y * Math.cos(t), a, b); } };
}
/** Signed distance to any carrier: hashed dense cloud, then local refinement. Large where nothing is within 4 mm. */
export function cloud(c: any, NU = 180, NV = 900) {
  const ch = c.charts[0].id, P = new Float64Array(3 * NU * NV), H = 4, grid = new Map<string, number[]>();
  for (let i = 0; i < NV; i++) for (let j = 0; j < NU; j++) {
    const k = i * NU + j, p = c.evaluate(ch, j / NU, (i + 0.5) / NV).point; P.set(p, 3 * k);
    const key = `${Math.floor(p[0] / H)},${Math.floor(p[1] / H)},${Math.floor(p[2] / H)}`; let g = grid.get(key); if (!g) grid.set(key, (g = [])); g.push(k);
  }
  return (p: any, within = 1.5): number => {
    const o = p.map((x: number) => Math.floor(x / H)); let best = Infinity, bk = -1;
    for (let a = -1; a <= 1; a++) for (let b = -1; b <= 1; b++) for (let d = -1; d <= 1; d++) for (const k of grid.get(`${o[0] + a},${o[1] + b},${o[2] + d}`) ?? []) {
      const q = (P[3 * k] - p[0]) ** 2 + (P[3 * k + 1] - p[1]) ** 2 + (P[3 * k + 2] - p[2]) ** 2; if (q < best) { best = q; bk = k; }
    }
    if (bk < 0) return 99; if (Math.sqrt(best) > within) { const s = c.evaluate(ch, (bk % NU) / NU, (Math.floor(bk / NU) + 0.5) / NV); return Math.sqrt(best) * (dot(sub(p, s.point), s.normal) < 0 ? -1 : 1); }
    { const s0 = c.evaluate(ch, (bk % NU) / NU, (Math.floor(bk / NU) + 0.5) / NV), e = dot(sub(p, s0.point), s0.normal); if (e > 0.25) return e; }
    let u = (bk % NU) / NU, v = (Math.floor(bk / NU) + 0.5) / NV, hu = 1 / NU, hv = 1 / NV, s = c.evaluate(ch, u, v), d2 = best;
    for (let it = 0; it < 200 && hu > 1e-8; it++) {
      let moved = false;
      const w = sub(p, s.point), A = dot(s.du, s.du), B = dot(s.du, s.dv), C = dot(s.dv, s.dv), x = dot(w, s.du), y = dot(w, s.dv), D = A * C - B * B;
      const tries: number[][] = [[hu, 0], [-hu, 0], [0, hv], [0, -hv], [hu, hv], [-hu, -hv], [hu, -hv], [-hu, hv]];
      if (D > 1e-12 * A * C) tries.unshift([(C * x - B * y) / D, (A * y - B * x) / D]);
      for (const [du, dv] of tries) {
        const U = u + du - Math.floor(u + du), V2 = Math.min(1 - 1e-9, Math.max(1e-9, v + dv)), q = c.evaluate(ch, U < 1 ? U : 0, V2), e = dot(sub(p, q.point), sub(p, q.point));
        if (e < d2 - 1e-15) { u = U < 1 ? U : 0; v = V2; s = q; d2 = e; moved = true; break; }
      }
      if (!moved) { hu /= 4; hv /= 4; }
    }
    return Math.sqrt(d2) * (dot(sub(p, s.point), s.normal) < 0 ? -1 : 1);
  };
}
/** Deepest place of the exact skin, over all charts, on a grid and then refined around the worst. */
export function deepest(leaf: any, dist: (p: any) => number, nv = 1601, nu = 61) {
  let worst = Infinity, at: any = null;
  for (const ch of leaf.charts) {
    const id = ch.id, end = id === 'root' || id === 'tip', thin = id === 'left' || id === 'right', n1 = end ? 41 : thin ? 3 : nu, n2 = end ? 3 : nv;
    let w = Infinity, bu = 0, bv = 0;
    for (let i = 0; i < n2; i++) for (let j = 0; j < n1; j++) { const u = j / (n1 - 1), v = i / (n2 - 1), d = dist(leaf.evaluate(id, u, v).point); if (d < w) { w = d; bu = u; bv = v; } }
    let hu = 1 / (n1 - 1), hv = 1 / (n2 - 1);
    for (let it = 0; it < 60 && hu > 1e-6; it++) {
      let m = false;
      for (const [x, y] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) { const u = Math.min(1, Math.max(0, bu + x * hu)), v = Math.min(1, Math.max(0, bv + y * hv)), d = dist(leaf.evaluate(id, u, v).point); if (d < w) { w = d; bu = u; bv = v; m = true; } }
      if (!m) { hu /= 2; hv /= 2; }
    }
    if (w < worst) { worst = w; at = [id, +bu.toFixed(4), +bv.toFixed(4)]; }
  }
  return { least: worst, at };
}
export function judge(leaf: any, stem: any, e1 = 0.5, e2 = 1) {
  const m = assemble([leaf.tessellate(e1), stem.tessellate(e2)]);
  const r = check({ mesh: m.mesh, contacts: [{ a: 'leaf', b: stem.part }], joins: [] } as any);
  const f = r.contacts.find((c: any) => c.a !== c.b);
  return { valid: r.valid, state: f?.state, depth: f?.depth, note: r.items.filter((i: any) => i.outcome !== 'pass' && i.outcome !== 'skipped').map((i: any) => i.name + ':' + i.outcome + ' ' + i.issues[0]?.message).join(' | ') };
}
export const why = (r: any) => r.status + (r.issues[0] ? ':' + r.issues[0].code : '');
