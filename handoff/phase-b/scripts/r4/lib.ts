// Exactly smooth joints: exact fields, exact fillets, and several ways to mesh them.
const R = 'file:///E:/projects/personal/engine/';
export const { check } = await import(R + 'src/check/index.ts');
export const { random } = await import(R + 'test/support.ts');
const Module = (await import(R + 'node_modules/manifold-3d/manifold.js')).default;
const solid = await Module(); solid.setup();
export type V = [number, number, number];
export type Field = (p: V) => number;
export const add = (a: V, b: V): V => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
export const sub = (a: V, b: V): V => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
export const mul = (a: V, s: number): V => [a[0] * s, a[1] * s, a[2] * s];
export const dot = (a: V, b: V): number => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
export const cross = (a: V, b: V): V => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
export const len = (a: V): number => Math.hypot(a[0], a[1], a[2]);
export const unit = (a: V): V => mul(a, 1 / (len(a) || 1));

/** Exact distance to a cone with round ends (hull of two balls). */
export function roundCone(a: V, b: V, r1: number, r2: number): Field {
  const ba = sub(b, a), l2 = dot(ba, ba), rr = r1 - r2, a2 = l2 - rr * rr, il2 = 1 / l2;
  return (p) => {
    const pa = sub(p, a), y = dot(pa, ba), z = y - l2, q = sub(mul(pa, l2), mul(ba, y)), x2 = dot(q, q), y2 = y * y * l2, z2 = z * z * l2, k = Math.sign(rr) * rr * rr * x2;
    if (Math.sign(z) * a2 * z2 > k) return Math.sqrt(x2 + z2) * il2 - r2;
    if (Math.sign(y) * a2 * y2 < k) return Math.sqrt(x2 + y2) * il2 - r1;
    return (Math.sqrt(x2 * a2 * il2) + y * rr) * il2 - r1;
  };
}
/** Exact distance to a leaf: flat region between two circles (hull), thickened by h all round. o base, x along, z up. */
export function leaf(o: V, x: V, z: V, length: number, w1: number, w2: number, h: number): Field {
  const y = cross(z, x), flat = roundCone([0, 0, 0], [length, 0, 0], w1 - h, w2 - h);
  return (p) => {
    const d = sub(p, o), e = flat([dot(d, x), dot(d, y), 0]), t = dot(d, z);
    return e <= 0 ? Math.abs(t) - h : Math.hypot(e, t) - h;
  };
}
export const grad = (f: Field, h = 1e-5): ((p: V) => V) => (f as any).g ?? ((p: V): V => [
  (f([p[0] + h, p[1], p[2]]) - f([p[0] - h, p[1], p[2]])) / (2 * h), (f([p[0], p[1] + h, p[2]]) - f([p[0], p[1] - h, p[2]])) / (2 * h), (f([p[0], p[1], p[2] + h]) - f([p[0], p[1], p[2] - h])) / (2 * h)]);

/** Fillet that is a quarter circle in (a, b): tangent to both surfaces whatever their angle. */
export const roundUnion = (a: Field, b: Field, f: number): Field => {
  const F: any = (p: V) => { const x = a(p), y = b(p); return Math.max(f, Math.min(x, y)) - Math.hypot(Math.max(f - x, 0), Math.max(f - y, 0)); };
  const ga = grad(a), gb = grad(b);
  F.g = (p: V): V => { const x = f - a(p), y = f - b(p); if (y <= 0) return ga(p); if (x <= 0) return gb(p); const l = Math.hypot(x, y); return add(mul(ga(p), x / l), mul(gb(p), y / l)); };
  return F;
};
/** Fillet left by a ball of radius f rolled along the crossing: a true constant-radius fillet. a, b exact distances. */
export function ballUnion(a: Field, b: Field, f: number): Field {
  const ga = grad(a), gb = grad(b);
  /** Middle of the ball whose fillet p belongs to, if any. */
  const centre = (p: V, x: number, y: number): V | undefined => {
    if (x >= 2 * f || y >= 2 * f || Math.min(x, y) < -f) return undefined;
    // Newton, in the plane through p square to the line of centres.
    let c = p;
    for (let i = 0; i < 25; i++) {
      const A = ga(c), B = gb(c), T = cross(A, B), det = dot(T, T);
      if (det < 1e-8) return undefined;
      const ra = f - a(c), rb = f - b(c), rt = dot(sub(p, c), T);
      const s = mul(add(add(mul(cross(B, T), ra), mul(cross(T, A), rb)), mul(T, rt)), 1 / det), l = len(s);
      c = add(c, l > f ? mul(s, f / l) : s);
      if (l < 1e-8) break;
    }
    if (Math.abs(a(c) - f) > 1e-7 || Math.abs(b(c) - f) > 1e-7) return undefined;
    // p counts to the fillet when it lies between the two feet.
    const A = mul(ga(c), -1), B = mul(gb(c), -1), T = cross(A, B), d = sub(p, c);
    return dot(cross(A, d), T) < 0 || dot(cross(d, B), T) < 0 ? undefined : c;
  };
  const F: any = (p: V) => { const x = a(p), y = b(p), c = centre(p, x, y); return c ? f - len(sub(p, c)) : Math.min(x, y); };
  F.g = (p: V): V => { const x = a(p), y = b(p), c = centre(p, x, y); return c ? unit(sub(c, p)) : x < y ? ga(p) : gb(p); };
  return F;
}

