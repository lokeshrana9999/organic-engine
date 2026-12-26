// Every library case. Each faulty shape sits next to a good twin that differs as little as possible,
// so the checker cannot pass by being strict everywhere or lenient everywhere.
//
// Odd-looking numbers (0.31, 1.7, 17 degrees) are deliberate: they keep edges of one body off the
// edges of the other, so a crossing is a clean crossing and not a tie.

import { CREATURE_CAPS, NO_CHART, PLANT_CAPS } from '../../src/contract/types.ts';
import type { CheckSubject, Mesh, Vec3 } from '../../src/contract/types.ts';
import { add, cross, dot, mul, sub, unit } from '../support.ts';
import { assemble, bendCurve, box, boxPatches, compact, curvePath, edit, flat, lathe, levelFrame, line, moved, place, profile, rad, sheet, sphere, spherePatch, tube } from './build.ts';
import type { Part, Path, TubeOptions } from './build.ts';
import { claySubject } from './clay.ts';

export interface ExpectedContact { a: string; b: string; state: 'apart' | 'resting' | 'fault' }

export interface Case {
  id: string;
  build(): CheckSubject;
  expect: {
    valid: boolean;
    /** Items that must read 'fail'. Others may fail too. */
    failing?: string[];
    contacts?: ExpectedContact[];
  };
  why: string;
  /** Numbers the shape was drawn to have, proved in truth.test.ts. */
  designed?: { depthMm?: number; gapMm?: number; joinDeg?: number; bandMm?: number; thicknessMm?: number };
}

const cases: Case[] = [];
const good = (id: string, why: string, build: () => CheckSubject, more: Partial<Pick<Case, 'designed'>> & { contacts?: ExpectedContact[] } = {}) =>
  cases.push({ id, build, why, designed: more.designed, expect: { valid: true, contacts: more.contacts } });
const bad = (id: string, failing: string[], why: string, build: () => CheckSubject, more: Partial<Pick<Case, 'designed'>> & { contacts?: ExpectedContact[] } = {}) =>
  cases.push({ id, build, why, designed: more.designed, expect: { valid: false, failing: failing.length ? failing : undefined, contacts: more.contacts } });

const Z: Vec3 = [0, 0, 1], Y: Vec3 = [0, 1, 0];
const pair = (a: string, b: string, state: ExpectedContact['state']): { contacts: ExpectedContact[] } => ({ contacts: [{ a, b, state }] });

// ---------------------------------------------------------------- self-crossing

/** A tube whose centre line makes one loop; `lift` raises the end so the strands miss each other. */
const loop = (lift: number) => assemble([tube('stem', curvePath((v) => {
  const t = (v - 0.5) * 4.6;
  return [4 * ((t * t * t) / 3 - t), 3 * t * t, lift * t];
}), 0.8, { nu: 14, nv: 70 })]);
// The strands meet at t = +-sqrt(3), so they are 2 sqrt(3) lift apart there: 2.77 mm against 1.6 mm of tube.
bad('loop-tube-crossing', ['self-crossing'], 'The tube loops flat and runs through its own side.', () => loop(0));
good('loop-tube-lifted', 'The same loop with its strands 2.77 mm apart, tube 1.6 mm thick.', () => loop(0.8));

/** A leaf bent back over itself. Past 180 degrees the free end dives into the lower half. */
const hairpin = (turn: number, radius = 0.4) => {
  const legs = 4, c = bendCurve(legs, radius, rad(turn)), total = 2 * legs + radius * rad(turn);
  return assemble([sheet('leaf', profile((u) => c(u * total), 3), 0.2, 90, 5)]);
};
bad('sheet-folded-through-itself', ['self-crossing'], 'Bent by 205 degrees, so the free end comes down through the lower half.', () => hairpin(205));
good('sheet-folded-back-clear', 'Bent by exactly 180 degrees; 0.6 mm of air between the halves.', () => hairpin(180));
bad('sheet-folded-flat', ['self-crossing'], 'Halves 0.12 mm apart but 0.2 mm thick, lying parallel inside each other.', () => hairpin(180, 0.06));

/** A leaf rolled up; the wall is 0.2 mm, `gap` is the air between turns. */
const curl = (gap: number) => {
  const pitch = 0.2 + gap, turns = 2.6, r0 = 1.5, a = (u: number) => u * turns * 2 * Math.PI, k = pitch / (2 * Math.PI);
  return assemble([sheet('leaf', profile((u) => {
    const t = a(u), r = r0 + k * t, d = Math.sqrt(k * k + r * r);
    return { x: r * Math.cos(t), y: r * Math.sin(t), dx: (k * Math.cos(t) - r * Math.sin(t)) / d, dy: (k * Math.sin(t) + r * Math.cos(t)) / d };
  }, 4), 0.2, 131, 4)]);
};
good('leaf-curled-tight', 'Rolled 2.6 turns with about 0.1 mm of air between turns: close, but legal.', () => curl(0.1));
bad('leaf-curled-into-itself', ['self-crossing'], 'The same roll wound 0.05 mm tighter than its own thickness.', () => curl(-0.05));

const clayWhy = 'Clay groove on the transfer sleeve, strength ';
good('clay-sleeve-0.3', `${clayWhy}0.3: a deep dent that stays inside.`, () => claySubject(0.3));
for (const s of [0.5, 0.8, 1.1, 1.4]) bad(`clay-sleeve-${s}`, ['self-crossing'], `${clayWhy}${s}: the dent comes out through the far wall. The prototype said ok.`, () => claySubject(s));

// ---------------------------------------------------------------- folds and relief

