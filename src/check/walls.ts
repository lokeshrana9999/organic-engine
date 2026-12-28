// Is a wall still as thick as it was asked to be, wherever it is bent, twisted or folded?
//
// The subject lists the vertices of both faces of a wall, and for each the address across from it on the other face with the
// thickness asked for there. The distance is measured on the triangles as they are: from the one that holds that address on to the
// nearest one of the same face, since a wall that was pushed aslant is thinner than its two addresses are apart. So relief, a coarse
// mesh and anything that was moved count, and another layer of a fold does not. Along a rounded rim each vertex has to stand off the middle between the two faces by its
// share of the radius asked for. Where a hole or a join has taken the other face away there is no wall to measure.
import type { CheckItem, CheckSubject, Issue, Vec3, WallDeclaration } from '../contract/types.ts';
import { closestOnTriangle } from '../../vendor/study/gasket/inspect/distance.js';
import { capWitnesses, type Prepared } from './prepare.ts';
import { distance, mid } from './vec.ts';

/** Cells that the addresses of a face are sorted into, each way. */
const CELLS = 64;
/** How far beside a triangle, as a share of it, an address still counts as lying in it. */
const BESIDE = 1e-6;
/** What lies within this share of the ends is reported by itself. */
const ENDS = 0.05;

/** Faults in what the subject says about walls. */
export function wallIssues({ mesh, walls }: Pick<CheckSubject, 'mesh' | 'walls'>): Issue[] {
  const fail = (message: string, parts: string[] = []): Issue => ({ code: 'bad-declaration', message, parts }), nv = mesh.pointId.length;
  if (!Array.isArray(walls)) return walls === undefined ? [] : [fail('walls must be a list')];
  return (walls as readonly WallDeclaration[]).flatMap((w) => {
    const part = mesh.parts.find((p) => p.name === w?.part), n = w?.at?.length, below = (list: ArrayLike<number> | undefined, limit: number): boolean => !!list && Array.from(list).every((x) => Number.isInteger(x) && x >= 0 && x < limit);
    const sound = part && w.keep > 0 && w.keep <= 1 && below(w.at, nv) && below(w.across, part.charts.length) && w.across.length === n && w.uv?.length === 2 * n && w.mm?.length === n && Array.from(w.uv).every(Number.isFinite)
      && Array.from(w.mm).every((x) => x > 0 && Number.isFinite(x)) && below(w.rim, nv) && w.rim.length === 3 * w.radius?.length && Array.from(w.radius).every((x) => x > 0 && Number.isFinite(x));
    return sound ? [] : [fail(`a wall needs a part of the mesh, a share from 0 to 1, and for each of its vertices a chart, an address and a thickness, got '${String(w?.part)}'`, part ? [part.name] : [])];
  });
}

export function wallsItem(m: Prepared, subject: CheckSubject): CheckItem {
  const issues = wallIssues(subject), measured: Record<string, number> = { walls: subject.walls?.length ?? 0 };
  if (issues.length) return { name: 'walls', outcome: 'fail', measured, issues };
  let pairs = 0, lost = 0, least = Infinity, atEnds = Infinity, open = false;
  for (const w of subject.walls ?? []) {
    const part = m.partIndex.get(w.part)!, find = acrossFrom(m, part), { positions, uv } = m.mesh, place = (v: number): Vec3 => [positions[3 * v], positions[3 * v + 1], positions[3 * v + 2]];
    let own = 0, thin: { share: number; mm: number; asked: number; at: Vec3; v: number } | undefined, crushed: typeof thin;
    const seen = (share: number, v: number): void => { least = Math.min(least, share); if (uv[2 * v + 1] < ENDS || uv[2 * v + 1] > 1 - ENDS) atEnds = Math.min(atEnds, share); };
    w.at.forEach((v, i) => {
      const p = place(v), other = find(p, w.across[i], w.uv[2 * i], w.uv[2 * i + 1])?.nearest;
      if (!other) { lost++; return; }
      const mm = distance(p, other), share = mm / w.mm[i];
      own++;
      seen(share, v);
      if (!(share >= (thin?.share ?? Infinity))) thin = { share, mm, asked: w.mm[i], at: mid(p, other), v };
    });
    for (let i = 0; i < w.radius.length; i++) {
      const p = place(w.rim[3 * i]), mm = distance(p, mid(place(w.rim[3 * i + 1]), place(w.rim[3 * i + 2]))), share = mm / w.radius[i];
      least = Math.min(least, share);
      if (!(share >= (crushed?.share ?? Infinity))) crushed = { share, mm, asked: w.radius[i], at: p, v: w.rim[3 * i] };
    }
    pairs += own;
    if (!own) { open = true; issues.push({ code: 'no-pairs', message: `no two places across from each other were found on '${w.part}', so its wall can't be measured`, parts: [w.part] }); continue; }
    const say = (code: string, what: string, x: NonNullable<typeof thin>): void => {
      issues.push({ code, message: `${what} of '${w.part}' is ${+x.mm.toFixed(4)} mm where ${+x.asked.toFixed(4)} mm was asked for: ${Math.floor(1000 * x.share) / 10}% is left and ${100 * w.keep}% has to be`, parts: [w.part], at: x.at, observed: x.mm, limit: w.keep * x.asked, unit: 'mm', witnesses: capWitnesses(m.fan.subarray(m.fanStart[m.mesh.pointId[x.v]], m.fanStart[m.mesh.pointId[x.v] + 1])) });
    };
    // Written so that NaN fails.
    if (thin && !(thin.share >= w.keep)) say('wall-thin', 'the wall', thin);
    if (crushed && !(crushed.share >= w.keep)) say('rim-crushed', 'the radius of the rim', crushed);
  }
  return { name: 'walls', outcome: issues.some((i) => i.code !== 'no-pairs') ? 'fail' : open ? 'unresolved' : 'pass', measured: { ...measured, pairs, ...(lost ? { withoutPair: lost } : {}), ...(least < Infinity ? { leastShare: least } : {}), ...(atEnds < Infinity ? { leastShareAtEnds: atEnds } : {}) }, issues };
}

