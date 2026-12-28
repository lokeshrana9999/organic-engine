// Do patches of one part really share the edges they are said to share?
//
// Read from the mesh: along each declared edge both charts must have the same points of the surface, once each and in the
// same order, with one triangle on each side of every step. Lying in the same place is not enough. Where the edge is declared
// smooth, the surface may turn there no more than a smooth joint may, once curvature is taken out. Where the mesh is too coarse
// to tell the two apart, the places it names beside the edge decide, which `address` holds the mesh to. A declared crease may be as sharp or as flat as it likes.
// Where another part is joined on across an edge, its rounding takes the place of a stretch of it, or of all of it. Such a stretch has to
// begin and end at that rounding on both sides alike; that the surface is closed there is for `topology` to say, and its smoothness for `joins`.
import { MARKS, NO_CHART } from '../contract/types.ts';
import type { ChartSide, CheckItem, CheckSubject, Issue, SharedEdge, Vec2, Vec3 } from '../contract/types.ts';
import { creaseAt, type Edge, type Zone } from './crease.ts';
import { capWitnesses, normalOf, type Prepared } from './prepare.ts';
import { add, angleDeg, cross, distance, dot, length, scale, sub } from './vec.ts';

/** How far off a side, in u and v, a vertex still counts as lying on it. */
const ON_LINE = 1e-9;
/** Points closer than this are in one place, mm. */
const SAME = 1e-6;
/** So many edges in a row have to stay undecided before the whole does, as a share of those along the side. */
const SOME = 0.1;

/** Faults in what the subject says about shared edges. */
export function edgeIssues({ mesh, edges }: Pick<CheckSubject, 'mesh' | 'edges'>): Issue[] {
  if (edges === undefined) return [];
  const issues: Issue[] = [], fail = (message: string, parts: string[] = []): void => { issues.push({ code: 'bad-declaration', message, parts }); };
  if (!Array.isArray(edges)) { fail('edges must be a list'); return issues; }
  const place = (x: Vec2 | undefined): boolean => Array.isArray(x) && x.length === 2 && x.every(Number.isFinite);
  for (const e of edges) {
    const part = mesh.parts.find((p) => p.name === e?.part);
    if (!part || typeof e.name !== 'string' || typeof e.smooth !== 'boolean') { fail(`a shared edge needs a name, a part of the mesh, and whether it is smooth, got '${String(e?.name)}' on '${String(e?.part)}'`, [String(e?.part)]); continue; }
    for (const s of [e.a, e.b]) if (!s || !part.charts.some((c) => c.id === s.chart) || !place(s.from) || !place(s.to) || (s.from[0] === s.to[0] && s.from[1] === s.to[1])) fail(`the edge '${e.name}' names a side that is no line on a chart of its part`, [e.part]);
  }
  return issues;
}

interface Step { at: number; vertex: number; point: number }