/** A channel of radius 2 mm with a ridge of relief along its floor, growing towards the channel's axis. */
const R = 2;
const channel = (height: number) => {
  const half = rad(70), wave = (x: number) => Math.cos(Math.PI * (x - 0.5)) ** 2;
  return assemble([sheet('petal', (u, v) => {
    const a = (u - 0.5) * 2 * half;
    return { p: [(R + 0.15) * Math.sin(a), (v - 0.5) * 6, -(R + 0.15) * Math.cos(a)], n: [-Math.sin(a), 0, Math.cos(a)] };
  }, 0.3, 40, 24, { relief: (u, v) => height * wave(u) * wave(v), bend: () => 1 / R })]);
};
const turnedTop = (s: CheckSubject) => {
  // Normals from the mesh's own triangles, and no relief declared: a solver hiding its own fold.
  return edit(s, (m) => {
    const N = new Float64Array(m.positions.length);
    const at = (i: number): Vec3 => [m.positions[3 * i], m.positions[3 * i + 1], m.positions[3 * i + 2]];
    for (let t = 0; t < m.indices.length; t += 3) {
      const [a, b, c] = [m.indices[t], m.indices[t + 1], m.indices[t + 2]], n = cross(sub(at(b), at(a)), sub(at(c), at(a)));
      for (const i of [a, b, c]) for (let k = 0; k < 3; k++) N[3 * i + k] += n[k];
    }
    for (let i = 0; i < N.length; i += 3) { const n = unit([N[i], N[i + 1], N[i + 2]]); N[i] = n[0]; N[i + 1] = n[1]; N[i + 2] = n[2]; }
    return { surfaceNormals: N, relief: new Float64Array(m.relief.length), bend: new Float64Array(m.bend.length) };
  });
};
bad('relief-past-bend-radius', ['fold'], 'Relief of 2.4 mm in a channel of radius 2 mm goes past the centre and turns over.', () => channel(1.2 * R));
bad('relief-just-past-bend-radius', ['fold'], 'Relief of 2.1 mm against a bend radius of 2 mm.', () => channel(1.05 * R));
good('relief-below-bend-radius', 'The same ridge at half the bend radius.', () => channel(0.5 * R));
good('relief-near-bend-radius', 'Relief at 90% of the bend radius: tight, not folded.', () => channel(0.9 * R));
bad('normals-that-lie', ['self-crossing'], 'The folded channel again, but its normals follow the fold and no relief is declared, so only its shape gives it away.', () => turnedTop(channel(1.2 * R)));
good('normals-from-mesh-honest', 'Normals taken from the mesh in the same way on the channel that is not folded.', () => turnedTop(channel(0.5 * R)));

good('tall-relief-on-outside', 'Relief of twice the radius on the outside of a tube, where nothing bends towards it.', () => {
  const p = lathe('stem', () => 1, 0, 8, { nu: 32, nv: 48 });
  p.patches[0] = { ...p.patches[0], relief: (u, v) => 2 * (Math.sin(Math.PI * v) * Math.sin(Math.PI * u)) ** 4 };
  return assemble([p]);
});

/** A leaf in straight pleats, `cells` rows of triangles to a wall. */
const pleated = (deg: number, cells: number) => {
  const half = rad(deg) / 2, w = 3 * Math.sin(half), h = 3 * Math.cos(half), n = 8, t = 0.1 / Math.sin(half);
  return assemble([sheet('leaf', (u, v) => {
    const q = u * n, k = Math.min(n - 1, Math.floor(q + 1e-9)), f = q - k, up = k % 2 === 0;
    return { p: [q * w, (v - 0.5) * 8, (up ? f : 1 - f) * h], n: [0, 0, 1] };
  }, t, n * cells, 4)]);
};
// The normals given above point straight up, which every wall still faces; the pleats are shape, not a fold.
good('pleats-40-coarse', 'Pleats meeting at 40 degrees with one row of triangles to a wall.', () => pleated(40, 1));
good('pleats-40-fine', 'The same pleats with four rows to a wall.', () => pleated(40, 4));

/** Round bumps in both directions on a stem of radius 10 mm, as high above and below it as 0.55 of their spacing. */
const bumpy = (per: number) => {
  const n = 6, wave = (20 * Math.PI) / n, rows = 6, L = rows * wave, high = 0.55 * wave, p = lathe('stem', () => 10, 0, L, { nu: n * per, nv: rows * per });
  p.patches[0] = { ...p.patches[0], relief: (u, v) => high * Math.cos(2 * Math.PI * n * u) * Math.cos(2 * Math.PI * rows * v + 1) * Math.sin(Math.PI * v) ** 2, bend: (u, v) => (Math.cos(2 * Math.PI * n * u) * Math.cos(2 * Math.PI * rows * v + 1) < 0 ? 0.1 : 0) };
  return assemble([p]);
};
for (const per of [3, 4, 5, 7]) good(`steep-bumps-${per}-edges`, `Bumps 5.8 mm high and 10.5 mm apart, ${per} edges to each. Every triangle still faces away from the axis.`, () => bumpy(per));

const leaf = (nu = 12, nv = 8) => assemble([sheet('leaf', flat([0, 0, 0], 12, 8), 0.4, nu, nv)]);
const vertexAt = (m: Mesh, chart: number, u: number, v: number): number => {
  for (let i = 0; i < m.vertexChart.length; i++) if (m.vertexChart[i] === chart && Math.abs(m.uv[2 * i] - u) < 1e-9 && Math.abs(m.uv[2 * i + 1] - v) < 1e-9) return i;
  throw new Error('no such vertex');
};
/** Moves one vertex of a 1 mm grid sideways; past its neighbours the triangles turn over. */
const dragged = (mm: number): CheckSubject => {
  const s = edit(leaf(), (m) => { const i = vertexAt(m, 0, 0.5, 0.5); m.positions[3 * i] += mm; m.positions[3 * i + 1] += mm * 0.3; });
  return { ...s, resolve: undefined }; // the vertex no longer sits at its address, which is not the point here
};
bad('vertex-dragged-over-neighbours', ['fold'], 'One vertex pulled 1.6 mm across a 1 mm grid, turning triangles over in their own plane.', () => dragged(1.6));
good('vertex-dragged-a-little', 'The same vertex pulled 0.3 mm; every triangle still faces up.', () => dragged(0.3));

// ---------------------------------------------------------------- contact between parts

const slab = () => box('base', [0, 0, 0], [6, 6, 2]);
/** A block standing on the slab, turned so no edges line up; its underside is `depth` below the slab's top. */
const standing = (depth: number, declared: boolean) => assemble(
  [slab(), moved(box('block', [0, 0, 0], [3, 2, 2]), Z, rad(17), [0.31, 0.17, 2 - depth])],
  { contacts: declared ? [{ a: 'base', b: 'block' }] : [] },
);
bad('blocks-overlap-0.05', ['penetration'], 'A declared contact 0.05 mm deep is past the 0.02 mm mark.', () => standing(0.05, true), { ...pair('base', 'block', 'fault'), designed: { depthMm: 0.05 } });
good('blocks-resting-0.015', 'The same pair 0.015 mm deep counts as resting.', () => standing(0.015, true), { ...pair('base', 'block', 'resting'), designed: { depthMm: 0.015 } });
good('blocks-resting-0', 'Faces exactly on each other, declared.', () => standing(0, true), { ...pair('base', 'block', 'resting'), designed: { depthMm: 0 } });
bad('blocks-touching-undeclared', ['penetration'], 'The resting pair without its declaration.', () => standing(0.015, false), { ...pair('base', 'block', 'fault'), designed: { depthMm: 0.015 } });
bad('blocks-flush-undeclared', ['penetration'], 'Faces exactly on each other with no declaration: undeclared parts must stay apart.', () => standing(0, false), { ...pair('base', 'block', 'fault'), designed: { depthMm: 0, gapMm: 0 } });
good('blocks-apart-undeclared', 'The same pair with 0.05 mm of air needs no declaration.', () => standing(-0.05, false), { ...pair('base', 'block', 'apart'), designed: { gapMm: 0.05 } });

