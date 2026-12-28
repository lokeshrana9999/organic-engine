// The independent checker (plan step 4). `check` judges a finished still mesh from its triangles alone;
// `checkInterval` and `checkClip` (interval.ts) judge the motion between such meshes. The checker is
// the only code that may call a revision valid. It imports the contract, the inspection half of the
// vendored gasket code and node built-ins; test/check/imports.test.ts walks the imports to prove it.
import { createHash } from 'node:crypto';
import type { CheckItem, CheckReport, CheckSubject, ContactFinding, Issue, MaterialDeclaration, MaterialMeasure, RuleFinding, SealFinding, Vec3, WallDeclaration } from '../contract/types.ts';
import { addressItem } from './address.ts';
import { findBodies } from './bodies.ts';
import { judgeContacts } from './contact.ts';
import { findHits, selfCrossingItem } from './crossings.ts';
import { foldItem } from './fold.ts';
import { joinItem } from './join.ts';
import { patchesItem } from './patches.ts';
import { judgeTouches } from './places.ts';
import { passageItem } from './passage.ts';
import { materialItem } from './material.ts';
import { sealsItem } from './seal.ts';
import { coarseItem } from './coarse.ts';
import { wallsItem } from './walls.ts';
import { rulesItem } from './rules.ts';
import { centroidOf, prepare, structuralIssues, type Prepared } from './prepare.ts';
import { topologyItem } from './topology.ts';

export { distanceBetween, distancesIn, type Apart } from './distance.ts';
export { measureTouch } from './places.ts';
export { measureMaterial, type MaterialMap } from './material.ts';
export { coverOf, placesApart, regionTriangles } from './rules.ts';

/** How two parts that may rest on each other lie, as the check of a still sees it. */
export function measureContact(subject: CheckSubject, a: string, b: string): ContactFinding | undefined {
  const own = { ...subject, contacts: [{ a, b }] }, m = prepare(subject.mesh);
  return judgeContacts(m, own, findBodies(m, own), findHits(m)).findings.find((f) => (f.a === a && f.b === b) || (f.a === b && f.b === a));
}
export { checkCurve, type Controls } from './interval-curve.ts';
export { checkRules } from './interval-rules.ts';
export { checkClip, checkInterval, type ClipFrame, type ClipResult, type IntervalOptions } from './interval.ts';

const NAMES = ['topology', 'self-crossing', 'fold', 'penetration', 'join', 'address', 'caps'] as const;

/** Outcomes near some places alone, for whoever builds a mesh and can still choose another rounding. They say nothing about what the parts do elsewhere. */
export function checkNear(subject: CheckSubject, places: readonly { at: Vec3; reach: number }[]): CheckItem['outcome'][] {
  const m = prepare(subject.mesh), bodies = findBodies(m, subject), all = findHits(m), by: number[] = [], near = (t: number): boolean => { const p = centroidOf(m, t); return places.some(({ at, reach }) => Math.hypot(p[0] - at[0], p[1] - at[1], p[2] - at[2]) < reach); };
  for (let i = 0; i < all.data.length; i += 3) if (near(all.data[i]) || near(all.data[i + 1])) by.push(all.data[i], all.data[i + 1], all.data[i + 2]);
  const hits = { ...all, data: by }, judged = judgeContacts(m, subject, bodies, hits);
  return [topologyItem(m, bodies), selfCrossingItem(m, hits, judged, judgeTouches(m, subject, hits)), foldItem(m), judged.item, joinItem(m, subject), addressItem(m, subject), capsItem(m, subject)].map((i) => i.outcome);
}

