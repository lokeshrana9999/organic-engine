// Writes the example requests, one snapshot and one comparison: node examples/generate.mjs
// Each request is built first, and the script stops if its outcome is not the one listed.
import { writeFileSync } from 'node:fs';
import { build, createSample, damageFixture, defaultRequest, exportComparison, exportSnapshot, runComparison } from '../core/index.js';

const rounded = createSample('rounded-block'), rectangular = createSample('rectangular-block'), pear = createSample('pear');
const fixtures = [rectangular, rounded, pear, damageFixture(rounded, 1000)];
const stops = (gap, sides) => Object.fromEntries(sides.map((side) => [side, { enabled: true, gap }]));
const ALL = ['left', 'right', 'front', 'back'];
const pad = { type: 'pad', width: 30 };

const cases = [
  ['1-calibration', 'rectangular-block', 'ok', 'Uniform 25% height cut, equal in-plane growth', { model: 'calibration', compression: 0.25 }],
  ['2-centre-pad', 'rounded-block', 'ok', 'Pad at the centre to 30%', { press: pad }],
  ['2-offset-pad', 'rounded-block', 'ok', 'The same pad off-centre; the pattern moves with it', { press: { ...pad, x: 18, y: 6 } }],
  ['3-left-stop', 'rounded-block', 'ok', 'Broad plate with a stop 5 mm from the left side', { stops: stops(5, ['left']) }],
  ['3-closed-box', 'rounded-block', 'infeasible', 'Four stops leave less room than the sample needs', { compression: 0.25, stops: stops(1, ALL) }],
  ['4-tilted-bar', 'rounded-block', 'ok', 'Narrow bar, 15° tilt, half the height', { compression: 0.5, press: { type: 'bar', width: 12, tiltDeg: 15 } }],
  ['4-hidden-pinch', 'rounded-block', 'infeasible', 'A tilted plate edge comes closer to the support than allowed', { compression: 0.5, press: { tiltDeg: 15 }, minThickness: 6 }],
  ['4-damaged-mesh', 'rounded-block-damaged', 'invalid-input', 'One triangle is missing; no volume can be stated', {}],
  ['5-release', 'rounded-block', 'ok', 'Fully lifted press in reversible mode', { press: pad, phase: 2 }],
  ['5-residual', 'rounded-block', 'ok', 'Lifted press with 20% of the stroke retained', { press: pad, phase: 2, recovery: { mode: 'residual', set: 0.2 } }],
  ['5-pear-transfer', 'pear', 'ok', 'The centre pad motion on the pear', { press: pad }],
  ['6-compressible', 'rounded-block', 'ok', 'Compressible mode with a target of 85% volume', { volume: { mode: 'compressible', targetRatio: 0.85 } }],
];

const write = (name, value, indent) => writeFileSync(new URL(name, import.meta.url), `${JSON.stringify(value, null, indent)}\n`);

const index = cases.map(([name, fixtureId, expected, note, overrides]) => {
  const request = defaultRequest(overrides);
  const result = build(request, fixtures.find((f) => f.id === fixtureId));
  if (result.status !== expected) throw new Error(`${name}: expected ${expected}, got ${result.status} (${result.failure?.message})`);
  write(`${name}.json`, request, 2);
  return { file: `${name}.json`, fixture: `../fixtures/${fixtureId}.json`, expected, code: result.failure?.code ?? null, note };
});
write('index.json', { schema: 'smcs.examples/1', cases: index }, 2);

const request = defaultRequest({ press: { ...pad, x: 18, y: 6 } });
write('snapshot-offset-pad.json', exportSnapshot({ request, fixture: rounded, result: build(request, rounded) }));

const motion = defaultRequest({ press: pad });
const samples = [rounded, pear];
const poses = runComparison({ motion, samples, phases: [0, 0.25, 0.5, 0.75, 1, 1.25, 1.5, 1.75, 2] });
write('comparison-block-pear.json', exportComparison({ motion, samples, poses }));
console.log(`${cases.length} requests, 1 snapshot, 1 comparison`);
