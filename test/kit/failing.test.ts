// The recipes in `failing/` still go wrong in the way that is written down. When one changes, look at it: if it now does what
// is wanted, it moves into an ordinary test of its issue.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { askNow, NAMES, readCase } from './failing.ts';
import { sayFailed } from './fixture.ts';

test('there are recipes to look at', () => { assert.ok(NAMES.length > 0); });
for (const name of NAMES) test(`still wrong: ${name}`, () => {
  const c = readCase(name);
  assert.ok(c.what && c.wanted && c.issue > 0);
  assert.deepEqual(askNow(c), c.today, `The engine answers differently now. Wanted (#${c.issue}): ${c.wanted} If that is met, move the case into a test of that issue; if not, node test/kit/failing.ts writes down the new answer.`);
  sayFailed(name);
});