/** Judges a subject. Never throws: whatever goes wrong inside comes out as 'unresolved', which is not valid. */
export function check(subject: CheckSubject): CheckReport {
  const start = performance.now();
  const items: CheckItem[] = [];
  let contacts: ContactFinding[] = [], inside: ContactFinding[] = [], rules: RuleFinding[] | undefined, seals: SealFinding[] | undefined, material: MaterialMeasure[] | undefined;
  const names = partNames(subject);

  /** Runs one item. An exception inside it must never read as a pass. */
  const run = (name: string, work: () => CheckItem): void => {
    try {
      items.push(work());
    } catch (error) {
      items.push(undecided(name, names, 'internal-error', `the check broke off: ${error instanceof Error ? error.message : String(error)}`));
    }
  };

  let structural: Issue[];
  try {
    structural = structuralIssues(subject);
  } catch (error) {
    structural = [{ code: 'bad-mesh', message: `the subject cannot be read: ${error instanceof Error ? error.message : String(error)}`, parts: names }];
  }
  let m: Prepared | undefined;
  let broken = '';
  if (!structural.length) {
    try {
      m = prepare(subject.mesh);
    } catch (error) {
      broken = error instanceof Error ? error.message : String(error);
    }
  }

  if (!m) {
    if (structural.length) items.push({ name: 'topology', outcome: 'fail', measured: {}, issues: structural });
    for (const name of [...NAMES, ...(subject?.edges === undefined ? [] : ['patches']), ...(subject?.passages === undefined ? [] : ['passage']), ...(subject?.walls === undefined ? [] : ['walls']), ...(subject?.coarse === undefined ? [] : ['fineness']), ...(subject?.rules === undefined ? [] : ['rules']), ...(subject?.seals === undefined ? [] : ['seals']), ...(subject?.rest === undefined ? [] : ['material'])]) {
      if (name === 'topology' && structural.length) continue;
      items.push(undecided(name, names, broken ? 'internal-error' : 'not-checked', broken || 'the mesh cannot be read, see topology'));
    }
  } else {
    const mesh = m;
    // Shared results are made on first use, so a failure in one shows up in each item that needs it.
    const bodies = once(() => findBodies(mesh, subject));
    const hits = once(() => findHits(mesh));
    const judged = once(() => judgeContacts(mesh, subject, bodies(), hits()));
    const touched = once(() => judgeTouches(mesh, subject, hits()));
    run('topology', () => topologyItem(mesh, bodies()));
    run('self-crossing', () => selfCrossingItem(mesh, hits(), judged(), touched()));
    try { inside = touched().findings; } catch { /* said by the check above */ }
    run('fold', () => foldItem(mesh));
    run('penetration', () => {
      const result = judged();
      contacts = result.findings;
      return result.item;
    });
    run('join', () => joinItem(mesh, subject));
    run('address', () => addressItem(mesh, subject));
    run('caps', () => capsItem(mesh, subject));
    // Only where edges are declared, so that every other verdict reads as it always has.
    if (subject.edges !== undefined) run('patches', () => patchesItem(mesh, subject));
    if (subject.passages !== undefined) run('passage', () => passageItem(mesh, subject));
    if (subject.walls !== undefined) run('walls', () => wallsItem(mesh, subject));
    if (subject.coarse !== undefined) run('fineness', () => coarseItem(mesh, subject));
    if (subject.rules !== undefined) run('rules', () => { const got = rulesItem(mesh, subject, hits(), [...contacts, ...inside]); rules = got.findings; return got.item; });
    if (subject.rest !== undefined) run('material', () => { const got = materialItem(mesh, subject); material = got.findings; return got.item; });
    if (subject.seals !== undefined) run('seals', () => { const got = sealsItem(mesh, subject); seals = got.findings; return got.item; });
  }

  let subjectHash = '';
  try {
    subjectHash = hashSubject(subject);
  } catch {
    items.push(undecided('topology', names, 'unhashable', 'the subject could not be hashed, so no verdict can be tied to it'));
  }
  return {
    valid: subjectHash !== '' && items.length >= NAMES.length && items.every((i) => i.outcome === 'pass' || i.outcome === 'skipped'),
    items,
    contacts: [...contacts, ...inside],
    ...(rules ? { rules } : {}),
    ...(seals ? { seals } : {}),
    ...(material ? { material } : {}),
    subjectHash,
    ms: performance.now() - start,
  };
}

/** The verdict on the joins alone, for whoever builds a mesh and can still choose another rounding. It says nothing about the rest. */
export function checkJoins(subject: CheckSubject): CheckItem {
  try { return joinItem(prepare(subject.mesh), subject); } catch (error) { return undecided('join', partNames(subject), 'internal-error', `the check broke off: ${error instanceof Error ? error.message : String(error)}`); }
}

/** Adds what the checker found elsewhere, such as in the frames of a clip. More findings can only take validity away. */
export function withItems(report: CheckReport, more: readonly CheckItem[]): CheckReport {
  return { ...report, items: [...report.items, ...more], valid: report.valid && more.every((i) => i.outcome === 'pass' || i.outcome === 'skipped') };
}

function capsItem(m: Prepared, subject: CheckSubject): CheckItem {
  const { caps, bones, textureSize } = subject;
  const measured: Record<string, number> = { triangles: m.nt, ...(typeof bones === 'number' ? { bones } : {}), ...(typeof textureSize === 'number' ? { texturePx: textureSize } : {}) };
  const issues: Issue[] = [];
  const at = middle(m);
  // JavaScript compares null and '7' with a limit as if they were counts, so say first what a count is.
  const whole = (what: string, x: unknown): void => {
    if (Number.isInteger(x) && (x as number) >= 0) return;
    issues.push({ code: 'bad-caps', message: `${what} must be a whole number of at least 0, got ${typeof x === 'string' ? `'${x}'` : String(x)}`, parts: [...m.names], at });
  };
  if (bones !== undefined) whole('bones', bones);
  if (textureSize !== undefined) whole('textureSize', textureSize);
  if (caps !== undefined) for (const name of ['triangles', 'bones', 'textureSize'] as const) whole(`the limit on ${name}`, caps?.[name]);
  if (caps === undefined && !issues.length) return { name: 'caps', outcome: 'skipped', measured, issues: [] };
  const over = (code: string, what: string, observed: number, limit: number): void => {
    // Written so that NaN on either side fails.
    if (observed <= limit) return;
    issues.push({ code, message: `the asset has ${observed} ${what}, the limit is ${limit}`, parts: [...m.names], at, observed, limit, unit: 'count' });
  };
  if (caps) {
    over('too-many-triangles', 'triangles', m.nt, caps.triangles);
    over('too-many-bones', 'bones', bones ?? 0, caps.bones);
    over('texture-too-large', 'pixels on its longest texture side', textureSize ?? 0, caps.textureSize);
  }
  return { name: 'caps', outcome: issues.length ? 'fail' : 'pass', measured, issues };
}