const ball = (depth: number) => assemble([slab(), sphere('ball', [0.31, 0.17, 2.5 - depth], 1.5)], { contacts: [{ a: 'ball', b: 'base' }] });
bad('ball-sunk-0.05', ['penetration'], 'A ball whose lowest point is 0.05 mm inside the slab; no slab vertex is anywhere near.', () => ball(0.05), { ...pair('ball', 'base', 'fault'), designed: { depthMm: 0.05 } });
good('ball-resting-0.015', 'The same ball 0.015 mm deep.', () => ball(0.015), { ...pair('ball', 'base', 'resting'), designed: { depthMm: 0.015 } });

/** A block balanced on one long edge, where its normals are at 45 degrees to the slab's. */
const onEdge = (depth: number) => assemble([slab(), moved(box('block', [0, 0, 0], [2, 3.3, 2]), Y, rad(45), [0.31, 0.17, 1 + Math.SQRT2 - depth])], { contacts: [{ a: 'base', b: 'block' }] });
bad('edge-sunk-0.05', ['penetration'], 'A block standing on its edge, 0.05 mm into the slab.', () => onEdge(0.05), { ...pair('base', 'block', 'fault'), designed: { depthMm: 0.05 } });
good('edge-resting-0.015', 'The same block standing on its edge, 0.015 mm deep.', () => onEdge(0.015), { ...pair('base', 'block', 'resting'), designed: { depthMm: 0.015 } });

const inBox = (at: Vec3, hollow: boolean) => {
  const pod: Part = { name: 'pod', kind: 'bulk', closed: true, patches: [...boxPatches([0, 0, 0], [6, 6, 6]), ...(hollow ? boxPatches([0, 0, 0], [4, 4, 4], 4, 'in-', true) : [])] };
  return assemble([pod, sphere('seed', at, 1)]);
};
bad('body-swallowed', ['penetration'], 'A seed wholly inside a solid pod: no triangles cross at all.', () => inBox([0.1, 0.2, 0.3], false), pair('pod', 'seed', 'fault'));
good('body-beside', 'The same seed outside the pod.', () => inBox([4.6, 0.2, 0.3], false), pair('pod', 'seed', 'apart'));
good('body-in-hollow', 'The same seed at the same place, but the pod has a cavity 4 mm wide around it.', () => inBox([0.1, 0.2, 0.3], true), pair('pod', 'seed', 'apart'));
bad('body-twice-in-one-place', ['penetration'], 'Two identical bodies at the same place: every face coincides and none crosses.', () => assemble([box('one', [0, 0, 0], [3, 3, 3]), box('two', [0, 0, 0], [3, 3, 3])]), pair('one', 'two', 'fault'));
bad('body-twice-declared', ['penetration'], 'The same two bodies with a declared contact. Coinciding faces look the same way, so this is overlap, not rest.', () => assemble([box('one', [0, 0, 0], [3, 3, 3]), box('two', [0, 0, 0], [3, 3, 3])], { contacts: [{ a: 'one', b: 'two' }] }), pair('one', 'two', 'fault'));

const bars = (z: number) => assemble([box('along', [0, 0, 0], [10, 1, 1], 1), moved(box('across', [0, 0, 0], [10, 1, 1], 1), Z, rad(77), [0.13, 0.07, z])], { contacts: [{ a: 'along', b: 'across' }] });
bad('bars-crossing', ['penetration'], 'Two bars through each other with no vertex of either inside the other.', () => bars(0.4), pair('along', 'across', 'fault'));
/** A thorn 10 mm long standing on its tip. */
const onTip = (depth: number) => assemble([slab(), moved(lathe('thorn', (z) => z * Math.tan(rad(5)), 0, 10, { nu: 12, nv: 10, capA: false }), Y, 0.05, [0.113, 0.071, 1 - depth])], { contacts: [{ a: 'base', b: 'thorn' }] });
good('thorn-on-its-tip', 'A slender thorn point down, its tip 0.015 mm in. Its flanks stand sideways to the slab, which is no fault.', () => onTip(0.015), { ...pair('base', 'thorn', 'resting'), designed: { depthMm: 0.015 } });
bad('thorn-sunk-0.05', ['penetration'], 'The same thorn 0.05 mm in.', () => onTip(0.05), { ...pair('base', 'thorn', 'fault'), designed: { depthMm: 0.05 } });

good('bars-stacked', 'The same bars laid one on the other, 0.01 mm deep.', () => bars(0.99), { ...pair('along', 'across', 'resting'), designed: { depthMm: 0.01 } });

/** The same bars, each turned to lie on an edge, so that one ridge crosses the other at 77 degrees. */
const ridges = (depth: number) => assemble([
  moved(box('along', [0, 0, 0], [10, 1, 1], 1), [1, 0, 0], rad(45), [0, 0, 0]),
  moved(moved(box('across', [0, 0, 0], [10, 1, 1], 1), [1, 0, 0], rad(45), [0, 0, 0]), Z, rad(77), [0.13, 0.07, Math.SQRT2 - depth]),
], { contacts: [{ a: 'along', b: 'across' }] });
good('ridges-crossed-0.015', 'Edge laid across edge, 0.015 mm deep. One flank of each looks the same way as a flank of the other, which is no fault.', () => ridges(0.015), pair('along', 'across', 'resting'));
bad('ridges-crossed-0.1', ['penetration'], 'The same two edges 0.1 mm deep.', () => ridges(0.1), pair('along', 'across', 'fault'));

const pierced = (x: number) => assemble([sheet('leaf', flat([0, 0, 0], 10, 10), 0.2, 6, 6), tube('stem', line([x + 0.31, 0.17, -4.1], [x + 0.63, 0.41, 3.9]), 0.7, { nv: 6 })]);
bad('tube-through-sheet', ['penetration'], 'A stem straight through a leaf, away from all of the leaf\'s vertices.', () => pierced(0), pair('leaf', 'stem', 'fault'));
good('tube-beside-sheet', 'The same stem past the leaf\'s edge.', () => pierced(6.5), pair('leaf', 'stem', 'apart'));

