// What a mesh says that is known to be coarser than was asked for. By itself it is what it is, but nothing that was claimed about
// a place it leaves coarse can be called true: the exact surface may lie elsewhere by the error that is left.
import type { CheckItem, CheckSubject, CoarsePlace, Issue } from '../contract/types.ts';
import { touchesOf } from './places.ts';
import { capWitnesses, type Prepared } from './prepare.ts';
import { regionOf } from './rules.ts';

export function coarseIssues({ mesh, coarse }: Pick<CheckSubject, 'mesh' | 'coarse'>): Issue[] {
  if (coarse === undefined) return [];
  const bad = (parts: string[] = []): Issue => ({ code: 'bad-declaration', message: 'a coarse place needs a part of the mesh, triangles of it and the error that is left', parts });
  if (!Array.isArray(coarse)) return [bad()];
  return (coarse as readonly CoarsePlace[]).flatMap((c) => { const part = mesh.parts.findIndex((p) => p.name === c?.part); return part >= 0 && c.mm > 0 && ArrayBuffer.isView(c.triangles) && c.triangles.every((t) => mesh.trianglePart[t] === part) ? [] : [bad(part < 0 ? [] : [c.part])]; });
}

export function coarseItem(m: Prepared, subject: CheckSubject): CheckItem {
  const coarse = subject.coarse ?? [], wrong = coarseIssues(subject), measured = { places: coarse.length, triangles: coarse.reduce((n, c) => n + c.triangles.length, 0), leftMm: Math.max(0, ...coarse.map((c) => c.mm)) };
  if (wrong.length) return { name: 'fineness', outcome: 'fail', measured, issues: wrong };
  const issues: Issue[] = [], of = new Map<number, CoarsePlace>(coarse.flatMap((c) => Array.from(c.triangles, (t) => [t, c] as const)));
  const claim = (what: string, parts: string[], triangles: Iterable<number>): void => {
    let worst: CoarsePlace | undefined;
    for (const t of triangles) { const c = of.get(t); if (c && !(worst && worst.mm >= c.mm)) worst = c; }
    if (worst) issues.push({ code: 'too-coarse', message: `${what} depends on a place where the mesh may be ${+worst.mm.toPrecision(3)} mm off the shape, more than was asked for`, parts, at: worst.at, observed: worst.mm, unit: 'mm', witnesses: capWitnesses(worst.triangles) });
  };
  const all = (part: string): number[] => { const p = m.partIndex.get(part), out: number[] = []; for (let t = 0; t < m.nt; t++) if (m.part[t] === p) out.push(t); return out; };
  for (const x of touchesOf(subject)) claim(`the contact of '${x.a}' and '${x.b}'`, [...new Set(x.parts)].map((p) => m.names[p]), [...new Set(x.parts)].flatMap((p) => all(m.names[p])).filter((t) => x.inA[t] || x.inB[t]));
  for (const r of subject.rules ?? []) if (r.is !== 'may') claim(`rule '${r.name}'`, [], [r.a, r.b].flatMap((side) => { const { triangles, partly } = regionOf(m, subject, side); return [...triangles, ...partly]; }));
  for (const w of subject.walls ?? []) claim(`the wall of '${w.part}'`, [w.part], all(w.part));
  for (const r of subject.rest ?? []) claim(`the material of '${r.part}'`, [r.part], all(r.part));
  for (const p of subject.passages ?? []) claim(`the way through '${p.part}'`, [p.part], all(p.part));
  return { name: 'fineness', outcome: issues.length ? 'unresolved' : 'pass', measured, issues };
}
