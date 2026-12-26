// Writes the fault library as JSON files.
//   examples/fixtures/  meshes expected to be closed, and the frames of the motion fixtures
//   examples/negative/  meshes that must never be reported as closed
//   examples/fixture-manifest.json  what each file is, with its expected outcome
// Every file in the two folders is a loadable snapshot.
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { fixtures } from '../src/fixtures/index.js';
import { serializeSnapshot } from '../src/core/snapshot.js';

const examples = join(dirname(fileURLToPath(import.meta.url)), '..', 'examples');
let bytes = 0;
function write(folder, name, snapshot) {
  mkdirSync(join(examples, folder), { recursive: true });
  const text = JSON.stringify(serializeSnapshot(snapshot)) + '\n';
  writeFileSync(join(examples, folder, name), text);
  bytes += text.length;
  return `${folder}/${name}`; // forward slashes on every platform
}

const entries = fixtures.map((f) => {
  const { id, title, description, category, expected, policy } = f;
  const entry = { id, title, description, category, expected, ...(policy ? { policy } : {}) };
  if (category === 'static') return { ...entry, file: write(expected.verdict === 'closed' ? 'fixtures' : 'negative', `${id}.json`, f.make()) };
  return {
    ...entry, motion: f.interval.motion,
    frames: f.interval.frames.map(({ t, snapshot }, i) => ({ t, file: write('fixtures', `${id}.frame${i}.json`, snapshot) })),
  };
});
writeFileSync(join(examples, 'fixture-manifest.json'), JSON.stringify({ schema: 'gasket-closure-fixture-manifest', version: '1.0.0', entries }, null, 2) + '\n');
console.log(`${entries.length} fixtures written, ${(bytes / 1e6).toFixed(1)} MB`);