const twoSheets = (t: Vec3, declared = false) => assemble([sheet('lower', flat([0, 0, 0], 6, 4), 0.2, 6, 4), sheet('upper', flat(t, 6, 4), 0.2, 6, 4)], { contacts: declared ? [{ a: 'lower', b: 'upper' }] : [] });
bad('coplanar-sheets-overlap', ['penetration'], 'Two leaves in one plane covering part of each other; their faces coincide instead of crossing.', () => twoSheets([2.3, 1.1, 0]), pair('lower', 'upper', 'fault'));
good('coplanar-sheets-side-by-side', 'The same leaves in one plane, side by side.', () => twoSheets([6.5, 1.1, 0]), { ...pair('lower', 'upper', 'apart'), designed: { gapMm: 0.5 } });
good('sheets-stacked', 'One leaf lying on the other, 0.01 mm deep.', () => twoSheets([2.3, 1.1, 0.19], true), { ...pair('lower', 'upper', 'resting'), designed: { depthMm: 0.01 } });

/** A leaf wrapped over a round branch of radius 5. `sink` is how much too small the leaf's inside is. */
const onBranch = (sink: number, contacts = [{ a: 'branch', b: 'leaf' }]) => {
  const r = 5 - sink + 0.15;
  return assemble([
    tube('branch', line([0, -10, 0], [0, 10, 0]), 5, { nu: 64, nv: 10 }),
    sheet('leaf', (u, v) => { const a = (u - 0.5) * rad(100); return { p: [r * Math.sin(a), 0.37 + (v - 0.5) * 8, r * Math.cos(a)], n: [Math.sin(a), 0, Math.cos(a)] }; }, 0.3, 20, 9),
  ], { contacts });
};
// Facets of the leaf dip at most 5 (1 - cos 2.5 deg) = 0.0048 mm inside the round branch.
good('leaf-wrapped-on-branch', 'Leaf and branch are the same circle with different facets, so hundreds of triangles interleave by under 0.005 mm.', () => onBranch(0), pair('branch', 'leaf', 'resting'));
bad('leaf-wrapped-too-tight', ['penetration'], 'The same leaf 0.05 mm too small for the branch.', () => onBranch(0.05), pair('branch', 'leaf', 'fault'));
bad('leaf-wrapped-undeclared', ['penetration'], 'The same resting leaf with no declaration.', () => onBranch(0, []), pair('branch', 'leaf', 'fault'));

const flatOnBranch = (depth: number) => assemble([
  tube('branch', line([0, -10, 0], [0, 10, 0]), 5, { nu: 12, nv: 10 }), sheet('leaf', flat([0.31, 0.37, 5.15 - depth], 6, 8), 0.3, 7, 9),
], { contacts: [{ a: 'branch', b: 'leaf' }] });
good('flat-leaf-on-coarse-branch', 'A flat leaf along the top edge of a 12-sided branch.', () => flatOnBranch(0.015), { ...pair('branch', 'leaf', 'resting'), designed: { depthMm: 0.015 } });
bad('flat-leaf-in-coarse-branch', ['penetration'], 'The same leaf 0.05 mm deep.', () => flatOnBranch(0.05), { ...pair('branch', 'leaf', 'fault'), designed: { depthMm: 0.05 } });

bad('one-bad-pair-among-good', ['penetration'], 'Three parts: a declared rest, a pair apart, and one pair 0.05 mm deep. Only the last is a fault.', () => assemble([
  slab(), moved(box('left', [0, 0, 0], [1.5, 2, 2]), Z, rad(9), [-1.6, 0.17, 1.99]), moved(box('right', [0, 0, 0], [1.5, 2, 2]), Z, rad(9), [1.6, 0.17, 1.95]),
], { contacts: [{ a: 'base', b: 'left' }, { a: 'base', b: 'right' }] }), { contacts: [{ a: 'base', b: 'left', state: 'resting' }, { a: 'base', b: 'right', state: 'fault' }, { a: 'left', b: 'right', state: 'apart' }] });

// ---------------------------------------------------------------- topology

const brick = () => assemble([box('brick', [0, 0, 0], [3, 4, 5], 3)]);
const without = (s: CheckSubject, t: number) => edit(s, (m) => ({
  indices: m.indices.filter((_, i) => ((i / 3) | 0) !== t), trianglePart: m.trianglePart.filter((_, i) => i !== t),
}));
good('brick', 'A plain closed box, the twin of the topology faults below.', brick);
bad('hole-in-closed-part', ['topology'], 'The brick with one triangle missing.', () => without(brick(), 20));
good('open-part-with-hole', 'The same missing triangle in a part that does not claim to be closed.', () => {
  const s = without(brick(), 20);
  return { ...s, mesh: { ...s.mesh, parts: s.mesh.parts.map((p) => ({ ...p, closed: false })) } };
});
const flipTriangle = (m: Mesh, t: number) => { const i = m.indices[3 * t + 1]; m.indices[3 * t + 1] = m.indices[3 * t + 2]; m.indices[3 * t + 2] = i; };
bad('triangle-inside-out', ['topology', 'fold'], 'One triangle of the brick wound the wrong way.', () => edit(brick(), (m) => flipTriangle(m, 20)));
bad('part-inside-out', ['topology'], 'Every triangle wound the wrong way while the normals point out: the volume is negative.', () => edit(brick(), (m) => { for (let t = 0; t < m.trianglePart.length; t++) flipTriangle(m, t); }));
bad('part-and-normals-inside-out', ['topology'], 'Winding and normals both reversed, so they agree; only the volume gives it away.', () => edit(brick(), (m) => {
  for (let t = 0; t < m.trianglePart.length; t++) flipTriangle(m, t);
  for (let i = 0; i < m.surfaceNormals.length; i++) m.surfaceNormals[i] *= -1;
}));

const twoBricks = (d: number) => assemble([{ name: 'bricks', kind: 'bulk', closed: true, patches: [...boxPatches([0, 0, 0], [2, 2, 2], 2, 'a-'), ...boxPatches([2 + d, 2 + d, 0], [2, 2, 2], 2, 'b-')] }]);
bad('edge-with-four-faces', ['topology'], 'Two blocks of one part meeting along a single shared edge.', () => twoBricks(0));
good('two-blocks-one-part', 'The same blocks 0.5 mm apart: one part may have two pieces.', () => twoBricks(0.5));

