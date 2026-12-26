// Judges a way of joining on every mark of D12: both joints, both densities, the same method.
// The checker gives the verdicts. Crease, band and addresses are measured a second time in measure.ts,
// and a mark is only met when both say so.
import { check, hashSubject } from '../../src/check/index.ts';
import { MARKS } from '../../src/contract/types.ts';
import type { CheckReport, CheckSubject, Issue, Mesh, Vec3 } from '../../src/contract/types.ts';
import type { JoinInput, JoinMethod, JoinResult } from '../../src/join/types.ts';
import { surfaceLookup } from '../../src/mesh/index.ts';
import { JOINTS, inputOf, type Joint } from './fixtures.ts';
import { measureJoin, referenceOf, type Measured, type Reference } from './measure.ts';

export const RUNS = 10;

export const MARK_NAMES = ['self-crossing', 'same-hash', 'address', 'crease', 'band', 'one-surface', 'checker'] as const;
export type MarkName = (typeof MARK_NAMES)[number];

export interface Mark {
  name: MarkName;
  met: boolean;
  limit: string;
  measured: string;
}

export interface Case {
  joint: string;
  edge: number;
  met: boolean;
  marks: Mark[];
  /** Every reason a mark is not met. Codes from the checker keep their name; the judge's own start with 'second-'. */
  issues: Issue[];
  /** Milliseconds of the first run of the method. */
  ms: number;
  mesh?: Mesh;
  report?: CheckReport;
  second?: Measured;
}

export interface Judgement {
  method: string;
  /** True only when every mark is met in every case. */
  met: boolean;
  cases: Case[];
}

const known = new Map<Joint, Reference>();

export async function judge(method: JoinMethod, joints: readonly Joint[] = JOINTS): Promise<Judgement> {
  const cases: Case[] = [];
  for (const joint of joints) for (const edge of joint.edges) cases.push(await judgeCase(method, joint, edge));
  return { method: method.name, met: cases.length > 0 && cases.every((c) => c.met), cases };
}

const hashOf = (mesh: Mesh): string => hashSubject({ mesh, contacts: [], joins: [] });

async function judgeCase(method: JoinMethod, joint: Joint, edge: number): Promise<Case> {
  const { join } = inputOf(joint, edge), parts = [join.a, join.b];
  const hashes = new Set<string>(), broken: Issue[] = [];
  let first: { input: JoinInput; result: JoinResult } | undefined, ms = 0;
  // Each run starts from shapes built afresh, so nothing a method leaves behind can help the next one.
  for (let run = 0; run < RUNS; run++) {
    const input = inputOf(joint, edge), before = [hashOf(input.a.mesh), hashOf(input.b.mesh)].join(), start = performance.now();
    let result: JoinResult;
    try {
      result = await method.join(input);
    } catch (error) {
      result = { status: 'numerical-failure', issues: [{ code: 'method-threw', message: error instanceof Error ? error.message : String(error), parts }] };
    }
    if (!first) [first, ms] = [{ input, result }, performance.now() - start];
    hashes.add(result.status === 'ok' ? hashOf(result.mesh) : JSON.stringify(result));
    if ([hashOf(input.a.mesh), hashOf(input.b.mesh)].join() !== before && !broken.length) {
      broken.push({ code: 'input-changed', message: 'the method changed the meshes it was given', parts });
    }
  }
  const { input, result } = first!;
  const base = { joint: joint.name, edge, ms };
  if (result.status !== 'ok') {
    const marks = MARK_NAMES.map((name) => ({ name, met: false, limit: 'a mesh to judge', measured: `refused: ${result.status}` }));
    return { ...base, met: false, marks, issues: [...result.issues, ...broken] };
  }

  const { mesh } = result, resolve = surfaceLookup([input.a.carrier!, input.b.carrier!]);
  const subject: CheckSubject = { mesh, contacts: [], joins: [input.join], resolve };
  const report = check(subject);
  let reference = known.get(joint);
  if (!reference) known.set(joint, reference = referenceOf(joint));
  let second: Measured | undefined;
  try {
    second = measureJoin(mesh, reference, joint.radius);
  } catch (error) {
    broken.push({ code: 'second-unreadable', message: `the second measurement broke off: ${error instanceof Error ? error.message : String(error)}`, parts });
  }
  return { ...base, ...verdict(report, second, hashes.size, input, broken), mesh, report, second };
}

