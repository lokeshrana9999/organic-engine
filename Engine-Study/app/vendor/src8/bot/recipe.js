import { RestMap } from './restmap.js';
import { checkTransfer, otherLeaf } from './schema.js';
import { Warp, makeWarp, reversal } from './warp.js';
import { layerCurves } from './layers.js';
import { baseProtection } from './mask.js';
import { pathHeight } from './veins.js';
import { curveWidth } from './curves.js';

// Reusable layer recipes and their transfer to another leaf.

const clone = (v) => structuredClone(v);

/**
 * Layers with everything they need to be reproduced, but no mesh and no target form. `fixture` names the
 * leaf whose addresses they use; `reference.fixture` names the leaf they were first made on.
 */
export function toRecipe(request, fixture) {
  const r = request.reference;
  return clone({
    schema: 'bss/recipe@1', units: 'mm', fixture: fixture.id, layers: request.layers,
    reference: {
      fixture: r?.fixture ?? fixture.id, kind: r?.kind ?? fixture.kind, form: r ? r.form : fixture.form, outline: r ? r.outline : fixture.outline,
      stem: r ? r.stem ?? fixture.stem : fixture.stem, ...(r?.warp ? { warp: r.warp } : {}),
    },
  });
}

/** Leaf whose addresses a recipe uses. Older files name it only if they were never transferred. */
const leafOf = (recipe) => recipe.fixture ?? (recipe.reference?.warp ? null : recipe.reference?.fixture ?? null);

/**
 * New request with the recipe's layers and reference; the form and sampling of `request` stay.
 * Throws an Error with `code` CORRESPONDENCE_REQUIRED when the recipe belongs to another leaf than
 * `fixture`. Without `fixture`, the request carries the leaf in `reference.target` and build refuses it.
 */
export function applyRecipe(request, recipe, fixture = null) {
  if (recipe?.schema !== 'bss/recipe@1' || !Array.isArray(recipe.layers) || !recipe.reference?.form) throw new Error(`Recipe refused: expected schema "bss/recipe@1" with layers and a reference, got ${JSON.stringify(recipe?.schema)}`);
  const leaf = leafOf(recipe);
  if (fixture && leaf !== fixture.id) { const { code, message } = otherLeaf(leaf, fixture.id); throw Object.assign(new Error(message), { code }); }
  return { ...clone(request), layers: clone(recipe.layers), reference: { ...clone(recipe.reference), target: leaf } };
}

/**
 * Moves a recipe to another leaf along explicit landmark pairs.
 *
 * Generated veins and patterns stay live: the recipe keeps its reference leaf and gains a `warp` that
 * maps target addresses to it. Painted strokes, explicit vein paths and mask edges are stored in leaf
 * addresses, so they are rewritten for the target.
 * @param {{source:string, target:string}[]} correspondence landmark IDs
 * @returns {{status, recipe, diagnostics, ambiguous, clipped}}
 */
