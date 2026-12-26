// Feeds the fault library of the gasket study to the checker. The fixtures and what they should give are
// the study's own; here they are only put into the terms of the contract. What counts as keeping a verdict
// was written down before the first run and is in `keeps`.
import { check, checkClip } from '../../src/check/index.ts';
import type { CheckSubject, Mesh } from '../../src/contract/types.ts';
import * as library from '../../vendor/study/gasket/fixtures/index.js';

/** The fixtures have no unit. The seam is 1 long; as 10 mm it is about as long as the clay sleeve is wide. */
export const MM = 10;

export interface Fixture {
  id: string;
  category: 'static' | 'motion';
  expected: { verdict: string; notes?: string; alternatives?: { verdict?: string }[] };
  make(): Snapshot;
  interval?: { frames: { t: number; snapshot: Snapshot }[] };
}
interface Snapshot {
  arrays: { positions: { data: Float64Array }; indices: { data: Uint32Array }; materialIds: { data: Uint32Array } };
  materials: { id: number; side: 'A' | 'B' | null }[];
  allowedPairs: { a: number; b: number }[];
}
export const fixtures = (library as unknown as { fixtures: Fixture[] }).fixtures;

/**
 * A snapshot as the checker takes it. An allowance in the contract holds for whole parts, so in each connected
 * solid the materials of a side that may touch something are one part and the rest is another. The contract has
 * no word for a hinge, where two neighbouring faces may be folded flat onto each other, so that is not passed on.
 */
export function gasketSubject(s: Snapshot): CheckSubject {
  const P = s.arrays.positions.data, I = s.arrays.indices.data, ids = s.arrays.materialIds.data, nt = ids.length, n = P.length / 3;
  const root = Int32Array.from({ length: n }, (_, i) => i), find = (x: number): number => { while (root[x] !== x) x = root[x] = root[root[x]]; return x; };
  for (let t = 0; t < nt; t++) for (const k of [1, 2]) root[find(I[3 * t + k])] = find(I[3 * t]);
  const side = new Map(s.materials.map((m) => [m.id, m.side])), allowed = new Set(s.allowedPairs.flatMap((p) => [p.a, p.b]));
  const names: string[] = [], bodies: number[] = [], sides: (string | null)[] = [], touch: boolean[] = [];
  const trianglePart = new Uint16Array(nt), vertices = new Map<string, number>(), from: number[] = [], vertexPart: number[] = [], indices: number[] = [];
  for (let t = 0; t < nt; t++) {
    const body = find(I[3 * t]), own = side.get(ids[t]) ?? null, may = allowed.has(ids[t]);
    let part = names.findIndex((_, i) => bodies[i] === body && sides[i] === own && touch[i] === may);
    if (part < 0) {
      part = names.push(`${own ?? 'foreign'}.${body}.${may ? 'touch' : 'rest'}`) - 1;
      bodies.push(body); sides.push(own); touch.push(may);
    }
    trianglePart[t] = part;
    for (let k = 0; k < 3; k++) {
      const key = `${part}/${I[3 * t + k]}`;
      let v = vertices.get(key);
      if (v === undefined) { vertices.set(key, v = from.push(I[3 * t + k]) - 1); vertexPart.push(part); }
      indices.push(v);
    }
  }
  const normals = new Float64Array(3 * n);
  for (let t = 0; t < nt; t++) {
    const [a, b, c] = [I[3 * t], I[3 * t + 1], I[3 * t + 2]], e = [0, 1, 2].map((j) => P[3 * b + j] - P[3 * a + j]), f = [0, 1, 2].map((j) => P[3 * c + j] - P[3 * a + j]);
    for (const v of [a, b, c]) for (let j = 0; j < 3; j++) normals[3 * v + j] += e[(j + 1) % 3] * f[(j + 2) % 3] - e[(j + 2) % 3] * f[(j + 1) % 3];
  }
  const closed = bodies.map((b) => {
    const open = new Set<string>();
    for (let t = 0; t < nt; t++) if (find(I[3 * t]) === b) for (let k = 0; k < 3; k++) {
      const x = I[3 * t + k], y = I[3 * t + ((k + 1) % 3)];
      if (!open.delete(`${y},${x}`)) open.add(`${x},${y}`);
    }
    return open.size === 0;
  });
  const mesh: Mesh = {
    units: 'mm', parts: names.map((name, i) => ({ name, kind: 'bulk', closed: closed[i], charts: [{ id: 'skin', periodic: [false, false], restSize: [1, 1] }] })),
    positions: Float64Array.from(from.flatMap((v) => [P[3 * v], P[3 * v + 1], P[3 * v + 2]]), (x) => x * MM), indices: Uint32Array.from(indices), trianglePart,
    vertexPart: Uint16Array.from(vertexPart), vertexChart: new Uint16Array(from.length), uv: new Float64Array(2 * from.length).fill(0.5), pointId: Uint32Array.from(from),
    surfaceNormals: Float64Array.from(from.flatMap((v) => { const l = Math.hypot(normals[3 * v], normals[3 * v + 1], normals[3 * v + 2]) || 1; return [normals[3 * v] / l, normals[3 * v + 1] / l, normals[3 * v + 2] / l]; })),
    relief: new Float64Array(from.length), bend: new Float64Array(from.length),
  };
  const contacts = names.flatMap((a, i) => names.flatMap((b, j) => (i < j && touch[i] && touch[j] && sides[i] !== sides[j] ? [{ a, b }] : [])));
  return { mesh, contacts, joins: [] };
}

