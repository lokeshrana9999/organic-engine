// Edits on the patches of a part: cutting one in two, giving one another name and taking one away, with all that names them.
import type { PartSpec, Recipe } from '../recipe/index.ts';
import type { PlaceSpec } from '../recipe/touch.ts';

type Named<T> = Record<string, T>;
interface Curve { from: string; to: string }
interface Patch { sides: string[] }
interface Cut { patch: string; by: 'along' | 'across'; at: number; into: [string, string] }
interface Net { points: Named<unknown>; curves: Named<Curve>; patches: Named<Patch>; cuts: Named<Cut>; effects: Named<{ where?: { patch?: string } }> }
interface On { part?: string; at?: number; across?: number; patch?: string; curve?: string[]; loop?: string[] }
type Fail = (code: string, message: string, parts?: string[], hint?: string) => never;

export type SplitOp = { op: 'split'; part: string; patch: string; /** One of its sides, and the share of it to cut from. */ side?: string; /** Instead of a side: along or across. */ by?: 'along' | 'across'; at: number; into: [string, string]; /** The name of the line between them. */ line?: string };
/** What of a part an operation is about, instead of the whole part. */
export interface Piece { patch?: string; curve?: string; point?: string }
const KINDS = { patch: 'patches', curve: 'curves', point: 'points' } as const;
export const pieceOf = (o: Piece): [keyof typeof KINDS, string] | undefined => (['patch', 'curve', 'point'] as const).flatMap((k): [keyof typeof KINDS, string][] => (o[k] === undefined ? [] : [[k, o[k]]]))[0];

const plain = (side: string): string => side.replace(/^-/, ''), list = (names: readonly string[]): string => names.slice(0, 30).join(', ') || 'none';
const netOf = (part: PartSpec, name: string, fail: Fail): Net => {
  if (part.type !== 'patches') fail('not-patches', `'${name}' is a ${part.type}, and only a part made of patches has patches and curves.`, [name]);
  const n = part as unknown as Net;
  for (const k of ['points', 'curves', 'patches'] as const) if (!n[k]) fail('missing', `'${name}' has no ${k}.`, [name]);
  return n;
};
/** What stands on a part: the places and the parts that grow there. */
const usersOf = (r: Recipe, part: string): { ons: [string, On][]; places: [string, PlaceSpec][] } => ({
  ons: Object.entries(r.parts).flatMap(([k, p]): [string, On][] => { const on = p.on as On | undefined; return on?.part === part ? [[k, on]] : []; }), places: Object.entries(r.places ?? {}).filter(([, p]) => p.part === part),
});
/** Paths that sliders and clips move. */
const driven = (r: Recipe): { path: string }[] => [...Object.values(r.sliders ?? {}), ...Object.values(r.clips ?? {})].flatMap((s) => (s as { drives?: { path: string }[] }).drives ?? []);