export function transferRecipe(recipe, sourceFixture, targetFixture, correspondence) {
  const diagnostics = [], result = (status, extra = {}) => ({ status, recipe: null, diagnostics, ambiguous: [], clipped: [], ...extra });
  const refuse = (code, message, witness = {}) => { diagnostics.push({ code, severity: 'error', message, layers: [], witness }); return result('infeasible'); };
  diagnostics.push(...checkTransfer(recipe, sourceFixture, targetFixture));
  if (diagnostics.length) return result('infeasible');
  const leaf = leafOf(recipe);
  if (leaf !== null && leaf !== sourceFixture.id) { diagnostics.push(otherLeaf(leaf, sourceFixture.id)); return result('infeasible'); }
  if (!Array.isArray(correspondence) || !correspondence.length) return refuse('CORRESPONDENCE_REQUIRED', 'State which landmark on the new leaf matches each landmark on the old one. Nothing is matched by guessing.');
  const pairs = [], used = { source: new Set(), target: new Set() };
  for (const c of correspondence) {
    const a = sourceFixture.landmarks.find((l) => l.id === c?.source), b = targetFixture.landmarks.find((l) => l.id === c?.target);
    if (!a || !b) return refuse('CORRESPONDENCE_REQUIRED', `Unknown landmark ${JSON.stringify(a ? c?.target : c?.source)} on the ${a ? 'target' : 'source'} leaf.`, { landmarks: [c?.source, c?.target] });
    if (used.source.has(a.id) || used.target.has(b.id)) return refuse('CORRESPONDENCE_NOT_MONOTONE', `Landmark ${used.source.has(a.id) ? a.id : b.id} is matched twice.`, { landmarks: [a.id, b.id] });
    used.source.add(a.id); used.target.add(b.id);
    if (Math.sign(a.address.v) !== Math.sign(b.address.v) || (Math.abs(a.address.v) === 1) !== (Math.abs(b.address.v) === 1)) return refuse('CORRESPONDENCE_NOT_MONOTONE', `${a.id} and ${b.id} do not lie on the same line (midrib, left or right half, margin).`, { landmarks: [a.id, b.id] });
    if (a.address.u >= 0 && b.address.u >= 0) pairs.push({ ids: [a.id, b.id], a: a.address, b: b.address });
  }
  const built = fitWarp(pairs);
  if (built.problem) return refuse('CORRESPONDENCE_NOT_MONOTONE', built.problem, { landmarks: built.landmarks });

  const warp = new Warp(built.warp), next = { ...clone(recipe), fixture: targetFixture.id }, old = recipe.reference;
  next.reference.warp = old.warp ? [built.warp, ...(Array.isArray(old.warp) ? old.warp : [old.warp])] : built.warp;
  const toTarget = ([u, v]) => warp.inverse(u, v);
  for (const layer of next.layers) {
    if (layer.type === 'strokes') for (const s of layer.params.strokes) s.points = s.points.map(toTarget);
    if (layer.type === 'veins' && layer.params.network) for (const p of layer.params.network.paths) p.points = p.points.map(([u, v]) => warp.inverse(u, v, v === 0 && p.side === 'R' ? -1 : v));
    moveMask(layer, warp, diagnostics);
  }
  const target = new RestMap(targetFixture.form, targetFixture.outline, targetFixture.stem, targetFixture.kind);
  const source = new RestMap(sourceFixture.form, sourceFixture.outline, sourceFixture.stem, sourceFixture.kind);
  const ambiguous = [...lobeRegions(target, source, warp), ...unbracketed(pairs)];
  for (const a of ambiguous) diagnostics.push({ code: 'AMBIGUOUS_REGION', severity: 'warning', layers: [], witness: { region: a }, message: `${a.side === 'L' ? 'Left' : 'Right'} half, u ${a.uRange.map((q) => q.toFixed(2)).join(' to ')}: ${a.reason}` });
  const clipped = findClipped(next, target);
  for (const c of clipped) diagnostics.push({ code: 'MOTIF_CLIPPED', severity: 'warning', layers: [c.layer], witness: { motifs: [c.motifId] }, message: `${c.motifId} ${c.reason}.`, observed: c.amount, units: c.units });
  return result(ambiguous.length || clipped.length ? 'unverified' : 'valid', { recipe: next, ambiguous, clipped });
}