/** The place of a face that holds an address, and the one nearest to `p`, looked for from there on. Undefined where the face leaves that address out. */
export function acrossFrom({ mesh, nt, part: partOf, neighbour }: Prepared, part: number): (p: Vec3, chart: number, u: number, v: number) => { nearest: Vec3; /** The triangle each of the two lies in, and where the address lies in its own. */ on: number; from: number; at: Vec3 } | undefined {
  const { indices, uv, vertexChart, positions } = mesh, faces = new Map<number, Map<number, number[]>>(), cell = (x: number): number => Math.min(CELLS - 1, Math.max(0, Math.floor(x * CELLS)));
  for (let t = 0; t < nt; t++) {
    const [a, b, c] = [indices[3 * t], indices[3 * t + 1], indices[3 * t + 2]], chart = vertexChart[a];
    if (partOf[t] !== part || vertexChart[b] !== chart || vertexChart[c] !== chart) continue;
    let cells = faces.get(chart);
    if (!cells) faces.set(chart, (cells = new Map()));
    const us = [uv[2 * a], uv[2 * b], uv[2 * c]], vs = [uv[2 * a + 1], uv[2 * b + 1], uv[2 * c + 1]];
    for (let i = cell(Math.min(...us) - BESIDE); i <= cell(Math.max(...us) + BESIDE); i++) for (let j = cell(Math.min(...vs) - BESIDE); j <= cell(Math.max(...vs) + BESIDE); j++) { const key = i * CELLS + j, had = cells.get(key); if (had) had.push(t); else cells.set(key, [t]); }
  }
  const corner = (i: number): Vec3 => [positions[3 * indices[i]], positions[3 * indices[i] + 1], positions[3 * indices[i] + 2]];
  return (p, chart, u, v) => {
    // Of several that hold it to rounding, the one that holds it best.
    let best = -BESIDE, at = -1, w: Vec3 = [0, 0, 0];
    for (const t of faces.get(chart)?.get(cell(u) * CELLS + cell(v)) ?? []) {
      const [a, b, c] = [indices[3 * t], indices[3 * t + 1], indices[3 * t + 2]], bu = uv[2 * b] - uv[2 * a], bv = uv[2 * b + 1] - uv[2 * a + 1], cu = uv[2 * c] - uv[2 * a], cv = uv[2 * c + 1] - uv[2 * a + 1], du = u - uv[2 * a], dv = v - uv[2 * a + 1];
      const all = bu * cv - cu * bv, x = (du * cv - cu * dv) / all, y = (bu * dv - du * bv) / all, inside = Math.min(x, y, 1 - x - y);
      if (!(inside >= best)) continue;
      best = inside;
      at = t;
      w = [1 - x - y, x, y];
    }
    if (at < 0) return undefined;
    // Triangle by triangle to nearer ones, as long as there are any.
    const on = (t: number): Vec3 => closestOnTriangle(p, corner(3 * t), corner(3 * t + 1), corner(3 * t + 2)) as Vec3, seen = new Set([at]);
    let found = on(at), where = at, mm = distance(p, found);
    for (const queue = [at]; queue.length;) {
      const t = queue.pop()!;
      for (let k = 0; k < 3; k++) {
        const next = neighbour[3 * t + k];
        if (next < 0 || seen.has(next) || vertexChart[indices[3 * next]] !== chart) continue;
        seen.add(next);
        const q = on(next), far = distance(p, q);
        // As near as this one is enough to go on: the place may lie on a corner that several share.
        if (far > mm + 1e-9) continue;
        if (far < mm) { mm = far; found = q; where = next; }
        queue.push(next);
      }
    }
    return { nearest: found, on: where, from: at, at: w };
  };
}
