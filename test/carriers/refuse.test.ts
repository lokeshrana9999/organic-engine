// Bad input is refused with a reason, never clamped or repaired in silence.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { IssueError, makeBulk, makeSheet, makeTube, type Made } from '../../src/carriers/index.ts';
import { LEAF, SHAPES, STEM } from './shapes.ts';

function refused(made: Made, status: Made['status'], code: string) {
  assert.equal(made.status, status, `${code}: ${JSON.stringify(made.issues)}`);
  assert.equal(made.carrier, undefined);
  const issue = made.issues.find((i) => i.code === code);
  assert.ok(issue, `wanted ${code}, got ${made.issues.map((i) => i.code).join(', ')}`);
  assert.ok(issue.message.length > 10);
  return issue;
}
const thrown = (run: () => unknown, code: string) =>
  assert.throws(run, (e: unknown) => e instanceof IssueError && e.issue.code === code, code);
/** Input of the wrong type, as an agent may well send it. */
const wrong = (x: unknown) => x as never;

test('evaluate, held and tessellate refuse what the part does not have', () => {
  for (const make of Object.values(SHAPES)) {
    const c = make(), chart = c.charts[0].id;
    for (const run of [c.evaluate.bind(c), c.held.bind(c)]) {
      thrown(() => run('petiole', 0.5, 0.5), 'unknown-chart');
      for (const bad of [-1e-9, 1 + 1e-9, 2, NaN, Infinity]) {
        thrown(() => run(chart, bad, 0.5), 'address-out-of-range');
        thrown(() => run(chart, 0.5, bad), 'address-out-of-range');
      }
    }
    for (const bad of [0, -1, NaN, Infinity]) thrown(() => c.tessellate(bad), 'bad-edge');
    thrown(() => c.tessellate(1e-4), 'edge-too-fine');
  }
});

test('tube input', () => {
  refused(makeTube({ ...STEM, part: '' }), 'invalid-input', 'bad-name');
  refused(makeTube({ ...STEM, points: [[0, 0, 0]] }), 'invalid-input', 'too-few-points');
  refused(makeTube({ ...STEM, points: [[0, 0, 0], [0, 0, 5], [0, 0, 5]] }), 'invalid-input', 'repeated-point');
  refused(makeTube({ ...STEM, points: [[0, 0, 0], [0, NaN, 5]] }), 'invalid-input', 'not-a-vector');
  const thin = refused(makeTube({ ...STEM, radius: 0 }), 'invalid-input', 'out-of-range');
  assert.deepEqual([thin.observed, thin.limit, thin.unit, thin.parts], [0, 0, 'mm', ['stem']]);
  refused(makeTube({ ...STEM, radius: wrong('thick') }), 'invalid-input', 'not-a-number');
  refused(makeTube({ ...STEM, radius: [[0, 2], [0.8, 1]] }), 'invalid-input', 'open-profile');
  refused(makeTube({ ...STEM, radius: [[0, 2], [0.8, 1], [0.7, 1], [1, 1]] }), 'invalid-input', 'not-increasing');
  refused(makeTube({ ...STEM, oval: 50 }), 'invalid-input', 'out-of-range');
  refused(makeTube({ ...STEM, points: [[0, 0, 0], [0, 0, 9]], up: [0, 0, 1] }), 'invalid-input', 'parallel-directions');
  refused(makeTube({ ...STEM, hold: { length: 1, fade: 0 } }), 'invalid-input', 'out-of-range');
  refused(makeTube(wrong({ ...STEM, colour: 'green' })), 'invalid-input', 'unknown-field');
  const tight = refused(makeTube({ part: 't', points: [[0, 0, 0], [10, 0, 0], [10, 10, 0]], radius: 8 }), 'infeasible', 'bend-too-tight');
  assert.ok(tight.at && tight.observed! > tight.limit!);
  refused(makeTube({ part: 't', points: [[0, 0, 0], [10, 0, 0], [0, 0, 0]], radius: 0.1 }), 'infeasible', 'centreline-cusp');
});

test('every fault in the input is reported at once', () => {
  const made = makeTube({ part: 't', points: [[0, 0, 0]], radius: -1, oval: 99 });
  assert.deepEqual(made.issues.map((i) => i.code), ['too-few-points', 'out-of-range', 'out-of-range']);
});

test('sheet input', () => {
  refused(makeSheet({ ...LEAF, length: -3 }), 'invalid-input', 'out-of-range');
  refused(makeSheet({ ...LEAF, thickness: 0 }), 'invalid-input', 'out-of-range');
  refused(makeSheet({ ...LEAF, width: [] }), 'invalid-input', 'bad-profile');
  refused(makeSheet({ ...LEAF, width: [[0, 10]] }), 'invalid-input', 'out-of-range');
  refused(makeSheet({ ...LEAF, tipRadius: 0 }), 'invalid-input', 'out-of-range');
  refused(makeSheet({ ...LEAF, cup: 200 }), 'invalid-input', 'out-of-range');
  refused(makeSheet({ ...LEAF, base: { ...LEAF.base, facing: LEAF.base.direction } }), 'invalid-input', 'parallel-directions');
  refused(makeSheet(wrong({ ...LEAF, base: undefined })), 'invalid-input', 'not-a-vector');
  const thick = refused(makeSheet({ ...LEAF, thickness: 12, curl: { left: 200 } }), 'infeasible', 'too-thick-for-bend');
  assert.ok(thick.at && thick.observed! > thick.limit!);
  const fold = refused(makeSheet({ ...LEAF, thickness: 0.01, bend: 800, cup: 100, twist: 0, sway: 0, curl: {} }), 'infeasible', 'sheet-fold');
  assert.ok(fold.at && fold.observed! < fold.limit!);
  refused(makeSheet({ ...LEAF, width: [[0.2, 1], [0.25, 30], [0.75, 30], [0.8, 1]] }), 'infeasible', 'outline-pinch');
});

test('bulk input', () => {
  const pad = { part: 'pad', spine: [[0, 0, 0], [0, 0, 10]] as const, sections: [{ at: 0.5, width: 8, height: 8 }] };
  refused(makeBulk({ ...pad, sections: [] }), 'invalid-input', 'no-sections');
  refused(makeBulk({ ...pad, sections: [{ at: 1, width: 8, height: 8 }] }), 'invalid-input', 'out-of-range');
  refused(makeBulk({ ...pad, sections: [{ at: 0.5, width: 8, height: 0 }] }), 'invalid-input', 'out-of-range');
  refused(makeBulk({ ...pad, fullness: { end: 9 } }), 'invalid-input', 'out-of-range');
  refused(makeBulk({ ...pad, spine: [[0, 0, 0], [20, 0, 0], [20, 20, 0]], sections: [{ at: 0.5, width: 40, height: 40 }] }), 'infeasible', 'bend-too-tight');
});
