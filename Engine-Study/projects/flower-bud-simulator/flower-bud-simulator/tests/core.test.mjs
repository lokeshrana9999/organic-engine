/** Tests of src/core. Measurements here are recomputed from the triangles with code of their own. */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import * as core from '../src/core/index.js';

const example = (name) => new URL(`../examples/${name}`, import.meta.url);
const flower = core.prepare(core.defaultRequest());
const closed = core.solve(flower, { opening: 0 });
const open = core.solve(flower, { opening: 1 });
const errorsOf = (r) => r.messages.filter((m) => m.level === 'error');
const say = (r) => `${r.status}: ${r.messages.map((m) => m.text).join('; ')}`;

const at = (P, v) => [P[v * 3], P[v * 3 + 1], P[v * 3 + 2]];
const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const add = (a, b, t) => [a[0] + t * b[0], a[1] + t * b[1], a[2] + t * b[2]];
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const len = (a) => Math.hypot(...a);
const block = (r, id) => r.petals.find((p) => p.id === id);

/** Segment against triangle by signed volumes. */
function pierces(p, q, a, b, c) {
  const vol = (u, v, w, x) => dot(sub(v, u), cross(sub(w, u), sub(x, u)));
  const s1 = vol(p, a, b, c); const s2 = vol(q, a, b, c);
  if (s1 * s2 >= 0) return false;
  const t1 = vol(p, q, a, b); const t2 = vol(p, q, b, c); const t3 = vol(p, q, c, a);
  return (t1 > 0 && t2 > 0 && t3 > 0) || (t1 < 0 && t2 < 0 && t3 < 0);
}
/** Number of piercing edges between two petals, using a uniform grid instead of the core's trees. */
function pierceCount(r, idA, idB, cell = 1.5) {
  const { positions: P, indices: I } = r.mesh;
  const A = block(r, idA); const B = block(r, idB); const grid = new Map();
  const cells = (pts, visit) => { const lo = [0, 1, 2].map((k) => Math.floor(Math.min(...pts.map((p) => p[k])) / cell)); const hi = [0, 1, 2].map((k) => Math.floor(Math.max(...pts.map((p) => p[k])) / cell)); for (let x = lo[0]; x <= hi[0]; x++) for (let y = lo[1]; y <= hi[1]; y++) for (let z = lo[2]; z <= hi[2]; z++) visit(`${x},${y},${z}`); };
  const tri = (i) => [at(P, I[i]), at(P, I[i + 1]), at(P, I[i + 2])];
  for (let i = B.indexStart; i < B.indexStart + B.indexCount; i += 3) cells(tri(i), (k) => { if (!grid.has(k)) grid.set(k, []); grid.get(k).push(i); });
  let n = 0;
  for (let i = A.indexStart; i < A.indexStart + A.indexCount; i += 3) {
    const t = tri(i); const seen = new Set();
    cells(t, (k) => { for (const j of grid.get(k) || []) seen.add(j); });
    for (const j of seen) { const u = tri(j); for (let e = 0; e < 3; e++) { if (pierces(t[e], t[(e + 1) % 3], ...u)) n++; if (pierces(u[e], u[(e + 1) % 3], ...t)) n++; } }
  }
  return n;
}
const pairsOf = (r) => r.petals.flatMap((a, i) => r.petals.slice(i + 1).map((b) => [a.id, b.id]));
const mid = (P, a, b) => add(at(P, a), sub(at(P, b), at(P, a)), 0.5);
function spineLength(r, p, P = r.mesh.positions) {
  const { inner, outer } = p.spineVertices; let l = 0;
  for (let j = 1; j < inner.length; j++) l += len(sub(mid(P, inner[j], outer[j]), mid(P, inner[j - 1], outer[j - 1])));
  return l + len(sub(at(P, p.tipVertices[(p.tipVertices.length - 1) / 2]), mid(P, inner.at(-1), outer.at(-1))));
}
/** Smallest distance along the normal of an inner triangle from its centre to the outer face, away from the edges. */
function normalThickness(r, p) {
  const { positions: P, indices: I } = r.mesh; const { rows, columns } = p.regions.grid; const G = rows * columns; const out = [];
  const tris = []; for (let i = p.indexStart; i < p.indexStart + p.indexCount; i += 3) tris.push([I[i], I[i + 1], I[i + 2]]);
  const outer = tris.filter((t) => t.every((v) => v >= p.vertexStart + G && v < p.vertexStart + 2 * G)).map((t) => t.map((v) => at(P, v)));
  for (let j = 6; j < rows - 4; j += 5) for (const m of [3, 5, 7]) {
    const v = p.vertexStart + j * columns + m; const o = at(P, v);
    const n = cross(sub(at(P, v + 1), at(P, v - 1)), sub(at(P, v + columns), at(P, v - columns))); const d = n.map((x) => x / len(n));
    let best = Infinity;
    for (const [a, b, c] of outer) { const e = sub(b, a); const f = sub(c, a); const h = cross(d, f); const det = dot(e, h); if (Math.abs(det) < 1e-12) continue; const s = sub(o, a); const u = dot(s, h) / det; if (u < 0 || u > 1) continue; const q = cross(s, e); const w = dot(d, q) / det; if (w < 0 || u + w > 1) continue; const t = Math.abs(dot(f, q) / det); if (t < best) best = t; }
    out.push(best);
  }
  return out;
}

