// Edits as plain data. The same paths into a recipe are used by edits, sliders and clips.
import type { Issue } from '../contract/types.ts';
import type { PartSpec, Recipe } from '../recipe/index.ts';
import { endsOf, leansOn } from '../recipe/types.ts';
import { pieceOf, removePiece, renamePiece, split, type Piece, type SplitOp } from './patch-edits.ts';
import { steps, valueAt, writeAt } from '../recipe/paths.ts';

export type Op =
  | { op: 'add'; part: string; spec: Record<string, unknown> }
  | { op: 'set'; path: string; value: unknown }
  | { op: 'remove'; part: string; withGrowth?: boolean } & Piece
  | { op: 'rename'; part: string; to: string } & Piece
  | SplitOp
  | { op: 'copy'; part: string; to: string; set?: Record<string, unknown> }
  | { op: 'contact'; a: string; b: string; allow: boolean }
  /** Moves a number until two places of a part rest on each other. It takes builds, so it is worked out before the others are applied, and is the last one. */
  | CloseOp;
export type CloseOp = { op: 'close'; a: string; b: string; path: string; from: number; to: number; /** Room to leave, mm. */ gap?: number; /** Or how deep they may press into each other, mm. */ depth?: number; /** What was found. */ value?: number };

/** An edit that cannot be carried out, with the number of the operation that is at fault, counted from 0. */
export class EditError extends Error {
  readonly issue: Issue;
  readonly index: number;
  constructor(index: number, code: string, message: string, parts: string[] = [], hint?: string) { super(message); this.index = index; this.issue = { code, message: `Operation ${index}: ${message}`, parts, ...(hint ? { hint } : {}) }; }
}

export { steps, valueAt, writeAt };

/** The part a piece belongs to: 'row' for 'row/3'. */
const partOf = (piece: string): string => piece.split('/')[0];

