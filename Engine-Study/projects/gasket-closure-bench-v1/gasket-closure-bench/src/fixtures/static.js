// Static fault library. Every `expected` block below was written from the
// geometry in the same entry, before any detector was run on it. Lengths along
// the seam in `expected` count from 0 at the start of the strip to 1 at its end.

import { D, M, Mesh, facing, hairpin, addRing, ringOutline, addSide, finish, linspace, nodes, curved20, RC } from './mesh.js';

const LAND = 0.1;                      // half-width of the flat land
const grid = linspace(-D, D, 16);      // default stations of the mesh rows
const uneven = { sNodes: linspace(-D, D, 11), landT: linspace(-LAND, LAND, 5), alternate: true };
const between = (x, a, b) => x > a - 1e-9 && x < b + 1e-9;
const area = (poly) => Math.abs(poly.reduce((sum, [x, y], i) => {
  const [u, v] = poly[(i + 1) % poly.length];
  return sum + x * v - u * y;
}, 0)) / 2;

const exact = (value, tol = 1e-9) => ({ value, tol });
const closed = (totalArea, extra = {}) => ({
  verdict: 'closed', path: { status: 'sealed' },
  coverage: { fraction: exact(1), endpoints: { start: true, end: true }, ...(totalArea ? { totalArea } : {}) },
  counts: { crossing: 0, invalidCoincidence: 0, unresolved: 0 }, ...extra,
});
const apart = (extra = {}) => ({
  verdict: 'open', path: { status: 'leak' },
  coverage: { fraction: exact(0), endpoints: { start: false, end: false }, totalArea: exact(0) },
  counts: { crossing: 0, invalidCoincidence: 0, unresolved: 0 }, ...extra,
});
const leaking = (s0, s1, nearEnd, extra = {}) => ({
  verdict: 'open', path: { status: 'leak' },
  coverage: {
    fraction: exact(1 - (s1 - s0), 1e-6), endpoints: { start: true, end: nearEnd !== 'end' },
    interruption: { s: [s0, s1], tol: 1e-6, class: 'open', nearEnd },
  },
  counts: { crossing: 0, invalidCoincidence: 0 }, ...extra,
});
const faulty = (codes, extra = {}) => ({ verdict: 'fault', codes, ...extra });

const entry = (id, title, description, expected, make, policy) => ({ id, title, description, category: 'static', expected, make, ...(policy ? { policy } : {}) });

const gap = (g) => ({ A: { offset: [0, g / 2, 0] }, B: { offset: [0, -g / 2, 0] } });

// Curved land: every mesh cell is a chord trapezoid between the radii Rc - b and Rc + b.
const curvedArea = (n) => (n * Math.sin((2 * D) / RC / n) * ((RC + LAND) ** 2 - (RC - LAND) ** 2)) / 2;

const crowned = (s) => 0.02 - 0.05 * Math.cos(Math.PI * s) ** 2;

// Side A rises linearly from the mating plane over the last `width` of the seam.
const endLift = (width, height) => ({ sNodes: nodes(grid, [D - width]), lift: (s) => (s > D - width + 1e-12 ? height * ((s - (D - width)) / width) : 0) });

// Notch for the false bridges: side A stands off between 0.6 and 0.8, with a flat roof at 0.03.
const NOTCH = { roof: 0.03, outer: [0.1, 0.3], inner: [0.14, 0.26] };
const notched = {
  sNodes: nodes([-0.5, 0.5, 0.1, 0.14, 0.2, 0.26, 0.3], linspace(-0.4, 0, 6), [0.36, 0.43]),
  lift: (s) => (between(s, ...NOTCH.inner) ? NOTCH.roof : 0),
};
const plug = (hover) => (mesh) => mesh.box([0.15, 0.25], [hover, NOTCH.roof - hover], [-0.3, 0.3], M.debris);

const staggerT = [-0.1, -0.08, -0.05, -0.02, 0, 0.02, 0.05, 0.08, 0.1];
const onStagger = (s, t) => (between(s, -0.5, 0.1) && between(t, -0.08, -0.02)) || (between(s, -0.1, 0.5) && between(t, 0.02, 0.08));
const cornerT = [-0.1, -0.08, -0.04, 0, 0.04, 0.08, 0.1];
const onCorner = (s, t) => (between(s, -0.5, 0) && between(t, -0.08, 0)) || (between(s, 0, 0.5) && between(t, 0, 0.08));

