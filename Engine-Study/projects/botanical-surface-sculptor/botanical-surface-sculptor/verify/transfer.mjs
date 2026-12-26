// Review case 5: loads the saved recipe, the heart leaf and the landmark correspondence from the JSON in examples/
// and transfers them through the public API. No viewer globals and nothing here depends on which leaf it is:
// file roles are read from the JSON itself, and ambiguous areas and clipped motifs are worked out again from the exported result.
// Run: node verify/transfer.mjs [--only <id>] [--recipe f] [--target f] [--source f] [--correspondence f]
import { readdirSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { Recorder, finish } from './lib/report.mjs';
import { core, exported, codes, brief, errors, meshProblems, statusProblems } from './lib/driver.mjs';
import { compare, makeLocator, topology } from './lib/mesh.mjs';

const started = performance.now(), root = fileURLToPath(new URL('../', import.meta.url));
const args = process.argv.slice(2), arg = (n) => { const i = args.indexOf(n); return i < 0 ? null : args[i + 1]; };
const r = new Recorder('node verify/transfer.mjs'); r.group = 'transfer';

/** Pick each input by what the JSON says it is; explicit arguments win. */
function inputs() {
  const files = readdirSync(`${root}examples`, { recursive: true }).filter((f) => f.endsWith('.json')).sort().map((f) => ({ file: `examples/${f}`, json: JSON.parse(readFileSync(`${root}examples/${f}`, 'utf8')) }));
  const given = (n) => { const f = arg(n); return f && { file: f, json: JSON.parse(readFileSync(f.startsWith('/') ? f : root + f, 'utf8')) }; };
  const pairs = (j) => (Array.isArray(j) ? j : j.correspondence ?? j.pairs);
  const correspondence = given('--correspondence') ?? files.find((f) => { const p = pairs(f.json); return Array.isArray(p) && p[0]?.source && p[0]?.target; });
  if (!correspondence) throw new Error('no correspondence JSON ([{source, target}]) in examples/');
  const list = pairs(correspondence.json), has = (fx, k) => list.every((p) => fx.landmarks?.some((l) => l.id === p[k]));
  const fixtures = files.filter((f) => f.json.schema === 'bss/fixture@1' && f.json.kind === 'blade');
  const named = (k) => { const id = correspondence.json[`${k}Fixture`] ?? correspondence.json[k]; return typeof id === 'string' ? fixtures.find((f) => f.json.id === id || f.file.endsWith(id)) : null; };
  const target = given('--target') ?? named('target') ?? fixtures.find((f) => /heart/.test(f.json.id) && has(f.json, 'target'));
  const source = given('--source') ?? named('source') ?? fixtures.find((f) => f !== target && has(f.json, 'source'));
  const recipe = given('--recipe') ?? files.find((f) => f.json.schema === 'bss/recipe@1');
  if (!recipe || !target || !source) throw new Error(`examples/ lacks ${[!recipe && 'a bss/recipe@1', !target && 'the target fixture', !source && 'the source fixture'].filter(Boolean).join(', ')}`);
  return { recipe, source, target, correspondence, list };
}

const area = (a, u, v) => u >= a.uRange[0] - 1e-9 && u <= a.uRange[1] + 1e-9 && Math.abs(v) >= Math.min(...a.vRange.map(Math.abs)) - 1e-9 && Math.abs(v) <= Math.max(...a.vRange.map(Math.abs)) + 1e-9 && (!a.side || a.side === 'M' || a.side === (v >= 0 ? 'L' : 'R') || v === 0);

function run() {
  const { recipe, source, target, correspondence, list } = inputs(), S = source.json, T = target.json, R = recipe.json;
  const where = { fixture: T.id, parameters: { recipe: recipe.file, source: source.file, target: target.file, correspondence: correspondence.file } };
  const go = (c) => { try { return core.transferRecipe(structuredClone(R), S, T, c); } catch (e) { return { threw: String(e), status: 'threw', diagnostics: [] }; } };

  // Refusals.
  for (const [id, c] of [['none', undefined], ['null', null], ['empty', []]]) {
    const x = go(c);
    r.equal({ id: `refuses-${id}`, name: 'no landmark correspondence, no transfer', expected: { status: 'infeasible', recipe: null, code: true }, observed: { status: x.status, recipe: x.recipe ? 'present' : null, code: codes(x).includes('CORRESPONDENCE_REQUIRED') }, ...where, witness: x.threw ?? codes(x) });
  }
  // Swap the targets of two landmarks that lie on the same line, so the order along it breaks.
  const addr = (fx, id) => fx.landmarks.find((l) => l.id === id)?.address, blade = list.filter((p) => addr(S, p.source)?.region !== 'stem' && addr(S, p.source)?.v === 0 && addr(S, p.source).u > 0 && addr(S, p.source).u < 1);
  if (blade.length >= 2) {
    const swapped = list.map((p) => (p === blade[0] ? { ...p, target: blade[1].target } : p === blade[1] ? { ...p, target: blade[0].target } : p)), x = go(swapped);
    r.equal({ id: 'refuses-crossed', name: 'a correspondence that runs backwards is refused', expected: { recipe: null, code: true }, observed: { recipe: x.recipe ? 'present' : null, code: codes(x).includes('CORRESPONDENCE_NOT_MONOTONE') }, ...where, witness: [blade[0], blade[1]] });
  } else r.unresolved({ id: 'refuses-crossed', name: 'fewer than two inner midrib landmarks to swap', ...where });
  const unknown = go([...list, { source: list[0].source, target: 'no-such-landmark' }]);
  r.add({ id: 'refuses-unknown', name: 'an unknown landmark ID is refused', kind: 'exact', expected: 'no recipe and an error', observed: { recipe: unknown.recipe ? 'present' : null, ...brief(unknown) }, pass: !unknown.recipe && !unknown.threw && errors(unknown).length > 0, ...where });

  // The transfer itself.
  const t = go(list), again = go(structuredClone(list));
  r.add({ id: 'accepted', name: 'the saved correspondence is accepted', kind: 'exact', expected: 'a recipe', observed: { ...brief(t), recipe: !!t.recipe }, pass: !!t.recipe && !errors(t).length, ...where, witness: t.threw ?? errors(t).map((d) => d.message) });
  if (!t.recipe) return;
  r.equal({ id: 'repeatable', name: 'transferring twice gives the same recipe', expected: true, observed: JSON.stringify(t) === JSON.stringify(again), ...where });
  const saved = JSON.parse(JSON.stringify(t.recipe));
  r.equal({ id: 'layers', name: 'every layer of the stack arrives, in order', expected: R.layers.map((l) => [l.id, l.type]), observed: saved.layers.map((l) => [l.id, l.type]), ...where });
  const plain = { schema: 'bss/request@1', form: {}, layers: [] }, request = core.applyRecipe(plain, saved), e = exported(request, T);
  r.add({ id: 'builds', name: 'the transferred stack builds on the target leaf', kind: 'exact', expected: 'a mesh', observed: brief(e.result), pass: !!e.mesh, ...where, witness: e.result.diagnostics.map((d) => [d.code, d.message]).slice(0, 6) });
  r.equal({ id: 'rules', name: 'status rules hold', expected: [], observed: statusProblems(e.result), ...where });
  if (!e.mesh) return;
  const m = e.mesh, n = m.positions.length / 3;
  r.equal({ id: 'mesh', name: 'the target mesh is sound', expected: [], observed: meshProblems(m), ...where });
  r.equal({ id: 'independent', name: 'the target is a leaf of its own: other outline, other sampling of the outline', expected: [false, false], observed: [JSON.stringify(S.outline) === JSON.stringify(T.outline), JSON.stringify(S.outline.left.width.map((k) => k[0])) === JSON.stringify(T.outline.left.width.map((k) => k[0]))], ...where });
  let l = 0, rt = 0, x0 = 0, xv = null; const behind = [];
  for (let i = 0; i < n; i++) { const u = m.addresses[2 * i], v = m.addresses[2 * i + 1], x = m.rest[2 * i], y = m.rest[2 * i + 1]; if (u < 0) continue; l = Math.max(l, y); rt = Math.max(rt, -y); if (x < -1e-9) { behind.push(i); if (x < x0) { x0 = x; xv = [u, v]; } } }
  r.add({ id: 'asymmetric', name: 'halves of the target differ, read from the exported layout', kind: 'sampled observation', expected: '> 2% apart', observed: [l, rt], units: 'mm', pass: Math.abs(l - rt) > 0.02 * Math.max(l, rt), ...where });
  r.add({ id: 'recessed', name: 'the base is recessed: blade area lies behind the stem joint', kind: 'sampled observation', expected: 'x < -1', observed: x0, units: 'mm', pass: x0 < -1, ...where, witness: xv });
  const bare = exported(core.applyRecipe(plain, { ...saved, layers: [] }), T);
  r.equal({ id: 'base-kept', name: 'the target keeps its own form: no source blade comes with the recipe', expected: true, observed: compare(bare.mesh.positions, exported(plain, T).mesh.positions).same, ...where });

  const src = exported(core.applyRecipe(plain, R), S), points = (snap, layers) => { const out = new Map(); for (const [id, net] of Object.entries(snap.networks || {})) for (const p of net.paths) out.set(`${id}|${p.id}`, { id: p.id, layer: id, points: p.points, half: [p.width0 / 2, p.width1 / 2], root: !!p.parent }); for (const y of layers) if (y.type === 'strokes') for (const s of y.params.strokes) out.set(`${y.id}|${s.id}`, { id: s.id, layer: y.id, points: s.points, half: [s.radius, s.radius] }); return out; };
  const A = points(src.snap, R.layers), B = points(e.snap, saved.layers);
  r.equal({ id: 'motifs', name: 'no motif is lost without a word: source IDs are all present or listed as clipped', expected: [], observed: [...A.values()].filter((p) => ![...B.values()].some((q) => q.id === p.id) && !t.clipped.some((c) => c.motifId === p.id || c.motifId === `${p.layer}:${p.id}`)).map((p) => p.id), ...where });
  // The warp itself, probed with strokes: marks on the landmarks, and a grid of points on both halves.
  const probe = (id, points) => ({ ...core.defaultLayer('strokes', id), mask: { sides: ['L', 'R'], uRange: [0, 1], vRange: [0, 1], feather: 0, marginFade: 0 }, params: { strokes: points.map((q, i) => ({ id: `${id}:${i}`, points: q, radius: 1, height: 0.1 })) } });
  const marks = list.filter((p) => addr(S, p.source)?.region !== 'stem' && addr(T, p.target)?.region !== 'stem'), vs = [-1, -0.75, -0.5, -0.25, 0, 0.25, 0.5, 0.75, 1], us = Array.from({ length: 41 }, (_, i) => i / 40);
  const w = core.transferRecipe({ ...R, layers: [probe('marks', marks.map((p) => [[addr(S, p.source).u, addr(S, p.source).v]])), probe('grid', vs.map((v) => us.map((u) => [u, v])))] }, S, T, list);
  if (!w.recipe) r.add({ id: 'warp', name: 'probe strokes transfer', kind: 'exact', expected: 'a recipe', observed: brief(w), pass: false, ...where, witness: errors(w).map((d) => d.message) });
  else {
    const [mk, gr] = w.recipe.layers.map((y) => y.params.strokes.map((q) => q.points)), off = marks.map((p, i) => [p.source, Math.hypot(mk[i][0][0] - addr(T, p.target).u, mk[i][0][1] - addr(T, p.target).v)]).sort((x, y) => y[1] - x[1]);
    r.within({ id: 'landmarks', name: `a mark on each of the ${marks.length} matched landmarks lands on its counterpart`, expected: 0, observed: off[0][1], tol: 1e-6, units: 'address', ...where, witness: off.slice(0, 3) });
    const back = [], cross = [];
    gr.forEach((q, j) => q.forEach((p, i) => { if (i && !(p[0] > q[i - 1][0])) back.push([vs[j], us[i], p]); if (Math.sign(p[1]) !== Math.sign(vs[j])) cross.push([vs[j], us[i], p]); if (j && i > 0 && i < 40 && !(p[1] > gr[j - 1][i][1])) back.push([vs[j], us[i], p]); }));
    r.equal({ id: 'monotone', name: 'the address warp keeps the order from base to tip and from margin to margin', expected: 0, observed: back.length, units: `of ${vs.length * us.length} points`, ...where, witness: back.slice(0, 5) });
    r.equal({ id: 'sides', name: 'and never moves a point to the other half or off the midrib', expected: 0, observed: cross.length, units: 'points', ...where, witness: cross.slice(0, 5) });
  }

  // Ambiguous areas, found again from the exported layout: blade behind the stem joint that the source does not have.
  const srcBehind = (() => { let c = 0; for (let i = 0; i < src.mesh.rest.length / 2; i++) if (src.mesh.addresses[2 * i] >= 0 && src.mesh.rest[2 * i] < -1e-9) c++; return c; })();
  const miss = behind.filter((i) => m.addresses[2 * i + 1] !== 0 && !t.ambiguous.some((a) => area(a, m.addresses[2 * i], m.addresses[2 * i + 1])));
  r.add({ id: 'ambiguous-lobes', name: 'every vertex of the lobes behind the base lies in a reported ambiguous area', kind: 'sampled observation', expected: 0, observed: srcBehind ? null : miss.length, units: `of ${behind.length} vertices`, pass: !srcBehind && behind.length > 0 && miss.length === 0, ...where, witness: miss.slice(0, 5).map((i) => [m.addresses[2 * i], m.addresses[2 * i + 1]]) });
  let covered = 0, total = 0; for (let i = 0; i < n; i++) if (m.addresses[2 * i] >= 0) { total++; if (t.ambiguous.some((a) => area(a, m.addresses[2 * i], m.addresses[2 * i + 1]))) covered++; }
  r.add({ id: 'ambiguous-size', name: 'reported areas are areas, not the whole leaf', kind: 'sampled observation', expected: 'above 0, below 0.6 of the blade vertices', observed: covered / total, units: 'ratio', pass: covered > 0 && covered < 0.6 * total, ...where, witness: t.ambiguous });
  r.add({ id: 'ambiguous-diagnostic', name: 'and they are in the diagnostics with a reason', kind: 'exact', expected: 'AMBIGUOUS_REGION, reasons', observed: { codes: codes(t), reasons: t.ambiguous.map((a) => a.reason) }, pass: codes(t).includes('AMBIGUOUS_REGION') && t.ambiguous.every((a) => a.reason), ...where });

  // Clipped motifs: distance from each stored point to the exported margin against the half width of the motif there.
  const loop = topology(m.indices, n).loops[0].vertices.filter((i) => m.addresses[2 * i] >= 0), P = (i) => [m.rest[2 * i], m.rest[2 * i + 1]], find = makeLocator(m.addresses, m.indices), rim = [];
  for (let i = 0; i < loop.length; i++) { const a = loop[i], b = loop[(i + 1) % loop.length]; if (Math.sign(m.addresses[2 * a + 1]) * Math.sign(m.addresses[2 * b + 1]) >= 0) rim.push([P(a), P(b)]); }
  const toRim = (p) => Math.min(...rim.map(([a, b]) => { const dx = b[0] - a[0], dy = b[1] - a[1], L = dx * dx + dy * dy, q = L ? Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / L)) : 0; return Math.hypot(p[0] - a[0] - q * dx, p[1] - a[1] - q * dy); }));
  const full = (b) => (b.id.startsWith(`${b.layer}:`) ? b.id : `${b.layer}:${b.id}`); // strokes are listed with their layer in front
  const found = [], lost = [];
  for (const b of B.values()) {
    let worst = -Infinity, at = null;
    b.points.forEach((q, i) => { const f = find(q[0], q[1], 1e-6); if (Math.abs(q[1]) > 1) { worst = Infinity; at = q; return; } if (!f) { lost.push([b.id, q]); return; } const p = [0, 1].map((k) => f.vertices.reduce((s, v, j) => s + f.weights[j] * m.rest[2 * v + k], 0)), h = b.half[0] + ((b.half[1] - b.half[0]) * i) / Math.max(1, b.points.length - 1), o = h - toRim(p); if (o > worst) { worst = o; at = q; } });
    found.push({ id: full(b), over: worst, at });
  }
  if (lost.length) r.unresolved({ id: 'clipped-lookup', name: 'motif points that fall in no exported triangle (they sit in the last sliver at the tip)', observed: lost.length, ...where, witness: lost.slice(0, 5) });
  const told = new Map(t.clipped.map((c) => [c.motifId, c])), EDGE = 0.1;
  const silent = found.filter((f) => f.over > EDGE && !told.has(f.id)), extra = [...told.keys()].filter((id) => { const f = found.find((q) => q.id === id); return f && f.over < -EDGE; });
  r.equal({ id: 'clipped-complete', name: `every motif measured to reach over the margin by more than ${EDGE} mm is reported`, kind: 'sampled observation', expected: [], observed: silent.map((s) => s.id), units: 'motif IDs', ...where, witness: silent.slice(0, 6) });
  r.equal({ id: 'clipped-honest', name: `no motif is reported that stays more than ${EDGE} mm inside`, kind: 'sampled observation', expected: [], observed: extra, units: 'motif IDs', ...where, witness: extra.map((id) => [found.find((q) => q.id === id), t.clipped.find((c) => c.motifId === id)]) });
  for (const f of found.filter((q) => told.has(q.id) && Number.isFinite(q.over))) r.within({ id: `clipped-amount-${f.id}`, name: 'the reported overlap is the measured one', expected: f.over, observed: told.get(f.id).amount, tol: EDGE, units: told.get(f.id).units, ...where, witness: f.at });
  r.add({ id: 'clipped-present', name: 'the case does contain a clipped motif, with reason, amount and units', kind: 'exact', expected: '>= 1', observed: t.clipped.length, units: 'motifs', pass: t.clipped.length > 0 && t.clipped.every((c) => c.reason && Number.isFinite(c.amount) && c.units) && codes(t).includes('MOTIF_CLIPPED'), ...where, witness: t.clipped.slice(0, 8) });
}

try { run(); } catch (e) { r.add({ id: 'threw', name: 'the transfer script ran to its end', kind: 'exact', expected: 'no exception', observed: String(e), pass: false, witness: String(e.stack).split('\n').slice(1, 5).map((s) => s.trim()) }); }
const only = arg('--only'), checks = only ? r.checks.filter((c) => c.id === only || c.id.endsWith('/threw')) : r.checks;
process.exitCode = finish(checks, { file: only ? null : `${root}verify/transfer-report.json`, title: 'Transfer to the heart-shaped leaf', seconds: (performance.now() - started) / 1000 });
