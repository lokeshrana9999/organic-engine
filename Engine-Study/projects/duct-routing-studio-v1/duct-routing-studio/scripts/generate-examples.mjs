// Writes every example and preset from code. Run: node scripts/generate-examples.mjs
import { mkdirSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { defaultRequest, defaultFixture, flangeFrom, circle, STATIONS } from '../core/index.js';

const root = fileURLToPath(new URL('..', import.meta.url));
const stations = (over = {}) => STATIONS.map((s) => ({ s, perimeter: 4, aspect: 1, roundness: 1, offsets: [0, 0, 0, 0], ...over[s] }));
const base = defaultRequest(), fixture = defaultFixture();
const bypass = { handles: [[3.4, 0, -1.1], [6.6, 0, -1.1]], tangentLengths: [1.1, 1.1], lengthLock: { enabled: true, target: 10.6, direction: [0, 0, -1] } };
const req = (over) => ({ ...base, ...over });

const examples = {
  '01-straight-coupon': { description: 'Straight route, length 10, perimeter 4. The beam still blocks it.', request: req({}), fixture, expect: { status: 'ok', goals: { clearance: 'fail', perimeter: 'pass' } } },
  '02-beam-bypass': { description: 'Both flanges fixed, length held at 10.6, every perimeter held at 4. The bend passes under the beam.', request: req({ route: bypass }), fixture, expect: { status: 'ok', goals: { clearance: 'pass', perimeter: 'pass' } } },
  '03-flat-section': { description: 'The bypass with aspect 2.4 at station 0.60. Area falls, perimeter does not.', request: req({ route: bypass, stations: stations({ 0.6: { aspect: 2.4 } }) }), fixture, expect: { status: 'ok', goals: { clearance: 'pass', perimeter: 'pass' } } },
  '04-invalid-length': { description: 'Negative case: length 8 between flanges 10 apart. Refused before any solve.', request: req({ route: { ...bypass, lengthLock: { enabled: true, target: 8, direction: [0, 0, -1] } } }), fixture, expect: { status: 'infeasible', code: 'LENGTH_BELOW_CHORD' } },
  '05-remote-self-crossing': { description: 'Negative case: a wide loop with gentle curvature everywhere whose two ends pass through each other.', request: req({ route: { handles: [[7.5, 0, 8], [2.5, 0, 8]], tangentLengths: [9, 9], lengthLock: base.route.lengthLock } }), fixture: { ...fixture, obstacle: null }, expect: { status: 'infeasible', code: 'REMOTE_SECTION_COLLISION' } },
  '06-inspection-cover': { description: 'The bypass with a removable cover: tilted shoulder, offset and rounded closure.', request: req({ route: bypass, outlet: { mode: 'cover', cover: { offset: 0.45, lateral: [0.05, 0], tiltDeg: [8, 12], shoulderScale: 0.85, closureHeight: 0.3 } } }), fixture, expect: { status: 'ok', goals: { clearance: 'pass', perimeter: 'pass' } } },
  '07-awkward-flanges': { description: 'Outlet raised, shifted sideways and tilted. The seam is turned into the outlet mark.', request: req({ route: { handles: [[3.2, 0.3, -1.3], [6.4, 1.2, -0.7]], tangentLengths: [1.2, 1.2], lengthLock: base.route.lengthLock }, adapters: { ...base.adapters, outlet: { ...base.adapters.outlet, phase: 'twist' } } }), fixture: { ...fixture, flanges: { inlet: fixture.flanges.inlet, outlet: flangeFrom({ origin: [9.4, 2, 0.8], tangent: [0.93, 0.25, 0.27], profile: circle(4) }) } }, expect: { status: 'ok', goals: { clearance: 'pass', perimeter: 'pass' } } },
  '08-u-turn': { description: 'Outlet tangent exactly opposite the inlet tangent.', request: req({ route: { handles: [[4, 0, 0.6], [4, 0, 3.4]], tangentLengths: [1.2, 1.2], lengthLock: base.route.lengthLock }, adapters: { ...base.adapters, outlet: { ...base.adapters.outlet, phase: 'twist' } } }), fixture: { ...fixture, obstacle: null, flanges: { inlet: fixture.flanges.inlet, outlet: flangeFrom({ origin: [0, 0, 4], tangent: [-1, 0, 0], profile: circle(4), rollDeg: 180 }) } }, expect: { status: 'ok', goals: { perimeter: 'pass' } } },
};
mkdirSync(`${root}/examples`, { recursive: true }); mkdirSync(`${root}/presets`, { recursive: true });
const write = (path, v) => writeFileSync(`${root}/${path}`, `${JSON.stringify(v, null, 1)}\n`);
for (const [name, e] of Object.entries(examples)) write(`examples/${name}.json`, { schema: 'duct-example/1', name, ...e });
write('examples/options.json', {
  schema: 'duct-options/1', description: 'Three routes at one length (10.6) and one perimeter (4).', base: req({ route: bypass }), fixture,
  options: [
    { name: 'Under, round', request: { route: {} } },
    { name: 'Under, flattened', request: { route: {}, stations: stations({ 0.35: { aspect: 1.8 }, 0.6: { aspect: 2.4 }, 0.85: { aspect: 1.4 } }) } },
    { name: 'Over, round', request: { route: { handles: [[3.4, 0, 1.1], [6.6, 0, 1.1]], lengthLock: { enabled: true, target: 10.6, direction: [0, 0, 1] } } } },
  ],
});
write('presets/beam-bypass.json', { schema: 'duct-preset/1', name: 'Beam bypass', request: examples['02-beam-bypass'].request, fixture });
write('presets/flat-under-beam.json', { schema: 'duct-preset/1', name: 'Flat under beam', request: examples['03-flat-section'].request, fixture });
console.log(`Wrote ${Object.keys(examples).length} examples, 1 option set and 2 presets.`);