/** Adds copies of existing vertices, moved. */
const withVertices = (m: Mesh, extra: { like: number; p: Vec3; uv: [number, number] }[]): Partial<Mesh> => {
  const n = m.pointId.length, more = <T extends Uint16Array | Float64Array>(a: T, k = 1): number[] => extra.flatMap((e) => Array.from({ length: k }, (_, c) => a[k * e.like + c]));
  return {
    positions: Float64Array.from([...m.positions, ...extra.flatMap((e) => [...e.p])]), uv: Float64Array.from([...m.uv, ...extra.flatMap((e) => e.uv)]),
    vertexPart: Uint16Array.from([...m.vertexPart, ...more(m.vertexPart)]), vertexChart: Uint16Array.from([...m.vertexChart, ...more(m.vertexChart)]),
    pointId: Uint32Array.from([...m.pointId, ...extra.map((_, i) => n + i)]), surfaceNormals: Float64Array.from([...m.surfaceNormals, ...more(m.surfaceNormals, 3)]),
    relief: Float64Array.from([...m.relief, ...more(m.relief)]), bend: Float64Array.from([...m.bend, ...more(m.bend)]),
  };
};
bad('fin-on-an-edge', ['topology'], 'A stray triangle hanging off one edge of the brick, so that edge has three faces.', () => edit(brick(), (m) => {
  const a = m.indices[60], b = m.indices[61], n = m.pointId.length;
  const p = add([m.positions[3 * a], m.positions[3 * a + 1], m.positions[3 * a + 2]], [m.surfaceNormals[3 * a], m.surfaceNormals[3 * a + 1], m.surfaceNormals[3 * a + 2]]);
  return { ...withVertices(m, [{ like: a, p, uv: [m.uv[2 * a], m.uv[2 * a + 1]] }]), indices: Uint32Array.from([...m.indices, a, b, n]), trianglePart: Uint16Array.from([...m.trianglePart, 0]) };
}));

/** Splits the diagonal of one grid cell of the leaf. With `sliver`, one side is left whole and an empty triangle fills the gap. */
const splitEdge = (sliver: boolean) => edit(leaf(), (m) => {
  const u = 6 / 12, v = 4 / 8, a = vertexAt(m, 0, u, v), b = vertexAt(m, 0, 7 / 12, 5 / 8), c = vertexAt(m, 0, 7 / 12, v), d = vertexAt(m, 0, u, 5 / 8), n = m.pointId.length;
  const p: Vec3 = [(m.positions[3 * a] + m.positions[3 * b]) / 2, (m.positions[3 * a + 1] + m.positions[3 * b + 1]) / 2, m.positions[3 * a + 2]];
  const cell = new Set([a, b, c, d]), keep: number[] = [];
  for (let t = 0; t < m.indices.length; t += 3) { const x = [...m.indices.subarray(t, t + 3)]; if (!x.every((i) => cell.has(i))) keep.push(t / 3); }
  // The lower triangle a,c,b is always split; the upper a,b,d only in the good twin.
  const added = [a, c, n, c, b, n, ...(sliver ? [a, b, d, a, n, b] : [n, b, d, a, n, d])];
  return {
    ...withVertices(m, [{ like: a, p, uv: [(u + 7 / 12) / 2, (v + 5 / 8) / 2] }]),
    indices: Uint32Array.from([...keep.flatMap((t) => [...m.indices.subarray(3 * t, 3 * t + 3)]), ...added]),
    trianglePart: new Uint16Array(keep.length + added.length / 3),
  };
});
bad('sliver-without-area', ['topology'], 'Three corners on one line: every edge still has two faces, but the triangle has no area.', () => splitEdge(true));
good('edge-split-cleanly', 'The same edge split on both sides, leaving no sliver.', () => splitEdge(false));
bad('triangle-with-a-corner-twice', ['topology'], 'A triangle that names the same vertex twice.', () => edit(brick(), (m) => ({ indices: Uint32Array.from([...m.indices, 5, 5, 6]), trianglePart: Uint16Array.from([...m.trianglePart, 0]) })));
good('needle-triangles', 'Triangles 40 mm long and 0.2 mm wide are ugly, not broken.', () => assemble([box('wire', [0, 0, 0], [40, 0.2, 0.2], 1)]));

bad('nan-vertex', ['topology'], 'One coordinate is NaN.', () => edit(brick(), (m) => { m.positions[31] = NaN; }));
bad('infinite-vertex', ['topology'], 'One coordinate is infinite.', () => edit(brick(), (m) => { m.positions[31] = Infinity; }));
bad('index-out-of-range', ['topology'], 'One corner names a vertex just past the end.', () => edit(brick(), (m) => { m.indices[40] = m.pointId.length; }));

const pipe = (nv = 20) => assemble([tube('stem', line([0, 0, 0], [12, 0, 0]), 1.5, { nu: 12, nv })]);
/** Replaces each seam twin by its partner in the same chart, so the seam has no duplicates. */
const seamless = (s: CheckSubject) => edit(s, (m) => {
  const first = new Map<string, number>(), key = (i: number) => `${m.vertexChart[i]}:${m.pointId[i]}`;
  for (let i = 0; i < m.pointId.length; i++) if (!first.has(key(i))) first.set(key(i), i);
  for (let k = 0; k < m.indices.length; k++) m.indices[k] = first.get(key(m.indices[k]))!;
  return compact(m);
});
good('seam-with-twins', 'A tube whose uv seam has two vertices per place, sharing a pointId.', () => pipe());
good('seam-without-twins', 'The same tube with one vertex per place on the seam.', () => seamless(pipe()));
bad('seam-point-id-missing', ['topology'], 'One seam vertex has its own pointId, which opens the tube there.', () => edit(pipe(), (m) => { m.pointId[vertexAt(m, 0, 1, 0.5)] = m.pointId.length; }));
bad('point-id-joins-far-places', ['topology'], 'A seam vertex carries the pointId of its neighbour 0.6 mm further along.', () => edit(pipe(), (m) => { m.pointId[vertexAt(m, 0, 1, 0.5)] = m.pointId[vertexAt(m, 0, 0, 0.55)]; }));

// ---------------------------------------------------------------- joins

const JOIN = [{ a: 'lower', b: 'upper', radius: 2 }];
type Density = 'fine' | 'coarse';
const grid = (d: Density): TubeOptions => (d === 'fine' ? { nu: 32, nv: 40 } : { nu: 10, nv: 5 });

/** Two halves of one bend of radius 10 mm. Nothing is wrong with it at any density. */
const elbow = (d: Density) => {
  const arc = (from: number): Path => (v) => { const a = from + v; return levelFrame([10 * Math.sin(a), 10 * (1 - Math.cos(a)), 0], [Math.cos(a), Math.sin(a), 0]); };
  return assemble([tube('lower', arc(-1), 2, { ...grid(d), capB: false }), tube('upper', arc(0), 2, { ...grid(d), capA: false })], { joins: JOIN });
};