export interface Shape { a: Field; b: Field; field: Field; lo: V; hi: V; fillet: number; radius: number; at: V }
export interface Tri { P: V[]; T: number[]; seam?: Set<number> }

const maker = (field: Field) => {
  const g = grad(field);
  const onto = (p: V): V => { for (let i = 0; i < 8; i++) { const v = field(p); if (Math.abs(v) < 1e-12) break; const s = g(p); p = sub(p, mul(s, v / Math.max(0.05, dot(s, s)))); } return p; };
  return { g, onto };
};
export function level(s: Shape, edge: number, smooth: number): Tri {
  const { g, onto } = maker(s.field);
  const m = solid.Manifold.levelSet((p: V) => -s.field([p[0], p[1], p[2]]), { min: s.lo, max: s.hi }, edge, 0, edge * .05).getMesh();
  let P: V[] = Array.from({ length: m.numVert }, (_, i) => onto([0, 1, 2].map((k) => m.vertProperties[m.numProp * i + k]) as V));
  const T = Array.from(m.triVerts as Uint32Array), ring = P.map(() => new Set<number>());
  for (let i = 0; i < T.length; i++) { const a = T[i], b = T[i % 3 === 2 ? i - 2 : i + 1]; ring[a].add(b); ring[b].add(a); }
  for (let r = 0; r < smooth; r++) P = P.map((p, i) => {
    const u = unit(g(p)), d = sub(mul([...ring[i]].reduce((x, q) => add(x, P[q]), [0, 0, 0] as V), 1 / ring[i].size), p);
    return onto(add(p, mul(sub(d, mul(u, dot(d, u))), 0.6)));
  });
  return { P, T };
}
/** Cuts the mesh along split = 0. */
export function through(s: Shape, { P, T }: Tri): Tri {
  const split: Field = (p) => s.a(p) - s.b(p), { g, onto } = maker(s.field), gs = grad(split);
  const meet = (p: V): V => { for (let i = 0; i < 20; i++) { const u = unit(g(p)), d = gs(p), t = sub(d, mul(u, dot(d, u))); p = onto(sub(p, mul(t, split(p) / Math.max(1e-3, dot(t, t))))); } return p; };
  const pts = P.slice(), side = P.map(split), made = new Map<string, number>(), out: number[] = [], seam = new Set<number>();
  const between = (a: number, b: number): number => {
    const key = a < b ? a + ',' + b : b + ',' + a; let v = made.get(key);
    if (v === undefined) { const t = side[a] / (side[a] - side[b]); v = pts.push(meet(add(mul(P[a], 1 - t), mul(P[b], t)))) - 1; made.set(key, v); side.push(0); seam.add(v); }
    return v;
  };
  for (let i = 0; i < T.length; i += 3) {
    const o = [0, 1, 2].flatMap((k) => { const a = T[i + k], b = T[i + ((k + 1) % 3)]; return side[a] * side[b] < 0 ? [a, between(a, b)] : [a]; });
    if (o.length === 3) { out.push(...o); continue; }
    for (const z of [1, -1]) {
      const own = o.filter((v) => side[v] * z >= 0);
      if (own.length === 4 && len(sub(pts[own[1]], pts[own[3]])) < len(sub(pts[own[0]], pts[own[2]]))) own.push(own.shift()!);
      for (let k = 1; k + 1 < own.length; k++) out.push(own[0], own[k], own[k + 1]);
    }
  }
  return { P: pts, T: out, seam };
}
/** Remeshing to even triangles: split, collapse, flip, relax, back onto the exact surface. Keeps the seam as a line when there is one. */
export function remesh(s: Shape, m: Tri, size: (p: V) => number, rounds = 6): Tri {
  const split: Field = (p) => s.a(p) - s.b(p), { g, onto } = maker(s.field), gs = grad(split);
  const meet = (p: V): V => { for (let i = 0; i < 12; i++) { const u = unit(g(p)), d = gs(p), t = sub(d, mul(u, dot(d, u))); p = onto(sub(p, mul(t, split(p) / Math.max(1e-3, dot(t, t))))); } return p; };
  const P = m.P.slice(), seam = new Set(m.seam ?? []);
  let F: ([number, number, number] | null)[] = [];
  for (let i = 0; i < m.T.length; i += 3) F.push([m.T[i], m.T[i + 1], m.T[i + 2]]);
  const seamEdges = new Set<string>(), K = (a: number, b: number) => (a < b ? a + ',' + b : b + ',' + a);
  if (seam.size) { const cen = (f: number[]) => split(P[f.find((v) => !seam.has(v)) ?? f[0]]); const e = new Map<string, number[][]>(); for (const f of F) for (let k = 0; k < 3; k++) { const a = f![k], b = f![(k + 1) % 3]; if (seam.has(a) && seam.has(b)) { const q = K(a, b); e.set(q, [...(e.get(q) ?? []), f!]); } } for (const [q, l] of e) if (l.length === 2 && cen(l[0]) * cen(l[1]) < 0) seamEdges.add(q); }
  const fn = (a: V, b: V, c: V): V => cross(sub(b, a), sub(c, a));
  const good = (a: V, b: V, c: V): boolean => { const n = fn(a, b, c), l = len(n); return l > 1e-9 && dot(n, unit(g(mul(add(add(a, b), c), 1 / 3)))) > 0.3 * l; };
  let at: Set<number>[] = [];
  const build = () => { F = F.filter(Boolean); at = P.map(() => new Set()); F.forEach((f, i) => f!.forEach((v) => at[v].add(i))); };
  const edges = () => { const e = new Set<string>(); for (const f of F) if (f) for (let k = 0; k < 3; k++) e.add(K(f[k], f[(k + 1) % 3])); return [...e].map((x) => x.split(',').map(Number)); };
  const faces = (a: number, b: number) => [...at[a]].filter((i) => at[b].has(i));
  const nb = (v: number) => { const o = new Set<number>(); for (const i of at[v]) for (const w of F[i]!) if (w !== v) o.add(w); return o; };
  for (let r = 0; r < rounds; r++) {
    build();
    for (const [a, b] of edges()) {
      const L = size(mul(add(P[a], P[b]), 0.5)); if (len(sub(P[a], P[b])) < 1.35 * L) continue;
      const fs = faces(a, b); if (fs.length !== 2) continue;
      const on = seamEdges.has(K(a, b)), mid = mul(add(P[a], P[b]), 0.5), v = P.push(on ? meet(mid) : onto(mid)) - 1; at.push(new Set());
      if (on) { seam.add(v); seamEdges.delete(K(a, b)); seamEdges.add(K(a, v)); seamEdges.add(K(v, b)); }
      for (const i of fs) { const f = F[i]!, k = f.findIndex((x, j) => K(x, f[(j + 1) % 3]) === K(a, b)), x = f[k], y = f[(k + 1) % 3], z = f[(k + 2) % 3]; F[i] = [x, v, z]; const j = F.push([v, y, z]) - 1; at[y].delete(i); at[y].add(j); at[z].add(j); at[v].add(i); at[v].add(j); }
    }
    for (let [a, b] of edges()) {
      if (!at[a].size || !at[b].size) continue; const fs = faces(a, b); if (fs.length !== 2) continue;
      const L = size(P[a]); if (len(sub(P[a], P[b])) > 0.75 * L) continue;
      if (seam.has(b)) [a, b] = [b, a]; // b goes into a
      const both = seam.has(a) && seam.has(b); if (both && !seamEdges.has(K(a, b))) continue; if (both && seam.size < 8) continue;
      const na = nb(a), nbb = nb(b), common = [...na].filter((x) => nbb.has(x)); if (common.length !== 2) continue;
      if (common.some((x) => at[x].size <= 3)) continue;
      const to = both ? meet(mul(add(P[a], P[b]), 0.5)) : seam.has(a) ? P[a] : onto(mul(add(P[a], P[b]), 0.5));
      if ([...nbb, ...na].some((x) => x !== a && x !== b && len(sub(P[x], to)) > 1.35 * L)) continue;
      const fine = (v: number) => [...at[v]].every((i) => fs.includes(i) || (() => { const q = F[i]!.map((x) => (x === v ? to : P[x])); return good(q[0], q[1], q[2]); })());
      if (!fine(a) || !fine(b)) continue;
      P[a] = to; for (const i of fs) { for (const x of F[i]!) at[x].delete(i); F[i] = null; }
      for (const i of [...at[b]]) { F[i] = F[i]!.map((x) => (x === b ? a : x)) as any; at[a].add(i); } at[b].clear();
      if (seam.has(b)) { for (const e of [...seamEdges]) { const [x, y] = e.split(',').map(Number); if (x !== b && y !== b) continue; seamEdges.delete(e); const o = x === b ? y : x; if (o !== a) seamEdges.add(K(a, o)); } seam.delete(b); }
    }
    for (const [a, b] of edges()) {
      if (seamEdges.has(K(a, b))) continue; const fs = faces(a, b); if (fs.length !== 2) continue;
      const c = F[fs[0]]!.find((x) => x !== a && x !== b)!, d = F[fs[1]]!.find((x) => x !== a && x !== b)!; if (c === d || faces(c, d).length || nb(c).has(d)) continue;
      const v = (x: number) => at[x].size - (seam.has(x) ? 6 : 6), dev = (q: number[]) => q.reduce((t, x) => t + x * x, 0);
      if (dev([v(a) - 1, v(b) - 1, v(c) + 1, v(d) + 1]) >= dev([v(a), v(b), v(c), v(d)])) continue;
      const f = F[fs[0]]!, k = f.indexOf(a), [x, y] = f[(k + 1) % 3] === b ? [a, b] : [b, a]; // x->y in f, c after
      if (!good(P[x], P[d], P[c]) || !good(P[d], P[y], P[c])) continue;
      F[fs[0]] = [x, d, c]; F[fs[1]] = [d, y, c]; at[y].delete(fs[0]); at[x].delete(fs[1]); at[x].add(fs[0]); at[y].add(fs[1]); at[c].add(fs[1]); at[d].add(fs[0]);
    }
    for (let q = 0; q < 2; q++) for (let v = 0; v < P.length; v++) {
      if (!at[v].size) continue; const on = seam.has(v), ns = on ? [...nb(v)].filter((x) => seamEdges.has(K(v, x))) : [...nb(v)]; if (!ns.length) continue;
      const u = unit(g(P[v])), d = sub(mul(ns.reduce((x, y) => add(x, P[y]), [0, 0, 0] as V), 1 / ns.length), P[v]);
      const to = add(P[v], mul(sub(d, mul(u, dot(d, u))), on ? 0.4 : 0.7)), old = P[v]; P[v] = on ? meet(to) : onto(to);
      if (![...at[v]].every((i) => { const f = F[i]!; return good(P[f[0]], P[f[1]], P[f[2]]); })) P[v] = old;
    }
  }
  build();
  const id = new Map<number, number>(), Q: V[] = [], T: number[] = [], S = new Set<number>();
  for (const f of F) for (const v of f!) { let i = id.get(v); if (i === undefined) { i = Q.push(P[v]) - 1; id.set(v, i); if (seam.has(v)) S.add(i); } T.push(i); }
  return { P: Q, T, seam: S.size ? S : undefined };
}