/** The recipe after all operations; the one given stays as it was. */
export function applyOps(recipe: Recipe, ops: readonly Op[]): Recipe {
  const r = structuredClone(recipe);
  ops.forEach((o, i) => {
    const fail = (code: string, message: string, parts: string[] = [], hint?: string): never => { throw new EditError(i, code, message, parts, hint); };
    const known = (name: string): PartSpec => (Object.hasOwn(r.parts, name) ? r.parts[name] : fail('unknown-part', `there is no part '${name}'. Parts: ${Object.keys(r.parts).join(', ') || 'none'}.`, [name]));
    const free = (name: string): void => { if (Object.hasOwn(r.parts, name)) fail('exists', `there is already a part '${name}'.`, [name], "Use 'set' to change it."); if (name === '__proto__') fail('bad-name', `'${name}' is no name for a part.`); };
    switch (o.op) {
      // Without the field a sheet keeps the outline it was saved with, so a new one has to say that it takes the smooth one.
      case 'add': free(o.part); r.parts[o.part] = { ...structuredClone(o.spec), ...(o.spec?.type === 'sheet' && o.spec.outline === undefined ? { outline: 'smooth' } : {}) } as PartSpec; break;
      case 'set': { const wrong = writeAt(r, o.path, structuredClone(o.value)); if (wrong) fail('bad-path', wrong, steps(o.path)[0] === 'parts' && steps(o.path)[1] ? [steps(o.path)[1]] : []); break; }
      case 'remove': {
        const own = known(o.part);
        if (pieceOf(o)) { removePiece(r, o.part, own, o, fail); break; }
        const gone = new Set([o.part]);
        for (let more = true; more;) { more = false; for (const [name, p] of Object.entries(r.parts)) if (!gone.has(name) && [(p.on as { part?: string } | undefined)?.part ?? '', ...leansOn(p)].some((q) => gone.has(partOf(q)))) { gone.add(name); more = true; } }
        const lost = [...gone].slice(1), grown = lost.every((name) => r.parts[name].on), one = lost.length === 1;
        if (lost.length && !o.withGrowth) fail('still-in-use', `${lost.join(', ')} ${grown ? (one ? 'grows on' : 'grow on') : one ? 'is held by' : 'are held by'} '${o.part}'.`, [...gone], 'Set withGrowth to true to remove them too, or move them first.');
        for (const name of gone) delete r.parts[name];
        r.contacts = r.contacts.filter((c) => !gone.has(partOf(c.a)) && !gone.has(partOf(c.b)));
        if (r.distances) r.distances = r.distances.filter((c) => !gone.has(partOf(c.a)) && !gone.has(partOf(c.b)));
        if (r.places) {
          r.places = Object.fromEntries(Object.entries(r.places).filter(([, p]) => !gone.has(partOf(p.part))));
          if (r.touches) r.touches = r.touches.filter((t) => Object.hasOwn(r.places!, t.a) && Object.hasOwn(r.places!, t.b));
        }
        if (r.rules) r.rules = r.rules.filter((q) => [q.a, q.b].every((x) => Object.hasOwn(r.places ?? {}, x) || Object.hasOwn(r.parts, partOf(x))));
        if (r.seals) r.seals = Object.fromEntries(Object.entries(r.seals).filter(([, s]) => r.rules?.some((q) => q.name === s.rule)));
        break;
      }
      case 'rename': {
        const own = known(o.part);
        if (pieceOf(o)) { renamePiece(r, o.part, own, o, o.to, fail); break; }
        free(o.to);
        // A piece such as 'row/3' keeps its own end.
        const renamed = (piece: string): string => (partOf(piece) === o.part ? `${o.to}${piece.slice(o.part.length)}` : piece);
        r.parts = Object.fromEntries(Object.entries(r.parts).map(([k, v]) => [k === o.part ? o.to : k, v]));
        for (const p of Object.values(r.parts)) { const on = p.on as { part: string } | undefined; if (on?.part && partOf(on.part) === o.part) on.part = renamed(on.part); if (leansOn(p).length) for (const by of (p.type === 'band' ? [...((p.over ?? []) as unknown[]), ...endsOf(p)] : [p.press ?? {}]) as Record<string, unknown>[]) for (const key of ['plate', 'base', 'part']) if (typeof by[key] === 'string') by[key] = renamed(by[key]); const soft = p.soft as Record<'by' | 'on', string[] | undefined> | undefined; for (const key of ['by', 'on'] as const) if (soft?.[key]) soft[key] = soft[key].map(renamed); }
        for (const c of [...r.contacts, ...(r.distances ?? [])]) { c.a = renamed(c.a); c.b = renamed(c.b); }
        for (const p of Object.values(r.places ?? {})) p.part = renamed(p.part);
        for (const q of r.rules ?? []) for (const k of ['a', 'b'] as const) if (!Object.hasOwn(r.places ?? {}, q[k])) q[k] = renamed(q[k]);
        break;
      }
      case 'split': split(r, o, known(o.part), fail); break;
      case 'copy': {
        const from = known(o.part);
        free(o.to);
        r.parts[o.to] = structuredClone(from);
        for (const [path, value] of Object.entries(o.set ?? {})) { const wrong = writeAt(r, `parts.${o.to}.${path}`, structuredClone(value)); if (wrong) fail('bad-path', wrong, [o.to]); }
        break;
      }
      case 'contact':
        known(partOf(o.a)); known(partOf(o.b));
        r.contacts = r.contacts.filter((c) => !((c.a === o.a && c.b === o.b) || (c.a === o.b && c.b === o.a)));
        if (o.allow) r.contacts.push({ a: o.a, b: o.b });
        break;
      case 'close': fail('not-last', 'close has to be the last operation of its edit, since it works on what the others make.'); break;
      default: fail('unknown-op', `'${String((o as { op?: unknown }).op)}' is no operation. Operations: add, set, remove, rename, split, copy, contact, close.`);
    }
  });
  return r;
}

/** Which operation an issue most likely comes from: the last one that names one of its parts. */
export function blame(ops: readonly Op[], issue: Issue): number | undefined {
  const names = (o: Op): string[] => (o.op === 'set' || o.op === 'close' ? [steps(o.path)[1]] : o.op === 'contact' ? [o.a, o.b] : 'to' in o && !(o.op === 'rename' && pieceOf(o)) ? [o.part, o.to] : [o.part]);
  const at = ops.findLastIndex((o) => names(o).some((n) => issue.parts.some((p) => partOf(p) === partOf(n ?? ''))));
  return at < 0 ? undefined : at;
}