/** Two straight tubes meeting at an angle. Both end on the plane halfway between them, so they share a ring. */
const mitre = (deg: number, d: Density) => {
  const r = 2, L = 9, half = rad(deg) / 2, m: Vec3 = [Math.cos(half), Math.sin(half), 0], { nu, nv } = grid(d) as { nu: number; nv: number };
  const ring = (u: number): Vec3 => [0, r * Math.cos(2 * Math.PI * u), r * Math.sin(2 * Math.PI * u)];
  const mirror = (p: Vec3): Vec3 => sub(p, mul(m, 2 * dot(p, m)));
  const side = (u: number, v: number): Vec3 => { const c = ring(u); return [-L + v * (L - c[1] * Math.tan(half)), c[1], c[2]]; };
  const cap = (u: number, w: number): Vec3 => add([-L, 0, 0], mul(ring(u), w));
  const periodic = [true, false] as const;
  return assemble([
    { name: 'lower', kind: 'tube', closed: true, patches: [
      { chart: 'side', periodic, S: side, N: (u) => mul(ring(u), 1 / r), flip: false, nu, nv }, { chart: 'start', periodic, S: cap, N: () => [-1, 0, 0], flip: false, nu, nv: 2 }] },
    { name: 'upper', kind: 'tube', closed: true, patches: [
      { chart: 'side', periodic, S: (u, v) => mirror(side(u, 1 - v)), N: (u) => mirror(mul(ring(u), 1 / r)), flip: false, nu, nv }, { chart: 'end', periodic, S: (u, w) => mirror(cap(u, w)), N: () => mirror([-1, 0, 0]), flip: true, nu, nv: 2 }] },
  ], { joins: JOIN });
};

/** A turned shape with a curved outline; `deg` is the kink where the halves meet. Positive bulges, negative pinches. */
const outline = (deg: number, d: Density) => {
  const k = Math.tan(rad(Math.abs(deg)) / 2), s = deg < 0 ? 1 : -1, r = (z: number) => 2 + s * (k * Math.abs(z) + (z * z) / 20);
  return assemble([lathe('lower', r, -4, 0, { ...grid(d), capB: false }), lathe('upper', r, 0, 4, { ...grid(d), capA: false })], { joins: JOIN });
};

for (const d of ['fine', 'coarse'] as const) {
  const rows = d === 'fine' ? 'fine mesh' : 'coarse mesh, where neighbouring facets differ by over 11 degrees from curvature alone';
  good(`join-smooth-bend-${d}`, `One bend cut in two: smooth. ${rows}.`, () => elbow(d), { designed: { joinDeg: 0 } });
  bad(`join-crease-${d}`, ['join'], `Two straight tubes meeting at 12 degrees. ${d} mesh.`, () => mitre(12, d), { designed: { joinDeg: 12 } });
  good(`join-smooth-outline-${d}`, `A curved outline with no kink at the join. ${d} mesh.`, () => outline(0, d), { designed: { joinDeg: 0 } });
  bad(`join-crease-outline-${d}`, ['join'], `The same outline with a 12 degree ridge at the join. ${d} mesh.`, () => outline(12, d), { designed: { joinDeg: 12 } });
}
bad('join-crease-pinched', ['join'], 'A 12 degree valley instead of a ridge.', () => outline(-12, 'fine'), { designed: { joinDeg: 12 } });
bad('join-crease-8', ['join'], 'A crease of 8 degrees, just past the 5 degree mark.', () => mitre(8, 'fine'), { designed: { joinDeg: 8 } });
good('join-crease-3', 'A crease of 3 degrees is within the mark.', () => mitre(3, 'fine'), { designed: { joinDeg: 3 } });
good('join-straight-into-bend', 'A straight tube running into a bend: the direction matches, the curvature does not.', () => {
  const c = bendCurve(9, 10, 1), path = (from: number): Path => (v) => { const q = c(from + 9 * v); return levelFrame([q.x, q.y, 0], [q.dx, q.dy, 0]); };
  return assemble([tube('lower', path(0), 2, { ...grid('coarse'), capB: false }), tube('upper', path(9), 2, { ...grid('coarse'), capA: false })], { joins: JOIN });
}, { designed: { joinDeg: 0 } });

/** One straight tube of radius 2 in two halves; band is how far the blend reaches on each side. */
const straight = (o: { band?: [number, number]; fuse?: boolean; capped?: boolean; gap?: number } = {}) => {
  const [below, above] = o.band ?? [-1, -1], L = 8, grid = { nu: 16, nv: 40 }, gap = o.gap ?? 0;
  return assemble([
    lathe('lower', () => 2, -L, 0, { ...grid, capB: !!o.capped, blank: (_, v) => L * (1 - v) <= below + 1e-9 }),
    lathe('upper', () => 2, gap, L + gap, { ...grid, capA: !!o.capped, blank: (_, v) => L * v <= above + 1e-9 }),
  ], { joins: JOIN, fuse: o.fuse });
};
good('join-straight', 'Two halves of one tube sharing their ring of vertices.', () => straight(), { designed: { joinDeg: 0 } });
bad('join-only-looks-joined', ['join'], 'The same halves with a ring each: same places, but nothing shared.', () => straight({ fuse: false }));
bad('join-capped-end-to-end', ['join'], 'Two closed tubes standing on each other and called joined.', () => straight({ fuse: false, capped: true }));
bad('join-with-a-gap', ['join'], 'The halves are 0.01 mm apart.', () => straight({ fuse: false, gap: 0.01 }));
bad('join-not-declared', [], 'The halves share a ring but no join is declared, so they are parts that touch without saying so.', () => ({ ...straight(), joins: [] }));
good('band-within-radius', 'A blend band reaching 1.8 mm each side of a join of radius 2 mm.', () => straight({ band: [1.8, 1.8] }), { designed: { bandMm: 1.8 } });
bad('band-too-wide', ['join'], 'The band reaches 4 mm each side.', () => straight({ band: [4, 4] }), { designed: { bandMm: 4 } });
bad('band-too-wide-on-one-side', ['join'], 'The band reaches 1 mm on one side and 3 mm on the other: as wide in total as allowed, but not centred.', () => straight({ band: [1, 3] }), { designed: { bandMm: 3 } });

/** The straight tube again, blended 1.8 mm to each side; past z = 1, in the middle of the blend, it opens out by `deg`. */
const bentInBand = (deg: number, radius = 2, band = 1.8) => {
  const L = 8, grid = { nu: 16, nv: 40 }, r = (z: number) => 2 + Math.tan(rad(deg)) * Math.max(0, z - 1);
  return assemble([
    lathe('lower', () => 2, -L, 0, { ...grid, capB: false, blank: (_, v) => L * (1 - v) <= band + 1e-9 }),
    lathe('upper', r, 0, L, { ...grid, capA: false, blank: (_, v) => L * v <= band + 1e-9 }),
  ], { joins: [{ a: 'lower', b: 'upper', radius }] });
};
bad('crease-inside-band', ['join'], 'Seam and both ends of the blend are smooth; the 12 degree crease lies between them.', () => bentInBand(12));
good('bend-inside-band-3', 'The same place with a turn of 3 degrees, within the mark.', () => bentInBand(3));
bad('join-radius-overstated', ['join'], 'A join of radius 2 mm declared as 7 mm, which would allow a blend 7 mm wide.', () => bentInBand(0, 7, 6));

