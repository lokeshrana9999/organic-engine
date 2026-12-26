// node examples/headless.js   Build a socket without a browser, save it, load it back.
import { readFileSync, writeFileSync } from 'node:fs';
import { build, importPart, loadSnapshot, toSnapshot } from '../src/core/index.js';

const read = (p) => readFileSync(new URL(p, import.meta.url), 'utf8');
const fixture = { panel: importPart(read('../fixtures/round.panel.json')), tube: importPart(read('../fixtures/round.tube.json')) };
const request = JSON.parse(read('./request.json'));

const result = build(request, fixture);
console.log(`status: ${result.status}`);
for (const r of result.reasons) console.log(`  ${r.code}: ${r.message}`);
if (!result.mesh) process.exit(1);

for (const v of result.diagnostics.values) console.log(`  ${v.label}: asked ${v.requested} ${v.unit}, got ${v.achieved.toFixed(3)} ${v.unit}`);

const text = JSON.stringify(toSnapshot(result));
writeFileSync(new URL('./round.snapshot.json', import.meta.url), text + '\n');

const again = loadSnapshot(text);
const same = again.mesh.positions.every((x, i) => x === result.mesh.positions[i]);
console.log(`snapshot: ${(text.length / 1024).toFixed(0)} KB, ${again.mesh.positions.length / 3} vertices, ${again.mesh.triangles.length / 3} triangles, reloads ${same ? 'exactly' : 'WITH DIFFERENCES'}`);
