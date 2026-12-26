// Faults that once passed and good shapes that once were refused, found by reviewers. As in
// hard-cases.test.ts, each stands beside the shape it is easily mistaken for.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { makeSheet, makeTube } from 'file:///E:/projects/personal/engine/src/carriers/index.ts';
import { check, checkInterval } from 'file:///C:/Users/lokes/AppData/Local/Temp/claude/s/622419409127/scratchpad/x34/dbg/src/check/index.ts';
import { PLANT_CAPS, type CheckReport, type CheckSubject, type DetailLayer, type Mesh, type Vec3 } from 'file:///E:/projects/personal/engine/src/contract/types.ts';
import { applyRelief, assemble } from 'file:///E:/projects/personal/engine/src/mesh/index.ts';
import { cross, random, sub, unit } from 'file:///E:/projects/personal/engine/test/support.ts';
import { box, codes, contact, item, map, subject, turned, type Piece } from 'file:///E:/projects/personal/engine/test/check/shapes.ts';

const show = (r: CheckReport): string => JSON.stringify([r.items.map((i) => [i.name, i.outcome, i.measured, i.issues]), r.contacts]);
const valid = (s: CheckSubject, what = ''): CheckReport => {
  const r = check(s);
  assert.equal(r.valid, true, `${what} ${show(r)}`);
  return r;
};
const fails = (s: CheckSubject, name: string, code: string, what = ''): CheckReport => {
  const r = check(s);
  assert.equal(item(r, name).outcome, 'fail', `${what} ${show(r)}`);
  assert.ok(codes(r, name).includes(code), `${what} ${show(r)}`);
  assert.equal(r.valid, false);
  return r;
};

// ---------------------------------------------------------------- joins

/**
 * A tube on a plate with a bare corner between them. The first `collar` mm of the tube belong to the plate, in `rows`
 * rows. The vertices on the seam are listed under part `owner`.
 */
export function collared(collar: number, rows = 1, owner = 1): CheckSubject {
  const low = turned('stem', [[20, -10], [20, 0], [14, 0], [8, 0], [5, 0], ...(collar ? Array.from({ length: rows }, (_, i): [number, number] => [5, (collar * (i + 1)) / rows]) : [])], 32, true, false);
  const high = turned('twig', [[5, collar], [5, 3], [5, 6], [5, 9], [5, 12]], 32, false, true);
  const s = subject([low, high], { joins: [{ a: 'stem', b: 'twig', radius: 5 }], fused: [['stem', 'twig']] });
  const { positions: P, vertexPart } = s.mesh, n = vertexPart.length;
  for (let v = 0; v < n; v++) if (Math.abs(P[3 * v + 2] - collar) < 1e-9 && Math.abs(Math.hypot(P[3 * v], P[3 * v + 1]) - 5) < 1e-6) vertexPart[v] = owner;
  // Every address is honest: vertex v sits at u = v / n.
  const uv = Float64Array.from({ length: 2 * n }, (_, i) => (i % 2 ? 0 : i / 2 / n));
  return { ...s, mesh: { ...s.mesh, uv }, resolve: (_p, _c, u) => { const v = Math.round(u * n); return [P[3 * v], P[3 * v + 1], P[3 * v + 2]]; } };
}

(() => {})('a bare corner at a join is a crease, also when the parts change a little beside it', () => {
  for (const collar of [0, 0.05, 0.2, 1, 2]) {
    const r = fails(collared(collar), 'join', 'join-crease', `${collar} mm`), seen = item(r, 'join').measured.largestCreaseDeg;
    assert.ok(Math.abs(seen - 90) < 3, `${collar} mm: ${seen}`);
  }
});