test('every petal and the base is a closed, outward-oriented solid', () => {
  for (const r of [closed, open]) for (const p of [...r.petals, { id: 'base', ...r.base }]) {
    const { positions: P, indices: I } = r.mesh; const edges = new Map(); let volume = 0; const used = new Set();
    for (let i = p.indexStart; i < p.indexStart + p.indexCount; i += 3) {
      const t = [I[i], I[i + 1], I[i + 2]]; const [a, b, c] = t.map((v) => at(P, v));
      assert.ok(len(cross(sub(b, a), sub(c, a))) > 1e-9, `${p.id}: degenerate triangle ${i / 3}`);
      volume += dot(a, cross(b, c)) / 6;
      for (let e = 0; e < 3; e++) { used.add(t[e]); const k = `${t[e]}>${t[(e + 1) % 3]}`; assert.ok(!edges.has(k), `${p.id}: directed edge used twice`); edges.set(k, 1); }
    }
    for (const k of edges.keys()) assert.ok(edges.has(k.split('>').reverse().join('>')), `${p.id}: open edge ${k}`);
    assert.equal(used.size - edges.size / 2 + p.indexCount / 3, 2, `${p.id}: Euler number`);
    assert.ok(volume > 0, `${p.id}: volume ${volume}`);
  }
});

test('no surfaces cross while the flower opens, by a crossing test that shares no code with the core', () => {
  for (const r of [closed, core.solve(flower, { opening: 0.12 }), core.solve(flower, { opening: 0.45 }), open]) {
    assert.equal(r.status, 'ok', say(r));
    for (const [a, b] of pairsOf(r)) assert.equal(pierceCount(r, a, b), 0, `${a} and ${b} at ${r.opening}`);
  }
});

test('the core and the independent test agree where surfaces do cross', () => {
  const r = core.solve(flower, { opening: 0, fit: { enabled: false }, petals: { R1P2: { tipCurl: 50, hold: 1 } } });
  assert.notEqual(r.status, 'ok');
  const found = core.checkCrossings(r, { limit: 1e6 });
  const named = new Set(found.crossings.map((c) => [c.a, c.b].sort().join()));
  assert.ok(found.count > 0);
  const mine = new Set(pairsOf(r).filter(([a, b]) => pierceCount(r, a, b) > 0).map((x) => x.sort().join()));
  for (const k of mine) assert.ok(named.has(k), `the core missed ${k}`);
  for (const k of named) { const [a, b] = k.split(','); if (a !== b && b !== 'base' && a !== 'base') assert.ok(mine.has(k), `only the core reports ${k}`); }
});

