// Runs the checker over the whole library. The truth of each case is proved separately, in truth.test.ts.

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { check } from '../../src/check/index.ts';
import type { CheckReport } from '../../src/contract/types.ts';
import { cases } from './index.ts';

const describe = (r: CheckReport) => r.items.map((i) => `${i.name}: ${i.outcome} ${JSON.stringify(i.measured)} ${i.issues.slice(0, 3).map((x) => x.code).join(',')}`).join('\n');

for (const c of cases) {
  test(`${c.expect.valid ? 'good' : 'bad'}: ${c.id}`, async () => {
    const r: CheckReport = await check(c.build()), seen = `${c.why}\n${describe(r)}`;
    assert.equal(r.valid, c.expect.valid, seen);
    assert.equal(r.valid, r.items.every((i) => i.outcome === 'pass' || i.outcome === 'skipped'), `verdict and items disagree\n${seen}`);
    for (const name of c.expect.failing ?? []) assert.equal(r.items.find((i) => i.name === name)?.outcome, 'fail', `${name} should fail\n${seen}`);
    for (const e of c.expect.contacts ?? []) {
      const f = r.contacts.find((x) => (x.a === e.a && x.b === e.b) || (x.a === e.b && x.b === e.a));
      // A report may leave out pairs that are apart.
      assert.equal(f?.state ?? 'apart', e.state, `${e.a} / ${e.b}\n${seen}`);
    }
  });
}