(() => {})('honest addresses do not hide a bare corner beside the seam, whoever owns the seam and however many rows lie between', () => {
  for (const collar of [0.05, 0.2, 0.5, 1, 2]) for (const rows of [1, 2, 3]) for (const owner of [0, 1]) for (const lookup of [true, false]) {
    const s = collared(collar, rows, owner), asked = lookup ? s : { ...s, resolve: undefined }, what = `${collar} mm in ${rows} rows, seam owned by ${owner}, ${lookup ? 'with' : 'without'} lookup`;
    // Rows of a fortieth of a millimetre leave too little to measure on, which refuses the join as well.
    if (collar === 0.05 && rows > 1) assert.ok(['fail', 'unresolved'].includes(item(check(asked), 'join').outcome), what);
    else fails(asked, 'join', 'join-crease', what);
  }
});

/** A leaf or an oval stem cut straight across into two parts, blended for `band` mm to each side, tipped up by `kink` degrees past the cut. */
function cutLeaf(ring: [number, number][], band: number, kink: number): CheckSubject {
  const n = ring.length, rows = [-8, -6, -4, -3, -2, -1.5, -1, -0.5, 0, 0.5, 1, 1.5, 2, 3, 4, 6, 8];
  const half = (name: string, xs: number[], first: boolean): Piece => {
    const points: Vec3[] = xs.flatMap((x) => ring.map(([y, z]): Vec3 => [x, y, z + Math.tan((kink * Math.PI) / 180) * Math.max(0, x)])), triangles: [number, number, number][] = [];
    for (let j = 0; j + 1 < xs.length; j++) for (let i = 0; i < n; i++) {
      const a = j * n + i, b = j * n + ((i + 1) % n);
      triangles.push([a, b, b + n], [a, b + n, a + n]);
    }
    const end = first ? 0 : xs.length - 1, middle = points.length;
    points.push([xs[end], 0, points[end * n][2] - ring[0][1]]);
    for (let i = 0; i < n; i++) { const a = end * n + i, b = end * n + ((i + 1) % n); triangles.push(first ? [b, a, middle] : [a, b, middle]); }
    return { name, points, triangles, blend: (p) => band > 0 && Math.abs(p[0]) <= band + 1e-9 };
  };
  return subject([half('a', rows.filter((x) => x <= 0), true), half('b', rows.filter((x) => x >= 0), false)], { fused: [['a', 'b']], joins: [{ a: 'a', b: 'b', radius: 1.2 }] });
}
const TURN = 2 * Math.PI;
const oval = (a: number, b: number, sides: number): [number, number][] => Array.from({ length: sides }, (_, i) => [a * Math.cos((TURN * i) / sides), b * Math.sin((TURN * i) / sides)]);
/** Flat faces 6 mm wide and 0.4 mm apart, with a half-round rim in `steps` steps. */
const strip = (steps: number, across: number): [number, number][] => [1, -1].flatMap((s) => [
  ...Array.from({ length: steps }, (_, i): [number, number] => { const a = -Math.PI / 2 + (Math.PI * i) / steps; return [s * (3 + 0.2 * Math.cos(a)), s * 0.2 * Math.sin(a)]; }),
  ...Array.from({ length: across }, (_, i): [number, number] => [s * (3 - (6 * i) / across), s * 0.2]),
]);

(() => {})('the rounded rim of a leaf is no crease of its join, but a crease across it is', () => {
  const rings: [string, [number, number][]][] = [
    ...[2, 4, 8, 12, 16, 32].flatMap((k): [string, [number, number][]][] => [[`rim in ${k} steps`, strip(k, 6)], [`rim in ${k} steps, wide faces`, strip(k, 2)]]),
    ['oval 3 x 1', oval(3, 1, 16)], ['oval 3 x 1 fine', oval(3, 1, 32)], ['oval 3 x 0.5', oval(3, 0.5, 32)], ['oval 3 x 2', oval(3, 2, 16)],
  ];
  for (const [name, ring] of rings) for (const band of [0, 1]) {
    valid(cutLeaf(ring, band, 0), `${name}, band ${band}`);
    for (const kink of [8, 20]) fails(cutLeaf(ring, band, kink), 'join', 'join-crease', `${name}, band ${band}, ${kink} degrees`);
  }
});

// ---------------------------------------------------------------- contact

