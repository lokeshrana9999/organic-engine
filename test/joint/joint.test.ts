// Tests of the joint test itself: the fixtures are what D12 asks for, the judge can say yes, and each
// mark can say no. Methods are not judged here; that is their own task.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { check } from '../../src/check/index.ts';
import { MARKS, NO_CHART } from '../../src/contract/types.ts';
import type { Mesh } from '../../src/contract/types.ts';
import type { JoinMethod } from '../../src/join/types.ts';
import { surfaceLookup } from '../../src/mesh/index.ts';
import { len, sub } from '../support.ts';
import { bareUnion, tidyUnion } from './bare-union.ts';
import { Surface, creaseAt } from './crease.ts';
import { Exact, crossingOf } from './exact.ts';
import { JOINTS, LEAF_BASE, inputOf } from './fixtures.ts';
import { MARK_NAMES, judge, type Case, type MarkName } from './judge.ts';
import { COAXIAL, answer, foot } from './known.ts';

const unmet = (c: Case): MarkName[] => c.marks.filter((m) => !m.met).map((m) => m.name);
const show = (c: Case): string => `${c.joint} at ${c.edge}: ${c.marks.map((m) => `${m.name} ${m.met} (${m.measured})`).join('; ')}; ${c.issues.map((i) => i.code).join(', ')}`;

// ---------------------------------------------------------------- fixtures

for (const joint of JOINTS) {
  test(`${joint.name}: both sides are valid on their own at both densities`, () => {
    assert.ok(joint.edges[1] <= joint.edges[0] / 2, 'the densities are too alike');
    for (const edge of joint.edges) {
      const { a, b } = inputOf(joint, edge);
      for (const { mesh, carrier } of [a, b]) {
        const r = check({ mesh, contacts: [], joins: [], resolve: surfaceLookup([carrier!]) });
        assert.ok(r.valid, `${mesh.parts[0].name} at ${edge}: ${JSON.stringify(r.items.flatMap((i) => i.issues))}`);
      }
    }
  });

  test(`${joint.name}: the shapes cross in one closed curve, no smaller than the declared radius`, () => {
    const c = crossingOf(new Exact(joint.a(), joint.edges[1]), new Exact(joint.b(), joint.edges[1]));
    assert.equal(c.loops, 1);
    assert.ok(joint.radius <= c.radius, `declared ${joint.radius}, measured ${c.radius}`);
    assert.ok(c.sharpestDeg > 60, `only ${c.sharpestDeg} degrees to smooth`);
  });
}

// ---------------------------------------------------------------- the judge's own measurements

test('the closest point on a shape is found, and which side of it a place lies on', () => {
  for (const make of [JOINTS[0].a, JOINTS[0].b, LEAF_BASE.b]) {
    const e = new Exact(make(), 0.5), { charts } = e.carrier;
    for (let c = 0; c < charts.length; c++) for (const u of [0.13, 0.5, 0.88]) for (const v of [0.21, 0.55, 0.9]) for (const h of [-0.1, 0.1]) {
      const s = e.at(c, u, v), p = s.point.map((x, d) => x + h * s.normal[d]) as [number, number, number], f = e.foot(p)!;
      assert.ok(Math.abs(f.signed - h) < 1e-6, `${charts[c].id} ${u} ${v}: ${f.signed} instead of ${h}`);
      assert.ok(len(sub(f.point, s.point)) < 1e-4, `${charts[c].id} ${u} ${v}: found another place`);
    }
  }
});

test('the crease reading finds a known crease, and none on smooth surfaces', () => {
  // [rounding, edge]: at least five facets across the rounding, on even and on shaken grids.
  for (const jitter of [0, 0.5]) for (const [fillet, edge] of [[1, 0.2], [2, 0.45], [2, 0.2], [1, 0.1]]) for (const kink of [0, 3, 12, 30, 60]) {
    const what = `rounding ${fillet}, edge ${edge}, jitter ${jitter}, kink ${kink}`;
    const { mesh, ring } = foot(fillet, edge, kink, jitter), s = new Surface(mesh), on = new Set(ring.map(String));
    let seam = 0, certain = 0, elsewhere = 0;
    for (const e of s.edges) {
      const r = creaseAt(s, e, 2);
      if (on.has(String(e.p)) && on.has(String(e.q))) {
        seam = Math.max(seam, r.crease);
        certain = Math.max(certain, r.crease - r.noise);
      } else elsewhere = Math.max(elsewhere, r.crease - r.noise);
    }
    assert.ok(Math.abs(seam - kink) < 4, `${what}: read ${seam}`);
    assert.ok(elsewhere <= MARKS.joinAngleDeg, `${what}: a crease of ${elsewhere} where there is none`);
    assert.ok(kink >= 12 ? certain > MARKS.joinAngleDeg : certain <= MARKS.joinAngleDeg, `${what}: certain of ${certain}`);
  }
});

// ---------------------------------------------------------------- the judge

test('a right answer meets every mark', async () => {
  const j = await judge(answer(), [COAXIAL]);
  assert.equal(j.cases.length, 2);
  for (const c of j.cases) assert.deepEqual([c.marks.map((m) => m.name), unmet(c), c.issues], [[...MARK_NAMES], [], []], show(c));
  assert.ok(j.met);
});

