// A finer mesh in some places of a finished one, such as along lines too narrow for the rest of it.
//
// Triangles are cut in two across their longest edge until every one is as small as the place asks for. A neighbour is cut along,
// so the mesh stays closed, and as only longest edges are cut, no triangle gets much thinner than those it started from. New
// vertices get an address between the two they came from and lie on the exact surface there.
//
// The blend of a join has no addresses, so its triangles and their borders stay as they are.
import { NO_CHART, type Carrier, type Mesh, type SurfacePoint, type Vec3 } from '../contract/types.ts';
import { cross, dist, dot, len, sub } from '../math/vec.ts';

/** Edge length wanted at an address, mm; Infinity where any will do. */
export type Wanted = (chart: string, u: number, v: number) => number;

/** Two addresses of one point may lie this far apart, mm. */
const SAME = 1e-6;
/** Edges of triangles that lie the wrong way round are cut down to this length, mm, and one that leans over more than this cosine counts as one. */
const SHORTEST = 0.02, LEANS = 0.1;
const PASSES = 40, LOOKS = 20;
/** How far beside an edge its middle may lie, as a share of its length. */
const BESIDE = 0.05;
/** Rounds of turning edges, and the sine of an angle no new triangle may be sharper than. */
const SWEEPS = 6, THIN = 0.3;

const mixed3 = (a: Vec3, b: Vec3): Vec3 => [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2, (a[2] + b[2]) / 2];