/** Subject for the checker, with honest addresses outside the fillet and NO_CHART on it. */
export function subject(s: Shape, { P, T }: Tri, kind = ['tube', 'tube'], closed = true): any {
  const { g } = maker(s.field), n = P.length, nt = T.length / 3, NO = 0xffff, split: Field = (p) => s.a(p) - s.b(p), v = P.map(split);
  const trianglePart = Uint16Array.from({ length: nt }, (_, t) => (v[T[3 * t]] + v[T[3 * t + 1]] + v[T[3 * t + 2]] < 0 ? 0 : 1)), side = new Uint8Array(n);
  for (let i = 0; i < T.length; i++) side[T[i]] |= 1 << trianglePart[(i / 3) | 0];
  const home = Float64Array.from(P.flat()), normals = P.map((p) => unit(g(p)));
  const charts = [{ id: 'side', periodic: [false, false], restSize: [1, 1] }];
  return {
    mesh: {
      units: 'mm', parts: ['a', 'b'].map((name, i) => ({ name, kind: kind[i], charts, closed })), positions: home.slice(), indices: Uint32Array.from(T), trianglePart,
      vertexPart: Uint16Array.from(side, (x, i) => (x === 1 ? 0 : x === 2 ? 1 : v[i] < 0 ? 0 : 1)),
      vertexChart: Uint16Array.from(P, (p) => (Math.min(Math.abs(s.a(p)), Math.abs(s.b(p))) > 1e-7 ? NO : 0)),
      uv: Float64Array.from({ length: 2 * n }, (_, i) => (i % 2 ? 0 : i / 2 / n)), pointId: Uint32Array.from(P, (_, i) => i),
      surfaceNormals: Float64Array.from(normals.flat()), relief: new Float64Array(n), bend: new Float64Array(n),
    },
    contacts: [], joins: [{ a: 'a', b: 'b', radius: s.radius }],
    resolve: (_: string, __: string, u: number) => { const i = Math.round(u * n); return [home[3 * i], home[3 * i + 1], home[3 * i + 2]]; },
  };
}
export const brief = (r: any): string => r.items.filter((x: any) => x.outcome !== 'pass' && x.outcome !== 'skipped').map((x: any) => x.name + ':' + x.outcome + ' ' + x.issues.map((y: any) => `${y.code} ${Number(y.observed).toFixed(2)}@${y.at?.map((q: number) => q.toFixed(2))}`).join('|')).join('; ') || 'valid';