export function patchesItem(m: Prepared, subject: CheckSubject): CheckItem {
  const wrong = edgeIssues(subject), { mesh } = m, issues: Issue[] = [...wrong];
  if (wrong.length) return { name: 'patches', outcome: 'fail', measured: {}, issues };
  // Vertices and triangles by chart, so that long lists are read once.
  const vertices = new Map<string, number[]>(), triangles = new Map<string, Set<number>>();
  for (let v = 0; v < mesh.vertexPart.length; v++) { const key = `${mesh.vertexPart[v]} ${mesh.vertexChart[v]}`, own = vertices.get(key); if (own) own.push(v); else vertices.set(key, [v]); }
  for (let t = 0; t < m.nt; t++) {
    const [a, b, c] = [0, 1, 2].map((k) => mesh.indices[3 * t + k]);
    if (mesh.vertexChart[a] !== mesh.vertexChart[b] || mesh.vertexChart[a] !== mesh.vertexChart[c]) continue;
    const key = `${mesh.vertexPart[a]} ${mesh.vertexChart[a]}`, own = triangles.get(key);
    if (own) own.add(t); else triangles.set(key, new Set([t]));
  }
  const along = (part: number, { chart, from, to }: ChartSide): Along => {
    const key = `${part} ${mesh.parts[part].charts.findIndex((c) => c.id === chart)}`, d: Vec2 = [to[0] - from[0], to[1] - from[1]], long = Math.hypot(...d), steps: Step[] = [];
    for (const v of vertices.get(key) ?? []) {
      const x = mesh.uv[2 * v] - from[0], y = mesh.uv[2 * v + 1] - from[1], at = (x * d[0] + y * d[1]) / long / long;
      if (Math.abs(x * d[1] - y * d[0]) / long <= ON_LINE && at >= -ON_LINE && at <= 1 + ON_LINE) steps.push({ at, vertex: v, point: m.point[v] });
    }
    return { steps: steps.sort((p, q) => p.at - q.at), own: triangles.get(key) ?? new Set() };
  };
  /** The triangle of a chart that has both points, if there is exactly one. */
  const between = (own: ReadonlySet<number>, p: number, q: number): number | undefined => {
    let found: number | undefined;
    for (let i = m.fanStart[p]; i < m.fanStart[p + 1]; i++) { const t = m.fan[i]; if (own.has(t) && [0, 1, 2].some((k) => m.tp[3 * t + k] === q)) { if (found !== undefined && found !== t) return undefined; found = t; } }
    return found;
  };
  const joined = new Set(subject.joins.flatMap((j) => [j.a, j.b]));
  /** Does a rounding begin at a point? */
  const rounded = (p: number): boolean => { for (let i = m.fanStart[p]; i < m.fanStart[p + 1]; i++) if ([0, 1, 2].some((k) => mesh.vertexChart[mesh.indices[3 * m.fan[i] + k]] === NO_CHART)) return true; return false; };
  let shared = 0, sharpest = 0, undecided = 0, taken = 0;
  for (const e of subject.edges ?? []) {
    const part = m.partIndex.get(e.part)!, round = e.a.chart === e.b.chart, [a, b] = round ? halves(m, e, along(part, e.a), along(part, e.b)) : [along(part, e.a), along(part, e.b)], names = round ? `both ends of '${e.a.chart}'` : `'${e.a.chart}' and '${e.b.chart}'`, before = issues.length;
    const say = (code: string, message: string, at: Vec3 | undefined, witnesses: number[] = [], more: Partial<Issue> = {}): void => { issues.push({ code, message: `${message} along '${e.name}'`, parts: [e.part], ...(at ? { at } : {}), ...(witnesses.length ? { witnesses: capWitnesses(witnesses) } : {}), ...more }); };
    const around = (points: readonly number[]): number[] => points.flatMap((p) => Array.from(m.fan.subarray(m.fanStart[p], m.fanStart[p + 1])));
    const may = joined.has(e.part), cutAt = (s: Step | undefined): boolean => may && !!s && rounded(s.point);
    if (may && !a.steps.length && !b.steps.length) { taken++; continue; }
    for (const [side, { steps }] of [[e.a, a], [e.b, b]] as const) {
      const twice = steps.findIndex((s, i) => i > 0 && (s.point === steps[i - 1].point || distance(m.P[s.point], m.P[steps[i - 1].point]) <= SAME || s.at - steps[i - 1].at <= ON_LINE));
      if (steps.length < 2 || (steps[0].at > ON_LINE && !cutAt(steps[0])) || (steps.at(-1)!.at < 1 - ON_LINE && !cutAt(steps.at(-1)))) say('edge-missing', `'${side.chart}' has no points from end to end`, steps[0] && m.P[steps[0].point], [], { observed: steps.length, limit: 2, unit: 'count' });
      else if (twice >= 0) say('edge-doubled', `'${side.chart}' has a point twice`, m.P[steps[twice].point], around([steps[twice].point, steps[twice - 1].point]));
    }
    if (issues.length > before) continue;
    const [p, q] = [a, b].map((x) => x.steps.map((s) => s.point)), same = (r: readonly number[]): boolean => r.length === p.length && r.every((x, i) => x === p[i]);
    if (!same(q)) {
      const off = p.findIndex((x, i) => x !== q[i]), at = m.P[p[Math.max(0, off)]], known = new Set(q), alone = p.filter((x) => !known.has(x));
      if (same([...q].reverse())) say('edge-turned-round', `${names} share their points in opposite order`, at, around(p));
      else if (alone.some((x) => q.some((y) => !p.includes(y) && distance(m.P[x], m.P[y]) <= SAME))) say('edge-not-welded', `${names} have points in the same places that are not the same points of the surface`, m.P[alone[0]], around(alone), { observed: alone.length, limit: 0, unit: 'count' });
      else say('edge-points-differ', `${names} don't have the same points`, at, around(alone.length ? alone : [p[Math.max(0, off)]]), { observed: Math.max(alone.length, q.filter((y) => !p.includes(y)).length), limit: 0, unit: 'count' });
      continue;
    }
    const steps: Edge[] = [], place: number[] = [], open: number[] = [];
    for (let i = 0; i + 1 < p.length; i++) {
      const from = between(a.own, p[i], p[i + 1]), to = between(b.own, p[i], p[i + 1]);
      if (from !== undefined && to !== undefined) { steps.push({ from, to, p: p[i], q: p[i + 1] }); place.push(i); }
      else if (from !== undefined || to !== undefined || !cutAt(a.steps[i]) || !cutAt(a.steps[i + 1])) open.push(i);
    }
    if (open.length) { say('edge-open', `${names} are not joined by triangles on both sides`, middleOf(m, p[open[0]], p[open[0] + 1]), around(open.flatMap((i) => [p[i], p[i + 1]])), { observed: open.length, limit: 0, unit: 'count' }); continue; }
    shared += steps.length;
    if (!e.smooth) continue;
    // Two readings, each of them proof enough that it is smooth: from the triangles beside a step, and from a fit at the points at its
    // ends. The ends of the edge itself are left to the first, as a corner of a patch has too little of it around for the second.
    const mark = MARKS.joinAngleDeg, zones = (): Zone[] => [(start) => { const own = a.own.has(start) ? a.own : b.own; return (t) => own.has(t); }];
    const kinks = a.steps.map((one, i) => (i && i + 1 < a.steps.length ? kinkAt(m, one, b.steps[i], a.own, b.own) : undefined));
    const seen = steps.map((edge, n) => {
      const i = place[n];
      const c = creaseAt(m, edge, mark, 0, zones), fits = [kinks[i], kinks[i + 1]].filter((k) => k !== undefined), beside = { least: c.angle - c.error, most: c.doubted ? Infinity : c.angle + c.error };
      const fitted = fits.length ? { least: Math.min(...fits.map((k) => k.least)), most: Math.max(...fits.map((k) => k.most)) } : { least: 0, most: Infinity }, best = fitted.most < beside.most ? fitted : beside;
      if (best.most <= mark) return { edge, ...best, smooth: true, creased: false };
      // The mesh doesn't show it. What it was made from is held to the mesh by `address`, so its own places right beside the edge decide.
      const ends = [i, i + 1].map((j) => exactKink(m, subject, e, a.steps[j], b.steps[j], a.own, b.own)), exact = ends[0] === undefined || ends[1] === undefined ? undefined : Math.max(ends[0], ends[1]);
      if (exact !== undefined) return { edge, least: exact, smooth: exact <= mark, creased: exact > mark };
      return { edge, ...best, smooth: false, creased: (fits.length ? Math.min(fitted.least, beside.least) : beside.least) > mark };
    });
    const sure = seen.filter((k) => k.creased), unsure = seen.filter((k) => !k.creased && !k.smooth);
    sharpest = Math.max(sharpest, ...seen.map((k) => Math.max(0, k.least)));
    const report = (code: string, message: string, list: typeof seen): void => { const top = list.reduce((x, y) => (y.least > x.least ? y : x)); say(code, message, middleOf(m, top.edge.p, top.edge.q), list.flatMap((x) => [x.edge.from, x.edge.to]), { observed: Math.max(0, top.least), limit: mark, unit: 'deg' }); };
    if (sure.length) report('edge-creased', `the surface is to run on smoothly from '${e.a.chart}' to '${e.b.chart}' and has a crease`, sure);
    else if (unsure.length > SOME * seen.length) { undecided++; report('edge-unresolved', `the mesh is too coarse to tell a crease from curvature between ${names}: ask for more vertices`, unsure); }
  }
  return { name: 'patches', outcome: issues.length > undecided ? 'fail' : undecided ? 'unresolved' : 'pass', measured: { edges: subject.edges?.length ?? 0, sharedSteps: shared, largestCreaseDeg: sharpest, ...(taken ? { edgesUnderJoins: taken } : {}) }, issues };
}

