import assert from 'node:assert/strict';
import { test } from 'node:test';
import { CORES, CREW, Pool } from '../../src/jobs/pool.ts';
import { emptyRecipe, type Recipe } from '../../src/recipe/index.ts';

const stem = (length: number): Recipe => ({ ...emptyRecipe(), parts: { stem: { type: 'stem', length, radius: 2 } } }) as unknown as Recipe;

test('all pools together keep to the cores the owner allows, and the person comes first', async (t) => {
  assert.equal(CORES, 4);
  const many = new Pool(16), live = new Pool(1, true), order: string[] = [], working = (): number => (Pool as unknown as { working: number }).working;
  t.after(() => Promise.all([many.close(), live.close()]));
  // A thread that has just started spends its first second loading.
  await live.run('moved', { before: stem(10), after: stem(10) });
  let most = 0;
  const jobs = Array.from({ length: 9 }, (_, i) => many.run('moved', { before: stem(20 + i), after: stem(20 + i) }).then(() => { most = Math.max(most, working()); order.push('crew'); }));
  most = working();
  await Promise.all([...jobs, live.run('moved', { before: stem(50), after: stem(50) }).then(() => { order.push('person'); })]);
  assert.equal(most, CREW);
  assert.ok(order.indexOf('person') < 6, order.join());
  assert.equal(working(), 0);
});
