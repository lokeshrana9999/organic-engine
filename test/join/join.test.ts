// The join beyond the two joints of D12: other sizes, slants and shapes, several joins on one stem, and what it refuses.
// The full judgement on D12 is test/joint/run.ts.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { makeSheet, makeTube, type Made, type TubeSpec } from '../../src/carriers/index.ts';
import { check, hashSubject } from '../../src/check/index.ts';
import { NO_CHART } from '../../src/contract/types.ts';
import type { Carrier, JoinDeclaration, Mesh, Vec3 } from '../../src/contract/types.ts';
import { manifoldJoin } from '../../src/join/index.ts';
import type { JoinInput, JoinResult } from '../../src/join/types.ts';
import { surfaceLookup } from '../../src/mesh/index.ts';

const built = (made: Made): Carrier => {
  if (made.status !== 'ok') throw new Error(JSON.stringify(made.issues));
  return made.carrier;
};
const tube = (part: string, points: readonly Vec3[], radius: TubeSpec['radius'], more: Partial<TubeSpec> = {}): Carrier => built(makeTube({ part, points, radius, ...more }));
const input = (a: Carrier, b: Carrier, radius: number, edge: number): JoinInput => ({
  a: { mesh: a.tessellate(edge), carrier: a }, b: { mesh: b.tessellate(edge), carrier: b }, join: { a: a.part, b: b.part, radius }, edge,
});
const join = (i: JoinInput): JoinResult => manifoldJoin.join(i) as JoinResult;
const meshOf = (r: JoinResult): Mesh => {
  assert.equal(r.status, 'ok', JSON.stringify(r.issues));
  return r.mesh as Mesh;
};
const verify = (mesh: Mesh, carriers: readonly Carrier[], joins: readonly JoinDeclaration[]): void => {
  const report = check({ mesh, contacts: [], joins, resolve: surfaceLookup(carriers) });
  assert.ok(report.valid, JSON.stringify(report.items.filter((x) => x.outcome !== 'pass' && x.outcome !== 'skipped')));
};

const stem = (more: Partial<TubeSpec> = {}): Carrier => tube('stem', [[0, 0, 0], [0.4, 0, 20], [0, 0.3, 40]], 3, more);
/** A blade that starts inside the round end of a stalk at the origin. */
const blade = (baseRadius: number, width: number): Carrier => built(makeSheet({
  part: 'blade', length: 24, width: [[0.15, width], [0.5, 12]], baseRadius, thickness: 0.7, base: { position: [-0.4, 0, 0], direction: [1, 0, 0.1], facing: [0, 0, 1] },
}));
const CASES: [string, () => Carrier, () => Carrier, number, number][] = [
  ['a thin stalk square to a stem', stem, () => tube('stalk', [[1, 0, 20], [8, 0, 20], [16, 0, 23]], 0.8), 0.8, 0.6],
  ['a stalk that leaves at a steep slant', stem, () => tube('stalk', [[0.5, 0, 16], [5, 1, 24], [9, 2, 34]], 1.1), 1.1, 0.6],
  ['a stalk nearly as thick as its stem', stem, () => tube('stalk', [[0.4, 0, 20], [9, 0, 26], [18, 0, 34]], 2.5), 2.3, 0.8],
  ['an oval, twisted stalk', stem, () => tube('stalk', [[0.4, 0.3, 20], [8, 3, 24], [15, 4, 32]], 1, { oval: 1.7, twist: 60 }), 1.1, 0.5],
  ['the line where the stem\'s chart closes runs through the join', () => stem({ up: [1, 0, 0] }), () => tube('stalk', [[1, 0, 20], [8, 0, 22], [16, 0, 27]], 1.2, { up: [0, 0, 1] }), 1.2, 0.6],
  ['that line passes beside the join', () => stem({ up: [1, 0.75, 0] }), () => tube('stalk', [[1, 0, 20], [8, 0, 22], [16, 0, 27]], 1.2), 1.2, 0.6],
  ['a stalk standing on the round end of a stem', () => tube('stem', [[0, 0, 0], [0, 0, 20]], 4), () => tube('stalk', [[0.5, 0, 18], [1, 0, 30], [3, 0, 40]], 1.5), 1.5, 0.8],
  ['the narrow root of a blade on the end of its stalk', () => tube('stalk', [[-15, 0, 0], [0, 0, 0]], 1.2), () => blade(0.3, 2.4), 0.8, 0.4],
];
for (const [what, a, b, radius, edge] of CASES) {
  test(`joined: ${what}`, () => {
    const i = input(a(), b(), radius, edge);
    verify(meshOf(join(i)), [i.a.carrier!, i.b.carrier!], [i.join]);
  });
}