/** A straight piece of leaf or oval stem cut across, blended 1 mm to each side of the cut. Past it the shape is tipped up by `deg`. */
const cutAcross = (nu: number, S: (u: number) => [number, number], N: (u: number) => [number, number], deg = 0) => {
  const half = (name: string, from: number, first: boolean): Part => {
    const rise = (x: number): number => Math.tan(rad(deg)) * Math.max(0, x), at = (u: number, v: number, w = 1): Vec3 => { const x = from + 8 * v, [y, z] = S(u); return [x, y * w, z * w + rise(x)]; };
    const lean = first ? 0 : Math.tan(rad(deg)), end = first ? 0 : 1;
    return { name, kind: 'sheet', closed: true, patches: [
      { chart: 'side', periodic: [true, false], S: (u, v) => at(u, v), N: (u) => { const [y, z] = N(u); return unit([-z * lean, y, z]); }, flip: false, nu, nv: 16, blank: (_, v) => Math.abs(from + 8 * v) <= 1 + 1e-9 },
      { chart: 'end', periodic: [true, false], S: (u, w) => at(u, end, w), N: () => [first ? -1 : 1, 0, 0], flip: !first, nu, nv: 2 },
    ] };
  };
  return assemble([half('lower', -8, true), half('upper', 0, false)], { joins: [{ a: 'lower', b: 'upper', radius: 1.2 }] });
};
/** Faces 6 mm wide, 0.4 mm apart, with a half-round rim in `steps` steps, and as many rows across each face. */
const strip = (steps: number, deg?: number) => {
  const nu = 4 * steps, spot = (u: number): [number, number, number, number] => {
    const k = Math.round(u * nu) % nu, s = k < 2 * steps ? 1 : -1, i = k % (2 * steps), a = -Math.PI / 2 + (Math.PI * i) / steps;
    return i < steps ? [s * (3 + 0.2 * Math.cos(a)), s * 0.2 * Math.sin(a), s * Math.cos(a), s * Math.sin(a)] : [s * (3 - (6 * (i - steps)) / steps), s * 0.2, 0, s];
  };
  return cutAcross(nu, (u) => [spot(u)[0], spot(u)[1]], (u) => [spot(u)[2], spot(u)[3]], deg);
};
const ovalStem = (b: number, nu: number, deg?: number) => cutAcross(nu, (u) => [3 * Math.cos(2 * Math.PI * u), b * Math.sin(2 * Math.PI * u)], (u) => { const n = unit([Math.cos(2 * Math.PI * u) / 3, Math.sin(2 * Math.PI * u) / b, 0]); return [n[0], n[1]]; }, deg);
for (const steps of [2, 4, 8, 16]) good(`leaf-join-banded-${steps}`, `A straight leaf cut across and blended. Its rim is round in ${steps} steps, which is its own shape and no crease of the join.`, () => strip(steps), { designed: { joinDeg: 0, bandMm: 1 } });
for (const steps of [2, 8]) bad(`leaf-join-banded-crease-${steps}`, ['join'], `The same leaf, rim in ${steps} steps, tipped up by 12 degrees past the cut.`, () => strip(steps, 12));
for (const [b, nu] of [[1, 16], [1, 32], [0.5, 32]]) good(`oval-join-banded-${b}-${nu}`, `A straight oval stem, 6 by ${2 * b} mm with ${nu} sides, cut across and blended.`, () => ovalStem(b, nu), { designed: { joinDeg: 0, bandMm: 1 } });
bad('oval-join-banded-crease', ['join'], 'An oval stem of 6 by 1 mm tipped up by 12 degrees past the cut.', () => ovalStem(0.5, 32, 12));

/** A ring cut in two: round one way, a saddle the other way on its inside. */
const ringCut = (nu: number, nv: number) => {
  const arc = (from: number): Path => (v) => { const a = 1.8 * (from + v); return levelFrame([4 * Math.sin(a), 4 * (1 - Math.cos(a)), 0], [Math.cos(a), Math.sin(a), 0]); };
  return assemble([tube('lower', arc(-1), 2, { nu, nv, capB: false }), tube('upper', arc(0), 2, { nu, nv, capA: false })], { joins: JOIN });
};
good('join-saddle-coarse', 'A tight ring, radius 4 mm, of a tube of radius 2 mm: smooth, with facets of 30 and 20 degrees.', () => ringCut(12, 5), { designed: { joinDeg: 0 } });
good('join-saddle-fine', 'The same ring with facets of half that size.', () => ringCut(24, 10), { designed: { joinDeg: 0 } });

/** The second part curls round 270 degrees and heads back at the first, which it is joined to. */
const comesBack = (reach: number) => {
  const c = bendCurve(0, 5, rad(270)), total = 5 * rad(270) + reach;
  return assemble([
    tube('lower', line([-12, 0, 0], [0, 0, 0]), 1, { nu: 14, nv: 17, capB: false }),
    tube('upper', (v) => { const q = c(v * total); return levelFrame([q.x, q.y, 0], [q.dx, q.dy, 0]); }, 1, { nu: 14, nv: 46, capA: false }),
  ], { joins: [{ a: 'lower', b: 'upper', radius: 1 }] });
};
bad('joined-parts-crossing-elsewhere', [], 'Joined at one end, but the second part comes round and runs through the first. A join excuses the seam, not this.', () => comesBack(8.3));
good('joined-parts-passing-clear', 'The same curl stopping 1 mm short of the first part.', () => comesBack(3), { designed: { joinDeg: 0 } });

// ---------------------------------------------------------------- addresses

