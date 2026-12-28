// Where did the material go? Compares the finished shape with the shape at rest, place by place.
//
// The subject says for the vertices of a part where they lie at rest, and for each vertex of a wall the address across from it. A
// bend alone makes the outer face of a wall longer and the inner one shorter, so a wall is judged by its middle, between the two.
// Every triangle has two stretches square to each other: how much longer or shorter it became that way. The wall itself is
// measured from each place to the nearest one across, at rest and now. A mesh cuts the corners of a curve; how much is known from the
// normals at its points, and is put back, so that a bend does not read as a loss. Relief is put on the shape and is no stretch, so it is taken off
// first. Totals are given beside that, but none of them can hide what one place did.
import type { CheckItem, CheckSubject, Extreme, Issue, MaterialDeclaration, MaterialMeasure, Total, Vec3 } from '../contract/types.ts';
import { regionOf } from './rules.ts';
import { capWitnesses, prepare, type Prepared } from './prepare.ts';
import { cross, distance, dot, mid, sub } from './vec.ts';
import { acrossFrom } from './walls.ts';

/** What became of each vertex: its largest and least stretch and the share of its wall, NaN where that isn't known. */
export interface MaterialMap { longest: Float64Array; shortest: Float64Array; thickness: Float64Array }

const three = (list: ArrayLike<number>, i: number): Vec3 => [list[3 * i], list[3 * i + 1], list[3 * i + 2]];

/** A place in a triangle, lifted onto the curve that its corners and their normals stand for. Exact where that is of second order. */
function lifted(corners: readonly Vec3[], normals: readonly Vec3[], w: Vec3): Vec3 {
  const p = [0, 1, 2].map((k) => w[0] * corners[0][k] + w[1] * corners[1][k] + w[2] * corners[2][k]) as unknown as Vec3;
  return normals.reduce<Vec3>((q, n, i) => { const off = (w[i] * dot(sub(corners[i], p), n)) / 2; return [q[0] + off * n[0], q[1] + off * n[1], q[2] + off * n[2]]; }, p);
}
/** Length of the curve between two places, squared: the straight way and what a curve with these normals adds. */
function along(a: Vec3, b: Vec3, n: Vec3, k: Vec3): number { const d = sub(b, a), l = dot(d, d), turn = l > 0 ? dot(sub(k, n), d) ** 2 / l : 0; return l * (1 + turn / 24) ** 2; }
/** Where a place lies among the corners of a triangle. */
function shares(p: Vec3, [a, b, c]: readonly Vec3[]): Vec3 { const n = cross(sub(b, a), sub(c, a)), all = dot(n, n), x = dot(cross(sub(c, b), sub(p, b)), n) / all, y = dot(cross(sub(a, c), sub(p, c)), n) / all; return all > 0 ? [x, y, 1 - x - y] : [1, 0, 0]; }
/** Twice the area of a triangle with these sides, squared each. */
const twice = (a: number, b: number, c: number): number => Math.sqrt(Math.max(0, 2 * (a * b + b * c + c * a) - a * a - b * b - c * c)) / 2;

/** Faults in what the subject says about shapes at rest. */
export function materialIssues({ mesh, rest }: Pick<CheckSubject, 'mesh' | 'rest'>): Issue[] {
  const fail = (message: string, parts: string[] = []): Issue => ({ code: 'bad-declaration', message, parts }), nv = mesh.pointId.length;
  if (!Array.isArray(rest)) return rest === undefined ? [] : [fail('rest must be a list')];
  return (rest as readonly MaterialDeclaration[]).flatMap((r) => {
    const part = mesh.parts.findIndex((p) => p.name === r?.part), n = r?.at?.length, limit = (x: number | undefined): boolean => x === undefined || (Number.isFinite(x) && x >= 0);
    const sound = part >= 0 && n > 0 && r.at.every((v) => v < nv && mesh.vertexPart[v] === part) && [r.places, r.normals].every((x) => x?.length === 3 * n && x.every(Number.isFinite)) && r.across?.length === n && r.across.every((c) => c < mesh.parts[part].charts.length)
      && [r.stretch, r.squeeze, r.area, r.volume].every(limit) && Array.isArray(r.line) && r.line.every((s) => s.length > 0 && s.every((x: { chart: number }) => x.chart < mesh.parts[part].charts.length));
    return sound ? [] : [fail(`a shape at rest needs a part of the mesh, vertices of it with their places and limits of 0 or more, got '${String(r?.part)}'`, part >= 0 ? [mesh.parts[part].name] : [])];
  });
}

