// What the engine built before general shapes came in must stay as it was. A changed value here is a changed shape:
// find out why before running tools/lock.mjs, which writes expected.json again.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { differences, lockOf, machine, NAMES, readExpected, sameMachine } from './lock.ts';

const { locks, machine: made } = readExpected(), exact = sameMachine(made, machine());

test('every recipe and object has a locked result', () => assert.deepEqual(Object.keys(locks), NAMES));

for (const name of NAMES) test(`${name} is what it was`, (t) => {
  if (!exact) t.diagnostic(`The exact mesh was NOT compared, only the shapes: the locked one was made with ${JSON.stringify(made)}, this is ${JSON.stringify(machine())}.`);
  const off = differences(locks[name], lockOf(name), exact);
  assert.ok(!off.length, `${name} has changed:\n  ${off.join('\n  ')}`);
});
