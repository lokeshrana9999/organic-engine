// The delivered JSON examples: presets, negative fixtures, the key demonstration and the saved snapshot.
import { readdirSync, readFileSync } from 'node:fs';
import { core, exported, codes, brief, errors, meshProblems } from '../lib/driver.mjs';
import { compare, decode, landmarkDrift, locateLandmarks, selfIntersections, flippedTriangles, measuredHeights } from '../lib/mesh.mjs';
import { measureCut } from '../lib/section.mjs';

const dir = new URL('../../examples/', import.meta.url), read = (f) => JSON.parse(readFileSync(new URL(f, dir), 'utf8')), list = (d) => readdirSync(new URL(d, dir)).filter((f) => f.endsWith('.json')).map((f) => `${d}${f}`);

export const groups = {
  'examples'(r) {
    for (const f of list('presets/')) {
      const p = read(f), e = exported(p.request, p.fixture), where = { fixture: `examples/${f}` };
      r.add({ id: f, name: 'saved preset builds with its stated status and a sound mesh', kind: 'exact', expected: p.expected?.status ?? 'ok', observed: e.status, pass: e.result.ok && e.status === (p.expected?.status ?? e.status) && !meshProblems(e.mesh).length, ...where, witness: e.mesh ? meshProblems(e.mesh) : codes(e.result) });
    }
    for (const f of list('negative/')) {
      const p = read(f), x = core.build(p.request, p.fixture), where = { fixture: `examples/${f}` }, d = x.diagnostics.find((q) => q.code === p.expected.code);
      r.add({ id: f, name: 'negative fixture gives its stated status, diagnostic and layers', kind: 'exact', expected: p.expected, observed: brief(x), pass: x.status === p.expected.status && !!d && (p.expected.status === 'infeasible' ? !x.mesh && !!x.rejected : !!x.mesh), ...where, witness: d && { layers: d.layers, message: d.message } });
      if (d?.code === 'SELF_INTERSECTION') { const s = selfIntersections(x.rejected.positions, x.rejected.indices).pairs; r.add({ id: `${f}-measured`, name: 'the rejected triangles do cross', kind: 'sampled observation', expected: '> 0', observed: s.length, units: 'pairs (search stops at 50)', pass: s.length > 0, ...where, witness: s.slice(0, 3) }); }
      if (d?.code === 'FOLDED') { const b = flippedTriangles(x.rejected.positions, x.rejected.basePositions, x.rejected.indices).bad; r.add({ id: `${f}-measured`, name: 'the rejected triangles do turn over', kind: 'sampled observation', expected: '> 0', observed: b.length, units: 'triangles', pass: b.length > 0, ...where, witness: b.slice(0, 5) }); }
    }
    // Key demonstration: same connectivity, wider right half, curled tip, the same details at the same addresses.
    const a = read('presets/key-demo-before.json'), b = read('presets/key-demo.json'), x = exported(a.request, a.fixture), y = exported(b.request, a.fixture, { previous: x.result, freeze: true }), where = { fixture: 'examples/presets/key-demo-before.json, key-demo.json' };
    r.equal({ id: 'key-demo', name: 'the demo edit works on frozen connectivity', expected: [true, true], observed: [y.result.ok, y.mesh?.topologyId === x.mesh.topologyId], ...where, witness: errors(y.result).map((q) => q.message) });
    if (y.mesh) {
      const strokes = a.request.layers.filter((l) => l.type === 'strokes').map((l) => l.id), left = (h, m) => { let w = 0; for (let i = 0; i < h[0].length; i++) if (m.addresses[2 * i + 1] > 0) w = Math.max(w, Math.abs(h[0][i] - h[1][i])); return w; };
      for (const id of strokes) r.within({ id: `key-demo-${id}`, name: 'painted relief on the untouched left half is the same at every address', expected: 0, observed: left([x.mesh.layerHeights[id], y.mesh.layerHeights[id]], x.mesh), tol: 1e-9, units: 'mm', ...where });
      const off = exported({ ...b.request, layers: b.request.layers.map((l) => ({ ...l, visible: false })) }, a.fixture, { previous: x.result, freeze: true });
      r.equal({ id: 'key-demo-off', name: 'with every pattern off the wide, curled leaf is its smooth base exactly', expected: true, observed: compare(off.mesh.positions, y.mesh.basePositions).same, ...where });
      const drift = landmarkDrift(locateLandmarks(x.mesh, x.snap.landmarks), y.mesh, y.snap.landmarks).sort((p, q) => q.drift - p.drift);
      r.add({ id: 'key-demo-landmarks', name: 'all ten landmarks, found on the triangles from their positions, stay at their places on the leaf', kind: 'sampled observation', expected: '10 landmarks, moved <= 0.1', observed: [drift.length, drift[0].drift], tolerance: 0.1, units: 'mm', pass: drift.length === 10 && drift[0].drift <= 0.1, ...where, witness: drift.slice(0, 3) });
    }
    for (const f of list('snapshots/')) {
      const json = read(f), s = decode(json), m = s.mesh, again = core.build(json.request, json.fixture), loaded = core.loadSnapshot(json);
      r.equal({ id: f, name: 'the saved snapshot rebuilds to the same positions and loads', expected: [true, true], observed: [compare(again.mesh.positions, m.positions).same, compare((loaded.mesh ?? loaded).positions, m.positions).same], fixture: `examples/${f}` });
      const u = 0.5 * json.request.form.length, h = Math.max(...measuredHeights(m.positions, m.basePositions, m.indices)), c = measureCut(m, { positions: m.basePositions, indices: m.indices }, { origin: [u, 0, 0], normal: [1, 0, 0] }, [0, 0, 1]);
      r.add({ id: `${f}-cut`, name: 'its vein can be measured straight from the file', kind: 'sampled observation', expected: 'peak > 0 with a width', observed: { peak: c.peak, width: c.width, highest: h }, units: 'mm', pass: c.peak > 0 && c.width > 0, fixture: `examples/${f}` });
    }
  },
};