test('spine length and thickness measured on the triangles match the request', () => {
  const change = { petals: { R1P2: { lengthScale: 1.2, thickness: 0.8 }, R0P3: { lengthScale: 0.75, thickness: 0.3 } } };
  for (const opening of [0, 0.3, 1]) {
    const r = core.solve(flower, { ...change, opening }); assert.equal(r.status, 'ok', say(r));
    for (const [id, want, thick] of [['R1P2', 29 * 1.2, 0.8], ['R0P3', 42 * 0.75, 0.3], ['R2P1', 22.5, 0.5]]) {
      const l = spineLength(r, block(r, id)); assert.ok(Math.abs(l / want - 1) < 0.01, `${id} at ${opening}: ${l} mm, expected ${want}`);
      for (const t of normalThickness(r, block(r, id))) assert.ok(Math.abs(t / thick - 1) < 0.12, `${id} at ${opening}: thickness ${t}, expected ${thick}`);
      assert.ok(Math.abs(r.achieved.petals[id].spineLength - l) < 1e-4, 'the reported achieved length is the measured one');
    }
  }
});

test('the reported thinnest spot is the smallest distance between the two faces', () => {
  const { positions: P, indices: I } = closed.mesh; const report = core.measure(closed, { gaps: false }).petals;
  for (const id of ['R0P0', 'R1P3']) {
    const p = block(closed, id); const G = p.regions.grid.rows * p.regions.grid.columns; const faces = [[], []];
    for (let i = p.indexStart; i < p.indexStart + p.indexCount; i += 3) { const t = [I[i], I[i + 1], I[i + 2]].map((v) => v - p.vertexStart); if (t.every((v) => v < G)) faces[0].push(i); else if (t.every((v) => v >= G && v < 2 * G)) faces[1].push(i); }
    const tri = (i) => [at(P, I[i]), at(P, I[i + 1]), at(P, I[i + 2])];
    // dense samples of one face against dense samples of the other: never below the true distance, and close to it
    const cloud = (i) => { const [a, b, c] = tri(i); const out = []; for (let u = 0; u <= 4; u++) for (let v = 0; u + v <= 4; v++) out.push(a.map((x, k) => x + (u / 4) * (b[k] - x) + (v / 4) * (c[k] - x))); return out; };
    const far = faces[1].map((i) => cloud(i)); let best = Infinity;
    for (const i of faces[0]) { const [a, b, c] = tri(i); const g = a.map((x, k) => (x + b[k] + c[k]) / 3); for (const l of far) { if (len(sub(l[0], g)) > best + 4) continue; for (const q of l) best = Math.min(best, len(sub(q, g))); } }
    const said = report.find((q) => q.id === id).achieved;
    assert.ok(said.thicknessMin <= best + 1e-9 && said.thicknessMin > best - 0.08, `${id}: reported ${said.thicknessMin}, sampled ${best}`);
    assert.ok(said.thicknessMin < 0.5 && said.thicknessMean > 0.48);
  }
});

test('attachment strips do not move at all, ids and connectivity stay fixed', () => {
  // the edited petal may change the width of its own strip; its centre line and every other strip stay put
  const poses = [closed, open, core.solve(flower, { opening: 0.3 }), core.solve(flower, { opening: 0.6, petals: { R2P3: { lengthScale: 1.2, tipCurl: 40 } } })];
  const long = (opening) => core.solve(flower, { opening, petals: { R2P3: { lengthScale: 1.2, tipCurl: 40 } } });
  const [a, b] = [long(0), long(1)];
  for (const p of a.petals) for (const v of p.anchorVertices) assert.deepEqual(at(a.mesh.positions, v), at(b.mesh.positions, v), 'the edited strip does not move with opening');
  for (const r of poses) {
    assert.equal(r.mesh.connectivityHash, open.mesh.connectivityHash);
    assert.deepEqual(r.petals.map((p) => p.id), open.petals.map((p) => p.id));
    for (const p of r.petals) for (const v of p.anchorVertices) for (let k = 0; k < 3; k++) if (!r.request.petals[p.id] || p.spineVertices.inner.includes(v) || p.spineVertices.outer.includes(v)) assert.equal(r.mesh.positions[v * 3 + k], open.mesh.positions[v * 3 + k], `${p.id} vertex ${v}`);
  }
});

