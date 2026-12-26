// Writes fixtures/negative/*.json by damaging copies of the shipped round fixture.
// Each case: { schema, name, description, panel, tube, request, expect, repair? }. Paths are relative to the case file.
// Run: node fixtures/generate-negative.js (after fixtures/generate.js)
import { mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { add, loopMetrics, mul } from '../verify/measure.js';

const here = new URL('./', import.meta.url), dir = new URL('./negative/', here);
const read = (f) => JSON.parse(readFileSync(new URL(f, here), 'utf8')), clone = (x) => JSON.parse(JSON.stringify(x));
const PANEL = '../round.panel.json', TUBE = '../round.tube.json';

const point = (part, i) => part.positions.slice(3 * i, 3 * i + 3);
const indexOf = (part) => new Map(part.vertexIds.map((id, i) => [id, i]));
function addVertex(part, p, station) { const id = part.vertexIds.reduce((a, b) => Math.max(a, b), 0) + 1; part.positions.push(...p); part.vertexIds.push(id); if (part.stations) part.stations.push(station); return part.vertexIds.length - 1; }
function addTriangle(part, a, b, c, material) { part.triangles.push(a, b, c); part.triangleMaterialIds.push(material); }
/** Vertex indices of a tube ring nearest a station, ordered counter-clockwise about its axis. */
function tubeRing(tube, station) {
  const levels = [...new Set(tube.stations)].sort((a, b) => Math.abs(a - station) - Math.abs(b - station)), s = levels[0];
  const on = new Set(tube.stations.flatMap((x, i) => (x === s ? [i] : []))), next = new Map();
  for (let t = 0; t < tube.triangles.length; t += 3) for (let k = 0; k < 3; k++) { const a = tube.triangles[t + k], b = tube.triangles[t + ((k + 1) % 3)], c = tube.triangles[t + ((k + 2) % 3)]; if (on.has(a) && on.has(b) && tube.stations[c] < s) next.set(a, b); }
  const first = next.keys().next().value, ring = []; for (let i = first; ring.length < next.size; i = next.get(i)) ring.push(i);
  return { station: s, ring, ...loopMetrics(ring.map((i) => point(tube, i))) };
}
const midStation = (tube) => Math.max(...tube.stations) * 0.4;

const cases = {};
const put = (name, description, body) => { cases[name] = { schema: 'socket-designer/case@1', name, description, panel: PANEL, tube: TUBE, request: {}, ...body }; };

{ const tube = read('round.tube.json'), r = tubeRing(tube, midStation(tube)), c = addVertex(tube, r.arcCentroid, r.station);
  r.ring.forEach((a, i) => addTriangle(tube, r.ring[(i + 1) % r.ring.length], a, c, 20));
  put('hidden-lid', 'A membrane closes the tube on one of its own rings. The two open boundaries still look right; each edge of that ring carries three sheets.', { tube, expect: { status: 'rejected', code: 'HIDDEN_LID' }, repair: { patch: { repair: { lid: true } }, expect: { status: 'ok' } } }); }

{ const tube = read('round.tube.json'), r = tubeRing(tube, midStation(tube)), N = 24, z = 0.35;
  const radius = 0.9 * Math.min(...r.ring.map((i) => Math.hypot(...point(tube, i).map((x, k) => x - r.arcCentroid[k])))), c0 = r.arcCentroid, n = r.normal;
  const first = point(tube, r.ring[0]).map((x, k) => x - c0[k]), d = first.reduce((s, x, k) => s + x * n[k], 0), e0 = first.map((x, k) => x - d * n[k]), l = Math.hypot(...e0), e = mul(e0, 1 / l);
  const f = [n[1] * e[2] - n[2] * e[1], n[2] * e[0] - n[0] * e[2], n[0] * e[1] - n[1] * e[0]], rim = [];
  for (let i = 0; i < N; i++) { const a = (2 * Math.PI * i) / N; rim.push(addVertex(tube, add(c0, add(mul(e, radius * Math.cos(a)), mul(f, radius * Math.sin(a)))), r.station)); }
  const hi = addVertex(tube, add(c0, mul(n, z)), r.station), lo = addVertex(tube, add(c0, mul(n, -z)), r.station);
  rim.forEach((a, i) => { const b = rim[(i + 1) % N]; addTriangle(tube, a, b, hi, 20); addTriangle(tube, b, a, lo, 20); });
  put('hidden-pillow', 'A thin closed pillow floats inside the tube without touching it. Every edge has two faces, orientation is consistent and the boundary loops are right, so any exterior or edge test calls it watertight; the passage is blocked.', { tube, expect: { status: 'rejected', code: 'HIDDEN_LID' }, repair: { patch: { repair: { lid: true } }, expect: { status: 'ok' } } }); }

{ const tube = read('round.tube.json'); tube.loops.mount.vertexIds.reverse();
  put('flipped-mount-loop', 'The mount loop is listed clockwise about n.', { tube, expect: { status: 'rejected', code: 'WINDING_FLIPPED' }, repair: { patch: { repair: { winding: true } }, expect: { status: 'ok' } } }); }
{ const tube = read('round.tube.json'); for (let t = 0; t < tube.triangles.length; t += 3) [tube.triangles[t + 1], tube.triangles[t + 2]] = [tube.triangles[t + 2], tube.triangles[t + 1]];
  put('flipped-tube-orientation', 'Every tube triangle points out of the lumen. The tube is consistent on its own and only clashes with the panel.', { tube, expect: { status: 'rejected', code: 'WINDING_FLIPPED' }, repair: { patch: { repair: { winding: true } }, expect: { status: 'ok' } } }); }
{ const tube = read('round.tube.json'), t = 3 * Math.floor(tube.triangles.length / 6); [tube.triangles[t + 1], tube.triangles[t + 2]] = [tube.triangles[t + 2], tube.triangles[t + 1]];
  put('one-flipped-triangle', 'A single tube triangle is turned over.', { tube, expect: { status: 'rejected', code: 'INCONSISTENT_ORIENTATION' } }); }
{ const tube = read('round.tube.json'), k = 1 / 25.4; tube.units = 'in'; tube.positions = tube.positions.map((x) => x * k); tube.stations = tube.stations.map((x) => x * k); tube.envelope.clearRadius *= k;
  put('mismatched-units', 'The tube is written in inches and says so; the panel is in millimetres.', { tube, expect: { status: 'rejected', code: 'UNITS_MISMATCH' }, repair: { patch: { repair: { units: true } }, expect: { status: 'ok' } } }); }

{ const tube = read('round.tube.json'), panel = read('round.panel.json'), ix = indexOf(tube), o = panel.frame.origin, n = panel.frame.n;
  const c = loopMetrics(tube.loops.mount.vertexIds.map((id) => point(tube, ix.get(id)))).arcCentroid, rest = c.reduce((s, x, k) => s + (x - o[k]) * n[k], 0);
  put('too-short', 'The mount ring is asked to sit 2 mm behind the panel, closer than the fillet needs.', { request: { length: 2 }, expect: { status: 'infeasible', code: 'ADAPTER_TOO_SHORT' }, repair: { patch: { length: +rest.toFixed(6) }, expect: { status: 'ok' } } });
  put('radius-does-not-fit', 'The fillet radius is larger than the whole adapter.', { request: { adapterRadius: +(rest * 1.5).toFixed(6) }, expect: { status: 'infeasible', code: 'RADIUS_DOES_NOT_FIT' } });
  const top = Math.max(...tube.stations);
  put('blend-past-held', 'The blend zone reaches beyond the ring that is declared held.', { request: { blendLength: +(top * 0.7).toFixed(6), heldStation: +(top * 0.5).toFixed(6) }, expect: { status: 'infeasible', code: 'BLEND_EXCEEDS_HELD' }, repair: { patch: { blendLength: +(top * 0.5).toFixed(6) }, expect: { status: 'ok' } } }); }

function lidded(count) {
  const panel = read('round.panel.json'), T = [], mats = [];
  panel.triangleMaterialIds.forEach((m, t) => { if (m !== 3) { T.push(...panel.triangles.slice(3 * t, 3 * t + 3)); mats.push(m); } }); panel.triangles = T; panel.triangleMaterialIds = mats; // start from an open aperture
  const ix = indexOf(panel), ring = panel.loops.aperture.vertexIds.map((id) => ix.get(id)), m = loopMetrics(ring.map((i) => point(panel, i)));
  for (let k = 0; k < count; k++) { const c = addVertex(panel, add(m.arcCentroid, mul(panel.frame.n, -1.5 * k))); ring.forEach((a, i) => addTriangle(panel, ring[(i + 1) % ring.length], a, c, 3)); }
  panel.materials['3'] = 'panel.lid'; panel.regions.lid = { materialId: 3, removable: true }; return panel;
}
put('removable-lid', 'The panel still carries its tagged knock-out disc. It must be removed exactly once.', { panel: lidded(1), expect: { status: 'ok', lidRemoved: 1 } });
put('two-lids', 'Two discs, both tagged as the removable lid, close the aperture. Removing one would leave the other.', { panel: lidded(2), expect: { status: 'rejected', code: 'MULTIPLE_LIDS' } });

{ const panel = read('round.panel.json'), t = panel.triangleMaterialIds.indexOf(panel.regions.dimple.materialId); panel.triangles.splice(3 * t, 3); panel.triangleMaterialIds.splice(t, 1);
  put('punctured-dimple', 'One triangle is missing from the blind dimple, so the panel has a third opening.', { panel, expect: { status: 'rejected', code: 'UNEXPECTED_BOUNDARY' } }); }
{ const tube = read('round.tube.json'); tube.vertexIds[tube.vertexIds.length - 1] = tube.vertexIds[tube.vertexIds.length - 2];
  const o = tube.loops.outlet.vertexIds, last = clone(tube.vertexIds).pop(); tube.loops.outlet.vertexIds = o.map((id) => (tube.vertexIds.includes(id) ? id : last));
  put('duplicate-id', 'Two tube vertices share one ID.', { tube, expect: { status: 'rejected', code: 'DUPLICATE_ID' } }); }

mkdirSync(dir, { recursive: true });
for (const f of readdirSync(dir)) if (f.endsWith('.json')) rmSync(new URL(f, dir));
for (const [name, c] of Object.entries(cases)) writeFileSync(new URL(`${name}.json`, dir), JSON.stringify(c) + '\n');
console.log(`wrote ${Object.keys(cases).length} cases to ${fileURLToPath(dir)}`);
