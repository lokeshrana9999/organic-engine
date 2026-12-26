import test from 'node:test';
import assert from 'node:assert/strict';
import { inspect, transformSnapshot } from '../../src/index.js';
import { getFixture } from '../../src/fixtures/index.js';

// Rounding after a rotation makes contact between unequal meshes uncertain.
// A finite leak elsewhere has to stay visible, and a closed seam must not leak.
const turn = { rotate: [[0.3, -0.5, 0.8], 33], translate: [0.7, -1.3, 0.4] };
for (const id of ['endpoint-leak-thin', 'endpoint-leak-curved20', 'endpoint-leak-hairline', 'middle-pinhole', 'staggered-patches']) {
  test(`turned ${id} is still certified open`, () => {
    const r = inspect(transformSnapshot(getFixture(id).make(), turn));
    assert.equal(r.verdict, 'open', JSON.stringify(r.reasons));
    assert.equal(r.path.status, 'leak');
  });
}
for (const id of ['finite-strip-unequal', 'finite-strip-curved20-unequal', 'corner-touch-patches', 'below-floor-gap']) {
  test(`turned ${id} is never open and never closed by luck`, () => {
    const r = inspect(transformSnapshot(getFixture(id).make(), turn));
    assert.equal(r.verdict, 'unresolved', JSON.stringify(r.reasons));
  });
}
