// Writes the sample and negative fixtures as JSON: node fixtures/generate.mjs
import { writeFileSync } from 'node:fs';
import { createSample, damageFixture, exportFixture } from '../core/index.js';

const rounded = createSample('rounded-block');
const fixtures = [
  createSample('rectangular-block'),
  rounded,
  createSample('pear'),
  damageFixture(rounded, 1000), // one top triangle missing; must fail validation
];

for (const fixture of fixtures) {
  const name = `${fixture.id}.json`;
  const text = `${JSON.stringify(exportFixture(fixture))}\n`;
  writeFileSync(new URL(name, import.meta.url), text);
  console.log(`${name}  ${fixture.mesh.regionIds.length} triangles  ${(text.length / 1024).toFixed(0)} KB`);
}