interface Along { steps: Step[]; own: ReadonlySet<number> }
/** Where a chart closes on itself, each side of the edge has the half of its triangles that lies nearer to that side in u and v. */
function halves({ mesh }: Prepared, e: SharedEdge, a: Along, b: Along): [Along, Along] {
  const far = ({ from, to }: ChartSide, [u, v]: Vec2): number => { const d = [to[0] - from[0], to[1] - from[1]], x = u - from[0], y = v - from[1], at = Math.min(1, Math.max(0, (x * d[0] + y * d[1]) / (d[0] * d[0] + d[1] * d[1]))); return Math.hypot(x - at * d[0], y - at * d[1]); };
  const mine = new Set<number>(), other = new Set<number>();
  for (const t of a.own) { const at = [0, 1].map((d) => [0, 1, 2].reduce((s, k) => s + mesh.uv[2 * mesh.indices[3 * t + k] + d], 0) / 3) as unknown as Vec2; (far(e.a, at) <= far(e.b, at) ? mine : other).add(t); }
  return [{ ...a, own: mine }, { ...b, own: other }];
}

/** How far beside the edge the shape is asked where it is, in its own coordinates. */
const BESIDE = 1e-4;
/** The same angle from places of the shape itself right beside the edge. Only where the checker may ask for them and the mesh lies on them. */
function exactKink(m: Prepared, { resolve, beside: near }: CheckSubject, e: SharedEdge, a: Step, b: Step, ownA: ReadonlySet<number>, ownB: ReadonlySet<number>): number | undefined {
  const place = resolve ?? near;
  if (!place) return undefined;
  const { mesh } = m;
  const plane = ({ chart, from, to }: ChartSide, { vertex, at }: Step, own: ReadonlySet<number>): Vec3 | undefined => {
    const u = mesh.uv[2 * vertex], v = mesh.uv[2 * vertex + 1], beside = Array.from(m.fan.subarray(m.fanStart[m.point[vertex]], m.fanStart[m.point[vertex] + 1])).filter((t) => own.has(t));
    if (!beside.length) return undefined;
    const middle = beside.flatMap((t) => [0, 1, 2].map((k) => mesh.indices[3 * t + k])), mean = [0, 1].map((d) => middle.reduce((s, q) => s + mesh.uv[2 * q + d], 0) / middle.length), side = at < 0.5 ? 1 : -1;
    const ways = [[side * (to[0] - from[0]), side * (to[1] - from[1])], [mean[0] - u, mean[1] - v]].map(([x, y]) => { const l = Math.hypot(x, y); return [x / l, y / l]; });
    const [p, q] = ways.map(([x, y]) => { const [o, one, two] = [0, 1, 2].map((k) => place(e.part, chart, u + k * BESIDE * x, v + k * BESIDE * y)); return o && one && two && distance(o, m.P[m.point[vertex]]) <= MARKS.addressError ? sub(scale(sub(one, o), 4), sub(two, o)) : undefined; });
    if (!p || !q) return undefined;
    const n = cross(p, q), size = length(n);
    return size > 0 ? scale(n, (dot(n, normalOf(m, beside[0])) < 0 ? -1 : 1) / size) : undefined;
  };
  const p = plane(e.a, a, ownA), q = plane(e.b, b, ownB);
  return p && q ? angleDeg(p, q) : undefined;
}