good('addresses-right', 'A tube whose vertices all sit where their addresses say.', () => pipe(100));
bad('addresses-shifted', ['address'], 'Every address on the side is a tenth of a turn off, up to 0.9 mm away.', () => edit(pipe(100), (m) => {
  for (let i = 0; i < m.vertexChart.length; i++) if (m.vertexChart[i] === 0) m.uv[2 * i] = (m.uv[2 * i] + 0.1) % 1;
}));
const off = (mm: number): CheckSubject => { const s = pipe(100), r = s.resolve!; return { ...s, resolve: (...a) => { const p = r(...a); return p && add(p, [0, 0, mm]); } }; };
good('addresses-off-by-0.04', 'Everything is 0.04 mm from its address, inside the 0.05 mm mark.', () => off(0.04));
bad('addresses-off-by-0.08', ['address'], 'Everything is 0.08 mm from its address.', () => off(0.08));
/** Addresses on the side between v = lo and v = hi lead nowhere. */
const lost = (lo: number, hi: number): CheckSubject => { const s = pipe(100), r = s.resolve!; return { ...s, resolve: (p, c, u, v) => (c === 'side' && v > lo && v < hi ? undefined : r(p, c, u, v)) }; };
bad('addresses-lost-on-15-percent', ['address'], 'About 15% of the side has addresses that lead nowhere; at least 95% of the surface must be recovered.', () => lost(0.4, 0.55));
good('addresses-lost-on-2-percent', 'The same loss on one row of vertices, about 2% of the side.', () => lost(0.495, 0.505));
/** A long tube and a bud a hundredth its size, whose addresses are `mm` off. */
const bud = (mm: number): CheckSubject => {
  const s = assemble([tube('stem', line([0, 0, 0], [30, 0, 0]), 1.5, { nu: 12, nv: 30 }), box('bud', [15, 0, 3], [0.6, 0.6, 0.6], 2)]), r = s.resolve!;
  return { ...s, resolve: (part, c, u, v) => { const p = r(part, c, u, v); return p && part === 'bud' ? add(p, [0, 0, mm]) : p; } };
};
bad('addresses-lost-on-small-part', ['address'], 'Every address of a small part is 5 mm off; it is under 1% of the whole surface.', () => bud(5));
good('addresses-right-on-small-part', 'The same bud with addresses 0.03 mm off.', () => bud(0.03));
bad('addresses-missing-without-join', ['address'], 'A third of the side belongs to no chart, but the part has no join and so no blend band to excuse it.', () => edit(pipe(100), (m) => {
  for (let i = 0; i < m.vertexChart.length; i++) if (m.vertexChart[i] === 0 && m.uv[2 * i + 1] > 0.3 && m.uv[2 * i + 1] < 0.65) m.vertexChart[i] = NO_CHART;
}));
bad('address-out-of-range', ['address'], 'One vertex has u = 1.4, and there is no lookup to compare with.', () => ({ ...edit(pipe(), (m) => { m.uv[2 * vertexAt(m, 0, 0.25, 0.5)] = 1.4; }), resolve: undefined }));
bad('address-in-unknown-chart', ['address'], 'One vertex names chart 9 of a part that has three.', () => ({ ...edit(pipe(), (m) => { m.vertexChart[vertexAt(m, 0, 0.25, 0.5)] = 9; }), resolve: undefined }));
good('addresses-without-lookup', 'The tube with no lookup: addresses can only be range-checked.', () => ({ ...pipe(), resolve: undefined }));

// ---------------------------------------------------------------- caps

// A sheet of nu by nv cells has 4 nu nv + 4 nu + 4 nv triangles.
bad('caps-triangles-exceeded', ['caps'], 'A finished plant of 30,268 triangles; the cap is 30,000.', () => ({ ...leaf(87, 85), caps: PLANT_CAPS, bones: 10 }));
good('caps-triangles-within', 'The same plant with 29,924 triangles.', () => ({ ...leaf(86, 85), caps: PLANT_CAPS, bones: 10 }));
good('caps-triangles-exact', 'Exactly as many triangles as allowed.', () => ({ ...leaf(12, 8), caps: { ...PLANT_CAPS, triangles: 464 }, bones: 0 }));
bad('caps-triangles-one-over', ['caps'], 'One triangle more than allowed.', () => ({ ...leaf(12, 8), caps: { ...PLANT_CAPS, triangles: 463 }, bones: 0 }));
bad('caps-bones-exceeded', ['caps'], '76 bones; the cap is 75.', () => ({ ...leaf(), caps: CREATURE_CAPS, bones: 76 }));
good('caps-bones-exact', '75 bones, exactly the cap.', () => ({ ...leaf(), caps: CREATURE_CAPS, bones: 75 }));

// ---------------------------------------------------------------- thin, far and small

const arched = (facets: number) => {
  const r = 20, half = rad(35);
  return assemble([sheet('leaf', (u, v) => { const a = (u - 0.5) * 2 * half; return { p: [r * Math.sin(a), (v - 0.5) * 12, r * Math.cos(a)], n: [Math.sin(a), 0, Math.cos(a)] }; }, 0.2, facets, 6)]);
};
good('thin-leaf-0.2', 'A curved leaf 0.2 mm thick and 24 mm long. Its two faces are close but never meet.', () => arched(24), { designed: { thicknessMm: 0.2 } });
good('thin-leaf-coarse', 'The same leaf with facets 4 mm long, twenty times its thickness.', () => arched(6), { designed: { thicknessMm: 0.2 } });

const FAR: Vec3 = [1_000_000, -2_000_000, 500_000]; // 1 to 2 km out: float32 would lose 0.1 mm here
good('far-away-resting', 'The 0.015 mm rest, 2 km from the origin.', () => place(standing(0.015, true), 1, FAR), { ...pair('base', 'block', 'resting'), designed: { depthMm: 0.015 } });
bad('far-away-overlap', ['penetration'], 'The 0.05 mm overlap, 2 km from the origin.', () => place(standing(0.05, true), 1, FAR), { ...pair('base', 'block', 'fault'), designed: { depthMm: 0.05 } });
good('far-away-bend', 'A smooth join 2 km from the origin.', () => place(elbow('coarse'), 1, FAR), { designed: { joinDeg: 0 } });
const KM: Vec3 = [900_000, -700_000, 500_000]; // the same pairs nearer in, so distance and any outer limit are judged apart
good('within-1km-resting', 'The 0.015 mm rest, with every coordinate under 1 km.', () => place(standing(0.015, true), 1, KM), { ...pair('base', 'block', 'resting'), designed: { depthMm: 0.015 } });
bad('within-1km-overlap', ['penetration'], 'The 0.05 mm overlap, with every coordinate under 1 km.', () => place(standing(0.05, true), 1, KM), { ...pair('base', 'block', 'fault'), designed: { depthMm: 0.05 } });
good('tiny-loop','The lifted loop at a hundredth of its size: a tube 0.016 mm thick is small, not broken.', () => place(loop(0.8), 0.01, [0, 0, 0]));
bad('tiny-loop-crossing', ['self-crossing'], 'The crossing loop at a hundredth of its size. The 0.02 mm mark is for declared contact and excuses no self-crossing.', () => place(loop(0), 0.01, [0, 0, 0]));
bad('tiny-body-swallowed', ['penetration'], 'A seed 0.04 mm across deep inside a pod.', () => assemble([box('pod', [0, 0, 0], [6, 6, 6]), sphere('seed', [0.1, 0.2, 0.3], 0.02)]), pair('pod', 'seed', 'fault'));
good('tiny-body-in-gap', 'The same tiny seed 0.03 mm above the pod.', () => assemble([box('pod', [0, 0, 0], [6, 6, 6]), { name: 'seed', kind: 'bulk', closed: true, patches: [spherePatch([0.1, 0.2, 3.05], 0.02)] }]), { ...pair('pod', 'seed', 'apart'), designed: { gapMm: 0.03 } });

export { cases };
