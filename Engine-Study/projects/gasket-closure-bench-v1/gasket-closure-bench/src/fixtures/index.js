// Fault library. `fixtures` lists static meshes and motion cases with outcomes
// fixed from geometry. See expect.js for the meaning of the `expected` fields.

import { staticFixtures } from './static.js';
import { motionFixtures } from './motion.js';

export { compareReport } from './expect.js';

export const fixtures = [...staticFixtures, ...motionFixtures];

export function getFixture(id) {
  const found = fixtures.find((f) => f.id === id);
  if (!found) throw new RangeError(`unknown fixture ${id}; known: ${fixtures.map((f) => f.id).join(', ')}`);
  return found;
}