test('poses are bitwise repeatable and independent of the path taken', () => {
  const p = core.prepare(core.defaultRequest());
  for (const o of [1, 0.4, 0, 0.7]) core.solve(p, { opening: o, petals: { R0P1: { cup: 12 } } });
  assert.deepEqual(core.solve(p, { opening: 0 }).mesh.positions, closed.mesh.positions);
  assert.deepEqual(core.build(core.defaultRequest(), { opening: 0 }).mesh.positions, closed.mesh.positions);
});

test('neighbouring openings give neighbouring poses', () => {
  for (const [from, to] of [[0.0683, 0.0685], [0.1116, 0.1118], [0.1602, 0.1604], [0.7024, 0.7026]]) {
    const a = core.solve(flower, { opening: from }, { validate: false }).mesh.positions; const b = core.solve(flower, { opening: to }, { validate: false }).mesh.positions;
    let worst = 0; for (let v = 0; v < a.length / 3; v++) worst = Math.max(worst, len(sub(at(a, v), at(b, v))));
    assert.ok(worst < 0.08, `${worst} mm between ${from} and ${to}`);
  }
});

test('petals lie in the authored order: a ray from the axis meets the lower petal first', () => {
  for (const [ring, sign] of [[1, 1], [-1, -1]]) {
    const request = core.defaultRequest(); request.rings.forEach((g) => { g.overlapDirection = ring; });
    const r = core.build(request, { opening: 0 }); assert.equal(r.status, 'ok', say(r));
    const { positions: P, indices: I } = r.mesh; let shared = 0;
    const near = (p, o, d) => { let best = Infinity; for (let i = p.indexStart; i < p.indexStart + p.indexCount; i += 3) { const a = at(P, I[i]); const e = sub(at(P, I[i + 1]), a); const f = sub(at(P, I[i + 2]), a); const h = cross(d, f); const det = dot(e, h); if (Math.abs(det) < 1e-12) continue; const s = sub(o, a); const u = dot(s, h) / det; if (u < 0 || u > 1) continue; const q = cross(s, e); const w = dot(d, q) / det; if (w < 0 || u + w > 1) continue; const t = dot(f, q) / det; if (t > 0) best = Math.min(best, t); } return best; };
    const ids = r.petals.filter((p) => p.ring === 'R0');
    for (let k = 0; k < 5; k++) for (let a = 0; a < 72; a++) {
      const f = (a * Math.PI) / 36; const d = [Math.cos(f), Math.sin(f), 0];
      const x = near(ids[k], [0, 0, 18], d); const y = near(ids[(k + 1) % 5], [0, 0, 18], d);
      if (x === Infinity || y === Infinity) continue;
      shared++; assert.ok(sign * (x - y) > 0, `${ids[k].id} against its neighbour at ${a * 5} deg`);
    }
    assert.ok(shared > 10, 'neighbours overlap');
  }
});

test('an edit moves its own petal, and neighbours make room for it', () => {
  const r = core.solve(flower, { opening: 0, petals: { R1P2: { thickness: 1, cup: 25 } } }); assert.equal(r.status, 'ok', say(r));
  const moved = (id) => { const p = block(r, id); let m = 0; for (let v = p.vertexStart; v < p.vertexStart + p.vertexCount; v++) m = Math.max(m, len(sub(at(r.mesh.positions, v), at(closed.mesh.positions, v)))); return m; };
  assert.ok(moved('R1P2') > 0.3); assert.ok(moved('R1P1') > 0.05);
  const curl = core.solve(flower, { opening: 1, petals: { R0P0: { tipCurl: 40 } } }); assert.equal(curl.status, 'ok');
  const tip = (x) => at(x.mesh.positions, block(x, 'R0P0').tipVertices[5]);
  assert.ok(tip(curl)[2] > tip(open)[2] + 1, 'positive curl lifts the tip of an open petal toward the axis');
  assert.equal(curl.requested.petals.R0P0.tipCurl, 40); assert.notEqual(curl.achieved.petals.R0P0.tipCurl, undefined);
});