/** Closed body whose cross-section [z, half width, half length] changes with height. */
const loft = (name: string, sections: [number, number, number][]): Piece => {
  const o = box(name, [-1, -1, 0], [1, 1, 1]), points: Vec3[] = [], triangles: [number, number, number][] = [];
  sections.slice(1).forEach((top, i) => {
    const at = points.length, low = sections[i];
    points.push(...o.points.map(([x, y, z]): Vec3 => { const s = z ? top : low; return [x * s[1], y * s[2], s[0]]; }));
    // The box lists its floor first and its lid second; only the ends of the body keep theirs.
    o.triangles.forEach((t, k) => { if ((k < 2 && i) || (k > 1 && k < 4 && i + 2 < sections.length)) return; triangles.push([t[0] + at, t[1] + at, t[2] + at]); });
  });
  return { name, points, triangles };
};

(() => {})('a body with a narrow waist does not rest in a leaf it goes through', () => {
  for (const thick of [0.03, 0.04]) for (const [neck, slope] of [[0.01, 0.2], [0.004, 0.5], [0.002, 0.8]]) {
    const leaf = box('leaf', [-8.1, -8.3, -thick / 2], [8.2, 8.4, thick / 2]), at = (z: number): [number, number, number] => [z, neck + Math.abs(z) * slope, 3 + Math.abs(z) * slope];
    fails(subject([leaf, loft('blade', [at(-2), at(0), at(2)])], contact('leaf', 'blade')), 'penetration', 'same-side-contact', `${thick} ${neck}`);
    // Its lower half alone, set on the leaf from above.
    valid(subject([leaf, map(loft('blade', [at(0), at(2)]), ([x, y, z]) => [x, y, z + thick / 2 - 0.004])], contact('leaf', 'blade')), `on top ${thick} ${neck}`);
  }
});

/** Two leaves on edge, the rim of one coming down across the rim of the other, `sink` mm past the first touch. */
function rims(seed: number): (sink: number) => CheckSubject {
  const next = random(seed * 17 + 3), p = (a: number, b: number): number => a + (b - a) * next();
  const leaf = (part: string, direction: Vec3, facing: Vec3): Mesh => {
    const made = makeSheet({ part, length: 60, width: [[0.35, 22], [0.8, 12]], thickness: p(0.2, 0.6), bend: p(-40, 40), cup: p(-20, 20), base: { position: [0, 0, 0], direction, facing } });
    assert.ok(made.carrier, `${part} of seed ${seed}`);
    return made.carrier.tessellate(2);
  };
  const low = leaf('a', [1, p(-0.2, 0.2), p(-0.2, 0.2)], [p(-0.3, 0.3), 1, p(-0.5, 0.5)]), turn = p(0.5, 1.57);
  const high = leaf('b', [Math.cos(turn), Math.sin(turn), p(-0.2, 0.2)], [-Math.sin(turn), Math.cos(turn), p(-0.5, 0.5)]);
  const x = 30 - 30 * Math.cos(turn) + p(-8, 8), y = -30 * Math.sin(turn) + p(-3, 3);
  const at = (z: number): CheckSubject => {
    const both = assemble([low, { ...high, positions: high.positions.map((q, i) => q + [x, y, z][i % 3]) }]);
    assert.ok(both.mesh);
    return { mesh: both.mesh, contacts: [{ a: 'a', b: 'b' }], joins: [] };
  };
  const apart = (z: number): boolean => check(at(z)).contacts.every((c) => c.state === 'apart');
  let above = 40;
  while (apart(above - 1)) above--;
  let below = above - 1;
  for (let i = 0; i < 30; i++) { const z = (above + below) / 2; if (apart(z)) above = z; else below = z; }
  // Lifting by the sink frees the leaves, so whatever the depth, nothing goes through.
  return (sink) => at(above - sink);
}