/** Cuts a patch in two. The surface stays, and what lies on one half goes by the name of that; what lies on both keeps the name of the whole, which stands for both. */
export function split(r: Recipe, o: SplitOp, part: PartSpec, fail: Fail): void {
  const n = netOf(part, o.part, fail), cuts = (n.cuts ??= {}), pieces = new Set([...Object.keys(n.patches), ...Object.values(cuts).flatMap((c) => c.into)]), was = Object.values(cuts).find((c) => c.patch === o.patch);
  if (!pieces.has(o.patch)) fail('unknown-patch', `'${o.part}' has no patch '${o.patch}'.`, [o.part], `Its patches: ${list([...pieces])}.`);
  if (was) fail('already-cut', `patch '${o.patch}' of '${o.part}' was cut into '${was.into[0]}' and '${was.into[1]}'.`, [o.part], 'Cut one of those.');
  if (!(o.at > 0 && o.at < 1)) fail('bad-place', `at has to lie between 0 and 1, got ${o.at}.`, [o.part]);
  if ((o.side === undefined) === (o.by === undefined)) fail('two-ways', 'split takes one of `side` and `by`.', [o.part], "side names a curve round the patch, by is 'along' or 'across'.");
  let { by, at } = o;
  if (o.side !== undefined) {
    if (!n.patches[o.patch]) fail('no-side', `'${o.patch}' is a piece of a patch, and its sides have no names.`, [o.part], "Use by: 'along' or 'across'.");
    const sides = n.patches[o.patch].sides, k = sides.findIndex((s) => plain(s) === plain(o.side!));
    if (k < 0) fail('unknown-curve', `'${o.side}' is no side of patch '${o.patch}'.`, [o.part], `Its sides: ${list(sides)}.`);
    // The share counts the way the curve runs, whichever way round the patch that is. The third of three sides and the last of four run back along the across.
    const round = sides[k].startsWith('-') ? 1 - at : at;
    [by, at] = sides.length === 3 ? [k === 0 ? 'along' : 'across', k === 2 ? 1 - round : round] : [k % 2 ? 'across' : 'along', k > 1 ? 1 - round : round];
  }
  const line = o.line ?? `${o.patch}-line`;
  for (const name of o.into) if (pieces.has(name)) fail('exists', `there is already a patch or a piece '${name}'.`, [o.part]);
  if (o.into[0] === o.into[1]) fail('exists', `both halves would be called '${o.into[0]}'.`, [o.part]);
  if (Object.hasOwn(n.curves, line) || Object.hasOwn(cuts, line)) fail('exists', `there is already a line '${line}'.`, [o.part], 'Give the line another name with `line`.');
  cuts[line] = { patch: o.patch, by: by!, at: at!, into: [...o.into] };
  const x = at!, way = by!, moved = driven(r), half = (v: number, k: number): number => (k ? (v - x) / (1 - x) : v / x);
  const { ons, places } = usersOf(r, o.part);
  for (const [name, on] of ons) {
    // A place that a slider, a clip or a row moves about may lie on either half, so it stays on the whole.
    if (on.patch !== o.patch || r.parts[name].repeat || moved.some((d) => d.path.startsWith(`parts.${name}.on.`))) continue;
    const v = way === 'along' ? on.at ?? 0.5 : (1 - (on.across ?? 0)) / 2, k = v > x ? 1 : 0, now = half(v, k);
    on.patch = o.into[k];
    if (way === 'along') on.at = now; else on.across = 1 - 2 * now;
  }
  for (const [name, p] of places) {
    if (p.patch !== o.patch || moved.some((d) => d.path.startsWith(`places.${name}.`))) continue;
    const [a, b] = way === 'along' ? p.along ?? [0, 1] : [(1 - (p.across ?? [-1, 1])[1]) / 2, (1 - (p.across ?? [-1, 1])[0]) / 2], k = b <= x ? 0 : a >= x ? 1 : undefined;
    if (k === undefined) continue;
    p.patch = o.into[k];
    const [c, d] = [half(a, k), half(b, k)].map((v) => Math.min(1, Math.max(0, v)));
    if (way === 'along') p.along = [c, d]; else p.across = [1 - 2 * d, 1 - 2 * c];
  }
}