test('a request that does not fit is refused with witnesses and never clamped', () => {
  const r = core.build(JSON.parse(readFileSync(example('infeasible-enlarged-ring.request.json'))));
  assert.equal(r.status, 'infeasible');
  const m = errorsOf(r)[0];
  assert.ok(m.ids.length >= 2); assert.equal(m.at.point.length, 3); assert.ok(Number.isFinite(m.expected) && Number.isFinite(m.observed)); assert.match(m.text, /mm/);
  assert.equal(r.requested.petals.R1P0.thickness, 1); assert.ok(r.mesh, 'the attempted mesh is kept for inspection');
});

test('order: a full swap is built, cycles and contradictions are reported with their area', () => {
  const swap = core.solve(flower, { opening: 0, orderExceptions: [{ above: 'R0P2', below: 'R0P1' }] });
  assert.equal(swap.status, 'ok', say(swap)); assert.equal(pierceCount(swap, 'R0P1', 'R0P2'), 0);
  assert.notDeepEqual(swap.mesh.positions, closed.mesh.positions);
  const cyc = core.build(JSON.parse(readFileSync(example('infeasible-order-cycle.request.json'))));
  assert.equal(cyc.status, 'infeasible');
  const report = core.orderReport(cyc.request);
  assert.ok(report.conflicts.length > 0); assert.ok(report.conflicts[0].ids.length >= 2); assert.ok(report.conflicts[0].area);
});

test('a motion scan reports where closing stops', () => {
  const p = core.prepare(core.mergeRequest(core.defaultRequest(), { petals: { R1P2: { lengthScale: 1.25, tipCurl: -45, hold: 1 } } }));
  const s = core.scanMotion(p, { from: 1, to: 0, samples: 11 });
  assert.equal(s.reached, false); assert.ok(s.firstFailure.opening > 0.05 && s.firstFailure.opening < 0.6);
  assert.ok(s.firstFailure.message.ids.includes('R1P2'));
  assert.equal(core.solve(p, { opening: s.closesTo }).status, 'ok');
  assert.notEqual(core.solve(p, { opening: s.firstFailure.opening }).status, 'ok');
});

test('pair verdicts: separate, touching, overlapping and crossing', () => {
  for (const verdict of ['separate', 'edge-touching', 'overlapping-in-projection', 'crossing']) {
    const s = core.loadSnapshot(readFileSync(example(`pair-${verdict}.snapshot.json`), 'utf8'));
    assert.equal(core.pairReport(s, 'R0P0', 'R0P1').verdict, verdict);
    assert.equal(pierceCount(s, 'R0P0', 'R0P1') > 0, verdict === 'crossing');
  }
});

test('invalid input is refused with a path', () => {
  const q = core.defaultRequest();
  const cases = [[{ petals: { R1P2: { lengthScale: 1.31 } } }, /R1P2/], [{ petals: { R1P2: { nope: 1 } } }, /nope/], [{ petals: { X: { cup: 1 } } }, /X/], [{ opening: NaN }, /opening/], [{ opening: 1.2 }, /opening/], [{ clearance: '1' }, /clearance/], [{ rings: [] }, /rings/]];
  for (const [change, path] of cases) { const r = core.solve(flower, change); assert.equal(r.status, 'invalid', JSON.stringify(change)); assert.equal(r.mesh, null); assert.match(r.messages[0].path + r.messages[0].text, path); }
  for (const bad of [null, 7, [], {}, 'x']) assert.equal(core.build(bad).status, 'invalid');
  assert.deepEqual(q, core.defaultRequest());
  const expected = JSON.parse(readFileSync(example('expected-verdicts.json')));
  for (const f of readdirSync(example('invalid/'))) {
    const text = readFileSync(example(`invalid/${f}`), 'utf8');
    if (f.includes('snapshot')) assert.throws(() => core.loadSnapshot(text), core.SnapshotError);
    else if (expected[`invalid/${f}`].error) assert.throws(() => JSON.parse(text), SyntaxError);
    else assert.equal(core.build(JSON.parse(text)).status, 'invalid', f);
  }
});

