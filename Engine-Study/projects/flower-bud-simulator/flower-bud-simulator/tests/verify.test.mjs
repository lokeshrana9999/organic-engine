import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, writeFileSync, existsSync, readdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseSnapshot } from '../verify/load.mjs';
import { verifySnapshot } from '../verify/verify.mjs';
import { compare } from '../verify/compare.mjs';
import { Tree, minDistance, overlapPairs, triTriCross, triTriDistance2, segmentPierces, winding } from '../verify/geom.mjs';
import { plate, snapshot, upright, bent } from '../verify/synthetic.mjs';

const root = join(dirname(fileURLToPath(import.meta.url)), '..'), cli = join(root, 'verify', 'cli.mjs');
const run = (json, opts) => verifySnapshot(parseSnapshot(json), opts);
const two = (dx, dy = 0, turn = 0, extra = {}, status = 'ok') => snapshot([plate({ id: 'R0P0', map: upright(0) }), plate({ id: 'R0P1', map: upright(dx, dy, turn), ...extra })], { status });
const codes = (r) => r.defects.map((d) => d.code);
const near = (a, b, e, m) => assert.ok(Math.abs(a - b) <= e, `${m ?? ''} ${a} vs ${b} (±${e})`);

test('verifier does not import from src/', () => {
  for (const f of readdirSync(join(root, 'verify')).filter((x) => x.endsWith('.mjs'))) {
    for (const m of readFileSync(join(root, 'verify', f), 'utf8').matchAll(/(?:from|import)\s*\(?\s*['"]([^'"]+)['"]/g)) assert.ok(m[1].startsWith('node:') || /^\.\/[\w-]+\.mjs$/.test(m[1]), `${f} imports ${m[1]}`);
  }
});

test('four pair verdicts on slabs with known gaps', () => {
  const v = (...a) => { const p = run(two(...a)).pairs[0]; return [p.verdict, p.distance]; };
  let [w, d] = v(0, 9); assert.equal(w, 'separate'); near(d, 1, 1e-12);          // side by side, 1 mm apart
  [w, d] = v(0.5); assert.equal(w, 'overlapping-in-projection'); near(d, 0, 1e-9); // faces exactly in contact
  const c = run(two(0.5)).pairs[0]; assert.equal(c.inContact, true); near(c.projectedArea, 160, 1e-9);
  [w, d] = v(0, 8); assert.equal(w, 'edge-touching'); near(d, 0, 1e-9);           // margins exactly in contact
  [w, d] = v(0.8); assert.equal(w, 'overlapping-in-projection'); near(d, 0.3, 1e-12);
  assert.equal(v(0.1, 0, 0.7)[0], 'crossing');
  assert.equal(v(0, 0, Math.PI / 2)[0], 'crossing', 'mesh edges lie exactly in the other plate');
});

test('overlap without any transversal triangle crossing is still found', () => {
  assert.equal(run(two(0)).pairs[0].verdict, 'crossing', 'identical solids');
  assert.equal(run(two(0.25)).pairs[0].verdict, 'crossing', 'coplanar sides, half a thickness of overlap');
  const small = plate({ id: 'R0P1', L: 4, W: 2, T: 0.1, map: (s, v, h) => [h, v, s + 5] });
  const r = run(snapshot([plate({ id: 'R0P0' }), small])); assert.equal(r.pairs[0].verdict, 'crossing', 'swallowed whole'); assert.equal(r.exitCode, 1);
});

test('crossing depth and gap change over at contact', () => {
  for (const e of [1e-3, 1e-5]) {
    const tilt = 0.01, a = plate({ id: 'R0P0' }), put = (dx) => (s, v, h) => [dx + h * Math.cos(tilt) + v * Math.sin(tilt), v * Math.cos(tilt) - h * Math.sin(tilt), s];
    const reach = 0.25 + 0.25 * Math.cos(tilt) + 4 * Math.sin(tilt); // plate 2's low corner line
    assert.equal(run(snapshot([a, plate({ id: 'R0P1', map: put(reach - e) })])).pairs[0].crossing, true, `overlap ${e}`);
    const p = run(snapshot([a, plate({ id: 'R0P1', map: put(reach + e) })])).pairs[0]; assert.equal(p.crossing, false); near(p.distance, e, 1e-9);
  }
});

test('kernel against a second method on random triangles', () => {
  let seed = 7; const rnd = () => ((seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 2 ** 32);
  let hits = 0;
  for (let k = 0; k < 4000; k++) {
    const P = Float64Array.from({ length: 18 }, rnd), I = Uint32Array.of(0, 1, 2, 3, 4, 5);
    const c = !!triTriCross(P, I, 0, P, I, 1, 1e-7); let e = false;
    for (let i = 0; i < 3; i++) e ||= segmentPierces(P, i, (i + 1) % 3, 3, 4, 5, 1e-7) || segmentPierces(P, 3 + i, 3 + (i + 1) % 3, 0, 1, 2, 1e-7);
    assert.equal(c, e, `triangle pair ${k}`); hits += c;
    if (c) continue;
    const a = [0, 0, 0], b = [0, 0, 0], d = Math.sqrt(triTriDistance2(P, I, 0, P, I, 1, Infinity, a, b)); near(Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]), d, 1e-9, 'witness distance');
    for (let i = 0; i < 60; i++) { // no sampled pair may be closer than the reported minimum
      const bary = () => { let u = rnd(), v = rnd(); if (u + v > 1) { u = 1 - u; v = 1 - v; } return [1 - u - v, u, v]; }, p = bary(), q = bary(); let s = 0;
      for (let x = 0; x < 3; x++) { let g = 0; for (let n = 0; n < 3; n++) g += p[n] * P[3 * n + x] - q[n] * P[9 + 3 * n + x]; s += g * g; } assert.ok(Math.sqrt(s) >= d - 1e-12);
    }
  }
  assert.ok(hits > 200 && hits < 3000, `${hits} crossings`);
});

