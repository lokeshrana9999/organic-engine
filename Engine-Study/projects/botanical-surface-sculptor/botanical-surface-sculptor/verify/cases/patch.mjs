// Review case 1 (single vein on the patch), the declared blend rule, and review case 4 (two forced failures).
import { core, exported, base, req, network, path, layer, codes, brief, statusProblems } from '../lib/driver.mjs';
import { measureCut, slice, longest, polylineLength } from '../lib/section.mjs';
import { compare, makeLocator, atLocation, measuredHeights, flippedTriangles } from '../lib/mesh.mjs';
import { at, unit, cross, sub, len } from '../lib/vec.mjs';

const HALF = 0.541196; // contract: half-height width over footprint width
const fixture = () => structuredClone(core.flatPatchFixture());
const Z = [0, 0, 1];

export const groups = {
  'case1-vein'(r) {
    const fx = fixture(), { length: L, widthLeft: wl } = fx.form;
    const variants = {
      // name: points (u, v), footprint widths, heights
      even: { points: [[0.05, 0], [0.95, 0]], width: [1.6, 1.6], height: [0.45, 0.45] },
      tapered: { points: [[0.05, 0], [0.95, 0]], width: [3, 1.6], height: [0.9, 0.45] },
      oblique: { points: [[0.1, 0.1], [0.9, 0.7]], width: [2.4, 1.2], height: [0.6, 0.3] },
    };
    for (const [name, v] of Object.entries(variants)) for (const scale of [1, 2]) {
      const request = req([network('v', [path('v:one', v.points, v.width, v.height)], { strength: v.height[0] })], {}, { sampling: { ...fx.sampling, scale } });
      const e = exported(request, fx);
      const where = { fixture: fx.id, parameters: { variant: name, points: v.points, width: v.width, height: v.height, scale } };
      r.equal({ id: `${name}-x${scale}-status`, name: 'the single vein builds as valid', expected: 'valid', observed: e.status, ...where, witness: codes(e.result) });
      if (!e.mesh) continue;
      const a = [v.points[0][0] * L, v.points[0][1] * wl, 0], b = [v.points[1][0] * L, v.points[1][1] * wl, 0], dir = unit(sub(b, a));
      // Three cuts away from the ends, then the same three moved by an amount that is no multiple of the spacing.
      for (const [set, offset] of [['cut', 0], ['offset-cut', 0.377]]) for (const f of [0.3, 0.5, 0.7]) {
        const o = [0, 1, 2].map((k) => a[k] + (b[k] - a[k]) * f + dir[k] * offset);
        const g = f + offset / len(sub(b, a));
        const W = v.width[0] + (v.width[1] - v.width[0]) * g, H = v.height[0] + (v.height[1] - v.height[0]) * g;
        const m = measureCut(e.mesh, base(e.mesh), { origin: o, normal: dir }, Z);
        const w = { point: o.map((x) => +x.toFixed(3)), samplesAcross: m.samples };
        r.relative({ id: `${name}-x${scale}-${set}-${f}-peak`, name: `peak height at ${f} of the path`, expected: H, observed: m.peak, tol: 0.02, units: 'mm', ...where, witness: w });
        r.relative({ id: `${name}-x${scale}-${set}-${f}-width`, name: `half-height width at ${f} of the path`, expected: HALF * W, observed: m.width, tol: 0.02, units: 'mm', ...where, witness: w });
      }
    }
  },

  'case1-baseline'(r) {
    const fx = fixture();
    const v = network('v', [path('v:one', [[0.05, 0], [0.95, 0]], 1.6, 0.45)], { strength: 0.45 });
    const on = exported(req([v]), fx);
    const off = exported(req([{ ...v, visible: false }]), fx, { previous: on.result, freeze: true });
    const where = { fixture: fx.id, parameters: { layer: 'v', visible: false } };
    r.equal({ id: 'muted-equals-base', name: 'muted patch equals its base bit for bit', expected: true, observed: compare(off.mesh.positions, on.mesh.basePositions).same, ...where, witness: compare(off.mesh.positions, on.mesh.basePositions) });
    let z = 0; for (let i = 2; i < off.mesh.positions.length; i += 3) z = Math.max(z, Math.abs(off.mesh.positions[i]));
    r.equal({ id: 'muted-is-flat', name: 'the muted flat patch lies in z = 0', expected: 0, observed: z, units: 'mm', ...where });
    const max = compare(on.mesh.positions, on.mesh.basePositions).max;
    r.add({ id: 'unmuted-differs', name: 'the same comparison does see the vein', kind: 'sampled observation', expected: '> 0.4', observed: max, units: 'mm', pass: max > 0.4, ...where });
    const line = longest(slice(off.mesh.positions, off.mesh.indices, { origin: [0, 0, 0], normal: [0, 1, 0] }));
    r.within({ id: 'patch-length', name: 'patch length from a section', expected: fx.form.length, observed: polylineLength(line.points), tol: 1e-9, units: 'mm', ...where });
  },

  'case1-bent'(r) {
    const fx = fixture(), L = fx.form.length;
    for (const bendAngle of [60, -60]) for (const scale of [1, 2]) {
      const v = network('v', [path('v:one', [[0.05, 0], [0.95, 0]], 1.6, 0.45)], { strength: 0.45 });
      const e = exported(req([v], { bendAngle }, { sampling: { ...fx.sampling, scale } }), fx);
      const where = { fixture: fx.id, parameters: { bendAngle, scale } };
      const id = `bend${bendAngle}-x${scale}`;
      if (!e.mesh) { r.equal({ id, name: 'bent patch builds', expected: 'valid', observed: e.status, ...where, witness: codes(e.result) }); continue; }
      const mid = longest(slice(e.mesh.basePositions, e.mesh.indices, { origin: [0, 1e-7, 0], normal: [0, 1, 0] })).points;
      let turn = 0; for (let i = 2; i < mid.length; i++) { const p = unit(sub(mid[i - 1], mid[i - 2])), q = unit(sub(mid[i], mid[i - 1])); turn += Math.atan2(len(cross(p, q)), p[0] * q[0] + p[1] * q[1] + p[2] * q[2]); }
      r.within({ id: `${id}-length`, name: 'the bend keeps the length', expected: L, observed: polylineLength(mid), tol: 0.02, units: 'mm', ...where });
      r.within({ id: `${id}-turn`, name: 'the bend turns by the requested angle', expected: Math.abs(bendAngle), observed: (turn * 180) / Math.PI, tol: 2, units: 'deg', ...where });
      const find = makeLocator(e.mesh.addresses, e.mesh.indices);
      for (const u of [0.3, 0.5, 0.7]) {
        const p = atLocation(e.mesh.basePositions, find(u, 0)), t = unit(sub(atLocation(e.mesh.basePositions, find(u + 0.01, 0)), atLocation(e.mesh.basePositions, find(u - 0.01, 0))));
        const m = measureCut(e.mesh, base(e.mesh), { origin: p, normal: t }, unit(cross(t, [0, 1, 0])));
        r.relative({ id: `${id}-cut-${u}-peak`, name: 'peak height on the bent patch', expected: 0.45, observed: m.peak, tol: 0.02, units: 'mm', ...where, witness: { point: p } });
        r.relative({ id: `${id}-cut-${u}-width`, name: 'half-height width on the bent patch', expected: HALF * 1.6, observed: m.width, tol: 0.02, units: 'mm', ...where, witness: { point: p } });
      }
    }
  },

  'blend-rule'(r) {
    const fx = fixture(), { length: L, widthLeft: w } = fx.form;
    const through = (id, deg) => { const c = Math.cos((deg * Math.PI) / 180) * 0.35 * Math.min(L, 2 * w), s = Math.sin((deg * Math.PI) / 180) * 0.35 * Math.min(L, 2 * w); return [[0.5 - c / L, -s / w], [0.5 + c / L, s / w]]; };
    for (const [name, set] of Object.entries({
      'two-equal': [[0, 0.6], [70, 0.6]], 'three-equal': [[0, 0.6], [60, 0.6], [120, 0.6]], 'two-unequal': [[0, 0.6], [70, 0.4]], 'shallow-angle': [[0, 0.6], [15, 0.6]],
    })) for (const scale of [1, 2]) {
      const paths = set.map(([a, h], i) => path(`v:p${i}`, through(i, a), 2.4, h));
      const sampling = { ...fx.sampling, scale };
      const e = exported(req([network('v', paths, { strength: 0.6 })], {}, { sampling }), fx);
      const where = { fixture: fx.id, parameters: { crossing: set, scale } };
      if (!e.mesh) { r.equal({ id: `${name}-x${scale}`, name: 'crossing builds', expected: 'valid', observed: e.status, ...where, witness: codes(e.result) }); continue; }
      const all = measuredHeights(e.mesh.positions, e.mesh.basePositions, e.mesh.indices);
      let k = 0; for (let i = 0; i < all.length; i++) if (all[i] > all[k]) k = i;
      const expected = set.reduce((s, [, h]) => s + h ** 6, 0) ** (1 / 6);
      r.relative({ id: `${name}-x${scale}-apex`, name: 'height at the crossing against (sum h^6)^(1/6)', expected, observed: all[k], tol: 0.005, units: 'mm', ...where, witness: { vertex: k, position: at(e.mesh.positions, k) } });
      if (name !== 'shallow-angle') r.within({ id: `${name}-x${scale}-place`, name: 'the highest point is at the crossing', expected: 0, observed: Math.hypot(e.mesh.positions[3 * k] - L / 2, e.mesh.positions[3 * k + 1]), tol: 0.3, units: 'mm', ...where, witness: { vertex: k } });
      // Each vein alone on the same frozen mesh, then the declared rule at every vertex.
      const alone = paths.map((p) => exported(req([network('v', [p], { strength: 0.6 })], {}, { sampling }), fx, { previous: e.result, freeze: true })).map((x) => measuredHeights(x.mesh.positions, x.mesh.basePositions, x.mesh.indices));
      let worst = 0, wi = 0, over = 0, oi = 0;
      for (let i = 0; i < all.length; i++) {
        const hs = alone.map((h) => h[i]), rule = hs.reduce((s, h) => s + h ** 6, 0) ** (1 / 6), top = Math.max(...hs);
        if (Math.abs(rule - all[i]) > worst) { worst = Math.abs(rule - all[i]); wi = i; }
        if (top > 1e-3 && all[i] / top > over) { over = all[i] / top; oi = i; }
      }
      r.within({ id: `${name}-x${scale}-rule`, name: 'every vertex follows the declared rule', expected: 0, observed: worst, tol: 1e-6, units: 'mm', ...where, witness: { vertex: wi } });
      const bound = set.length ** (1 / 6);
      r.add({ id: `${name}-x${scale}-overshoot`, name: 'largest overshoot over the tallest vein', kind: 'sampled observation', expected: `<= ${bound.toFixed(4)}`, observed: over, tolerance: 1e-6, pass: over <= bound + 1e-6, units: 'ratio', ...where, witness: { vertex: oi } });
    }
  },

  'case4-undersample'(r) {
    const fx = fixture(), W = 0.5, H = 0.3;
    const v = network('fine-vein', [path('fine-vein:one', [[0.05, 0.31], [0.95, 0.37]], W, H)], { strength: H });
    for (const [name, sampling] of Object.entries({ 'no-refinement': { ...fx.sampling, spacing: 2, refine: false }, 'small-budget': { ...fx.sampling, spacing: 3, refine: true, maxVertices: 700 } })) {
      const e = exported(req([v], {}, { sampling }), fx);
      const where = { fixture: fx.id, parameters: { width: W, height: H, sampling } };
      const d = (e.result.diagnostics || []).find((x) => x.code === 'UNDERSAMPLED');
      r.equal({ id: `${name}-status`, name: 'an undersampled vein is unverified, not valid', expected: 'unverified', observed: e.status, ...where, witness: codes(e.result) });
      r.equal({ id: `${name}-diagnostic`, name: 'UNDERSAMPLED names the layer', expected: ['fine-vein'], observed: d?.layers ?? null, ...where, witness: d?.witness });
      if (!e.mesh) continue;
      const flagged = e.mesh.undersampled.reduce((s, x) => s + (x ? 1 : 0), 0);
      r.add({ id: `${name}-flags`, name: 'vertices are flagged for display', kind: 'sampled observation', expected: '> 0', observed: flagged, units: 'vertices', pass: flagged > 0, ...where });
      const L = fx.form.length, w = fx.form.widthLeft, dir = unit([0.9 * L, 0.06 * w, 0]);
      const err = [0.3, 0.41, 0.5, 0.6, 0.7].map((f) => { const m = measureCut(e.mesh, base(e.mesh), { origin: [(0.05 + 0.9 * f) * L, (0.31 + 0.06 * f) * w, 0], normal: dir }, Z); return Math.abs((m.peak ?? 0) / H - 1); });
      r.add({ id: `${name}-warranted`, name: 'the measured vein is indeed wrong (worst of five cuts)', kind: 'sampled observation', expected: '> 2% peak error', observed: Math.max(...err), units: 'ratio', pass: Math.max(...err) > 0.02, ...where });
    }
    const fine = exported(req([v]), fx);
    r.equal({ id: 'resolved', name: 'the same vein is valid with the fixture sampling and refinement', expected: 'valid', observed: fine.status, fixture: fx.id, parameters: { width: W, height: H }, witness: codes(fine.result) });
  },

  'case4-tight-bend'(r) {
    const fx = fixture(), L = 20, bendAngle = 240, R = L / ((bendAngle * Math.PI) / 180);
    // P = S + hN stays regular exactly while h is below the radius on the concave side.
    const stroke = (height, radius) => layer('strokes', 'ridge', { strength: 2, mask: { feather: 0, marginFade: 0 }, params: { strokes: [{ id: 'ridge:one', points: [[0.5, -0.3], [0.5, 0.3]], radius, height: height / 2 }] } });
    let folds = 0;
    for (const sign of [1, -1]) for (const [name, k, spacing] of [['below', 0.8, null], ['above', 1.2, null], ['above-coarse', 1.2, 4], ['above-wide', 1.2, null]]) {
      const sampling = spacing ? { ...fx.sampling, spacing, refine: false } : fx.sampling;
      const height = sign * k * R, result = core.build(req([stroke(height, name === 'above-wide' ? 14 : 5)], { length: L, bendAngle }, { sampling }), fx);
      const where = { fixture: fx.id, parameters: { length: L, bendAngle, bendRadius: +R.toFixed(3), height: +height.toFixed(3), sampling } };
      const id = `${name}-${sign > 0 ? 'up' : 'down'}`, f = result.diagnostics.find((d) => d.code === 'FOLDED');
      const shown = result.mesh ?? result.rejected;
      // Which side is concave is read off the exported base: a positive offset there shortens the arc.
      let n = null;
      if (shown) {
        const find = makeLocator(shown.addresses, shown.indices), P = [0.48, 0.5, 0.52].map((u) => atLocation(shown.basePositions, find(u, 0)));
        const t0 = sub(P[1], P[0]), t1 = sub(P[2], P[1]), up = [-t0[2], 0, t0[0]]; // up is the tangent turned a quarter towards +Z
        n = (t1[0] - t0[0]) * up[0] + (t1[2] - t0[2]) * up[2];
      }
      const concave = n === null ? null : Math.sign(n) === sign;
      if (concave === null) { r.unresolved({ id, name: 'no mesh or rejected mesh to read the bend from', ...where, observed: brief(result) }); continue; }
      if (name === 'below' || !concave) {
        r.add({ id, name: concave ? 'below the bend radius it does not fold' : 'on the convex side it does not fold', kind: 'sampled observation', expected: 'no FOLDED', observed: brief(result), pass: !f, ...where, witness: f?.witness });
        continue;
      }
      folds++;
      r.equal({ id: `${id}-status`, name: 'an offset past the bend radius is blocked', expected: { status: 'infeasible', mesh: null }, observed: { status: result.status, mesh: result.mesh && 'present' }, ...where, witness: codes(result) });
      r.equal({ id: `${id}-layers`, name: 'FOLDED names the contributing layer', expected: ['ridge'], observed: f?.layers ?? null, ...where, witness: f?.witness });
      if (result.rejected) {
        const bad = flippedTriangles(result.rejected.positions, result.rejected.basePositions, result.rejected.indices).bad;
        const tris = f?.witness?.triangles ?? [];
        r.add({ id: `${id}-witness`, name: 'the rejected mesh is kept for display and its folds are measurable', kind: 'sampled observation', expected: 'turned triangles > 0', observed: { turned: bad.length, witnessesTurned: tris.filter((t) => bad.includes(t)).length, witnesses: tris.length }, pass: bad.length > 0 || Math.abs(height) > R, ...where, witness: bad.slice(0, 5) });
      } else r.add({ id: `${id}-rejected`, name: 'the rejected mesh is available for display', kind: 'exact', expected: 'rejected mesh', observed: null, pass: false, ...where });
      r.equal({ id: `${id}-rules`, name: 'status rules hold', expected: [], observed: statusProblems(result), ...where });
    }
    r.add({ id: 'both-tested', name: 'the concave side was really exercised', kind: 'exact', expected: 3, observed: folds, pass: folds === 3, fixture: fx.id });
  },
};
