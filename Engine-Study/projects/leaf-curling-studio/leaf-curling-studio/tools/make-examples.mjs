// node tools/make-examples.mjs   writes every file in examples/ from scratch.
import { mkdirSync, writeFileSync } from 'node:fs';
import { build, saveSnapshot, exportSequence, DEFAULT_FIXTURE, DEFAULT_REQUEST, normalize, mirrorSetup, reverseRoute } from '../core/index.js';

const dir = new URL('../examples/', import.meta.url); mkdirSync(dir, { recursive: true });
const write = (file, data, space = 1) => { const text = JSON.stringify(data, null, space) + '\n'; writeFileSync(new URL(file, dir), text); console.log(`${file.padEnd(28)} ${(text.length / 1024).toFixed(1).padStart(8)} kB`); };
const preset = (file, name, request, fixture, expect) => { // full request and fixture, so a preset does not depend on later defaults
  const n = normalize(request, { ...fixture, name }), r = build(n.request, n.fixture), codes = r.issues.map((i) => i.code);
  if (r.status !== expect.status || (expect.code && !codes.includes(expect.code))) throw new Error(`${file}: expected ${JSON.stringify(expect)}, got ${r.status} ${codes}`);
  write(file, { name, request: n.request, fixture: n.fixture, expected: { status: r.status, codes } }); return { ...n, result: r };
};
const ok = { status: 'ok' }, strip = { profile: 'strip', maxWidth: 12, rootWidth: 12, tipWidth: 12 }, below = DEFAULT_FIXTURE.branch.center;

const s90 = preset('strip-90.json', 'Strip, 90 deg wrap', { route: { wrap: 90 }, controls: { cup: 0, looseTip: 0 } }, { blade: strip }, ok);
const leaf = preset('leaf-default.json', 'Leaf, default pose', DEFAULT_REQUEST, DEFAULT_FIXTURE, ok);
const l180 = preset('leaf-180-loose-25.json', 'Leaf, 180 deg wrap, 25 mm loose', { route: { wrap: 180 }, controls: { looseTip: 25 } }, {}, ok);
const short = preset('negative-too-short.json', 'Too short: 200 deg on a 100 mm blade', { route: { wrap: 200 }, controls: { looseTip: 25 } }, { blade: { length: 100 } }, { status: 'infeasible', code: 'length-shortage' });
const clip = preset('clip-curled-edge.json', 'Curled left edge clips, spine clears', { route: { wrap: 120 }, controls: { curlLeft: -60, cup: 0 }, response: { margins: 'rigid' } }, {}, { status: 'infeasible', code: 'margin-clip' });

const tf = normalize({ route: { wrap: 150 } }, { name: 'transfer-curved-tapered-oval', branch: { center: [60, -20, 4], yaw: 10, tilt: 8, oval: 0.7, ovalAngle: 30, taper: 0.05, bend: 0.005 } });
write('transfer-fixture.json', { name: 'Transfer: curved, tapered, oval branch', request: tf.request, fixture: tf.fixture });

write('snapshot-leaf-default.json', saveSnapshot(leaf.result, { name: 'leaf-default' }), 0);
const bad = JSON.parse(JSON.stringify(saveSnapshot(s90.result, { name: 'deliberately-corrupted' }))); bad.mesh.positions.data[100] = null; bad.mesh.materialIds.data[5] = bad.mesh.materialIds.data[4];
write('import-test-corrupted.json', bad, 0);

const flat = { mode: 'free', controls: { cup: 0 } }, big = { branch: { radius: 20, center: [60, -20.3, 0] } }, m = mirrorSetup({ route: { wrap: 130 }, controls: { curlLeft: 40 } }, {});
write('review-sequence.json', exportSequence([
  { label: 'Case 1: flat strip', request: { mode: 'free', controls: { cup: 0, looseTip: 0 } }, fixture: { blade: strip, branch: { center: [60, -40, 0] } } },
  { label: 'Case 1: strip, 90 deg wrap', request: s90.request, fixture: s90.fixture },
  { label: 'Case 2: 180 deg wrap, 25 mm free end', request: l180.request, fixture: l180.fixture },
  { label: 'Case 2: 211 deg on a 20 mm branch, the last that fits', request: { route: { wrap: 211 }, controls: { looseTip: 25 } }, fixture: big },
  { label: 'Case 2: 220 deg, out of length (infeasible)', request: { route: { wrap: 220 }, controls: { looseTip: 25 } }, fixture: big },
  { label: 'Case 3: mirrored curled leaf', request: m.request, fixture: m.fixture },
  { label: 'Case 3: mirrored and reversed', request: reverseRoute(m.request), fixture: m.fixture },
  { label: 'Case 4: spine clears, left edge clips (infeasible)', request: clip.request, fixture: clip.fixture },
  { label: 'Case 4: branch inside the blade path (infeasible)', request: flat, fixture: { branch: { center: [70, 0, 0] } } },
  { label: 'Case 5: curved, tapered, oval branch', request: tf.request, fixture: tf.fixture },
], { name: 'Review cases' }));