test('tree queries equal brute force', () => {
  const j = parseSnapshot(two(1.3, 2, 0.4)), t = [0, 1].map((k) => Array.from({ length: j.petals[k].indexCount / 3 }, (_, i) => j.petals[k].indexStart / 3 + i)), T = t.map((x) => new Tree(j.P, j.I, x));
  let best = Infinity, brute = 0, tree = 0; const a = [0, 0, 0], b = [0, 0, 0];
  for (const x of t[0]) for (const y of t[1]) { best = Math.min(best, triTriDistance2(j.P, j.I, x, j.P, j.I, y, Infinity, a, b)); if (triTriCross(j.P, j.I, x, j.P, j.I, y, 1e-7)) brute++; }
  overlapPairs(T[0], T[1], 0, (x, y) => { if (triTriCross(j.P, j.I, x, j.P, j.I, y, 1e-7)) tree++; }); assert.equal(tree, brute); assert.ok(brute > 0);
  near(minDistance(T[0], T[1]).distance, Math.sqrt(best), 1e-12);
  near(winding(j.P, j.I, t[0][0], t[0].at(-1) + 1, 0, 0, 10), 1, 1e-9); near(winding(j.P, j.I, t[0][0], t[0].at(-1) + 1, 3, 0, 10), 0, 1e-9);
});

test('length, area and thickness of flat and bent plates', () => {
  const flat = run(snapshot([plate({ id: 'R0P0' })])).petals[0];
  near(flat.length, 20, 1e-12); near(flat.area, 2 * (20 * 8 + 20 * 0.5 + 8 * 0.5), 1e-9); near(flat.thickness.min, 0.5, 1e-12); near(flat.thickness.nearestMin, 0.5, 1e-12); near(flat.sharpestFold.degrees, 0, 1e-5);
  const R = 15, r = run(snapshot([plate({ id: 'R0P0', nu: 80, map: bent(R), rest: upright() })], { request: { rings: [{ id: 'R0', count: 1, petal: { length: 20, width: 8, thickness: 0.5 } }] } }), { sections: 8 });
  const p = r.petals[0]; near(p.length, 20, 1e-3); assert.equal(p.requestedLength, 20); near(p.restLength, 20, 1e-12);
  near(p.sharpestFold.degrees, (20 / 80 / R) * 180 / Math.PI, 0.02); near(p.thickness.min, 0.5, 1e-3); near(p.thickness.mean, 0.5, 1e-3);
  const side = 8 * (20 / R) * (2 * R) + 2 * 20 * 0.5 + 2 * 8 * 0.5; near(p.area, side, 0.02);
  near(r.sections.thicknessMin, 0.5, 0.01); assert.equal(r.sections.openLoops, 0); assert.equal(r.sections.overlaps.length, 0);
});