/** Points a fit takes at least, for surfaces of second, third and fourth degree, and rows of triangles walked for them. */
const FITS = [[2, 8], [3, 14], [4, 22]] as const, ROWS = 5;

/**
 * How far the surface turns at a point both sides share, degrees, between two bounds. Each side is fitted by itself, from its own points
 * alone, as a smooth function of its u and v, of second, third and fourth degree, and its plane at the point is read off.
 * The two neighbouring degrees that agree best count, and where they disagree the mesh is too coarse to say more than what both do.
 */
function kinkAt(m: Prepared, a: Step, b: Step, ownA: ReadonlySet<number>, ownB: ReadonlySet<number>): { least: number; most: number } {
  const planes = [planesAt(m, a, ownA), planesAt(m, b, ownB)];
  let best = { least: 0, most: Infinity, doubt: Infinity };
  for (let i = 0; i + 1 < FITS.length; i++) {
    const [p, q, r, t] = [planes[0][i], planes[1][i], planes[0][i + 1], planes[1][i + 1]];
    if (!p || !q || !r || !t) continue;
    const doubt = Math.max(angleDeg(p, r), angleDeg(q, t)), low = angleDeg(p, q), high = angleDeg(r, t);
    if (doubt < best.doubt) best = { least: Math.min(low, high) - doubt, most: high + (doubt > MARKS.joinAngleDeg ? doubt : 0), doubt };
  }
  return best;
}