/** Compares one part. `inside` narrows it to some of its triangles. */
export function compare(m: Prepared, r: MaterialDeclaration, inside: (t: number, at: Vec3) => boolean = () => true): { measure: MaterialMeasure; map: MaterialMap; /** Where each extreme lies. */ on: Partial<Record<'longest' | 'shortest' | 'thickest' | 'thinnest', number>> } {
  const { mesh, nt, neighbour } = m, part = m.partIndex.get(r.part)!, nv = mesh.pointId.length, { indices } = mesh;
  // The shape without its relief, now and at rest.
  const now = mesh.positions.map((x, i) => x - mesh.relief[(i / 3) | 0] * mesh.surfaceNormals[i]), rest = new Float64Array(3 * nv).fill(NaN), over = new Int32Array(nv).fill(-1), flat = new Float64Array(3 * nv).fill(NaN);
  r.at.forEach((v, i) => { rest.set(r.places.subarray(3 * i, 3 * i + 3), 3 * v); flat.set(r.normals.subarray(3 * i, 3 * i + 3), 3 * v); over[v] = r.across[i] === mesh.vertexChart[v] ? -1 : r.across[i]; });
  const both = [now, rest], normals = [mesh.surfaceNormals, flat], sides = both.map((positions) => acrossFrom({ ...m, mesh: { ...mesh, positions } }, part));
  const place = (k: number, t: number, w: Vec3): Vec3 => { const v = [0, 1, 2].map((i) => indices[3 * t + i]); return lifted(v.map((x) => three(both[k], x)), v.map((x) => three(normals[k], x)), w); }, wall = over.some((x) => x >= 0);
  // For a wall the middle between each place and the one with its address across, now and at rest.
  const middle = [now.slice(), rest.slice()], thick = new Float64Array(nv).fill(NaN), thickness = new Float64Array(nv).fill(NaN);
  if (wall) for (let v = 0; v < nv; v++) {
    if (mesh.vertexPart[v] !== part) continue;
    if (over[v] < 0 || Number.isNaN(rest[3 * v])) { middle[1][3 * v] = NaN; continue; }
    const [u, w] = [mesh.uv[2 * v], mesh.uv[2 * v + 1]], mm = both.map((positions, k) => {
      const p = three(positions, v), got = sides[k](p, over[v], u, w);
      if (!got) return NaN;
      const held = place(k, got.from, got.at);
      middle[k].set(mid(p, held), 3 * v);
      // Lifted, the nearest place of the triangles may lie further off than another.
      return Math.min(distance(p, held), distance(p, place(k, got.on, shares(got.nearest, [0, 1, 2].map((i) => three(positions, indices[3 * got.on + i]))))));
    });
    if (mm.some(Number.isNaN)) { middle[1][3 * v] = NaN; continue; }
    thick[v] = mm[1];
    thickness[v] = mm[0] / mm[1];
  }
  const map: MaterialMap = { longest: new Float64Array(nv).fill(NaN), shortest: new Float64Array(nv).fill(NaN), thickness }, out: MaterialMeasure = { part: r.part, area: { rest: 0, now: 0 }, known: 0 }, on: Partial<Record<'longest' | 'shortest' | 'thickest' | 'thinnest', number>> = {};
  const note = (name: keyof typeof on, share: number, at: () => Vec3, v: number, more: boolean): void => { const had = out[name]?.share; if (Number.isFinite(share) && (had === undefined || (more ? share > had : share < had))) { out[name] = { share, at: at() }; on[name] = v; } };
  const solid = { rest: 0, now: 0 }, sections = { rest: 0, now: 0 };
  let closed = true, all = 0, known = 0;
  for (let t = 0; t < nt; t++) {
    if (m.part[t] !== part || m.degenerate[t]) continue;
    const v = [indices[3 * t], indices[3 * t + 1], indices[3 * t + 2]], [a, b, c] = v.map((x) => three(now, x));
    if (!inside(t, [(a[0] + b[0] + c[0]) / 3, (a[1] + b[1] + c[1]) / 3, (a[2] + b[2] + c[2]) / 3])) { closed = false; continue; }
    all++;
    const [d, e, f] = v.map((x) => three(rest, x));
    if (Number.isNaN(d[0] + e[0] + f[0]) || [0, 1, 2].some((k) => neighbour[3 * t + k] < 0 || m.part[neighbour[3 * t + k]] !== part)) closed = false;
    else { solid.now += dot(a, cross(b, c)) / 6; solid.rest += dot(d, cross(e, f)) / 6; }
    const [p, q, s] = v.map((x) => three(middle[0], x)), [l0, l1, l2, w0, w1, w2] = [0, 1].flatMap((k) => [0, 1, 2].map((i) => { const [x, y] = [v[i], v[(i + 1) % 3]]; return along(three(middle[k], x), three(middle[k], y), three(normals[k], x), three(normals[k], y)); }));
    if (Number.isNaN(w0 + w1 + w2)) continue;
    const was = twice(w0, w1, w2) / 2, is = twice(l0, l1, l2) / 2;
    if (!(was > 0)) continue;
    known++;
    out.area.rest += wall ? was / 2 : was;
    out.area.now += wall ? is / 2 : is;
    if (wall) { const t0 = (thick[v[0]] + thick[v[1]] + thick[v[2]]) / 3, t1 = v.reduce((n, x) => n + thick[x] * thickness[x], 0) / 3; sections.rest += (was * t0) / 2; sections.now += (is * t1) / 2; }
    // What the lengths of its sides say: the products of two of them, now and at rest, give the two stretches.
    const l = (l0 + l2 - l1) / 2, w = (w0 + w2 - w1) / 2, det = w0 * w2 - w * w, half = (l0 * w2 - 2 * l * w + l2 * w0) / (2 * det), apart = Math.sqrt(Math.max(0, half * half - (l0 * l2 - l * l) / det)), most = Math.sqrt(half + apart), least = Math.sqrt(Math.max(0, half - apart)), at = (): Vec3 => [(p[0] + q[0] + s[0]) / 3, (p[1] + q[1] + s[1]) / 3, (p[2] + q[2] + s[2]) / 3];
    note('longest', most, at, t, true);
    note('shortest', least, at, t, false);
    for (const x of v) {
      if (!(map.longest[x] >= most)) map.longest[x] = most;
      if (!(map.shortest[x] <= least)) map.shortest[x] = least;
      if (wall) { note('thickest', thickness[x], () => three(now, x), t, true); note('thinnest', thickness[x], () => three(now, x), t, false); }
    }
  }
  out.known = all ? known / all : 0;
  if (closed && all) out.volume = { ...solid, from: 'mesh' }; else if (wall && known) out.volume = { ...sections, from: 'sections' };
  // The middle line, through the middle of the places given for each station.
  const stations = [0, 1].map((k) => r.line.map((s): Vec3 | undefined => { const got = s.map(({ chart, u, v }) => { const x = sides[k]([0, 0, 0], chart, u, v); return x && place(k, x.from, x.at); }); return got.every((g) => g && g.every(Number.isFinite)) ? (got as Vec3[]).reduce<Vec3>((n, g) => [n[0] + g[0] / s.length, n[1] + g[1] / s.length, n[2] + g[2] / s.length], [0, 0, 0]) : undefined; }));
  const sum: Total = { rest: 0, now: 0 };
  let links = 0;
  for (let i = 1; i < r.line.length; i++) {
    const [p, q, d, e] = [stations[0][i - 1], stations[0][i], stations[1][i - 1], stations[1][i]];
    if (!p || !q || !d || !e || !inside(-1, mid(p, q))) continue;
    sum.now += distance(p, q); sum.rest += distance(d, e); links++;
  }
  if (links) out.length = sum;
  return { measure: out, map, on };
}

