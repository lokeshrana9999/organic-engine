// Does every vertex still know where on its part it is?
import { MARKS, NO_CHART } from '../contract/types.ts';
import type { CheckItem, CheckSubject, Issue, Vec3 } from '../contract/types.ts';
import { capWitnesses, corner, partsOf, type Prepared } from './prepare.ts';
import { distance } from './vec.ts';

interface Bad { count: number; vertex: number; worst: number; triangles: number[] }

export function addressItem(m: Prepared, subject: CheckSubject): CheckItem {
  const { mesh } = m;
  const nv = mesh.positions.length / 3;
  /** One triangle of each vertex, to name a place. */
  const triangle = new Int32Array(nv).fill(-1);
  for (let i = 0; i < mesh.indices.length; i++) if (triangle[mesh.indices[i]] < 0) triangle[mesh.indices[i]] = Math.floor(i / 3);

  const issues: Issue[] = [];
  const lists = { chart: new Map<number, Bad>(), uv: new Map<number, Bad>(), lost: new Map<number, Bad>(), stray: new Map<number, Bad>() };
  const note = (list: Map<number, Bad>, v: number, amount: number): void => {
    const part = m.part[triangle[v]];
    const b = list.get(part);
    if (!b) list.set(part, { count: 1, vertex: v, worst: amount, triangles: [triangle[v]] });
    else {
      b.count++;
      if (b.triangles.length < 64) b.triangles.push(triangle[v]);
      if (amount > b.worst) {
        b.worst = amount;
        b.vertex = v;
      }
    }
  };
  // A blend belongs to a join. Elsewhere, "blended" would just hide a missing address.
  const hasJoin = new Set(subject.joins.flatMap((j) => [m.partIndex.get(j?.a), m.partIndex.get(j?.b)]));
  const place = (b: Bad): Vec3 => m.P[m.point[b.vertex]];

  let worstError = 0;
  const LOST = 0, BLENDED = 1, RECOVERED = 2;
  const state = new Uint8Array(nv);
  for (let v = 0; v < nv; v++) {
    if (triangle[v] < 0) continue; // used by no triangle
    const part = mesh.vertexPart[v];
    const chart = mesh.vertexChart[v];
    if (chart === NO_CHART) {
      state[v] = BLENDED;
      if (!hasJoin.has(m.part[triangle[v]])) note(lists.stray, v, 1);
      continue;
    }
    if (chart >= mesh.parts[part].charts.length) {
      note(lists.chart, v, 1);
      continue;
    }
    const u = mesh.uv[2 * v], w = mesh.uv[2 * v + 1];
    if (!(u >= 0 && u <= 1 && w >= 0 && w <= 1)) {
      const off = Math.max(-u, u - 1, -w, w - 1);
      note(lists.uv, v, Number.isFinite(off) ? off : Infinity);
      continue;
    }
    if (!subject.resolve) continue;
    const named = subject.resolve(m.names[part], mesh.parts[part].charts[chart].id, u, w);
    const at: Vec3 = [mesh.positions[3 * v], mesh.positions[3 * v + 1], mesh.positions[3 * v + 2]];
    const error = named ? distance(named, at) : Infinity;
    if (error <= MARKS.addressError) {
      state[v] = RECOVERED;
      worstError = Math.max(worstError, error);
    } else {
      // NaN lands here too. Keep the figure finite so the report can be stored.
      note(lists.lost, v, Number.isFinite(error) ? error : Number.MAX_VALUE);
      if (Number.isFinite(error)) worstError = Math.max(worstError, error);
    }
  }

  for (const [part, b] of lists.chart) {
    issues.push({
      code: 'unknown-chart', message: 'vertices name a chart their part does not have', parts: [m.names[part]], at: place(b),
      observed: b.count, limit: 0, unit: 'count', witnesses: capWitnesses(b.triangles),
    });
  }
  for (const [part, b] of lists.uv) {
    issues.push({
      code: 'address-out-of-range', message: `${b.count} vertices have u or v outside 0 to 1`, parts: [m.names[part]], at: place(b),
      observed: b.count, limit: 0, unit: 'count', witnesses: capWitnesses(b.triangles),
    });
  }

  for (const [part, b] of lists.stray) {
    issues.push({
      code: 'blend-without-join', message: 'surface is marked as blended, but the part is not joined to anything', parts: [m.names[part]], at: place(b),
      observed: b.count, limit: 0, unit: 'count', witnesses: capWitnesses(b.triangles),
    });
  }

  // Each vertex speaks for a third of every triangle it is in, so blends are left out in step with their
  // area. But a triangle with one corner out of place lies off its surface nearly everywhere, so the rest of
  // it only counts as recovered when all its corners with an address are.
  const partArea = new Float64Array(m.names.length), partGood = new Float64Array(m.names.length);
  let blended = 0;
  for (let i = 0; i < mesh.indices.length; i++) {
    const t = Math.floor(i / 3), third = m.area[t] / 3;
    if (state[mesh.indices[i]] === BLENDED) {
      blended += third;
      continue;
    }
    partArea[m.part[t]] += third;
    if ([0, 1, 2].every((k) => state[mesh.indices[3 * t + k]] !== LOST)) partGood[m.part[t]] += third;
  }
  const sum = (a: Float64Array): number => a.reduce((x, y) => x + y, 0);
  const addressed = sum(partArea), share = addressed > 0 ? sum(partGood) / addressed : 0;
  let leastShare = 1;
  if (subject.resolve) {
    // Judged part by part. Over the whole asset, a small leaf could lose every address unnoticed.
    const used = new Set(m.part);
    for (let part = 0; part < m.names.length; part++) {
      if (!used.has(part)) continue; // topology reports a part without triangles
      const own = partArea[part] > 0 ? partGood[part] / partArea[part] : 0;
      leastShare = Math.min(leastShare, own);
      // Written so that NaN fails.
      if (own >= MARKS.addressShare) continue;
      const b = lists.lost.get(part);
      if (!b) {
        if (issues.some((x) => x.parts.includes(m.names[part]))) continue; // lost to a cause reported above
        const t = m.part.indexOf(part), none = !(partArea[part] > 0);
        issues.push({
          code: none ? 'no-addresses' : 'address-lost', parts: [m.names[part]], at: corner(m, t, 0),
          message: none ? 'no surface of the part outside the blends carries an address' : 'too much of the part lies away from the points it names',
          observed: own, limit: MARKS.addressShare, unit: 'ratio', witnesses: [t],
        });
        continue;
      }
      issues.push({
        code: 'address-lost',
        message: `${b.count} vertices lie more than ${MARKS.addressError} mm from the point they name`
          + (b.worst < Number.MAX_VALUE ? `, the furthest by ${b.worst} mm` : ', or name no point'),
        parts: [m.names[part]], at: place(b), observed: own, limit: MARKS.addressShare, unit: 'ratio', witnesses: capWitnesses(b.triangles),
      });
    }
  }
  issues.push(...foreignVertices(m, subject));

  return {
    name: 'address',
    outcome: issues.length ? 'fail' : 'pass',
    measured: {
      addressedAreaMm2: addressed,
      blendedAreaMm2: blended,
      ...(subject.resolve ? { recoveredShare: share, leastPartShare: leastShare, largestErrorMm: worstError } : {}),
    },
    issues,
  };
}

