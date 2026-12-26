// The study's own shapes against the checker: the gasket fault library in full, and a sample of the clay sweep.
// The whole sweep takes minutes; sweep.ts runs it.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { check } from '../../src/check/index.ts';
import { fixtures, keeps, read } from './gasket.ts';
import { sweepBuilds, sweepMesh, sweepSubject } from './sweep.ts';

/**
 * Where the checker does not say what the study says, and why. Neither list may grow, and none of these is a
 * fault that passes unless the study was told something the checker cannot be told.
 */
const DIFFERENT: Record<string, [verdict: string, why: string]> = {
  'hairpin-hinge': ['refused', 'the contract has no word for a hinge, so a crease folded flat is a fault'],
  'middle-pinhole': ['unresolved', 'both sides are open sheets, and against those no depth can be measured'],
  'motion-undeclared-nonlinear': ['accepted', 'between two frames everything moves straight, that is the contract'],
  'motion-bounded-too-loose': ['accepted', 'between two frames everything moves straight, that is the contract'],
};

test('the gasket library has its 41 fixtures', () => assert.equal(fixtures.length, 41));

for (const f of fixtures) {
  test(`gasket ${f.expected.verdict}: ${f.id}`, () => {
    const r = read(f), known = DIFFERENT[f.id], seen = `${f.expected.notes} ${JSON.stringify(r)}`;
    assert.equal(keeps(f, r), !known, seen);
    if (known) assert.equal(r.verdict, known[0], `${known[1]}: ${seen}`);
  });
}

test('builds of the clay sweep pass the crossing gate, and those whose sheets run into each other do not', () => {
  const builds = sweepBuilds(), crossed = ['strength 42', 'strength 43'];
  assert.equal(builds.reduce((s, b) => s + b.times, 0), 1290);
  let judged = 0;
  for (const b of builds.filter((x, i) => i % 40 === 0 || crossed.includes(x.tag))) {
    const { mesh } = sweepMesh(b);
    if (!mesh) continue;
    const r = check(sweepSubject(mesh));
    assert.equal(r.valid, !crossed.includes(b.tag), `${b.tag}: ${JSON.stringify(r.items.filter((x) => x.issues.length))}`);
    judged++;
  }
  assert.ok(judged >= 12, `only ${judged} builds were made`);
});