test('changing a petal count needs a rebuild that maps the old ids', () => {
  const next = core.defaultRequest(); next.rings[0].count = 6;
  const r = core.solve(flower, { request: next }); assert.equal(r.status, 'invalid'); assert.equal(r.messages[0].code, 'REBUILD_REQUIRED');
  const { prepared, idMap } = core.rebind(flower, next);
  assert.equal(core.solve(prepared, { opening: 1 }).status, 'ok'); assert.ok(idMap);
  assert.match(JSON.stringify(idMap), /R1P6/);
});

test('snapshots survive a round trip bit for bit and reject damage', () => {
  const json = JSON.stringify(core.toSnapshot(closed)); const s = core.loadSnapshot(json);
  assert.deepEqual(s.mesh.positions, closed.mesh.positions); assert.deepEqual(s.mesh.indices, closed.mesh.indices); assert.deepEqual(s.request, closed.request);
  assert.deepEqual(core.build(s.request).mesh.positions, closed.mesh.positions);
  for (const [damage, code] of [[(o) => { o.mesh.indices.data[4] = 1e6; }, 'INDEX_RANGE'], [(o) => { o.mesh.positions.data[7] = null; }, 'BAD_NUMBER'], [(o) => { o.mesh.positions.type = 'Float32Array'; }, 'BAD_TYPE'], [(o) => { o.version = 2; }, 'BAD_VERSION'], [(o) => { o.petals[1].id = o.petals[0].id; }, 'DUPLICATE_ID']]) {
    const o = JSON.parse(json); damage(o); assert.throws(() => core.loadSnapshot(o), (e) => e instanceof core.SnapshotError && e.code === code, code);
  }
});

test('doubled resolution gives the same verdict, lengths and nearly the same shape', () => {
  const fine = core.refine(flower); const f = core.solve(fine, { opening: 1 }); assert.equal(f.status, 'ok', say(f));
  const map = fine.refinement.coarseToFine; let worst = 0; let mapped = 0;
  for (let v = 0; v < map.length; v++) if (map[v] >= 0) { mapped++; worst = Math.max(worst, len(sub(at(open.mesh.positions, v), at(f.mesh.positions, map[v])))); }
  assert.ok(mapped > 0.7 * map.length); assert.ok(worst < 0.4, `${worst} mm`);
  for (const p of open.petals) assert.ok(Math.abs(spineLength(open, p) / spineLength(f, block(f, p.id)) - 1) < 0.002);
});

test('the same code builds two rings of broad petals on an oval base', () => {
  const p = core.prepare(JSON.parse(readFileSync(example('transfer-oval.request.json'))));
  for (const opening of [0, 0.4, 1]) {
    const r = core.solve(p, { opening }); assert.equal(r.status, 'ok', say(r));
    for (const [a, b] of pairsOf(r)) assert.equal(pierceCount(r, a, b), 0, `${a} and ${b} at ${opening}`);
    for (const q of r.petals) { const want = q.ring === 'A' ? 38 : 24; assert.ok(Math.abs(spineLength(r, q) / want - 1) < 0.01); }
  }
});

test('the closed bud hides the central target from above and from the side', () => {
  const c = core.coverage(closed, { targetRadius: 1.5, samples: 300 });
  assert.equal(c.views.length, 7); for (const v of c.views) assert.ok(v.visibleFraction <= 0.01, `${v.name}: ${v.visibleFraction}`);
  assert.ok(core.coverage(open, { targetRadius: 1.5, samples: 300 }).views[0].visibleFraction > 0.5, 'an open flower shows it');
});

test('a skipped check is never reported as ok', () => {
  assert.equal(core.solve(flower, { opening: 1 }, { validate: false }).status, 'unverified');
});