test('several joins on one stem, one after the other, leave each other alone', () => {
  const a = stem(), first = tube('low', [[1, 0, 12], [8, 0, 14], [16, 0, 19]], 1), second = tube('high', [[-0.5, 0, 26], [-8, 0, 29], [-16, 0, 35]], 1.2);
  const one = input(a, first, 1, 0.7), mesh = meshOf(join(one));
  const two: JoinInput = { a: { mesh, carrier: a }, b: { mesh: second.tessellate(0.7), carrier: second }, join: { a: 'stem', b: 'high', radius: 1.2 }, edge: 0.7 };
  const both = meshOf(join(two));
  verify(both, [a, first, second], [one.join, two.join]);
  // The first branch keeps every byte of its places.
  const places = (m: Mesh, name: string): string => {
    const part = m.parts.findIndex((p) => p.name === name), out: string[] = [];
    for (let v = 0; v < m.vertexPart.length; v++) if (m.vertexPart[v] === part) out.push([...m.positions.subarray(3 * v, 3 * v + 3)].join());
    return out.sort().join('\n');
  };
  assert.equal(places(both, 'low'), places(mesh, 'low'));
});

test('a stalk that goes right through a stem is joined on both sides', () => {
  const i = input(stem(), tube('stalk', [[-14, 0, 17], [0, 0, 20], [14, 0, 23]], 1.1), 1.1, 0.7);
  verify(meshOf(join(i)), [i.a.carrier!, i.b.carrier!], [i.join]);
});

test('old vertices keep their bytes, the input is left alone and the same input gives the same bytes', () => {
  const make = (): JoinInput => input(stem(), tube('stalk', [[1, 0, 20], [8, 0, 20], [16, 0, 23]], 0.8), 0.8, 0.8);
  const hash = (mesh: Mesh): string => hashSubject({ mesh, contacts: [], joins: [] });
  const i = make(), before = [hash(i.a.mesh), hash(i.b.mesh)], mesh = meshOf(join(i));
  assert.deepEqual([hash(i.a.mesh), hash(i.b.mesh)], before);
  assert.equal(hash(meshOf(join(make()))), hash(mesh));
  const old = new Set<string>();
  for (const { mesh: m } of [i.a, i.b]) for (let v = 0; v < m.pointId.length; v++) old.add([...m.positions.subarray(3 * v, 3 * v + 3), ...m.uv.subarray(2 * v, 2 * v + 2)].join());
  let kept = 0;
  for (let v = 0; v < mesh.pointId.length; v++) if (mesh.vertexChart[v] !== NO_CHART && old.has([...mesh.positions.subarray(3 * v, 3 * v + 3), ...mesh.uv.subarray(2 * v, 2 * v + 2)].join())) kept++;
  assert.ok(kept > 0.8 * old.size, `${kept} of ${old.size}`);
});

test('refused, with the reason', () => {
  const stalk = (): Carrier => tube('stalk', [[1, 0, 20], [8, 0, 20], [16, 0, 23]], 0.8), good = (): JoinInput => input(stem(), stalk(), 0.8, 0.8);
  const far = tube('stalk', [[10, 0, 20], [18, 0, 20]], 0.8);
  const bare = good();
  delete bare.a.carrier;
  const rough = good();
  rough.b.mesh.relief[0] = 0.1;
  const open = good();
  open.b.mesh = { ...open.b.mesh, indices: open.b.mesh.indices.slice(3), trianglePart: open.b.mesh.trianglePart.slice(1) };
  const cases: [string, JoinInput][] = [
    ['parts-do-not-cross', input(stem(), far, 0.8, 0.8)],
    ['bad-radius', { ...good(), join: { a: 'stem', b: 'stalk', radius: 0 } }],
    ['unknown-part', { ...good(), join: { a: 'stem', b: 'twig', radius: 0.8 } }],
    ['duplicate-part', input(stem(), tube('stem', [[1, 0, 20], [8, 0, 20]], 0.8), 0.8, 0.8)],
    ['no-exact-shape', bare],
    ['relief-before-join', rough],
    ['not-a-solid', open],
  ];
  for (const [code, i] of cases) {
    const r = join(i);
    assert.notEqual(r.status, 'ok', code);
    assert.ok(r.issues.some((x) => x.code === code), `${code}: ${JSON.stringify(r.issues)}`);
  }
});

test('refused: a second join on top of the first', () => {
  const a = stem(), first = tube('low', [[1, 0, 19], [8, 0, 21], [16, 0, 26]], 1), second = tube('high', [[1, 0.5, 21.5], [8, 5, 23], [16, 9, 29]], 1);
  const mesh = meshOf(join(input(a, first, 1, 0.7)));
  const r = join({ a: { mesh, carrier: a }, b: { mesh: second.tessellate(0.7), carrier: second }, join: { a: 'stem', b: 'high', radius: 1 }, edge: 0.7 });
  assert.equal(r.status, 'infeasible');
});