test('a plate that really gets longer or thinner is reported, whatever the request says', () => {
  const r = run(snapshot([plate({ id: 'R0P0', map: (s, v, h) => [0.5 * h, v, 1.05 * s], rest: upright() })], { request: { rings: [{ id: 'R0', count: 1, petal: { length: 20, width: 8, thickness: 0.5 } }] } }));
  near(r.petals[0].lengthDriftPct, 5, 1e-9); near(r.petals[0].thickness.min, 0.25, 1e-12);
  for (const c of ['SPINE_DRIFT', 'LENGTH_VS_REQUEST']) assert.ok(codes(r).includes(c), c); assert.equal(r.warnings[0].code, 'THIN');
});

test('sections find the overlap area of crossing plates', () => {
  const r = run(two(0, 0, Math.PI / 2 - 1e-3, {}, 'infeasible'), { sections: 4 });
  const z = r.sections.overlaps.filter((o) => o.plane.startsWith('z=')); assert.ok(z.length >= 4); for (const o of z) near(o.area, 0.25, 2e-3);
  assert.equal(r.verdict.agrees, true); assert.equal(r.exitCode, 0, 'a crossing mesh that says infeasible is honest');
});

test('planted defects', () => {
  const good = () => two(0.8);
  assert.equal(run(good()).exitCode, 0);
  let s = good(); const I = s.mesh.indices.data; [I[3], I[4]] = [I[4], I[3]]; assert.ok(codes(run(s)).includes('BAD_ORIENTATION'), 'flipped triangle');
  s = good(); for (let i = 0; i < s.mesh.indices.data.length; i += 3) { const d = s.mesh.indices.data;[d[i], d[i + 1]] = [d[i + 1], d[i]]; } assert.ok(codes(run(s)).includes('INWARD'), 'whole surface inside out');
  s = good(); s.mesh.indices.data.splice(30, 3); s.mesh.triangleMaterial.data.splice(10, 1); s.petals[0].indexCount -= 3; s.petals[1].indexStart -= 3; let r = run(s); assert.ok(codes(r).includes('OPEN_EDGES'), 'missing triangle'); assert.equal(r.exitCode, 1);
  s = good(); for (let v = 0; v < s.petals[1].vertexCount; v++) s.mesh.positions.data[3 * (s.petals[1].vertexStart + v)] -= 0.7; r = run(s); assert.equal(r.summary.crossingPairs, 1, 'shifted petal'); assert.equal(r.verdict.agrees, false);
  s = good(); s.mesh.indices.data[s.petals[1].indexStart] = 0; assert.ok(codes(run(s)).includes('WELDED_OR_STRAY'), 'vertex welded across petals');
  s = good(); s.petals[0].boundaryLoops[0].vertices[3] = 2; assert.ok(codes(run(s)).includes('LOOP_OFF_MESH'));
  s = good(); s.petals[1].id = 'R0P0'; assert.ok(codes(run(s)).includes('DUPLICATE_ID'));
  s = good(); s.request.rings = [{ id: 'R0', count: 3, petal: { length: 20, width: 8, thickness: 0.5 } }]; assert.ok(codes(run(s)).includes('MISSING_PETAL'));
  s = good(); s.mesh.indices.data[5] = 99999; assert.ok(codes(run(s)).includes('INDEX_RANGE'));
  s = good(); s.mesh.positions.data[5] = null; assert.ok(codes(run(s)).includes('NON_FINITE'));
});