/** `probe`: how far apart to look for places that want more, mm. `height`: what will be raised, so that edges run along it. `upright`: whether triangles that come to lie on their edge or the wrong way round are cut as well; new vertices then stay halfway between two addresses. Gives nothing when it would take more than `room` further vertices. */
export function refine(mesh: Mesh, carrier: Carrier, wanted: Wanted, probe: number, room: number, height?: (chart: string, u: number, v: number) => number, upright = false): { mesh: Mesh; added: number } | undefined {
  const part = mesh.parts.findIndex((p) => p.name === carrier.part), { charts } = carrier, before = mesh.pointId.length;
  const positions = Array.from(mesh.positions), normals = Array.from(mesh.surfaceNormals), uv = Array.from(mesh.uv), chart = Array.from(mesh.vertexChart), point = Array.from(mesh.pointId), bend: number[] = [];
  let points = point.reduce((m, x) => Math.max(m, x), 0) + 1;
  const at = (i: number): Vec3 => [positions[3 * i], positions[3 * i + 1], positions[3 * i + 2]];
  const key = (a: number, b: number): number => { const p = point[a], q = point[b]; return p < q ? p * 2 ** 26 + q : q * 2 ** 26 + p; };
  type Triangle = [number, number, number];
  let own: Triangle[] = [];
  const fixed = new Set<number>(), fixedTriangle = new Set<Triangle>(), settled = new Set<Triangle>(), sides = ([a, b, c]: Triangle): [number, number][] => [[a, b], [b, c], [c, a]];
  for (let t = 0; t < mesh.trianglePart.length; t++) {
    const three: Triangle = [mesh.indices[3 * t], mesh.indices[3 * t + 1], mesh.indices[3 * t + 2]], mine = mesh.trianglePart[t] === part;
    if (mine) own.push(three);
    if (!mine || three.some((i) => mesh.vertexPart[i] !== part || chart[i] === NO_CHART || chart[i] !== chart[three[0]])) { for (const [a, b] of sides(three)) fixed.add(key(a, b)); settled.add(three); fixedTriangle.add(three); }
  }

  /** Whether an edge runs straight in its chart along one coordinate, as the borders of a chart do. */
  const straight = (a: number, b: number): boolean => uv[2 * a] === uv[2 * b] || uv[2 * a + 1] === uv[2 * b + 1];
  /** Whether the longest side of a triangle has to stay. Cutting its other sides would only make it flatter. */
  const held = (t: Triangle): boolean => { let far = -1, stays = false; for (const [a, b] of sides(t)) { const long = dist(at(a), at(b)); if (long > far) { far = long; stays = fixed.has(key(a, b)); } } return stays; };
  /** Longest side that may be cut, by length and then by its points, so that both its triangles agree. */
  const longest = (t: Triangle): { a: number; b: number; long: number; id: number } | undefined => {
    let best: { a: number; b: number; long: number; id: number } | undefined;
    for (const [a, b] of sides(t)) { const id = key(a, b), long = dist(at(a), at(b)); if (!fixed.has(id) && (!best || long > best.long || (long === best.long && id > best.id))) best = { a, b, long, id }; }
    return best;
  };
  const known = new Map<number, number>(), corner = (i: number): number => { let e = known.get(i); if (e === undefined) known.set(i, e = wanted(charts[chart[i]].id, uv[2 * i], uv[2 * i + 1])); return e; };
  const enough = (t: Triangle, long: number): boolean => {
    if (t.some((i) => corner(i) < long)) return false;
    const c = charts[chart[t[0]]], n = Math.min(LOOKS, Math.max(1, Math.ceil(long / probe)));
    for (let i = 0; i <= n; i++) for (let j = 0; j <= n - i; j++) {
      if ([i === 0, j === 0, i + j === n].filter(Boolean).length > 1) continue;
      const w = [i / n, j / n, (n - i - j) / n], [u, v] = [0, 1].map((d) => w.reduce((s, x, k) => s + x * uv[2 * t[k] + d], 0));
      if (wanted(c.id, Math.min(1, u), Math.min(1, v)) < long) return false;
    }
    // The middle, which three corners alone would leave out.
    if (n === 1) { const [u, v] = [0, 1].map((d) => (uv[2 * t[0] + d] + uv[2 * t[1] + d] + uv[2 * t[2] + d]) / 3); if (wanted(c.id, u, v) < long) return false; }
    return true;
  };

  /** Whether a triangle leans over: an edge that is drawn straight past a corner that lies close to it, where the surface curves around that corner. */
  const leans = (t: Triangle): boolean => { const [a, b, c] = t.map(at), n = cross(sub(b, a), sub(c, a)), l = len(n); return l > 0 && t.some((i) => n[0] * normals[3 * i] + n[1] * normals[3 * i + 1] + n[2] * normals[3 * i + 2] <= LEANS * l); };

  /** Address halfway between two vertices of one chart. Where all ways around meet in a point, its own `u` says nothing. */
  const halfway = (a: number, b: number): [number, number] => {
    let ua = uv[2 * a], ub = uv[2 * b];
    const c = charts[chart[a]], va = uv[2 * a + 1], vb = uv[2 * b + 1];
    if (c.periodic[0] && ua !== ub) {
      if ((va === 0 || va === 1) && dist(carrier.evaluate(c.id, ub, va).point, at(a)) < SAME) ua = ub;
      else if ((vb === 0 || vb === 1) && dist(carrier.evaluate(c.id, ua, vb).point, at(b)) < SAME) ub = ua;
    }
    return [(ua + ub) / 2, (va + vb) / 2];
  };
  /** The surface halfway along an edge. Where addresses bunch up, halfway between two of them can lie well beside the edge; then it is looked for from there. */
  const middleOf = (a: number, b: number): { u: number; v: number; s: SurfacePoint } => {
    const { id } = charts[chart[a]], aim = mixed3(at(a), at(b)), long = dist(at(a), at(b));
    let [u, v] = halfway(a, b), s = carrier.evaluate(id, u, v);
    // A place moved over beside a sharp turn of the surface can end up behind a corner of the next triangle.
    if (upright || straight(a, b)) return { u, v, s };
    for (let i = 0; i < 8; i++) {
      const off = sub(aim, s.point), x = dot(off, s.du), y = dot(off, s.dv), E = dot(s.du, s.du), F = dot(s.du, s.dv), G = dot(s.dv, s.dv), det = E * G - F * F;
      const p = (G * x - F * y) / det, q = (E * y - F * x) / det;
      // How far beside it lies, along the surface.
      if (!(det > 0) || !(Math.hypot(...s.du.map((d, k) => d * p + s.dv[k] * q)) > BESIDE * long)) break;
      const [nu, nv] = [u + p, v + q];
      if (!(nu > 0 && nu < 1 && nv > 0 && nv < 1)) break;
      const next = carrier.evaluate(id, nu, nv);
      if (!(dist(next.point, aim) < dist(s.point, aim))) break;
      [u, v, s] = [nu, nv, next];
    }
    return { u, v, s };
  };
  /** The same where an edge cuts off a corner of the chart: the point lies on one of the two borders that meet there. */
  const roundCorner = (a: number, b: number, target: Vec3): { u: number; v: number; s: SurfacePoint } | undefined => {
    const { id, periodic } = charts[chart[a]], p = [uv[2 * a], uv[2 * a + 1]], q = [uv[2 * b], uv[2 * b + 1]], border = (x: number): boolean => x === 0 || x === 1;
    if (periodic[0] || periodic[1]) return undefined;
    for (const [d, end, start] of [[0, p, q], [0, q, p], [1, p, q], [1, q, p]] as const) {
      // Along the border on which coordinate d stays as it is at `end`, from there to the corner under `start`.
      if (!border(end[d]) || !border(start[1 - d])) continue;
      const place = (t: number): SurfacePoint & { u: number; v: number } => { const x = end[1 - d] + t * (start[1 - d] - end[1 - d]), [u, v] = d ? [x, end[1]] : [end[0], x]; return { ...carrier.evaluate(id, u, v), u, v }; };
      let lo = 0, hi = 1;
      for (let i = 0; i < 90; i++) { const x = lo + (hi - lo) * 0.382, y = lo + (hi - lo) * 0.618; if (dist(place(x).point, target) <= dist(place(y).point, target)) hi = y; else lo = x; }
      const s = place((lo + hi) / 2);
      if (dist(s.point, target) <= SAME) return { u: s.u, v: s.v, s };
    }
    return undefined;
  };
  /** The address on another border of a point that was cut in on this one, if the two borders run along each other. */
  const match = (a: number, b: number, target: Vec3): { u: number; v: number; s: SurfacePoint } | undefined => {
    const { id } = charts[chart[a]];
    let [u, v] = halfway(a, b), s = carrier.evaluate(id, u, v);
    if (dist(s.point, target) <= SAME) return { u, v, s };
    const [du, dv] = [uv[2 * b] - uv[2 * a], uv[2 * b + 1] - uv[2 * a + 1]];
    if (du && dv) return roundCorner(a, b, target);
    let t = 0.5;
    for (let i = 0; i < 30; i++) {
      const way = s.du.map((x, d) => x * du + s.dv[d] * dv) as unknown as Vec3, k = dot(way, way);
      if (!(k > 0)) return undefined;
      t = Math.min(0.95, Math.max(0.05, t + dot(sub(target, s.point), way) / k));
      [u, v] = [uv[2 * a] + t * du, uv[2 * a + 1] + t * dv];
      s = carrier.evaluate(id, u, v);
    }
    return dist(s.point, target) <= SAME ? { u, v, s } : undefined;
  };

  for (let pass = 0; pass < PASSES; pass++) {
    const wants = own.filter((t) => { if (settled.has(t)) return false; const l = longest(t); if (l && !held(t) && ((upright && l.long > SHORTEST && leans(t)) || !enough(t, l.long))) return true; settled.add(t); return false; });
    if (!wants.length) break;
    let cut = new Set<number>(), middles: { point: number; at: Vec3; made: Map<string, number> } | undefined, made = new Map<number, NonNullable<typeof middles>>();
    // Cutting a border may turn out to be impossible. Then it stays, and what was to be cut is worked out again.
    for (;;) {
      cut = new Set(wants.flatMap((t) => { const l = longest(t); return l ? [l.id] : []; }));
      for (let grew = true; grew;) { grew = false; for (const t of own) if (sides(t).some(([a, b]) => cut.has(key(a, b)))) { const l = longest(t)!; if (!cut.has(l.id)) { cut.add(l.id); grew = true; } } }
      made = new Map();
      const mark = { v: point.length, p: points };
      let bad: number | undefined;
      // A side that cuts off a corner of its chart comes after the border it lies along, which says where the point is.
      const all = own.flatMap((t) => sides(t).filter(([a, b]) => cut.has(key(a, b))));
      for (const [a, b] of [...all.filter(([a, b]) => straight(a, b)), ...all.filter(([a, b]) => !straight(a, b))]) {
        const id = key(a, b);
        const pair = a < b ? `${a} ${b}` : `${b} ${a}`, cutAt = made.get(id);
        if (cutAt?.made.has(pair)) continue;
        const [i, j] = a < b ? [a, b] : [b, a], got = cutAt ? match(i, j, cutAt.at) : middleOf(i, j);
        if (!got) { bad = id; break; }
        const spot = cutAt ?? { point: points++, at: got.s.point, made: new Map<string, number>() };
        spot.made.set(pair, point.length);
        positions.push(...spot.at); normals.push(...got.s.normal); uv.push(got.u, got.v); chart.push(chart[i]); point.push(spot.point); bend.push(Math.max(0, got.s.curvature[0], got.s.curvature[1]));
        made.set(id, spot);
      }
      if (bad === undefined) break;
      fixed.add(bad);
      points = mark.p;
      for (const [list, n] of [[positions, 3], [normals, 3], [uv, 2], [chart, 1], [point, 1]] as const) list.length = n * mark.v;
      for (const i of known.keys()) if (i >= mark.v) known.delete(i);
      bend.length = mark.v - before;
    }
    if (point.length - before > room) return undefined;
    const middle = (a: number, b: number): number | undefined => made.get(key(a, b))?.made.get(a < b ? `${a} ${b}` : `${b} ${a}`), next: Triangle[] = [];
    for (const t of own) {
      const l = longest(t), m = l && cut.has(l.id) ? middle(l.a, l.b) : undefined;
      if (m === undefined) { next.push(t); continue; }
      const { a, b } = l!, c = t.find((i) => i !== a && i !== b)!, far = middle(b, c), near = middle(c, a);
      next.push(...(far === undefined ? [[m, b, c]] : [[m, b, far], [m, far, c]]) as Triangle[], ...(near === undefined ? [[a, m, c]] : [[a, m, near], [m, c, near]]) as Triangle[]);
    }
    own = next;
  }

  const added = point.length - before;
  if (added && height) turnEdges();
  if (!added) return { mesh, added };
  /** Turns edges that cut across a line to run along it: of the two ways to split four neighbouring vertices, the one that misses less of the height. */
  function turnEdges(): void {
    const heights = new Map<number, number>(), h = (i: number): number => { let x = heights.get(i); if (x === undefined) heights.set(i, x = height!(charts[chart[i]].id, uv[2 * i], uv[2 * i + 1])); return x; };
    const missed = (a: number, b: number): number => { const [u, v] = halfway(a, b); return Math.abs(height!(charts[chart[a]].id, u, v) - (h(a) + h(b)) / 2); };
    /** Twice the area as a vector, and the sine of the smallest angle. */
    const shape = (a: number, b: number, c: number): { n: Vec3; thin: number } => { const p = at(a), q = at(b), r = at(c), n = cross(sub(q, p), sub(r, p)), l = [dist(p, q), dist(q, r), dist(r, p)].sort((x, y) => x - y); return { n, thin: len(n) / (l[1] * l[2]) }; };
    for (let sweep = 0; sweep < SWEEPS; sweep++) {
      const by = new Map<string, [number, number]>(), touched = new Set<number>();
      let turned = 0;
      own.forEach((t, i) => { if (!fixedTriangle.has(t)) for (const [a, b] of sides(t)) { const k = a < b ? `${a} ${b}` : `${b} ${a}`, known = by.get(k); if (known) known[1] = i; else by.set(k, [i, -1]); } });
      for (const [k, [i, j]] of by) {
        if (j < 0 || touched.has(i) || touched.has(j)) continue;
        const [a, b] = k.split(' ').map(Number), s = own[i], t = own[j], c = s.find((x) => x !== a && x !== b)!, d = t.find((x) => x !== a && x !== b)!;
        if (fixed.has(key(a, b)) || c === d || point[c] === point[d] || !(h(a) || h(b) || h(c) || h(d)) || by.has(c < d ? `${c} ${d}` : `${d} ${c}`)) continue;
        const now = missed(a, b);
        if (!(now > 0) || !(missed(c, d) < 0.6 * now)) continue;
        // The first triangle runs from a to b, or from b to a.
        const [p, q] = s[(s.indexOf(a) + 1) % 3] === b ? [a, b] : [b, a], one = shape(p, d, c), two = shape(d, q, c), old = shape(p, q, c), was = shape(q, p, d);
        if (dot(one.n, old.n) <= 0.8 * len(one.n) * len(old.n) || dot(two.n, old.n) <= 0.8 * len(two.n) * len(old.n) || Math.min(one.thin, two.thin) < Math.min(THIN, old.thin, was.thin)) continue;
        own[i] = [p, d, c]; own[j] = [d, q, c];
        touched.add(i); touched.add(j); turned++;
      }
      if (!turned) break;
    }
  }
  const others: number[] = [], whose: number[] = [];
  for (let t = 0; t < mesh.trianglePart.length; t++) if (mesh.trianglePart[t] !== part) { others.push(mesh.indices[3 * t], mesh.indices[3 * t + 1], mesh.indices[3 * t + 2]); whose.push(mesh.trianglePart[t]); }
  const longer = <T extends Uint16Array | Float64Array>(old: T, fill: (i: number) => number): T => { const out = new (old.constructor as new (n: number) => T)(before + added); out.set(old); for (let i = 0; i < added; i++) out[before + i] = fill(i); return out; };
  return { added, mesh: {
    ...mesh, positions: new Float64Array(positions), surfaceNormals: new Float64Array(normals), uv: new Float64Array(uv), pointId: new Uint32Array(point), vertexChart: new Uint16Array(chart),
    indices: new Uint32Array([...others, ...own.flat()]), trianglePart: new Uint16Array([...whose, ...own.map(() => part)]),
    vertexPart: longer(mesh.vertexPart, () => part), relief: longer(mesh.relief, () => 0), bend: longer(mesh.bend, (i) => bend[i]),
  } };
}
