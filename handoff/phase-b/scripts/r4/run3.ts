// node run.ts <fork|leaf> <seed0> <seed1> <edge in the fillet as share of the fillet radius, comma list> [ways]
import { writeFileSync } from 'node:fs';
import { add, ballUnion, brief, check, cross, dot, facets, grad, leaf, len, level, mul, random, remesh, roundCone, roundUnion, sub, subject, through, truth, unit, type Field, type Shape, type Tri, type V } from './lib.ts';

/** Cubic smooth minimum: curvature is continuous too. Reaches as far as a fillet of about f. */
const cubicUnion = (a: Field, b: Field, f: number): Field => {
  const k = 2 * f, ga = grad(a), gb = grad(b);
  const F: any = (p: V) => { const x = a(p), y = b(p), q = Math.max(0, k - Math.abs(x - y)) / k; return Math.min(x, y) - (q * q * q * k) / 6; };
  F.g = (p: V): V => { const x = a(p), y = b(p), q = Math.max(0, k - Math.abs(x - y)) / k, w = (q * q) / 2; return x < y ? add(mul(ga(p), 1 - w), mul(gb(p), w)) : add(mul(gb(p), 1 - w), mul(ga(p), w)); };
  return F;
};
const KINDS = { ball: ballUnion, round: roundUnion, cubic: cubicUnion };
export interface Made extends Shape { say: string; type: keyof typeof KINDS; share: number; coarse: number; h?: number }
export function make(kind: string, seed: number): Made {
  const next = random(seed * 7919 + 13), p = (a: number, b: number) => a + (b - a) * next();
  const share = [0.3, 0.45, 0.65, 1][seed % 4], type = (['ball', 'round', 'cubic'] as const)[Math.floor(seed / 4) % 3];
  if (kind === 'control') {
    const c = (o: V, e: V, r: number) => roundCone(o, e, r, r), a = c([0, 0, -9], [0, 0, 9], 4), b = c([3, 0, 0], [13, 0, 0], 3);
    return { a, b, field: cubicUnion(a, b, 3), lo: [-5, -5, -14], hi: [17, 5, 14], fillet: 3, radius: 3, at: [4, 0, 0], type: 'cubic', share: 1, coarse: [1.4, 1.1, .9, .6][seed % 4], say: 'fork of irregular.test.ts' };
  }
  if (kind === 'fork' || kind === 'easy') {
    const r = 2.2, R = r * p(1.2, 2), lean = (kind === 'easy' ? p(78, 90) : p(35, 90)) * Math.PI / 180, f = share * r, back = Math.max(0, 1.05 * r + f * 1.15 + .2 - .92 * R);
    const d: V = [Math.sin(lean), 0, Math.cos(lean)], reach = (R + 3.5 * r + 1.5 * f) / Math.sin(lean) - back, down = R * 1.2 + 3 * r, up = d[2] * reach + 4;
    const a = roundCone([0, 0, -down], [p(-1, 1), p(-1, 1), up], R * 1.06, R * .92), b = roundCone([back, 0, 0], [back + d[0] * reach, p(-1, 1), d[2] * reach], r * 1.05, r * .85);
    return { a, b, field: KINDS[type](a, b, f), lo: [-R - 2.5, -R - 2.5, -down - R - 2], hi: [Math.max(R + 3, back + d[0] * reach + r + 1), R + 2.5, up + R + 2], fillet: f, radius: r, at: [R, 0, 0], type, share, coarse: .4 * r, say: `R/r ${(R / r).toFixed(2)} lean ${(lean * 57.3).toFixed(0)}` };
  }
  const r = 1.1, R = p(2.6, 3.4), lean = p(35, 90) * Math.PI / 180, f = share * r, h = p(.25, .4), w = p(1.4, 2.1);
  const x: V = [Math.sin(lean), 0, Math.cos(lean)], roll = p(0, 1) < .5 ? 0 : p(-1.2, 1.2), n: V = [-Math.cos(lean), 0, Math.sin(lean)], z = unit([n[0] * Math.cos(roll), Math.sin(roll), n[2] * Math.cos(roll)]);
  const l = (R + 4) / Math.sin(lean), top = x[2] * l + 4, a = roundCone([0, 0, -6], [p(-.5, .5), 0, top], R * 1.04, R * .95), b = leaf([0, 0, 0], x, z, l, w, w * p(1, 1.6), h);
  return { a, b, field: KINDS[type](a, b, f), lo: [-R - 1, -R - 2, -6 - R - 1], hi: [R + 9, R + 2, top + R + 1], fillet: f, radius: r, at: [R, 0, 0], type, share, coarse: .6, h, say: `R ${R.toFixed(2)} lean ${(lean * 57.3).toFixed(0)} roll ${roll.toFixed(2)} thick ${(2 * h).toFixed(2)} w ${w.toFixed(2)}` };
}
/** The seam of a mesh cut along it, in order, as evenly spaced points. */
function loop(s: Shape, m: Tri): V[] {
  const next = new Map<number, number>(), v = (i: number) => s.a(m.P[i]) - s.b(m.P[i]);
  for (let t = 0; t < m.T.length; t += 3) for (let k = 0; k < 3; k++) { const a = m.T[t + k], b = m.T[t + (k + 1) % 3], c = m.T[t + (k + 2) % 3]; if (m.seam!.has(a) && m.seam!.has(b) && !m.seam!.has(c) && v(c) < 0) next.set(a, b); }
  const start = next.keys().next().value!, out: V[] = []; let x = start;
  do { out.push(m.P[x]); x = next.get(x)!; } while (x !== start && x !== undefined && out.length < 1e5);
  if (x !== start || out.length !== next.size) throw new Error('seam is not one ring');
  return out;
}
const mean = (l: V[]): number => { let c: V = [0, 0, 0], total = 0; l.forEach((p, i) => { const q = l[(i + 1) % l.length], w = len(sub(p, q)); c = add(c, mul(add(p, q), w / 2)); total += w; }); c = mul(c, 1 / total); return l.reduce((x, p, i) => { const q = l[(i + 1) % l.length]; return x + len(sub(p, q)) * (len(sub(p, c)) + len(sub(q, c))) / 2; }, 0) / total; };
/** Rows square to the seam, as a method makes them that builds the blend itself. Open at both borders. */
function strip(s: Shape, ring: V[], across: number, along: number, rows: number): Tri {
  const g = grad(s.field), onto = (p: V): V => { for (let i = 0; i < 8; i++) { const v = s.field(p), d = g(p); if (Math.abs(v) < 1e-12) break; p = sub(p, mul(d, v / dot(d, d))); } return p; };
  const gs = grad((p) => s.a(p) - s.b(p)), meet = (p: V): V => { for (let i = 0; i < 15; i++) { const u = unit(g(p)), d = gs(p), t = sub(d, mul(u, dot(d, u))); p = onto(sub(p, mul(t, (s.a(p) - s.b(p)) / dot(t, t)))); } return p; };
  const sum = [0]; ring.forEach((p, i) => sum.push(sum[i] + len(sub(p, ring[(i + 1) % ring.length])))); const total = sum.at(-1)!, n = Math.max(8, Math.round(total / along));
  const P: V[] = [], T: number[] = [], w = 2 * rows + 1;
  for (let i = 0; i < n; i++) {
    const at = total * i / n, k = Math.min(ring.length - 1, sum.findIndex((x) => x > at) - 1), t = (at - sum[k]) / (sum[k + 1] - sum[k]), o = meet(add(mul(ring[k], 1 - t), mul(ring[(k + 1) % ring.length], t)));
    const u = unit(g(o)), d0 = gs(o), out: V[] = []; let dir = unit(sub(d0, mul(u, dot(d0, u))));
    const go = (sign: number): V[] => { const line: V[] = []; let p = o, d = mul(dir, sign); for (let j = 0; j < rows; j++) { for (let q = 0; q < 8; q++) { const to = onto(add(p, mul(d, across / 8))), m = unit(g(to)), e = sub(to, p); d = unit(sub(e, mul(m, dot(e, m)))); p = to; } line.push(p); } return line; };
    out.push(...go(-1).reverse(), o, ...go(1)); P.push(...out);
  }
  for (let i = 0; i < n; i++) for (let j = 0; j + 1 < w; j++) { const a = i * w + j, b = ((i + 1) % n) * w + j; T.push(a, b, b + 1, a, b + 1, a + 1); }
  // Facing outwards.
  const c = cross(sub(P[T[1]], P[T[0]]), sub(P[T[2]], P[T[0]])); if (dot(c, g(P[T[0]])) < 0) for (let i = 0; i < T.length; i += 3) [T[i], T[i + 1]] = [T[i + 1], T[i]];
  return { P, T };
}
/** How the surface really turns at the place the checker names: least and largest exact turn over tiny steps there, and across the facets. */
export function local(s: Shape, m: Tri, at: V): string {
  const g = grad(s.field), n = (p: V) => unit(g(p)), ang = (a: V, b: V) => Math.atan2(len(cross(a, b)), dot(a, b)) * 180 / Math.PI;
  const e = new Map<string, number>(); let best = 1e9, hit = '';
  for (let t = 0; t < m.T.length / 3; t++) for (let k = 0; k < 3; k++) { const i = m.T[3 * t + k], j = m.T[3 * t + (k + 1) % 3], q = i < j ? i + ',' + j : j + ',' + i, o = e.get(q); if (o === undefined) { e.set(q, t); continue; }
    const d = len(sub(mul(add(m.P[i], m.P[j]), .5), at)); if (d >= best) continue; best = d;
    const c = [t, o].map((x) => [0, 1, 2].map((y) => m.P[m.T[3 * x + y]])), cen = c.map(([a, b, z]) => mul(add(add(a, b), z), 1 / 3)), fn = c.map(([a, b, z]) => unit(cross(sub(b, a), sub(z, a))));
    hit = `facets ${ang(fn[0], fn[1]).toFixed(1)} exact ${ang(n(cen[0]), n(cen[1])).toFixed(1)} length ${len(sub(m.P[i], m.P[j])).toFixed(3)}`; }
  return hit;
}
if (process.argv[1].endsWith('run3.ts')) {
  const [kind, s0, s1, list, only] = process.argv.slice(2);
  for (let seed = +s0; seed < +s1; seed++) {
    try {
      const s = make(kind, seed), base0 = level(s, Math.min(.3 * s.radius, s.h ? .8 * s.h : 1), 2), base = through(s, base0), ring = loop(s, base);
      s.radius = Math.min(s.radius, .97 * mean(ring));
      const H = [3e-2, 1e-2, 1e-3, 1e-4], t = H.map((h) => truth(s, base0.P, h * s.fillet)), tight = Math.max(...t.map((x, i) => (x * Math.PI) / 180 / H[i])), smooth = tight < 6 && t[3] < .1;
      console.log(`# ${kind} ${seed} ${s.type} f/r ${s.share} ${s.say} declared ${s.radius.toFixed(2)}; exact normal turns ${t.map((x) => x.toFixed(3))} deg over .03,.01,.001,.0001 f; least bend radius ${(1 / tight).toFixed(2)} f; ${smooth ? 'smooth' : 'NOT SMOOTH'}`);
      if (!smooth) continue;
      for (const k of list.split(',').map(Number)) {
        const e = k * s.fillet, E = Math.max(e, s.coarse), size = (q: V): number => { const x = s.a(q), y = s.b(q), d = Math.abs(x - y); let z = Math.min(E, Math.max(e, e + .35 * (d - 1.3 * s.fillet))); if (s.h && Math.abs(y) < .01) { const g = grad(s.b)(q), away = Math.abs(dot(g, grad(s.b)(add(q, mul(g, -s.h * .5))))); if (away < .999 || Math.abs(away - 1) > 1e-3) z = Math.min(z, .7 * s.h); } return z; };
        let seamed: Tri | undefined, plain: Tri | undefined;
        const ways: Record<string, () => Tri> = {
          kept: () => (seamed = remesh(s, base, size)), zig: () => (plain = remesh(s, base0, size)), cut: () => through(s, plain ??= remesh(s, base0, size)),
          rough: () => remesh(s, base, size, 2), level: () => level(s, e, 10), level0: () => level(s, e, 0),
          grid: () => strip(s, ring, e, e, Math.min(14, Math.ceil(1.2 / k) + 2)), long: () => strip(s, ring, e, Math.min(3 * e, .5 * s.radius), Math.min(14, Math.ceil(1.2 / k) + 2)),
        };
        for (const [name, way] of Object.entries(ways)) {
          if (only && !only.split(',').includes(name)) continue;
          if (name.startsWith('level') && (e < .3 || e > (s.h ? s.h : 1.2))) continue;
          const m = way(), q = facets(s, m), r = check(subject(s, m, kind !== 'leaf' ? ['tube', 'tube'] : ['tube', 'sheet'], !['grid', 'long'].includes(name))), it = r.items.find((x: any) => x.name === 'join');
          const off = Math.max(...m.P.map((p) => Math.abs(s.field(p)))), cr = it.issues.find((x: any) => x.code === 'join-crease');
          const other = r.items.filter((x: any) => x.outcome === 'fail').flatMap((x: any) => x.issues.map((y: any) => y.code)).filter((c: string) => c !== 'join-unresolved' && c !== 'join-crease');
          const verdict = cr ? 'CREASE' : other.length ? 'OTHER' : r.valid ? 'valid' : 'open';
          console.log(['R', kind, seed, s.type, s.share, name, k, verdict, 'tri', m.T.length / 3, 'edge', e.toFixed(3), 'turn', q.turn.toFixed(0), 'min', q.min.toFixed(3), 'off', off.toExponential(0), other.join('+') || '-', cr ? `said ${cr.observed.toFixed(1)} ${local(s, m, cr.at)}` : verdict === 'valid' ? '' : brief(r)].join(' '));
        }
      }
    } catch (x: any) { console.log('ERR', kind, seed, x.stack); }
  }
}