/** Knot tables (target -> source) for each side, or the reason why the pairs contradict each other. */
function fitWarp(pairs) {
  const rising = (list, label) => {
    const knots = [{ a: 0, b: 0, id: 'base' }, ...list.filter((k) => !(k.a === 0 && k.b === 0) && !(k.a === 1 && k.b === 1)), { a: 1, b: 1, id: 'tip' }].sort((p, q) => p.b - q.b || p.a - q.a);
    for (let i = 1; i < knots.length; i++) if (!(knots[i].a > knots[i - 1].a && knots[i].b > knots[i - 1].b)) return { problem: `Along the ${label}, ${knots[i - 1].id} and ${knots[i].id} are in a different order on the two leaves.`, landmarks: [knots[i - 1].id, knots[i].id] };
    return { knots: knots.map((k) => [k.b, k.a]) };
  };
  const knot = (axis) => (p) => ({ a: Math.abs(p.a[axis]), b: Math.abs(p.b[axis]), id: p.ids[1] });
  const midrib = rising(pairs.filter((p) => p.b.v === 0).map(knot('u')), 'midrib');
  if (midrib.problem) return midrib;
  const warp = {};
  for (const [name, s] of [['left', 1], ['right', -1]]) {
    const own = pairs.filter((p) => Math.sign(p.b.v) === s), inner = own.filter((p) => Math.abs(p.b.v) < 1);
    const margin = rising(own.filter((p) => Math.abs(p.b.v) === 1).map(knot('u')), `${name} margin`), v = rising(inner.map(knot('v')), `${name} half, from midrib to margin`);
    if (margin.problem) return margin;
    if (v.problem) return v;
    warp[name] = { midrib: midrib.knots, margin: margin.knots, v: v.knots };
    // Landmarks inside the blade: the remaining offset along u, carried by the bump 4 |v| (1 - |v|).
    const rough = new Warp({ left: warp[name], right: warp[name] });
    const offsets = inner.map((p) => { const a = Math.abs(p.b.v); return [p.b.u, (p.a.u - rough.eval(p.b.u, a).u) / (4 * a * (1 - a)), p.ids[1]]; }).sort((p, q) => p[0] - q[0]);
    for (let i = 1; i < offsets.length; i++) if (offsets[i][0] === offsets[i - 1][0]) return { problem: `${offsets[i - 1][2]} and ${offsets[i][2]} share one row.`, landmarks: [offsets[i - 1][2], offsets[i][2]] };
    warp[name].inner = [[0, 0], ...offsets.map((o) => [o[0], o[1]]), [1, 0]];
    const at = reversal(new Warp({ left: warp[name], right: warp[name] }));
    if (at !== null) return { problem: `Inside the ${name} half the landmarks reverse the order of rows near u = ${at.toFixed(2)}.`, landmarks: inner.map((p) => p.ids[1]) };
  }
  return { warp };
}

/** Moves mask edges, and says so where one address range cannot follow both halves exactly. */
function moveMask(layer, warp, diagnostics) {
  const { mask } = layer; let spread = 0;
  const move = (values) => { const q = values.map((f) => f); spread = Math.max(spread, Math.max(...q) - Math.min(...q)); return q.reduce((a, b) => a + b, 0) / q.length; };
  const signs = mask.sides.length === 1 ? [mask.sides[0] === 'L' ? 1 : -1] : [1, -1];
  mask.uRange = mask.uRange.map((u) => (u === 0 || u === 1 ? u : move(signs.flatMap((s) => [warp.inverse(u, 0, s)[0], warp.inverse(u, 0.95 * s)[0]]))));
  mask.vRange = mask.vRange.map((v) => (v === 0 || v === 1 ? v : move(signs.map((s) => Math.abs(warp.inverse(0.5, v * s)[1])))));
  if (spread > 0.01) diagnostics.push({ code: 'AMBIGUOUS_REGION', severity: 'info', layers: [layer.id], witness: {}, message: `${layer.name ?? layer.id}: its mask edge follows the average of the landmarks; it is off by up to ${(spread / 2).toFixed(3)} in address units.`, observed: spread / 2, units: 'address' });
}