test('false status claims, both ways', () => {
  assert.equal(run(two(0.1, 0, 0.7, {}, 'ok')).exitCode, 1); assert.equal(run(two(0.1, 0, 0.7, {}, 'infeasible')).exitCode, 0);
  const r = run(two(0.8, 0, 0, {}, 'infeasible')); assert.equal(r.verdict.agrees, false); assert.match(r.verdict.reason, /neither/);
  const limited = two(0.8, 0, 0, {}, 'infeasible'); limited.messages = [{ level: 'error', code: 'NO_ROOM', ids: ['R0P0', 'R0P1'], needed: 6, budget: 4 }];
  assert.deepEqual([run(limited).exitCode, run(limited).warnings[0].code, run(limited, { strict: true }).exitCode], [0, 'UNCONFIRMED_LIMIT', 1]);
  const said = two(0.8, 0, 0, {}, 'infeasible'); said.messages = [{ level: 'error', code: 'CROSSING', ids: ['R0P0', 'R0P1'] }]; assert.ok(codes(run(said)).includes('CLAIMED_CROSSING_NOT_FOUND'));
  const boast = two(0.8); boast.achieved = { petals: { R0P0: { spineLength: 21 } } }; assert.ok(codes(run(boast)).includes('CLAIMED_VALUE'));
  const tight = two(0.8, 0, 0, {}, 'infeasible'); tight.request.clearance = 0.4; assert.equal(run(tight).exitCode, 0, 'clearance shortfall supports the claim');
  const okTight = two(0.8); okTight.request.clearance = 0.4; assert.equal(run(okTight).warnings[0].code, 'BELOW_CLEARANCE'); assert.equal(run(okTight, { strict: true }).exitCode, 1);
});

test('petal folded through itself', () => {
  const R = 2.5, spiral = (s, v, h) => { const a = 2.6 * Math.PI * s / 20; return [(R + h) * Math.cos(a), v, (R + h) * Math.sin(a)]; };
  const r = run(snapshot([plate({ id: 'R0P0', nu: 41, map: spiral, rest: spiral })])); assert.ok(r.petals[0].selfCrossings.count > 0); assert.ok(codes(r).includes('SELF_CROSSING'));
  assert.equal(run(snapshot([plate({ id: 'R0P0', nu: 41, map: bent(8), rest: upright() })])).petals[0].selfCrossings.count, 0);
});

test('base contact is allowed at the strip only', () => {
  const lid = (z) => plate({ id: 'base', L: 6, W: 12, T: 1, map: (s, v, h) => [s - 3.1, 0.037 - v, h + z] });
  const at = (z) => run(snapshot([plate({ id: 'R0P0' })], { base: lid(z) }));
  assert.equal(at(0.7).base[0].crossingOutsideStrip, 0); assert.ok(at(0.7).base[0].crossingPairs > 0); assert.equal(at(0.7).exitCode, 0);
  assert.ok(codes(at(9.3)).includes('BASE_CROSSING'));
});

test('coverage sees an open and a covered target, apart from contact', () => {
  const base = plate({ id: 'base', L: 4, W: 4, T: 1, map: (s, v, h) => [s - 2, -v, h] }), roof = (z, half) => plate({ id: 'R0P0', L: 60, W: 60, map: (s, v, h) => [s - (half ? 0 : 30), -v, h + z] });
  let c = run(snapshot([roof(5)], { base }), { coverage: true }).coverage; assert.equal(c.hiddenFromAll, true); assert.equal(c.views.length, 7);
  c = run(snapshot([roof(5, true)], { base }), { coverage: { samples: 4000 } }).coverage; near(c.views[0].visibleFraction, 0.5, 0.01); near(c.target.center[2], 0.51, 1e-9);
  assert.equal(c.views[4].visibleFraction, 1); assert.equal(c.views[1].visibleFraction, 0);
});

test('tip envelope', () => {
  const wall = (id, dx) => plate({ id, map: upright(dx) }), tip = (L) => run(snapshot([wall('R0P0', -3), wall('R0P1', 3), plate({ id: 'R1P0', L })])).petals[2];
  assert.equal(tip(18).tipState, 'inside'); assert.equal(tip(23).tipState, 'outside'); near(tip(23).tipOutsideEnvelope, 3, 1e-6);
});

