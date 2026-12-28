// Is the inside of a hollow part a way through, and is there wall enough round it?
//
// The subject says where the middle of the inside runs and how many openings there are meant to be. The line has to lie in free
// space, each cut square to it has to show exactly one outline that faces it all the way round, and the surface has to have the
// openings that were declared and no others. Apart from that the least distance from the inside to the outside is measured, in any
// direction, on the triangles as they are. Only the part itself is looked at: what else stands inside it is for other checks.
import type { CheckItem, CheckSubject, Issue, PassageDeclaration, Vec3 } from '../contract/types.ts';
import { distanceOfTriangles } from './distance.ts';
import { corner, type Prepared } from './prepare.ts';
import { add, cross, distance, dot, length, scale, sub, unit } from './vec.ts';

/** Pieces the line is walked in, for cuts. */
const CUTS = 40;

export function passageItem(m: Prepared, { passages = [] }: Pick<CheckSubject, 'passages'>): CheckItem {
  const issues: Issue[] = [], measured: Record<string, number> = { parts: passages.length };
  for (const p of passages) {
    const part = m.partIndex.get(p.part), chart = part === undefined ? undefined : m.mesh.parts[part].charts.map((c) => c.id);
    if (part === undefined || !chart!.includes(p.inner) || !chart!.includes(p.outer)) { issues.push({ code: 'unknown-face', message: `the mesh has no part '${p.part}' with the faces '${p.inner}' and '${p.outer}'`, parts: [p.part] }); continue; }
    const own: number[] = [];
    for (let t = 0; t < m.nt; t++) if (m.part[t] === part && !m.degenerate[t]) own.push(t);
    if (p.least !== undefined) issues.push(...wall(m, p, own, [p.inner, p.outer].map((id) => chart!.indexOf(id)) as [number, number], measured));
    if (p.line) issues.push(...way(m, p, own, p.line, measured));
  }
  return { name: 'passage', outcome: issues.length ? 'fail' : 'pass', measured, issues };
}

function wall(m: Prepared, p: PassageDeclaration, own: readonly number[], [inner, outer]: readonly [number, number], measured: Record<string, number>): Issue[] {
  const on = (chart: number): number[] => own.filter((t) => [0, 1, 2].every((k) => m.mesh.vertexChart[m.mesh.indices[3 * t + k]] === chart)), found = distanceOfTriangles(m, on(inner), on(outer));
  if (!found) return [{ code: 'unknown-face', message: `'${p.part}' has no inside or no outside to measure between`, parts: [p.part] }];
  measured.leastWallMm = Math.min(measured.leastWallMm ?? Infinity, found.mm);
  if (found.mm >= p.least! * (1 - 1e-6)) return [];
  return [{ code: 'wall-too-thin', message: `The wall of '${p.part}' is only ${Number(found.mm.toPrecision(3))} mm thick at its thinnest, and at least ${p.least} mm has to be left.`, parts: [p.part], at: found.at[0], observed: found.mm, limit: p.least!, unit: 'mm', hint: 'Make the inside narrower or the outside wider there, take less away with relief and effects, or give it more vertices where flat triangles cut the corner.' }];
}

function way(m: Prepared, p: PassageDeclaration, own: readonly number[], line: readonly Vec3[], measured: Record<string, number>): Issue[] {
  const issues: Issue[] = [], say = (code: string, message: string, at: Vec3, more: Partial<Issue> = {}): void => { if (!issues.some((i) => i.code === code)) issues.push({ code, message, parts: [p.part], at, ...more }); };
  // ---- free along its middle
  for (let i = 0; i + 1 < line.length; i++) for (const t of own) {
    const at = pierced(m, line[i], line[i + 1], t);
    if (at) say('passage-blocked', `${p.blind ? `The pocket '${p.inner.split(':')[0]}' in '${p.part}'` : `The inside of '${p.part}'`} is closed off: something lies across its middle.`, at, { witnesses: [t] });
  }
  // ---- one outline all round it
  const inside = line.slice(p.out?.[0] ? 1 : 0, p.out?.[1] ? -1 : undefined), long = inside.map((_, i) => (i ? distance(inside[i - 1], inside[i]) : 0)), whole = long.reduce((a, b) => a + b, 0);
  const charts = m.mesh.parts[m.partIndex.get(p.part)!].charts.map((c) => c.id), holed = new Set((p.holes ?? []).map((id) => charts.indexOf(id)));
  if (inside.length < 2 || !(whole > 0)) return issues;
  let i = 1, before = 0;
  for (let k = 0; k < CUTS; k++) {
    const to = ((k + 0.5) / CUTS) * whole;
    while (i < inside.length - 1 && before + long[i] < to) before += long[i++];
    const at = add(inside[i - 1], scale(sub(inside[i], inside[i - 1]), (to - before) / (long[i] || 1))), { facing, behind, open } = ringsAt(m, own, at, unit(sub(inside[i], inside[i - 1])), holed);
    measured.cuts = (measured.cuts ?? 0) + 1;
    if (facing === 1) continue;
    if (facing > 1) say('second-lining', `${p.blind ? `The pocket '${p.inner.split(':')[0]}' in '${p.part}'` : `The inside of '${p.part}'`} has ${facing} faces round its middle, one within the other.`, at, { observed: facing, limit: 1, unit: 'count' });
    // Where another part is joined on, its surface goes on there, and what the cut shows of this part alone is no ring.
    else if (open) measured.cutsAtJoins = (measured.cutsAtJoins ?? 0) + 1;
    else if (behind) say('passage-blocked', `${p.blind ? `The pocket '${p.inner.split(':')[0]}' in '${p.part}'` : `The inside of '${p.part}'`} is full here.`, at);
    // Beside the edge of a pocket in a curved surface a cut runs from its wall out onto the surface.
    else if (p.blind) measured.cutsAtEdges = (measured.cutsAtEdges ?? 0) + 1;
    else say('wall-open', `The wall of '${p.part}' has an opening here that it isn't meant to have.`, at);
  }
  if (p.blind) return issues;
  // ---- the openings it is meant to have. Closed at both ends it is two spheres; each opening joins them once more.
  const points = new Set<number>();
  let edges = 0, joined = false;
  for (const t of own) for (let k = 0; k < 3; k++) {
    points.add(m.tp[3 * t + k]);
    const other = m.neighbour[3 * t + k];
    if (other < 0 || m.part[other] !== m.part[t]) joined = true;
    edges++;
  }
  if (joined) { measured.openingsNotCounted = (measured.openingsNotCounted ?? 0) + 1; return issues; }
  const openings = (4 - (points.size - edges / 2 + own.length)) / 2;
  measured.openings = (measured.openings ?? 0) + openings;
  if (openings !== p.openings) say('openings', `'${p.part}' has ${openings} openings from its inside to its outside, and ${p.openings} are declared.`, line[0], { observed: openings, limit: p.openings, unit: 'count' });
  return issues;
}

