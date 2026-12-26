// Writes examples/presets/*.json. Every preset is built once first, so a broken one cannot be saved.
import { mkdirSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { EditSession } from '../src/build/session.js';

const PRESETS = [
  ['flat-closed', 'Aligned flat seam at default approach. Built to be closed.', {}, {}],
  ['curved-offset-closed', 'Curved seam with a small lateral offset and skew. Built to be closed with a narrower contact strip.', { approach: 0.75, offset: 0.006, skewDeg: 0.4 }, { kind: 'curved20' }],
  ['end-leak-taper', 'Taper lifts the +s end off the mating plane while the rest stays in contact. Built to leak near one end.', { taper: 0.012 }, {}],
  ['hairline-gap', 'Uniform gap of about 2e-6 du, below the 5e-6 du measurement uncertainty. It looks closed. Built to be open.', { approach: 0.49995 }, {}],
  ['crowned-ends-curved', 'Crown opens both ends of the curved seam around a closed middle.', { crown: 0.018 }, { kind: 'curved20' }],
];

const out = new URL('../examples/presets/', import.meta.url);
mkdirSync(out, { recursive: true });
for (const [name, description, request, fixture] of PRESETS) {
  const session = new EditSession({ request, fixture });
  if (!session.current) throw new Error(`${name}: ${session.lastAttempt.message}`);
  session.savePreset(name, { description });
  const file = fileURLToPath(new URL(`${name}.json`, out));
  writeFileSync(file, `${session.exportPreset(name)}\n`);
  const a = session.current.achieved;
  console.log(`${name}: gap start ${a.gapStart.value.toExponential(2)}, centre ${a.gapCentre.value.toExponential(2)}, end ${a.gapEnd.value.toExponential(2)} du`);
}