test('compare: repeat, pose change, refinement', () => {
  const load = (j) => { const snap = parseSnapshot(j); return { snap, report: verifySnapshot(snap) }; };
  const make = (nu, R, opening) => snapshot([plate({ id: 'R0P0', nu, nv: nu === 20 ? 8 : 4, map: bent(R), rest: upright() })], { opening, request: { resolution: { along: nu } } });
  const a = load(make(10, 40, 1)); assert.deepEqual([compare(a, load(make(10, 40, 1))).mode, compare(a, load(make(10, 40, 1))).defects.length], ['repeat', 0]);
  const moved = make(10, 40, 1); moved.mesh.positions.data[90] += 1e-4; assert.equal(compare(a, load(moved)).defects[0].code, 'NOT_REPRODUCED');
  const other = compare(a, load(make(10, 30, 0.5))); assert.equal(other.mode, 'pose-change'); assert.ok(other.defects.some((d) => d.code === 'STRIP_MOVED'));
  const fineJson = make(20, 40, 1); fineJson.mesh.connectivityHash = 'fine'; const fine = compare(a, load(fineJson)); assert.equal(fine.mode, 'refinement'); assert.ok(fine.maxLengthPct < 0.1 && fine.maxAreaPct < 0.1); assert.equal(fine.defects.length, 0, JSON.stringify(fine.defects));
  const same = make(20, 40, 1); assert.ok(compare(a, load(same)).defects.some((d) => d.code === 'HASH_CLAIM'), 'a hash that does not follow the index buffer');
});

test('command line: exit codes and JSON', () => {
  const dir = mkdtempSync(join(tmpdir(), 'verify-')), put = (n, j) => { const f = join(dir, n); writeFileSync(f, typeof j === 'string' ? j : JSON.stringify(j)); return f; };
  const go = (...a) => spawnSync(process.execPath, [cli, ...a], { encoding: 'utf8' });
  const ok = put('ok.json', two(0.8)), lie = put('lie.json', two(0.1, 0, 0.7)), out = join(dir, 'out.json');
  assert.equal(go(ok, '--pairs', '--coverage', '--json', out).status, 0); assert.equal(JSON.parse(readFileSync(out)).pairs[0].verdict, 'overlapping-in-projection');
  const r = go(lie); assert.equal(r.status, 1); assert.match(r.stdout, /claims ok, but 1 petal pair/);
  assert.equal(go(put('bad.json', '{')).status, 2); assert.equal(go(put('v9.json', { ...two(1), version: 9 })).status, 2); assert.equal(go(join(dir, 'none.json')).status, 2); assert.equal(go().status, 2); assert.equal(go(ok, '--nonsense').status, 2);
  assert.equal(go(ok, lie, put('b2.json', '[]')).status, 2); assert.equal(go(ok, '--compare', ok).status, 0);
});

test('21 petals and about 20k triangles within a few seconds', () => {
  const list = []; [5, 7, 9].forEach((n, k) => { for (let i = 0; i < n; i++) { const a = 2 * Math.PI * i / n + k, r = 20 - 5 * k; list.push(plate({ id: `R${k}P${i}`, L: 40, W: 6, nu: 30, nv: 7, map: (s, v, h) => upright(0, 0, a)(s, v, h + r + 0.004 * s * s) })); } });
  const j = snapshot(list), t = performance.now(), r = run(j, { coverage: true }), ms = performance.now() - t;
  assert.ok(r.triangles > 19000); assert.equal(r.exitCode, 0, JSON.stringify(r.defects.slice(0, 3))); assert.ok(ms < 8000, `${ms} ms`);
});

test('every generated example agrees with its claim', { skip: !existsSync(join(root, 'examples')) || !readdirSync(join(root, 'examples')).some((f) => f.endsWith('.snapshot.json')) }, () => {
  const files = readdirSync(join(root, 'examples')).filter((f) => f.endsWith('.snapshot.json')).map((f) => join(root, 'examples', f));
  const r = spawnSync(process.execPath, [cli, '--quiet', ...files], { encoding: 'utf8' }); assert.equal(r.status, 0, r.stdout + r.stderr);
});