/** What of a part lies in a named place, in a box, or all of it. */
export function measureMaterial(subject: CheckSubject, part: string, { places, box }: { places?: readonly string[]; box?: { from: Vec3; to: Vec3 } } = {}): { measure: MaterialMeasure; map: MaterialMap } | undefined {
  const r = subject.rest?.find((x) => x.part === part);
  if (!r || materialIssues(subject).length) return undefined;
  const m = prepare(subject.mesh), { triangles, has } = places ? regionOf(m, subject, { name: part, places }) : { triangles: [], has: () => true }, own = new Set(triangles);
  // A place says nothing about the middle line, so its length is left out.
  return compare(m, r, (t, at) => (!places || (t >= 0 && own.has(t) && has(t, [1 / 3, 1 / 3, 1 / 3]))) && (!box || at.every((x, k) => x >= Math.min(box.from[k], box.to[k]) && x <= Math.max(box.from[k], box.to[k]))));
}

const percent = (x: number): string => `${+(100 * x).toPrecision(3)}%`;

export function materialItem(m: Prepared, subject: CheckSubject): { item: CheckItem; findings: MaterialMeasure[] } {
  const issues = materialIssues(subject), rest = subject.rest ?? [], measured: Record<string, number> = { parts: rest.length }, findings: MaterialMeasure[] = [];
  if (issues.length) return { item: { name: 'material', outcome: 'fail', measured, issues }, findings };
  let open = false;
  for (const r of rest) {
    const { measure, on } = compare(m, r), { longest, shortest, thickest, thinnest, area, volume } = measure;
    findings.push(measure);
    if (!measure.known) { open = true; issues.push({ code: 'no-rest', message: `nothing of '${r.part}' could be compared with its shape at rest`, parts: [r.part] }); continue; }
    const say = (code: string, message: string, x: Extreme, t: number | undefined, limit: number): void => { issues.push({ code, message: `'${r.part}' ${message}, and ${percent(limit)} is allowed`, parts: [r.part], at: x.at, observed: Math.abs(x.share - 1), limit, unit: 'ratio', witnesses: capWitnesses(t === undefined ? [] : [t]) }); };
    // Written so that NaN fails.
    if (r.stretch !== undefined) {
      if (!(longest!.share <= 1 + r.stretch)) say('stretched', `is stretched by ${percent(longest!.share - 1)}`, longest!, on.longest, r.stretch);
      if (thickest && !(thickest.share <= 1 + r.stretch)) say('swollen', `is ${percent(thickest.share - 1)} thicker than at rest`, thickest, on.thickest, r.stretch);
    }
    if (r.squeeze !== undefined) {
      if (!(shortest!.share >= 1 - r.squeeze)) say('squeezed', `is squeezed by ${percent(1 - shortest!.share)}`, shortest!, on.shortest, r.squeeze);
      if (thinnest && !(thinnest.share >= 1 - r.squeeze)) say('thinned', `is ${percent(1 - thinnest.share)} thinner than at rest`, thinnest, on.thinnest, r.squeeze);
    }
    for (const [name, limit, x, unit] of [['area', r.area, area, 'mm2'], ['volume', r.volume, volume, 'mm3']] as const) {
      if (limit === undefined) continue;
      if (!x) { open = true; issues.push({ code: `${name}-unknown`, message: `the ${name} of '${r.part}' can't be compared: part of its surface belongs to a join or a hole and it has no wall to add up`, parts: [r.part] }); continue; }
      const drift = x.now / x.rest - 1;
      if (!(Math.abs(drift) <= limit)) issues.push({ code: `${name}-drifted`, message: `the ${name} of '${r.part}' went from ${+x.rest.toPrecision(5)} to ${+x.now.toPrecision(5)} ${unit}, by ${percent(drift)}${'from' in x && x.from === 'sections' ? ' as an estimate added up from its wall' : ''}, and ${percent(limit)} is allowed`, parts: [r.part], observed: Math.abs(drift), limit, unit: 'ratio' });
    }
  }
  const all = (f: (x: MaterialMeasure) => number | undefined, best: (...x: number[]) => number): number | undefined => { const list = findings.flatMap((x) => f(x) ?? []); return list.length ? best(...list) : undefined; };
  for (const [name, value] of [['longest', all((x) => x.longest?.share, Math.max)], ['shortest', all((x) => x.shortest?.share, Math.min)], ['thickest', all((x) => x.thickest?.share, Math.max)], ['thinnest', all((x) => x.thinnest?.share, Math.min)]] as const) if (value !== undefined) measured[name] = value;
  return { item: { name: 'material', outcome: issues.some((i) => !['no-rest', 'area-unknown', 'volume-unknown'].includes(i.code)) ? 'fail' : open ? 'unresolved' : 'pass', measured, issues }, findings };
}