/** Where a stretch goes through a triangle. On its edge counts as well. */
function pierced(m: Prepared, a: Vec3, b: Vec3, t: number): Vec3 | undefined {
  const o = 6 * t;
  for (let k = 0; k < 3; k++) if (Math.max(a[k], b[k]) < m.boxes[o + k] || Math.min(a[k], b[k]) > m.boxes[o + 3 + k]) return undefined;
  const [p, q, r] = [0, 1, 2].map((k) => corner(m, t, k)), n = cross(sub(q, p), sub(r, p)), x = dot(sub(a, p), n), y = dot(sub(b, p), n);
  if (x === y || x > 0 === y > 0) return undefined;
  const at = add(a, scale(sub(b, a), x / (x - y))), room = -1e-9 * dot(n, n);
  return [[p, q], [q, r], [r, p]].every(([s, e]) => dot(cross(sub(e, s), sub(at, s)), n) >= room) ? at : undefined;
}

/** What a plane cuts out of the part round a place: closed lines that run round it and face it, those that face away, and whether any line stops or meets a hole. */
function ringsAt(m: Prepared, own: readonly number[], at: Vec3, n: Vec3, holed: ReadonlySet<number>): { facing: number; behind: number; open: boolean } {
  // A corner exactly on the plane counts as above it, so every line runs through edges only.
  const height = new Map<number, number>(), of = (p: number): number => { let h = height.get(p); if (h === undefined) height.set(p, h = dot(sub(m.P[p], at), n) || 1e-12); return h; };
  const next = new Map<string, { to: string; faces: number }>(), places = new Map<string, Vec3>();
  let hole = false;
  const cut = (a: number, b: number): string => { const [p, q] = a < b ? [a, b] : [b, a], key = `${p}:${q}`; if (!places.has(key)) { const x = of(p), y = of(q); places.set(key, add(m.P[p], scale(sub(m.P[q], m.P[p]), x / (x - y)))); } return key; };
  for (const t of own) {
    const v = [m.tp[3 * t], m.tp[3 * t + 1], m.tp[3 * t + 2]], up = v.map((p) => of(p) > 0);
    if (up[0] === up[1] && up[1] === up[2]) continue;
    if (holed.size && [0, 1, 2].some((k) => holed.has(m.mesh.vertexChart[m.mesh.indices[3 * t + k]]))) hole = true;
    let from = '', to = '';
    for (let k = 0; k < 3; k++) { const l = (k + 1) % 3; if (up[k] && !up[l]) from = cut(v[k], v[l]); if (!up[k] && up[l]) to = cut(v[k], v[l]); }
    next.set(from, { to, faces: dot([m.normal[3 * t], m.normal[3 * t + 1], m.normal[3 * t + 2]], sub(at, places.get(from)!)) });
  }
  const ends = new Set([...next.values()].map((x) => x.to)), stops = [...next.keys()].filter((k) => !ends.has(k)), out = { facing: 0, behind: 0, open: hole || stops.length > 0 };
  for (const start of stops) for (let key = start, s = next.get(key); s; s = next.get(key)) { next.delete(key); key = s.to; }
  for (const start of [...next.keys()]) {
    if (!next.has(start)) continue;
    let round = 0, faces = 0;
    for (let key = start, s = next.get(key); s; s = next.get(key)) {
      const a = sub(places.get(key)!, at), b = sub(places.get(s.to)!, at);
      round += Math.atan2(dot(cross(a, b), n), dot(a, b));
      faces += s.faces * length(sub(b, a));
      next.delete(key);
      key = s.to;
    }
    if (Math.abs(round) > Math.PI) { if (faces > 0) out.facing++; else out.behind++; }
  }
  return out;
}
