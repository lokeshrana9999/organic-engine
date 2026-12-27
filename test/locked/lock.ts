// What the locked results hold, how they are worked out, and how two sets of them are compared.
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { cpus } from 'node:os';
import { check } from '../../src/check/index.ts';
import type { Carrier, CheckSubject, DetailLayer, Mesh, Vec3 } from '../../src/contract/types.ts';
import { assemble, surfaceLookup } from '../../src/mesh/index.ts';
import { buildRecipe } from '../../src/recipe/index.ts';
import { OBJECT_EDGE, OBJECTS } from './objects.ts';

/** Largest difference that still counts as the same: mm for points and relief, plain numbers for normals. */
export const SAME = 1e-6;
/** Share by which vertices and triangles may differ where the exact mesh cannot be compared. */
const COUNTS = 0.01;
const ACROSS = 5, ALONG = 9;
export const RECIPES = ['stem', 'body', 'leaf', 'resting-leaf', 'flower', 'finished-plant'] as const;
export const NAMES: readonly string[] = [...RECIPES, ...Object.keys(OBJECTS)];
export const EXPECTED = new URL('./expected.json', import.meta.url);

/** For each address of the grid: point and normal, six numbers. For a layer: its height, one number. */
type Grid = Record<string, number[]>;
export interface Lock { valid: boolean; vertices: number; triangles: number; sha256: string; carriers: Record<string, Grid>; layers: Record<string, Grid> }
/** What the exact bytes of a mesh may depend on besides the engine: the maths functions of the Node build, the system and the processor. */
export interface Machine { node: string; v8: string; platform: string; processor: string; libc: string }
export interface Expected { machine: Machine; commit: string; locks: Record<string, Lock> }

export function machine(): Machine {
  const { header } = process.report.getReport() as { header: { glibcVersionRuntime?: string } };
  return { node: process.version, v8: process.versions.v8, platform: process.platform, processor: `${process.arch}, ${cpus()[0]?.model.trim() ?? 'unknown'}`, libc: header.glibcVersionRuntime ?? 'not glibc' };
}
export const sameMachine = (a: Machine, b: Machine): boolean => (Object.keys(a) as (keyof Machine)[]).every((k) => a[k] === b[k]);
export const readExpected = (): Expected => JSON.parse(readFileSync(EXPECTED, 'utf8')) as Expected;

const sha = (m: Mesh): string => createHash('sha256').update(new Uint8Array(m.positions.buffer)).update(new Uint8Array(m.indices.buffer)).digest('hex');
const address = (i: number): [number, number] => [(i % ACROSS) / (ACROSS - 1), Math.floor(i / ACROSS) / (ALONG - 1)];
/** Written with digits to spare below SAME. */
const short = (x: number): number => Number(x.toFixed(9)) + 0;
const grid = (c: Carrier, read: (chart: string, u: number, v: number) => number[]): Grid =>
  Object.fromEntries(c.charts.map(({ id }) => [id, Array.from({ length: ACROSS * ALONG }, (_, i) => read(id, ...address(i)).map(short)).flat()]));

export function lockOf(name: string): Lock {
  let subject: CheckSubject, carriers: Carrier[], layers: DetailLayer[] = [];
  if (Object.hasOwn(OBJECTS, name)) {
    const carrier = OBJECTS[name as keyof typeof OBJECTS](), whole = assemble([carrier.tessellate(OBJECT_EDGE)]);
    if (whole.status !== 'ok') throw new Error(JSON.stringify(whole.issues));
    carriers = [carrier];
    subject = { mesh: whole.mesh, contacts: [], joins: [], resolve: surfaceLookup(carriers) };
  } else {
    const { ok, issues } = buildRecipe(JSON.parse(readFileSync(new URL(`./recipes/${name}.json`, import.meta.url), 'utf8')));
    if (!ok) throw new Error(`'${name}' does not build: ${JSON.stringify(issues)}`);
    ({ subject, layers } = ok);
    carriers = [...ok.carriers.values()];
  }
  const { mesh } = subject, byPart = new Map(carriers.map((c) => [c.part, c]));
  return {
    valid: check(subject).valid, vertices: mesh.pointId.length, triangles: mesh.indices.length / 3, sha256: sha(mesh),
    carriers: Object.fromEntries(carriers.map((c) => [c.part, grid(c, (...at) => { const s = c.evaluate(...at); return [...s.point, ...s.normal]; })])),
    layers: Object.fromEntries(layers.map((l) => [l.id, grid(byPart.get(l.part)!, (...at) => [l.height(...at).h])])),
  };
}

/** How the grids of one shape or layer differ most, in words, or undefined when they are the same. */
function moved(was: Grid | undefined, now: Grid | undefined, wide: 1 | 6): string | undefined {
  if (!was || !now) return was ? 'is gone' : 'is new';
  const charts = Object.keys(was);
  if (charts.join() !== Object.keys(now).join()) return `has the charts ${Object.keys(now).join(', ')} instead of ${charts.join(', ')}`;
  let far = 0, farAt = '', turn = 0, turnAt = '';
  for (const chart of charts) for (let i = 0; i < ACROSS * ALONG; i++) {
    const off = (from: number, to: number): number => Math.hypot(...Array.from({ length: to - from }, (_, k) => now[chart][wide * i + from + k] - was[chart][wide * i + from + k]) as unknown as Vec3);
    const d = off(0, wide === 1 ? 1 : 3), t = wide === 1 ? 0 : off(3, 6), at = `${chart} (${address(i).join(', ')})`;
    // Written so that a number that is none counts as moved.
    if (!(d <= Math.max(far, SAME))) { far = d; farAt = at; }
    if (!(t <= Math.max(turn, SAME))) { turn = t; turnAt = at; }
  }
  return [farAt && `moved ${far.toPrecision(3)} mm at ${farAt}`, turnAt && `its normal turned by ${turn.toPrecision(3)} at ${turnAt}`].filter(Boolean).join(', ') || undefined;
}

/** Everything in which a result differs from the locked one, one line each. The exact mesh counts only when `exact`. */
export function differences(was: Lock, now: Lock, exact: boolean): string[] {
  const out: string[] = [];
  if (!now.valid) out.push('the checker does not call it valid');
  for (const [kind, wide] of [['carriers', 6], ['layers', 1]] as const) for (const name of new Set([...Object.keys(was[kind]), ...Object.keys(now[kind])])) {
    const how = moved(was[kind][name], now[kind][name], wide);
    if (how) out.push(`${kind === 'carriers' ? 'part' : 'relief'} '${name}' ${how}`);
  }
  for (const count of ['vertices', 'triangles'] as const) if (Math.abs(now[count] - was[count]) > (exact ? 0 : COUNTS * was[count])) out.push(`${now[count]} ${count} instead of ${was[count]}`);
  if (exact && now.sha256 !== was.sha256) out.push(`the mesh has other bytes: ${now.sha256} instead of ${was.sha256}`);
  return out;
}