/** Gives a patch, a piece of one, a curve, the line of a cut or a point another name, everywhere it is used. */
export function renamePiece(r: Recipe, partName: string, part: PartSpec, o: Piece, to: string, fail: Fail): void {
  const n = netOf(part, partName, fail), [kind, from] = pieceOf(o)!, { ons, places } = usersOf(r, partName), cuts = n.cuts ?? {};
  const all = kind === 'patch' ? [...Object.keys(n.patches), ...Object.values(cuts).flatMap((c) => c.into)] : kind === 'curve' ? [...Object.keys(n.curves), ...Object.keys(cuts)] : Object.keys(n.points);
  if (!all.includes(from)) fail(`unknown-${kind}`, `'${partName}' has no ${kind} '${from}'.`, [partName], `It has: ${list(all)}.`);
  if (all.includes(to)) fail('exists', `'${partName}' already has a ${kind} '${to}'.`, [partName]);
  const key = <T>(x: Named<T>): Named<T> => Object.fromEntries(Object.entries(x).map(([k, v]) => [k === from ? to : k, v])), own = (name: string): string => (name === from ? to : name), side = (name: string): string => (plain(name) === from ? name.replace(from, to) : name);
  if (kind === 'patch') {
    n.patches = key(n.patches);
    for (const c of Object.values(cuts)) { c.patch = own(c.patch); c.into = c.into.map(own) as [string, string]; }
    for (const e of Object.values(n.effects ?? {})) if (e.where?.patch === from) e.where.patch = to;
    for (const [, on] of ons) if (on.patch === from) on.patch = to;
    for (const [, p] of places) if (p.patch === from) p.patch = to;
  } else if (kind === 'curve') {
    n.curves = key(n.curves);
    if (n.cuts) n.cuts = key(n.cuts);
    for (const p of Object.values(n.patches)) p.sides = p.sides.map(side);
    for (const [, on] of ons) { if (on.curve) on.curve = on.curve.map(side); if (on.loop) on.loop = on.loop.map(side); }
  } else {
    n.points = key(n.points);
    for (const c of Object.values(n.curves)) { c.from = own(c.from); c.to = own(c.to); }
  }
  const path = [`parts.${partName}.${KINDS[kind]}.${from}`, ...(kind === 'curve' ? [`parts.${partName}.cuts.${from}`] : [])];
  for (const d of driven(r)) for (const old of path) if (d.path === old || d.path.startsWith(`${old}.`) || d.path.startsWith(`${old}[`)) d.path = `${old.slice(0, -from.length)}${to}${d.path.slice(old.length)}`;
}

/** Takes a patch away with the curves and points that only it has, the two halves of a cut together with that cut, or refuses it with all that uses them. */
export function removePiece(r: Recipe, partName: string, part: PartSpec, o: Piece, fail: Fail): void {
  const n = netOf(part, partName, fail), [kind, name] = pieceOf(o)!, cuts = n.cuts ?? {}, { ons, places } = usersOf(r, partName), used: string[] = [];
  const cut = kind === 'curve' && Object.hasOwn(cuts, name);
  if (!cut && kind !== 'patch') fail('not-alone', `a ${kind} goes with the patches that name it.`, [partName], 'Remove the patch, or the line of a cut.');
  if (!cut && !Object.hasOwn(n.patches, name)) fail('unknown-patch', `'${partName}' has no patch '${name}'.`, [partName], `Its patches: ${list(Object.keys(n.patches))}. A piece goes when the line of its cut is removed.`);
  // Pieces of pieces go too.
  const lines = new Set<string>(cut ? [name] : []), gone = new Set<string>(cut ? cuts[name].into : [name]);
  for (let more = true; more;) { more = false; for (const [k, c] of Object.entries(cuts)) if (!lines.has(k) && gone.has(c.patch)) { lines.add(k); c.into.forEach((x) => gone.add(x)); more = true; } }
  if (!cut) for (const s of n.patches[name].sides.map(plain)) if (!Object.entries(n.patches).some(([k, p]) => k !== name && p.sides.some((x) => plain(x) === s))) lines.add(s);
  for (const [k, on] of ons) if ((on.patch !== undefined && gone.has(on.patch)) || [...(on.curve ?? []), ...(on.loop ?? [])].some((x) => lines.has(plain(x)))) used.push(`part '${k}'`);
  for (const [k, p] of places) if (p.patch !== undefined && gone.has(p.patch)) used.push(`place '${k}'`);
  for (const [k, e] of Object.entries(n.effects ?? {})) if (e.where?.patch !== undefined && gone.has(e.where.patch)) used.push(`effect '${k}'`);
  if (used.length) fail('still-in-use', `${used.join(', ')} of the design ${used.length === 1 ? 'uses' : 'use'} ${cut ? `the cut '${name}'` : `patch '${name}'`} of '${partName}'.`, [partName, ...ons.filter(([k]) => used.includes(`part '${k}'`)).map(([k]) => k)], 'Move them to another patch or remove them first.');
  if (!cut) delete n.patches[name];
  for (const line of lines) { delete n.curves[line]; delete cuts[line]; }
  const left = new Set(Object.values(n.curves).flatMap((c) => [c.from, c.to]));
  if (!cut) for (const p of Object.keys(n.points)) if (!left.has(p)) delete n.points[p];
}