(() => {})('two leaves rest rim on rim at any depth within the mark, and a still clip of them is certified', () => {
  // At 0.01 or 0.0195 mm the still check once refused each of these, or the motion check left them open.
  for (const seed of [16, 20, 24, 42]) {
    const scene = rims(seed);
    for (const sink of [0.002, 0.01, 0.0195]) {
      const s = scene(sink), r = valid(s, `seed ${seed}, sink ${sink}`);
      assert.equal(r.contacts[0].state, 'resting');
      if (sink <= 0.01) assert.equal(checkInterval(s, s).outcome, 'pass', `seed ${seed}, sink ${sink}, still`);
    }
    assert.equal(checkInterval(scene(-0.05), scene(0.01)).outcome, 'pass', `seed ${seed}, coming down`);
    const deep = check(scene(0.2));
    assert.equal(deep.contacts[0].state, 'fault', `seed ${seed}, 0.2 mm`);
    assert.equal(checkInterval(scene(0.01), scene(0.2)).outcome, 'fail', `seed ${seed}, sinking in`);
  }
});

// ---------------------------------------------------------------- folds

/** A block whose top has a ledge hanging over, with `rows` rows of triangles on the three faces there. */
function overhang(rows: number): Piece {
  const corners: [number, number][] = [[0, -5], [20, -5], [20, 2], [8, 2], [12, 1.3], [0, 0]];
  const outline = corners.flatMap(([x, z], k): [number, number][] => {
    const [a, b] = corners[(k + 1) % 6], n = k >= 2 && k <= 4 ? rows : 1;
    return Array.from({ length: n }, (_, i) => [x + ((a - x) * i) / n, z + ((b - z) * i) / n]);
  });
  const n = outline.length, points = [0, 6].flatMap((y) => [...outline, [14, 1.2]].map(([x, z]): Vec3 => [x, y, z])), triangles: [number, number, number][] = [];
  for (let i = 0; i < n; i++) {
    const a = i, b = (i + 1) % n, far = n + 1; // every corner of the outline can be seen from the middle point
    triangles.push([a, b, b + far], [a, b + far, a + far], [b, a, n], [a + far, b + far, n + far]);
  }
  return { name: 'pad', points, triangles: triangles.map(([a, b, c]) => [a, c, b]) };
}
/** Gives every triangle its own vertices, with the normal `of` says; by default the triangle's own. */
function faceted(s: CheckSubject, of = (n: Vec3): Vec3 => n): CheckSubject {
  const m = s.mesh, idx = m.indices, pick = <T extends Uint16Array | Uint32Array | Float64Array>(a: T, k = 1): number[] => [...idx].flatMap((v) => Array.from({ length: k }, (_, c) => a[k * v + c]));
  const at = (i: number): Vec3 => [m.positions[3 * idx[i]], m.positions[3 * idx[i] + 1], m.positions[3 * idx[i] + 2]];
  const normals = [...idx].flatMap((_, i) => { const t = i - (i % 3); return [...of(unit(cross(sub(at(t + 1), at(t)), sub(at(t + 2), at(t)))))]; });
  return { ...s, mesh: {
    ...m, positions: Float64Array.from(pick(m.positions, 3)), indices: Uint32Array.from(idx, (_, i) => i), vertexPart: Uint16Array.from(pick(m.vertexPart)), vertexChart: Uint16Array.from(pick(m.vertexChart)),
    uv: Float64Array.from(pick(m.uv, 2)), pointId: Uint32Array.from(pick(m.pointId)), surfaceNormals: Float64Array.from(normals), relief: new Float64Array(idx.length), bend: new Float64Array(idx.length),
  } };
}

(() => {})('an overhang gets one verdict however finely it is meshed', () => {
  // With normals that agree it is a shape. With normals that deny the turned face it is a fold.
  const deny = ([x, y, z]: Vec3): Vec3 => (z < -0.9 && x < 0 ? [0, 0, 1] : [x, y, z]);
  for (const rows of [1, 2, 3, 5]) {
    const s = subject([overhang(rows)]);
    valid(faceted(s), `${rows} rows`);
    fails(faceted(s, deny), 'fold', 'turned-triangle', `${rows} rows`);
  }
});