/** Replace side B's land vertices by side A's coincident ones, as a careless "merge by distance" would. */
function welded() {
  const mesh = new Mesh();
  const A = addSide(mesh, 'A'), B = addSide(mesh, 'B');
  const same = new Map();
  A.rows.forEach((row, i) => row.forEach((v, j) => {
    const w = B.rows[i][j];
    if (mesh.point(v).every((x, k) => x === mesh.point(w)[k])) same.set(w, v);
  }));
  const merged = new Mesh();
  const map = new Map();
  const use = (v) => {
    const key = same.get(v) ?? v;
    if (!map.has(key)) map.set(key, merged.vertex(mesh.point(key)));
    return map.get(key);
  };
  for (let i = 0; i < mesh.triangleCount; i++) merged.tri(...mesh.indices.slice(3 * i, 3 * i + 3).map(use), mesh.materials[i]);
  return finish(merged, { name: 'welded' });
}

/** Repeat side A's land triangles between two stations, with new or with the same vertices. */
const repeatLand = ([s0, s1], shareVertices) => (mesh) => {
  const count = mesh.triangleCount;
  for (let i = 0; i < count; i++) {
    const tri = mesh.indices.slice(3 * i, 3 * i + 3);
    const pts = tri.map((v) => mesh.point(v));
    if (mesh.materials[i] !== M.A.band || !pts.every((p) => p[1] === 0 && between(p[0], s0, s1))) continue;
    mesh.tri(...(shareVertices ? tri : pts.map((p) => mesh.vertex(p))), M.A.band);
  }
};