function middle(m: Prepared): Vec3 {
  const b = m.tree().bvh.bounds;
  return [(b[0] + b[3]) / 2, (b[1] + b[4]) / 2, (b[2] + b[5]) / 2];
}

function undecided(name: string, parts: string[], code: string, message: string): CheckItem {
  return { name, outcome: 'unresolved', measured: {}, issues: [{ code, message, parts }] };
}

function partNames(subject: CheckSubject): string[] {
  try {
    return subject.mesh.parts.map((p) => String(p.name));
  } catch {
    return [];
  }
}

function once<T>(make: () => T): () => T {
  let done = false;
  let value: T;
  return () => {
    if (!done) {
      value = make();
      done = true;
    }
    return value;
  };
}

/** Hash of everything the verdict depends on. `resolve` is code, so only its presence is covered. */
export function hashSubject(subject: CheckSubject): string {
  const { mesh } = subject;
  const hash = createHash('sha256');
  // JSON turns NaN and infinities into null; spell them out so different bad numbers differ.
  const text = (value: unknown): string =>
    JSON.stringify(value, (_, x: unknown) => (typeof x === 'number' && !Number.isFinite(x) ? String(x) : x)) ?? 'undefined';
  const field = (name: string, bytes: Uint8Array | string): void => {
    const data = typeof bytes === 'string' ? Buffer.from(bytes, 'utf8') : bytes;
    hash.update(`${name}:${data.byteLength};`);
    hash.update(data);
  };
  field('header', text([mesh?.units, mesh?.parts, subject.contacts, subject.joins, subject.caps, subject.bones, subject.textureSize, typeof subject.resolve]));
  // Only when present, so that a subject without places keeps the hash it always had.
  if (subject.places !== undefined || subject.touches !== undefined) field('places', text([subject.places, subject.touches]));
  if (subject.edges !== undefined) field('edges', text([subject.edges, typeof subject.beside]));
  if (subject.passages !== undefined) field('passages', text(subject.passages));
  if (subject.walls !== undefined) {
    field('walls', text(Array.isArray(subject.walls) ? subject.walls.map((w) => [w?.part, w?.keep]) : subject.walls));
    if (Array.isArray(subject.walls)) for (const w of subject.walls as readonly WallDeclaration[]) for (const name of ['at', 'across', 'uv', 'mm', 'rim', 'radius'] as const) { const a: unknown = w?.[name]; field(name, ArrayBuffer.isView(a) ? new Uint8Array(a.buffer, a.byteOffset, a.byteLength) : text(a)); }
  }
  if (subject.coarse !== undefined) field('coarse', text(Array.isArray(subject.coarse) ? subject.coarse.map((c) => [c?.part, c?.mm, c?.at, Array.from(c?.triangles ?? [])]) : subject.coarse));
  if (subject.rules !== undefined) field('rules', text([subject.rules, typeof subject.along]));
  if (subject.rest !== undefined) {
    field('rest', text(Array.isArray(subject.rest) ? subject.rest.map((r) => [r?.part, r?.stretch, r?.squeeze, r?.area, r?.volume, r?.line]) : subject.rest));
    if (Array.isArray(subject.rest)) for (const r of subject.rest as readonly MaterialDeclaration[]) for (const name of ['at', 'places', 'normals', 'across'] as const) { const a: unknown = r?.[name]; field(name, ArrayBuffer.isView(a) ? new Uint8Array(a.buffer, a.byteOffset, a.byteLength) : text(a)); }
  }
  if (subject.seals !== undefined) field('seals', text(subject.seals));
  for (const name of ['positions', 'indices', 'trianglePart', 'vertexPart', 'vertexChart', 'uv', 'pointId', 'surfaceNormals', 'relief', 'bend'] as const) {
    const array: unknown = mesh?.[name];
    if (ArrayBuffer.isView(array)) field(name, new Uint8Array(array.buffer, array.byteOffset, array.byteLength));
    else field(name, text(array));
  }
  return hash.digest('hex');
}