export interface Reading {
  /** For a still: 'refused' when topology, self-crossing or penetration does not pass. For a motion: the outcome. */
  verdict: 'accepted' | 'refused' | 'unresolved';
  /** States of the allowed contacts. */
  states: string[];
  codes: string[];
}

/**
 * The still items that can speak about these shapes. Not the join item, since the cut into parts is made here,
 * and not address and fold, which judge what a carrier says about its surface.
 */
const ITEMS = ['topology', 'self-crossing', 'penetration'];

export function read(f: Fixture): Reading {
  if (f.category === 'static') {
    const r = check(gasketSubject(f.make())), items = r.items.filter((i) => ITEMS.includes(i.name)), bad = items.filter((i) => i.outcome !== 'pass');
    return {
      verdict: !bad.length ? 'accepted' : bad.some((i) => i.outcome === 'fail') ? 'refused' : 'unresolved',
      states: r.contacts.filter((c) => c.declared).map((c) => c.state), codes: [...new Set(bad.flatMap((i) => i.issues.map((x) => x.code)))],
    };
  }
  // Between two frames everything moves straight, that is part of the contract. A motion that does not, or may not, cannot be put to it.
  const { frames } = f.interval as NonNullable<Fixture['interval']>;
  const r = checkClip(frames.map((x) => ({ time: x.t, subject: gasketSubject(x.snapshot) }))).item;
  return { verdict: r.outcome === 'pass' ? 'accepted' : r.outcome === 'fail' ? 'refused' : 'unresolved', states: [], codes: [...new Set(r.issues.map((i) => i.code))] };
}

/**
 * Does the checker keep the verdict of the study? The study also judges whether a seam is tight, which the
 * checker does not, so 'open' and 'closed' both mean: nothing passes through anything. In a closed seam the
 * sides must also be found to touch. Where the study only leaves open whether the seam is tight, the solids
 * themselves are sound, and the checker may not call them broken; for a motion it must leave it open too.
 */
export function keeps(f: Fixture, r: Reading): boolean {
  const one = (verdict: string): boolean => {
    if (verdict === 'fault') return r.verdict !== 'accepted';
    if (f.category === 'motion') return r.verdict === (verdict === 'unresolved' ? 'unresolved' : 'accepted');
    if (verdict === 'unresolved') return r.verdict !== 'refused';
    return r.verdict === 'accepted' && (verdict !== 'closed' || r.states.includes('resting'));
  };
  return one(f.expected.verdict) || (f.expected.alternatives ?? []).some((a) => a.verdict !== undefined && one(a.verdict));
}