/** Largest turn in degrees of the exact normal over a step of `h`, sampled at vertices in random directions: goes to 0 with h when there is no crease. */
export function truth(s: Shape, P: V[], h: number, seed = 1): number {
  const { g, onto } = maker(s.field), next = random(seed); let most = 0;
  const near = P.filter((p) => Math.abs(s.a(p) - s.b(p)) < 1.6 * s.fillet);
  for (let i = 0; i < 4000; i++) {
    const p = near[Math.floor(next() * near.length)], u = unit(g(p)), d = unit(cross(u, [next() - .5, next() - .5, next() - .5])), t = s.fillet * 1.2 * (next() - .5);
    const a = onto(add(p, mul(d, t))), b = onto(add(a, mul(unit(sub(d, mul(unit(g(a)), dot(d, unit(g(a)))))), h))), x = unit(g(a)), y = unit(g(b));
    most = Math.max(most, Math.atan2(len(cross(x, y)), dot(x, y)) * 180 / Math.PI);
  }
  return most;
}
/** Largest angle between neighbouring triangles near the join, degrees; most a facet deviates from the exact normal; edge lengths. */
export function facets(s: Shape, { P, T }: Tri): { turn: number; edge: number; min: number } {
  const n: V[] = [], m = new Map<string, number>(); let turn = 0, e = 0, c = 0, min = 1e9;
  for (let t = 0; t < T.length / 3; t++) { const [a, b, d] = [0, 1, 2].map((k) => P[T[3 * t + k]]); n.push(unit(cross(sub(b, a), sub(d, a))));
    for (let k = 0; k < 3; k++) { const i = T[3 * t + k], j = T[3 * t + (k + 1) % 3], q = i < j ? i + ',' + j : j + ',' + i, o = m.get(q); if (o === undefined) { m.set(q, t); continue; }
      if (Math.abs(s.a(P[i]) - s.b(P[i])) > 1.5 * s.fillet) continue; const l = len(sub(P[i], P[j])); e += l; c++; min = Math.min(min, l); turn = Math.max(turn, Math.atan2(len(cross(n[t], n[o])), dot(n[t], n[o])) * 180 / Math.PI); } }
  return { turn, edge: e / c, min };
}