export const staticFixtures = [
  entry('separation', 'Clearly separated', 'Two rounded profiles face each other with a wide, even gap. Nothing touches.',
    apart({ notes: 'Lands lie at y = +0.04 and y = -0.04: gap 0.08 everywhere.' }),
    () => facing({ name: 'separation', ...gap(0.08) })),

  entry('first-point-contact', 'First touch at one point', 'A slightly domed profile just touches a flat one at a single point. A touch is not a seal.',
    apart({ codes: ['point-touch'], notes: 'y(A) = 0.4 s^2 + 1.5 t^2 at the mesh vertices is 0 only at s = t = 0; that vertex lies inside a triangle of B. Contact area is exactly 0.' }),
    () => facing({
      name: 'first-point-contact',
      A: { lift: (s, t) => 0.4 * s * s + 1.5 * t * t },
      B: { sNodes: linspace(-D, D, 15), landT: [-0.1, -0.055, -0.03, 0.014, 0.06, 0.1] },
    })),

  entry('edge-line-contact', 'Contact along a line without width', 'A roof-shaped profile rests on a flat one along its ridge. The line runs from end to end but has no width.',
    apart({
      codes: ['edge-touch'],
      path: { status: 'unresolved' },
      alternatives: [{ path: { status: 'leak' }, reason: 'The path test asks for positive-area contact. The ridge touches along a line of area zero, so its neighbouring cells may be left undecided, or be certified free of positive-area contact, which links both sides across the ridge.' }],
      counts: { crossing: 0, invalidCoincidence: 0 },
      notes: 'y(A) = |t| / 4 is 0 only on the ridge t = 0. The covered area, and with it the covered length, is exactly 0.',
    }),
    () => facing({ name: 'edge-line-contact', A: { lift: (s, t) => Math.abs(t) / 4 }, B: uneven })),

  entry('finite-strip', 'True closed strip', 'Both flat lands lie on each other over the full length. This is a real closed contact strip.',
    closed(exact(2 * LAND * 2 * D), { notes: 'Both lands lie in y = 0 for |t| <= 0.1 and |s| <= 0.5: area 0.2 x 1.' }),
    () => facing({ name: 'finite-strip' })),

  entry('finite-strip-unequal', 'Closed strip, unequal meshes', 'The same closed strip, but the two sides use different triangle sizes and cuts. It must still read as closed.',
    closed(exact(2 * LAND * 2 * D), { notes: 'Same planar rectangle as finite-strip; only the subdivision differs (16 x 6 against 11 x 5 cells, other diagonals).' }),
    () => facing({ name: 'finite-strip-unequal', B: uneven })),

  entry('finite-strip-curved20', 'Closed strip on the 20 degree cover', 'The closed strip on a cover that bends by 20 degrees.',
    closed(exact(curvedArea(16)), { notes: 'The bend leaves y untouched, and both sides pass through the same function, so land positions are identical.' }),
    () => facing({ name: 'finite-strip-curved20', bend: curved20 })),

  entry('finite-strip-curved20-unequal', 'Closed strip on the curved cover, unequal meshes', 'The curved closed strip with different triangle sizes on both sides.',
    closed(exact(curvedArea(16), 5e-4), { notes: 'Both lands lie in y = 0. Their curved rims are different chord polygons, so the overlap is about 1.6e-4 smaller than the finer land, but it spans every station. The t rows match so both end lines are identical.' }),
    () => facing({ name: 'finite-strip-curved20-unequal', bend: curved20, B: { sNodes: linspace(-D, D, 11), alternate: true } })),

  entry('enclosed-pocket', 'Closed strip with a blind pocket', 'A small hollow sits inside the strip, fully surrounded by contact. No route passes it, so the strip is closed.',
    closed(null, { notes: 'One interior land vertex of A is lifted by 0.01. All cells around it still touch along |t| in [0.033, 0.1] at every station.' }),
    () => facing({ name: 'enclosed-pocket', A: { lift: (s, t) => (Math.abs(s) < 1e-9 && Math.abs(t) < 1e-9 ? 0.01 : 0) } })),

  entry('penetration', 'Crowned front pushed too far', 'One front bulges and cuts into the other in the middle, while both ends stay open.',
    faulty(['transversal'], { notes: 'y(A) = 0.02 - 0.05 cos^2(pi s) runs from +0.02 at the ends to -0.03 in the middle, through the plane of B.' }),
    () => facing({ name: 'penetration', A: { lift: crowned }, B: uneven })),

  entry('penetration-aligned', 'Crowned front pushed too far, matching meshes', 'The same bulge, but both sides use the same triangle pattern, so mesh edges meet mesh edges exactly where the surfaces cut.',
    faulty(['transversal'], { notes: 'As penetration. With equal rows, every edge of A crosses the plane of B exactly above an edge of B, never inside a face. The surfaces still cross along lines of positive length.' }),
    () => facing({ name: 'penetration-aligned', A: { lift: crowned } })),

  entry('deep-penetration', 'Fronts passed through each other', 'A narrow front sits deep inside the other body. The two front faces are far apart again, but on the wrong side.',
    faulty(['transversal'], { notes: 'The land of A lies at y = -0.12 inside body B (which spans y in [-0.35, 0]). The walls and end caps of A cut through the front of B.' }),
    () => facing({
      name: 'deep-penetration',
      A: { sNodes: linspace(-0.4, 0.4, 13), landT: linspace(-0.06, 0.06, 4), radius: 0.1, offset: [0, -0.12, 0] },
    })),

  entry('flush-penetration', 'Dent pushed through a closed strip', 'Inside an otherwise closed strip, one spot of a side is pressed into the other body. The dent starts exactly on the contact plane, so no triangle is pierced in its middle.',
    faulty([], { classes: ['crossing'], notes: 'One land vertex of A sits at y = -0.01, inside the solid of B. Its triangles meet B only along their rim in y = 0, then continue on the wrong side.' }),
    () => facing({ name: 'flush-penetration', A: { lift: (s, t) => (Math.abs(s) < 1e-9 && Math.abs(t) < 1e-9 ? -0.01 : 0) } })),

  entry('hairpin-closed', 'Folded strip touching itself', 'One single strip is folded like a hairpin and its two legs touch over the full length. This contact is intended and closed.',
    closed(exact(2 * LAND * 2 * D), { topology: { components: 1 }, notes: 'Both legs carry the land rectangle in y = 0. The turn beyond s = 0 is an open rounded bulb and joins them into one connected solid.' }),
    () => hairpin({ name: 'hairpin-closed' })),

  entry('hairpin-hinge', 'Folded strip with a permitted flat crease', 'The turn of the folded strip is pressed flat. The declaration permits this crease as a hinge, so the strip is closed.',
    closed(null, { topology: { components: 1 }, notes: 'The two crease faces share an edge and lie on each other; the pair A.join/B.join is declared with hinge: true. Its area does not count towards coverage.' }),
    () => hairpin({ name: 'hairpin-hinge', collapsed: true, hinge: true })),

  entry('hairpin-inverted', 'Folded strip with an inverted crease', 'The same flat crease, but nobody declared a hinge there. Neighbouring faces lie on each other, which is a mesh inversion.',
    faulty(['adjacent-inversion'], { topology: { components: 1 }, notes: 'Faces sharing the crease edge at s = -0.12 overlap with positive area; the pair is allowed for contact but not as a hinge.' }),
    () => hairpin({ name: 'hairpin-inverted', collapsed: true })),

  entry('detached-loop', 'Loose ring in the gap', 'A loose ring lies on one side and makes real ring-shaped contact, even across the middle half. It is not joined to the seam, and both ends stay open.',
    {
      verdict: 'open', path: { status: 'leak' },
      coverage: {
        fraction: exact(0.7), endpoints: { start: false, end: false },
        totalArea: exact(area(ringOutline(0.03)) - area(ringOutline(-0.03))),
        interruption: { s: [0, 0.15], tol: 1e-6, class: 'open', nearEnd: 'start' },
      },
      counts: { crossing: 0, invalidCoincidence: 0 },
      notes: 'The annulus reaches exactly 0.35 to each side of the middle. The upper body hovers 0.1 above B, clear of the ring (height 0.05).',
    },
    () => facing({
      name: 'detached-loop',
      A: { offset: [0, 0.1, 0], landT: linspace(-0.16, 0.16, 6), radius: 0.1 },
      B: { landT: linspace(-0.16, 0.16, 6), radius: 0.1 },
      extra: addRing,
    })),

  entry('false-bridge', 'Foreign patch bridges a notch', 'A strip of foreign material fills a notch and touches both sides. In a clearance plot the seam looks closed, but this material must not carry the seal.',
    faulty(['forbidden-pair'], {
      coverage: { fraction: exact(0.8, 1e-6), interruption: { s: [0.6, 0.8], tol: 1e-6 } },
      notes: 'Side A stands off between 0.6 and 0.8. The patch touches the roof at y = 0.03 and side B at y = 0, both with positive area, and its pairs are not allowed.',
    }),
    () => facing({ name: 'false-bridge', A: notched, extra: plug(0) })),

  entry('false-bridge-gap', 'Foreign patch with a hairline gap', 'The foreign strip almost fills the notch but touches neither side. The remaining gap is hard to see.',
    leaking(0.6, 0.8, null, { counts: { crossing: 0, invalidCoincidence: 0, unresolved: 0 }, notes: 'The patch keeps 5e-5 distance to both sides: ten times the measurement uncertainty, so nothing touches it.' }),
    () => facing({ name: 'false-bridge-gap', A: notched, extra: plug(5e-5) })),

  entry('endpoint-leak-thin', 'Thin leak at one end', 'The strip is closed except for a narrow opening right at one end.',
    leaking(0.96, 1, 'end', { notes: 'Side A rises from y = 0 at 0.96 to y = 0.02 at the end. Slit width 0.04 is far above the uncertainty of 5e-6.' }),
    () => facing({ name: 'endpoint-leak-thin', A: endLift(0.04, 0.02) })),

  entry('endpoint-leak-curved20', 'Thin leak at one end of the curved cover', 'The same narrow end opening on the 20 degree cover.',
    leaking(0.96, 1, 'end', {
      coverage: { fraction: exact(0.96, 1e-3), endpoints: { start: true, end: false }, interruption: { s: [0.96, 1], tol: 1e-3, class: 'open', nearEnd: 'end' } },
      notes: 'As endpoint-leak-thin. The station polyline is a little shorter than the arc, hence the wider tolerance.',
    }),
    () => facing({ name: 'endpoint-leak-curved20', bend: curved20, A: endLift(0.04, 0.02) })),

  entry('endpoint-leak-hairline', 'Hairline slit at one end', 'The strip is closed up to a very fine slit at one end, far narrower than a triangle.',
    leaking(0.9998, 1, 'end', { notes: 'Slit width 2e-4 against a mesh spacing of 0.0625. Side A has its own row of open triangles there, so its surface shows the route directly.' }),
    () => facing({ name: 'endpoint-leak-hairline', A: endLift(2e-4, 1e-3) })),

  entry('middle-pinhole', 'Narrow channel in the middle', 'A narrow groove crosses the whole strip near its middle and links inside and outside.',
    leaking(0.515, 0.525, null, { notes: 'Side A is lifted by 0.004 on the row at 0.52, between rows at 0.515 and 0.525. The groove runs across all of t.' }),
    () => facing({
      name: 'middle-pinhole', sheet: true, B: uneven,
      A: { sNodes: nodes([0.015, 0.02, 0.025], grid), lift: (s) => (Math.abs(s - 0.02) < 1e-9 ? 0.004 : 0) },
    })),

  entry('staggered-patches', 'Leak between two overlapping patches', 'Two contact patches together cover every station from end to end, but a free lane runs between them from inside to outside.',
    {
      verdict: 'open', path: { status: 'leak' },
      coverage: { fraction: exact(1), endpoints: { start: true, end: true }, totalArea: exact(0.072) },
      counts: { crossing: 0, invalidCoincidence: 0 },
      notes: 'Patches: [0, 0.6] x [-0.08, -0.02] and [0.4, 1] x [0.02, 0.08]. The free lane |t| < 0.02 links the free inner side beyond 0.6 with the free outer side before 0.4.',
    },
    () => facing({
      name: 'staggered-patches', B: uneven,
      A: { sNodes: linspace(-D, D, 20), landT: staggerT, lift: (s, t) => (onStagger(s, t) ? 0 : 0.01) },
    })),

  entry('corner-touch-patches', 'Two patches meeting at one point', 'Two contact patches cover all stations but meet only at a single point. That point can be shown neither to seal nor to leak.',
    {
      verdict: 'unresolved', path: { status: 'unresolved' }, codes: ['thin-channel'],
      coverage: { fraction: exact(1), endpoints: { start: true, end: true }, totalArea: exact(0.08) },
      counts: { crossing: 0, invalidCoincidence: 0 },
      notes: 'Patches: [0, 0.5] x [-0.08, 0] and [0.5, 1] x [0, 0.08]. They share only the point (0.5, 0). The two free regions also meet only there.',
    },
    () => facing({ name: 'corner-touch-patches', sheet: true, A: { landT: cornerT, lift: (s, t) => (onCorner(s, t) ? 0 : 0.01) }, B: { landT: cornerT } })),

  entry('duplicate-faces', 'Accidental duplicate faces', 'A good closed strip in which some faces of one side exist twice, facing the same way.',
    faulty(['duplicate-same-orientation'], { notes: 'The land triangles of A between 0.375 and 0.625 are repeated with new vertices, same positions and same winding.' }),
    () => facing({ name: 'duplicate-faces', extra: repeatLand([-0.125, 0.125], false) })),

  entry('duplicate-indexed', 'Same triangles listed twice', 'Some triangles of one side are listed twice with the very same vertices.',
    faulty(['duplicate-same-orientation'], { notes: 'As duplicate-faces, but the copies refer to the original vertex indices.' }),
    () => facing({ name: 'duplicate-indexed', sheet: true, extra: repeatLand([-0.125, 0.125], true) })),

  entry('sub-tolerance-gap', 'Gap below the measurement uncertainty', 'An even gap of one millionth of the half-width. It is far too small to see, but it is a gap.',
    apart({ codes: ['sub-tolerance-gap'], notes: 'Gap 1e-6 D = 5e-7, positive in Float64. In exact mode it is a certified separation although it lies below 1e-5 D.' }),
    () => facing({ name: 'sub-tolerance-gap', ...gap(1e-6 * D) })),

  entry('sub-tolerance-gap-measured', 'The same tiny gap, measured data', 'The same mesh, now read as measured coordinates. The uncertainty is larger than the gap, so nobody can say whether it is closed.',
    { verdict: 'unresolved', codes: ['sub-tolerance'], path: { status: 'unresolved' }, counts: { crossing: 0, invalidCoincidence: 0 }, notes: 'The gap of 5e-7 is below the uncertainty of 5e-6: neither contact nor separation is certified.' },
    () => facing({ name: 'sub-tolerance-gap-measured', ...gap(1e-6 * D) }), { mode: 'measured' }),

  entry('below-floor-gap', 'Gap at the limit of the number format', 'The two sides differ by about 1e-16, the size of rounding noise. This is neither contact nor a reliable gap.',
    { verdict: 'unresolved', codes: ['below-floor'], path: { status: 'unresolved' }, counts: { crossing: 0, invalidCoincidence: 0, allowedContact: 0 }, notes: 'Side A lies at y = 1e-16, side B at y = 0. The floor for this mesh is about 7e-15.' },
    () => facing({ name: 'below-floor-gap', A: { offset: [0, 1e-16, 0] } })),

  entry('welded', 'Sides merged instead of touching', 'The two sides share the same mesh vertices along the strip. They were welded together, which proves nothing about contact.',
    faulty(['welded'], { notes: 'All land vertices of B were replaced by the coincident vertices of A.' }),
    welded),

  entry('forbidden-border-contact', 'Protected border touches', 'The seam is closed, but the contact spreads onto the protected border, where nothing may touch.',
    faulty(['forbidden-pair'], { notes: 'The land |t| <= 0.1 is band only up to |t| = 0.067. The strips beyond belong to the border and touch with positive area.' }),
    () => facing({ name: 'forbidden-border-contact', A: { borderFrom: 0.07 }, B: { borderFrom: 0.07 } })),

  entry('flipped-side', 'One side wound the wrong way', 'All triangles of one side are listed in the wrong direction, so its faces point into the material.',
    faulty([], {
      codesAnyOf: ['normal-not-opposing', 'duplicate-same-orientation'],
      notes: 'After reversing side A both lands have normal +y: exact overlap with normal dot +1. The contract gives two fitting codes for an allowed pair, so either is accepted.',
    }),
    () => facing({ name: 'flipped-side', A: { flip: true } })),
];