/** Marks that must fail; 'checker' fails with them where the checker can see the fault. All others must be met, save for the last list. */
const SPOILT: [string, () => JoinMethod, MarkName[], MarkName[]?][] = [
  ['a blend wider than the local radius', () => answer(6), ['band', 'checker']],
  ['another result every time', () => {
    let run = 0;
    return answer(2, (m) => { m.uv[0] += 1e-9 * run++; });
  }, ['same-hash']],
  ['addresses that slid along the thin stem', () => answer(2, (m) => {
    for (let v = 0; v < m.vertexPart.length; v++) if (m.vertexPart[v] === 1 && m.vertexChart[v] !== NO_CHART && m.uv[2 * v + 1] < 0.9) m.uv[2 * v + 1] += 0.01;
  }), ['address', 'checker']],
  ['the whole thin stem called blended', () => answer(2, (m) => {
    for (let v = 0; v < m.vertexPart.length; v++) if (m.vertexPart[v] === 1) m.vertexChart[v] = NO_CHART;
    // The checker takes a part's own shape on the word of its addresses. Without them it cannot settle every bend.
  }), ['address', 'band', 'checker'], ['crease']],
  ['a hole', () => answer(2, (m) => {
    Object.assign(m, { indices: m.indices.slice(3), trianglePart: m.trianglePart.slice(1) });
  }), ['one-surface', 'checker']],
  ['a crease inside the blend', () => answer(2, (m) => {
    // Pushes the rounding in towards the axis, so that it meets the stem and the round end at an angle.
    for (let v = 0; v < m.vertexPart.length; v++) if (m.vertexChart[v] === NO_CHART) for (const d of [0, 1]) m.positions[3 * v + d] *= 0.96;
  }), ['crease', 'checker']],
];
for (const [what, method, marks, open = []] of SPOILT) {
  test(`refused: ${what}`, async () => {
    const j = await judge(method(), [COAXIAL]);
    assert.equal(j.met, false);
    for (const c of j.cases) {
      assert.deepEqual(unmet(c).filter((m) => !open.includes(m)), MARK_NAMES.filter((m) => marks.includes(m)), show(c));
      assert.ok(c.issues.length > 0);
    }
  });
}

test('refused: a method that refuses, throws or changes its input', async () => {
  const no = await judge({ name: 'no', join: () => ({ status: 'infeasible', issues: [{ code: 'too-hard', message: 'no', parts: [] }] }) }, [COAXIAL]);
  const throws = await judge({ name: 'throws', join: () => { throw new Error('broke'); } }, [COAXIAL]);
  const good = answer(), greedy = await judge({ name: 'greedy', join: (input) => { const r = good.join(input); input.a.mesh.positions[0] += 1; return r; } }, [COAXIAL]);
  for (const [j, code] of [[no, 'too-hard'], [throws, 'method-threw'], [greedy, 'input-changed']] as const) {
    assert.equal(j.met, false);
    for (const c of j.cases) {
      assert.deepEqual(unmet(c), [...MARK_NAMES], show(c));
      assert.ok(c.issues.some((i) => i.code === code), show(c));
    }
  }
});

const sharp = async (method: JoinMethod): Promise<Case[]> => {
  const j = await judge(method);
  assert.equal(j.met, false);
  assert.equal(j.cases.length, 4);
  for (const c of j.cases) {
    const joint = JOINTS.find((x) => x.name === c.joint)!, parts = [joint.a().part, joint.b().part];
    const exact = crossingOf(new Exact(joint.a(), joint.edges[1]), new Exact(joint.b(), joint.edges[1])).sharpestDeg;
    assert.ok(unmet(c).includes('crease'), show(c));
    // Named by both, with the parts, the place and the size.
    for (const code of ['join-crease', 'second-crease']) {
      const issue = c.issues.find((i) => i.code === code);
      assert.ok(issue?.at && issue.unit === 'deg' && issue.observed! > 5, `${code}: ${show(c)}`);
      assert.deepEqual(issue.parts, parts);
    }
    assert.ok(Math.abs(c.second!.creaseDeg - exact) < 2, `read ${c.second!.creaseDeg}, the exact shapes meet at ${exact}`);
  }
  return j.cases;
};

test('a bare Manifold union is refused, naming the crease', async () => {
  await sharp(bareUnion);
});

test('without its slivers the union has nothing wrong with it but the crease', async () => {
  const cases = await sharp(tidyUnion), fine = cases.find((c) => c.joint === LEAF_BASE.name && c.edge === LEAF_BASE.edges[1])!;
  assert.deepEqual(unmet(fine), ['crease', 'checker'], show(fine));
  assert.deepEqual([...new Set(fine.issues.map((i) => i.code))], ['join-crease', 'second-crease']);
});

test('the reading does not depend on how the mesh calls its parts', () => {
  // The same union with every triangle near the seam called blended still has its crease.
  const { a, b, join } = inputOf(LEAF_BASE, LEAF_BASE.edges[0]), r = bareUnion.join({ a, b, join, edge: LEAF_BASE.edges[0] });
  assert.ok(!(r instanceof Promise) && r.status === 'ok');
  const mesh = r.mesh as Mesh, s = new Surface(mesh);
  mesh.vertexChart.fill(NO_CHART);
  assert.ok(Math.max(...s.edges.map((e) => creaseAt(s, e, LEAF_BASE.radius).crease).filter(Number.isFinite)) > 100);
});