(() => {})('steep round bumps are no folds at any density', () => {
  const made = makeTube({ part: 's', points: [[0, 0, 0], [0, 0, 60]], radius: 10 });
  assert.ok(made.carrier);
  const [around, along] = made.carrier.charts[0].restSize;
  for (const [n, share] of [[6, 0.55], [8, 0.6], [10, 0.7]]) for (const per of [3.1, 3.7, 4.3, 5.3, 6.7]) {
    const wave = around / n, rows = Math.round(along / wave), high = share * wave;
    const layer: DetailLayer = {
      id: 'bumps', part: 's', wavelength: wave, bound: () => high,
      height: (_c, u, v) => ({ h: high * Math.cos(TURN * n * u) * Math.cos(TURN * rows * v + 1) * Math.sin(Math.PI * v) ** 2, slope: [0, 0] }),
    };
    const raised = applyRelief(made.carrier.tessellate(wave / per), layer, made.carrier);
    if (raised.status === 'infeasible') continue; // too tall for the bend of the stem, so there is no mesh to judge
    assert.ok(raised.mesh, JSON.stringify(raised.issues));
    // Seen from the axis every triangle faces outwards, so nothing can lie over anything else.
    const m = raised.mesh, corner = (i: number): Vec3 => [m.positions[3 * i], m.positions[3 * i + 1], m.positions[3 * i + 2]];
    for (let t = 0; t < m.indices.length; t += 3) {
      const [a, b, c] = [corner(m.indices[t]), corner(m.indices[t + 1]), corner(m.indices[t + 2])], f = cross(sub(b, a), sub(c, a));
      for (const q of [a, b, c]) if (q[2] > 0 && q[2] < 60) assert.ok(f[0] * q[0] + f[1] * q[1] > 0, 'the shape itself is folded');
    }
    valid({ mesh: m, contacts: [], joins: [] }, `${n} bumps, ${per} edges to a wave`);
  }
});

// ---------------------------------------------------------------- caps and charts

(() => {})('counts and limits that are no whole numbers are refused', () => {
  const s = subject([box('cube', [0, 0, 0], [1, 1, 1])]), junk = (more: object): CheckSubject => ({ ...s, ...more }) as CheckSubject;
  valid({ ...s, caps: PLANT_CAPS, bones: 0, textureSize: 0 });
  for (const x of [-5, null, '7', 2.5, NaN, Infinity]) {
    for (const caps of [PLANT_CAPS, undefined]) {
      fails(junk({ caps, bones: x }), 'caps', 'bad-caps', `bones ${x}`);
      fails(junk({ caps, textureSize: x }), 'caps', 'bad-caps', `texture ${x}`);
    }
    for (const limit of ['triangles', 'bones', 'textureSize']) fails(junk({ caps: { ...PLANT_CAPS, [limit]: x } }), 'caps', 'bad-caps', `limit on ${limit} ${x}`);
  }
  for (const caps of [null, {}, 'none']) fails(junk({ caps }), 'caps', 'bad-caps', JSON.stringify(caps));
});

(() => {})('every chart of a part needs its own id', () => {
  const s = subject([box('cube', [0, 0, 0], [1, 1, 1]), box('other', [3, 0, 0], [4, 1, 1])]), chart = s.mesh.parts[0].charts[0];
  const withCharts = (charts: unknown[]): CheckSubject => ({ ...s, mesh: { ...s.mesh, parts: [{ ...s.mesh.parts[0], charts }, s.mesh.parts[1]] } as Mesh });
  valid(withCharts([chart, { ...chart, id: 'more' }]));
  for (const [charts, code] of [[[chart, chart], 'duplicate-chart'], [[chart, {}], 'bad-parts'], [[chart, { ...chart, id: '' }], 'bad-parts'], [[null], 'bad-parts'], [[{ ...chart, id: 3 }], 'bad-parts']] as [unknown[], string][]) {
    const r = check(withCharts(charts));
    assert.equal(r.valid, false, code);
    assert.ok(codes(r, 'topology').includes(code), show(r));
  }
});