function planesAt(m: Prepared, { vertex, point }: Step, own: ReadonlySet<number>): (Vec3 | undefined)[] {
  const { mesh } = m, at = m.P[point], seen = new Set([vertex]), from = [mesh.uv[2 * vertex], mesh.uv[2 * vertex + 1]];
  let ring = [vertex], side: number | undefined;
  for (let r = 0; r < ROWS; r++) {
    const next: number[] = [];
    for (const v of ring) for (let i = m.fanStart[m.point[v]]; i < m.fanStart[m.point[v] + 1]; i++) {
      const t = m.fan[i];
      if (!own.has(t)) continue;
      if (v === vertex) side ??= t;
      for (let k = 0; k < 3; k++) { const q = mesh.indices[3 * t + k]; if (!seen.has(q)) { seen.add(q); next.push(q); } }
    }
    ring = next;
  }
  const near = [...seen].map((v) => ({ x: mesh.uv[2 * v] - from[0], y: mesh.uv[2 * v + 1] - from[1], d: sub(m.P[m.point[v]], at), far: distance(m.P[m.point[v]], at) })).sort((p, q) => p.far - q.far);
  return FITS.map(([degree, least]) => {
    const list = near.slice(0, 2 * least);
    if (side === undefined || list.length < least) return undefined;
    const wide = Math.max(...list.map((p) => Math.hypot(p.x, p.y))), rows = list.map(({ x, y, d }) => { const p = x / wide, q = y / wide; return { c: Array.from({ length: degree }, (_, k) => Array.from({ length: k + 2 }, (_, j) => p ** (k + 1 - j) * q ** j)).flat(), d }; });
    const fit = solve(rows);
    if (!fit) return undefined;
    const n = cross(fit[0], fit[1]), size = length(n);
    return size > 0 ? scale(n, (dot(n, normalOf(m, side)) < 0 ? -1 : 1) / size) : undefined;
  });
}

/** The first two rows of the least squares fit: how the place changes by each coordinate at the point itself. */
function solve(rows: readonly { c: readonly number[]; d: Vec3 }[]): [Vec3, Vec3] | undefined {
  const n = rows[0].c.length, A = Array.from({ length: n }, (_, i) => [...Array.from({ length: n }, (_, j) => rows.reduce((s, r) => s + r.c[i] * r.c[j], 0)), ...[0, 1, 2].map((k) => rows.reduce((s, r) => s + r.c[i] * r.d[k], 0))]);
  for (let i = 0; i < n; i++) {
    let best = i;
    for (let j = i + 1; j < n; j++) if (Math.abs(A[j][i]) > Math.abs(A[best][i])) best = j;
    if (!(Math.abs(A[best][i]) > 1e-9)) return undefined;
    [A[i], A[best]] = [A[best], A[i]];
    for (let j = 0; j < n; j++) if (j !== i) { const k = A[j][i] / A[i][i]; for (let q = i; q < n + 3; q++) A[j][q] -= k * A[i][q]; }
  }
  return [0, 1].map((i) => [0, 1, 2].map((k) => A[i][n + k] / A[i][i]) as unknown as Vec3) as [Vec3, Vec3];
}

const middleOf = (m: Prepared, p: number, q: number): Vec3 => scale(add(m.P[p], m.P[q]), 0.5);
