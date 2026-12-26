// Rebuilds the parameter sweep that shipped with the clay prototype and feeds every build it called ok to the
// checker. The requests are those of its scripts/sweep.mjs, value by value; the vendored solver makes the shapes.
//
//   node test/library/sweep.ts <folder> [shard/of]
//
// writes one line per build to <folder>/sweep-<shard>.jsonl. Nothing else is written.
import { createHash } from 'node:crypto';
import { appendFileSync } from 'node:fs';
import { check } from '../../src/check/index.ts';
import type { CheckSubject } from '../../src/contract/types.ts';
import * as clay from '../../vendor/study/clay/core/index.js';
import { clayParts, type ClayMesh } from './clay.ts';

// The vendored files carry no types.
const solver = clay as any;
const scene = solver.createMinimalScene();

/** Where the prototype's own search puts the three points of each stroke on the front sheet, which is 1 wide. */
const POINTS = [
  { face: 1, bary: [0.15994643547526402, 0.5601195071728048, 0.2799340573519312] },
  { face: 3, bary: [0, 0.09999817575078812, 0.9000018242492118] },
  { face: 7, bary: [0.5601376758147845, 0.2399187245886712, 0.1999435995965444] },
];

type Values = Record<'radius' | 'strength' | 'falloff' | 'spacing' | 'budget', number>;
const NOMINAL: Values = { radius: 0.1, strength: 0.03, falloff: 0.8, spacing: 0.05, budget: 12_000 };
const RANGE: Record<keyof Values, [number, number]> = { radius: [0.02, 0.3], strength: [0, 0.12], falloff: [0.05, 1], spacing: [0.005, 0.2], budget: [200, 40_000] };
const KEYS = Object.keys(NOMINAL) as (keyof Values)[];

export interface Build { tag: string; /** How often the sweep made it: once forward and once back. */ times: number; request: any }

export function sweepBuilds(): Build[] {
  const out: Build[] = [];
  const add = (tag: string, times: number, p: Values, kind: string, stamp = 'dimple'): void => {
    out.push({ tag, times, request: {
      ...solver.defaultRequest(scene), id: 'sweep', budget: { triangles: Math.round(p.budget) },
      strokes: [{ id: 's', kind, ...(kind === 'stamp' ? { stamp } : {}), points: POINTS, radius: p.radius, strength: p.strength, falloff: p.falloff, spacing: p.spacing }],
    } });
  };
  for (const key of KEYS) for (let i = 0; i < 101; i++) {
    const [a, b] = RANGE[key], value = a + ((b - a) * i) / 100;
    add(`${key} ${i}`, 2, { ...NOMINAL, [key]: value }, key === 'spacing' ? 'stamp' : 'groove');
  }
  KEYS.forEach((x, i) => { for (const y of KEYS.slice(i + 1)) for (const p of [0, 1]) for (const q of [0, 1]) for (const kind of ['groove', 'stamp']) add(`${kind} ${x} ${p} ${y} ${q}`, 1, { ...NOMINAL, [x]: RANGE[x][p], [y]: RANGE[y][q] }, kind); });
  let s = 987654321;
  const next = (): number => { s = (Math.imul(s, 1664525) + 1013904223) >>> 0; return s / 4294967296; };
  for (let i = 0; i < 200; i++) {
    const p = Object.fromEntries(KEYS.map((k) => [k, RANGE[k][0] + (RANGE[k][1] - RANGE[k][0]) * next()])) as Values, kind = ['groove', 'ridge', 'stamp', 'stamp'][Math.floor(next() * 4)];
    add(`mixed ${i}`, 1, p, kind, kind === 'stamp' && next() < 0.5 ? 'ring' : 'dimple');
  }
  return out;
}

const context = solver.createContext();
/** The finished mesh, or the status when the solver itself refused. */
export function sweepMesh(b: Build): { status: string; mesh?: ClayMesh } {
  const r = solver.build(b.request, scene, context);
  return { status: r.status, mesh: r.status === 'ok' ? r.meshes.work : undefined };
}

export function sweepSubject(w: ClayMesh): CheckSubject {
  const n = w.height.length, uv = new Float64Array(2 * n);
  // Both sheets are graphs over the same unit square.
  for (let i = 0; i < 2 * n; i++) uv[i] = Math.min(1, Math.max(0, w.rest[3 * (i >> 1) + (i % 2)] + 0.5));
  const s = clayParts(w, uv, ['front', 'back'].map((name) => ({ name, kind: 'sheet', closed: false, charts: [{ id: 'skin', periodic: [false, false], restSize: [10, 10] }] })));
  return { ...s, contacts: [{ a: 'front', b: 'back' }] };
}

if (process.argv[1]?.endsWith('sweep.ts')) {
  const [folder, shard = '0/1'] = process.argv.slice(2), [mine, of] = shard.split('/').map(Number);
  sweepBuilds().forEach((b, i) => {
    if (i % of !== mine) return;
    const { status, mesh } = sweepMesh(b), line: Record<string, unknown> = { tag: b.tag, times: b.times, status };
    if (mesh) {
      const start = performance.now(), r = check(sweepSubject(mesh));
      Object.assign(line, {
        ms: Math.round(performance.now() - start), triangles: mesh.indices.length / 3, valid: r.valid, hash: createHash('sha256').update(mesh.positions).digest('hex').slice(0, 16),
        contacts: r.contacts.map((c) => c.state), refused: r.items.filter((x) => x.outcome !== 'pass' && x.outcome !== 'skipped').map((x) => ({ item: x.name, outcome: x.outcome, codes: [...new Set(x.issues.map((y) => y.code))], observed: x.issues[0]?.observed, at: x.issues[0]?.at })),
      });
    }
    appendFileSync(`${folder}/sweep-${mine}.jsonl`, `${JSON.stringify(line)}\n`);
  });
}