/** Blade behind the base that has no counterpart on the source leaf. */
function lobeRegions(target, source, warp) {
  const out = [];
  for (const [side, s] of [['L', 1], ['R', -1]]) {
    let u1 = 0, v0 = 1, area = 0;
    const N = 400, M = 200;
    for (let i = 0; i < N; i++) for (let j = 0; j < M; j++) {
      const u = (i + 0.5) / N, v = (j + 0.5) / M;
      target.eval(u, s * v, s);
      if (target.x >= 0) continue;
      const J = target.xu * target.yv - target.xv * target.yu;
      warp.eval(u, s * v, s); source.eval(warp.u, warp.v, s);
      if (source.x < 0) continue;
      u1 = Math.max(u1, (i + 1) / N); v0 = Math.min(v0, j / M); area += J / (N * M);
    }
    // One cell of slack, so that the range covers the lobe right to its edge.
    if (area > 0) out.push({ region: 'blade', side, uRange: [0, Math.min(1, u1 + 1 / N)], vRange: [Math.max(0, v0 - 1 / M), 1], area, units: 'mm2', reason: 'this lobe lies behind the base, where the source leaf has no blade; its pattern is stretched from the nearest matching area' });
  }
  return out;
}

/** Stretches of a half that no matched landmark brackets. */
function unbracketed(pairs) {
  const out = [], has = (u) => pairs.some((p) => p.b.v === 0 && p.b.u === u && p.a.u === u);
  for (const [side, s] of [['L', 1], ['R', -1]]) {
    const at = pairs.filter((p) => p.b.v === 0 || Math.sign(p.b.v) === s).map((p) => p.b.u).sort((a, b) => a - b);
    const margin = pairs.some((p) => p.b.v === s && p.b.u > 0 && p.b.u < 1);
    if (!margin) { out.push({ region: 'blade', side, uRange: [0, 1], vRange: [0.5, 1], reason: 'no margin landmark of this half was matched; its margin follows the midrib landmarks' }); continue; }
    if (!has(0)) out.push({ region: 'blade', side, uRange: [0, at[0]], vRange: [0, 1], reason: 'the base was not matched; this part lies before the first landmark' });
    if (!has(1)) out.push({ region: 'blade', side, uRange: [at[at.length - 1], 1], vRange: [0, 1], reason: 'the tip was not matched; this part lies beyond the last landmark' });
  }
  return out;
}

/** Motifs whose footprint reaches over the target margin, by how much, in rest-plane mm. */
function findClipped(recipe, map) {
  const ref = recipe.reference, reference = { map: new RestMap(ref.form, ref.outline, ref.stem, ref.kind), warp: makeWarp(ref.warp) };
  const rim = [];
  for (const s of [1, -1]) for (let i = 0; i <= 1500; i++) { map.eval(i / 1500, s, s); rim.push([map.x, map.y, s]); }
  const toRim = (x, y) => {
    let best = Infinity;
    for (let i = 1; i < rim.length; i++) {
      const a = rim[i - 1], b = rim[i];
      if (a[2] !== b[2]) continue;
      const dx = b[0] - a[0], dy = b[1] - a[1], L = dx * dx + dy * dy, t = L ? Math.max(0, Math.min(1, ((x - a[0]) * dx + (y - a[1]) * dy) / L)) : 0;
      best = Math.min(best, (x - a[0] - t * dx) ** 2 + (y - a[1] - t * dy) ** 2);
    }
    return Math.sqrt(best);
  };
  const out = [];
  for (const layer of recipe.layers) {
    const { curves, network } = layerCurves(layer, reference, map);
    for (const c of network?.clipped ?? []) out.push({ layer: layer.id, ...c });
    for (const c of curves) {
      let worst = 0, off = false;
      for (let i = 0; i < c.n; i++) {
        const x = c.x[i], y = c.y[i], half = curveWidth(c, c.s[i]) / 2, inside = map.locate(x, y) !== null;
        const p = { n: 1, addresses: [1, 0], x: [x], y: [y] };
        if (inside && (baseProtection(p, map.stemHalf).b[0] === 0 || (layer.type === 'veins' && pathHeight(c, c.s[i]) === 0))) continue; // no relief here
        const over = half + (inside ? -1 : 1) * toRim(x, y);
        if (over > worst) { worst = over; off = !inside; }
      }
      if (worst > 1e-6) out.push({ layer: layer.id, motifId: c.id, reason: off ? 'runs off the new leaf and is cut at its margin' : 'reaches over the margin of the new leaf and is cut there', amount: worst, units: 'mm' });
    }
  }
  return out;
}