/** A vertex may name another part than its triangle only where the two are joined. */
function foreignVertices(m: Prepared, subject: CheckSubject): Issue[] {
  const n = m.names.length;
  const joined = new Set<number>();
  for (const j of subject.joins) {
    const a = m.partIndex.get(j?.a), b = m.partIndex.get(j?.b);
    if (a !== undefined && b !== undefined) joined.add(a * n + b).add(b * n + a);
  }
  const bad: number[] = [];
  for (let t = 0; t < m.nt; t++) {
    for (let k = 0; k < 3; k++) {
      const v = m.mesh.vertexPart[m.mesh.indices[3 * t + k]];
      if (v === m.part[t]) continue;
      // The named part must itself use this point: that is what a seam is.
      const p = m.tp[3 * t + k];
      let seam = false;
      for (let i = m.fanStart[p]; i < m.fanStart[p + 1] && !seam; i++) seam = m.part[m.fan[i]] === v;
      if (joined.has(m.part[t] * n + v) && seam) continue;
      bad.push(t);
      break;
    }
  }
  if (!bad.length) return [];
  return [{
    code: 'foreign-vertex', message: 'triangles use vertices that name a part they are not joined to there', parts: partsOf(m, bad),
    at: m.P[m.tp[3 * bad[0]]], observed: bad.length, limit: 0, unit: 'count', witnesses: capWitnesses(bad),
  }];
}