function verdict(report: CheckReport, second: Measured | undefined, hashes: number, { join }: JoinInput, broken: Issue[]): Pick<Case, 'met' | 'marks' | 'issues'> {
  const parts = [join.a, join.b], issues = [...broken, ...report.items.flatMap((i) => i.issues)], marks: Mark[] = [];
  const item = (name: string) => report.items.filter((i) => i.name === name);
  const passes = (name: string): boolean => item(name).length === 1 && item(name)[0].outcome === 'pass';
  const got = (name: string, key: string): number => item(name)[0]?.measured[key] ?? NaN;
  /** Whether the join item ran and found nothing but, at most, these faults. Any fault not listed counts against every mark. */
  const joinedBut = (...codes: string[]): boolean => item('join').length === 1 && item('join')[0].outcome !== 'skipped' && item('join')[0].issues.every((x) => codes.includes(x.code));
  const mark = (name: MarkName, met: boolean, limit: string, measured: string): void => { marks.push({ name, met: met && !!second && !broken.length, limit, measured }); };
  const own = (code: string, message: string, observed: number, limit: number, unit: Issue['unit'], at?: Vec3): void => {
    // Written so that NaN is reported too.
    if (!(observed <= limit)) issues.push({ code, message, parts, observed, limit, unit, ...(at ? { at } : {}) });
  };
  const s = second, shares = Object.entries(s?.addressShare ?? {}), least = Math.min(...shares.map(([, x]) => x));
  // A share has to be at least the mark; turned round so that own() reads it like the others.
  if (s && !(least >= MARKS.addressShare)) issues.push({ code: 'second-address', message: 'too much of a part, measured on its exact shape, is gone or lost its address', parts, observed: least, limit: MARKS.addressShare, unit: 'ratio', ...(s.lostAt ? { at: s.lostAt } : {}) });
  if (s) {
    own('second-crease', 'the surface has a crease where the parts are joined', s.certainDeg, MARKS.joinAngleDeg, 'deg', s.creaseAt);
    own('second-crease-unread', 'edges at the join could not be read, as beside triangles without area', s.unread, 0, 'count');
    own('second-band', 'the surface is changed further from where the exact shapes cross than one local radius', s.reach, MARKS.bandRadii, 'ratio', s.reachAt);
    own('second-shells', 'the result is more than one surface', s.shells, 1, 'count');
    own('second-open', 'edges without exactly one triangle on each side', s.openEdges, 0, 'count');
  }
  if (hashes !== 1) issues.push({ code: 'not-repeatable', message: `${RUNS} runs gave ${hashes} different results`, parts, observed: hashes, limit: 1, unit: 'count' });

  const pairs = ['crossingPairs', 'overlappingPairs', 'touchingPairs'].map((k) => got('self-crossing', k));
  mark('self-crossing', passes('self-crossing') && pairs[0] === 0, '0 by the checker', `${pairs[0]} crossing, ${pairs[1]} overlapping, ${pairs[2]} touching pairs`);
  mark('same-hash', hashes === 1, `1 hash in ${RUNS} runs`, `${hashes}`);
  mark('address', passes('address') && least >= MARKS.addressShare, `at least ${100 * MARKS.addressShare}% of each part outside the band`,
    `${shares.map(([name, x]) => `${name} ${(100 * x).toFixed(2)}%`).join(', ')}; checker ${(100 * got('address', 'leastPartShare')).toFixed(2)}%`);
  // Where facets are too coarse for the second reading to be certain, the checker decides; it does not pass what it cannot tell.
  mark('crease', joinedBut('blend-too-wide') && !!s && s.certainDeg <= MARKS.joinAngleDeg && s.unread === 0, `at most ${MARKS.joinAngleDeg} degrees`,
    `${s?.creaseDeg.toFixed(2)} (${s?.certainDeg.toFixed(2)} certain); checker ${got('join', 'largestCreaseDeg').toFixed(2)}`);
  mark('band', joinedBut('join-crease', 'join-unresolved') && !!s && s.reach <= MARKS.bandRadii,
    `at most ${MARKS.bandRadii} local radius (${join.radius} mm)`, `${s?.reach.toFixed(3)}; checker ${got('join', 'largestReachRadii').toFixed(3)}`);
  mark('one-surface', passes('topology') && s?.shells === 1 && s.openEdges === 0 && s.crowdedEdges === 0, 'one closed surface, no edge on more than two faces',
    `${s?.shells} surfaces, ${s?.openEdges} open edges, ${s?.crowdedEdges} edges on more than two faces; checker topology ${item('topology')[0]?.outcome}`);
  mark('checker', report.valid, 'the checker calls the mesh valid', report.valid ? 'valid' : `not valid: ${report.items.filter((i) => i.outcome === 'fail' || i.outcome === 'unresolved').map((i) => i.name).join(', ')}`);
  return { met: marks.every((m) => m.met), marks, issues };
}

/** The judgement as Markdown rows, one per case and mark. */
export function rows(j: Judgement): string {
  const out = ['| Joint | Edge, mm | Triangles | Mark | Limit | Measured | Met |', '|---|---|---|---|---|---|---|'];
  for (const c of j.cases) for (const m of c.marks) {
    out.push(`| ${c.joint} | ${c.edge} | ${c.mesh ? c.mesh.trianglePart.length : '-'} | ${m.name} | ${m.limit} | ${m.measured} | ${m.met ? 'yes' : 'NO'} |`);
  }
  return out.join('\n');
}
