// Unit tests of the still-mesh checker on small meshes whose answer is known by construction.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { check } from '../../src/check/index.ts';
import { NO_CHART, PLANT_CAPS } from '../../src/contract/types.ts';
import type { CheckReport, CheckSubject, Mesh, Vec3 } from '../../src/contract/types.ts';
import * as leafCore from '../../vendor/study/leaf/core/index.js';
import { box, codes, contact, grid, item, map, merge, rename, reversed, subject, turned, type Piece } from './shapes.ts';

const show = (r: CheckReport): string =>
  JSON.stringify(r.items.map((i) => [i.name, i.outcome, i.issues.map((x) => `${x.code}: ${x.message}`)])) + JSON.stringify(r.contacts);
const near = (got: number, want: number, slack: number, what: string): void =>
  assert.ok(Math.abs(got - want) <= slack, `${what}: got ${got}, wanted ${want} within ${slack}`);
/** Runs the checker and tests what must hold for every report. */
function run(s: CheckSubject): CheckReport {
  const r = check(s);
  assert.equal(r.valid, r.items.every((i) => i.outcome === 'pass' || i.outcome === 'skipped'), show(r));
  for (const i of r.items) {
    assert.equal(i.outcome === 'pass' || i.outcome === 'skipped', i.issues.length === 0, show(r));
    for (const x of i.issues) {
      assert.ok(x.parts.length > 0, `${x.code} names no part`);
      assert.ok((x.witnesses?.length ?? 0) <= 32, `${x.code} has too many witnesses`);
    }
  }
  return r;
}
const valid = (s: CheckSubject): CheckReport => {
  const r = run(s);
  assert.equal(r.valid, true, show(r));
  return r;
};
const fails = (s: CheckSubject, name: string, code: string): CheckReport => {
  const r = run(s);
  assert.equal(r.valid, false);
  assert.equal(item(r, name).outcome, 'fail', show(r));
  const issue = item(r, name).issues.find((i) => i.code === code);
  assert.ok(issue, `${code} missing: ${show(r)}`);
  assert.ok(issue.observed !== undefined && issue.limit !== undefined && issue.unit, `${code} lacks its numbers`);
  return r;
};
const change = (s: CheckSubject, edit: Partial<Record<keyof Mesh, unknown>>): CheckSubject => ({ ...s, mesh: { ...s.mesh, ...edit } as Mesh });
const cube = (): Piece => box('cube', [0, 0, 0], [1, 1, 1]);
const DEG = Math.PI / 180;

// ---------------------------------------------------------------- topology

test('a plain cube is valid', () => {
  const r = valid(subject([cube()]));
  near(item(r, 'topology').measured.smallestVolumeMm3, 1, 1e-12, 'volume');
  assert.deepEqual(r.items.map((i) => i.name), ['topology', 'self-crossing', 'fold', 'penetration', 'join', 'address', 'caps']);
});

test('a missing triangle opens a closed part, and is fine on an open one', () => {
  const p = { ...cube(), triangles: cube().triangles.slice(1) };
  const r = fails(subject([p]), 'topology', 'open-edge');
  assert.equal(item(r, 'topology').measured.openEdges, 3);
  valid(subject([{ ...p, closed: false }]));
});

test('one flipped triangle, and a whole body turned inside out', () => {
  const c = cube();
  const one = { ...c, triangles: c.triangles.map((t, i): [number, number, number] => (i === 4 ? [t[0], t[2], t[1]] : t)) };
  const r = fails(subject([one]), 'topology', 'inconsistent-winding');
  assert.equal(item(r, 'topology').measured.flippedEdges, 3);
  fails(subject([reversed(c)]), 'topology', 'inside-out');
});

test('bodies that meet in one edge or one corner are not manifold', () => {
  const edge = merge('two', [cube(), box('x', [1, 1, 0], [2, 2, 1])]);
  fails(subject([edge]), 'topology', 'non-manifold-edge');
  const point = merge('two', [cube(), box('x', [1, 1, 1], [2, 2, 2])]);
  fails(subject([point]), 'topology', 'non-manifold-vertex');
});

test('triangles without area, and slivers no float can orient', () => {
  const c = cube();
  // Split edge 0-1 on one side with a point on that edge: the far side stays whole, so a zero triangle fills it.
  const flat: Piece = { ...c, points: [...c.points, [0.5, 0, 0]], triangles: [...c.triangles.slice(2)] };
  flat.triangles = c.triangles.flatMap((t): [number, number, number][] => {
    const i = t.findIndex((v, k) => v === 0 && t[(k + 1) % 3] === 1);
    return i < 0 ? [t] : [[0, 8, t[(i + 2) % 3]], [8, 1, t[(i + 2) % 3]], [0, 1, 8]];
  });
  const r = fails(subject([flat]), 'topology', 'degenerate-triangle');
  assert.notEqual(item(r, 'self-crossing').outcome, 'pass');
  assert.notEqual(item(r, 'fold').outcome, 'pass');
});

test('a hollow is fine, a body buried in its own part is not', () => {
  const outer = box('x', [0, 0, 0], [5, 5, 5]), inner = box('y', [1, 1, 1], [2, 2, 2]);
  valid(subject([merge('pod', [outer, reversed(inner)])]));
  fails(subject([merge('pod', [outer, inner])]), 'topology', 'buried-surface');
});

test('vertices of one point must lie at one place', () => {
  const s = subject([cube()]);
  const v = s.mesh.positions.length / 3;
  // Give the first triangle its own copy of a vertex, first with rounding noise, then with a real crack.
  const twin = (shift: number): CheckSubject => {
    const m = s.mesh, from = m.indices[0];
    const indices = m.indices.slice();
    indices[0] = v;
    const more = <T extends Float64Array | Uint16Array | Uint32Array>(a: T, size: number): T => {
      const out = new (a.constructor as new (n: number) => T)(a.length + size);
      out.set(a);
      for (let k = 0; k < size; k++) out[a.length + k] = a[size * from + k];
      return out;
    };
    const positions = more(m.positions, 3);
    positions[3 * v] += shift;
    return change(s, {
      indices, positions, vertexPart: more(m.vertexPart, 1), vertexChart: more(m.vertexChart, 1), uv: more(m.uv, 2), pointId: more(m.pointId, 1),
      surfaceNormals: more(m.surfaceNormals, 3), relief: more(m.relief, 1), bend: more(m.bend, 1),
    });
  };
  valid(twin(1e-16));
  fails(twin(1e-3), 'topology', 'split-point');
});

test('unreadable input fails and leaves everything else undecided', () => {
  const s = subject([cube()]);
  const nan = s.mesh.positions.slice();
  nan[4] = NaN;
  const wild = s.mesh.indices.slice();
  wild[7] = 99;
  for (const [edit, code] of [
    [{ positions: nan }, 'non-finite'], [{ indices: wild }, 'index-out-of-range'], [{ indices: new Uint32Array(0), trianglePart: new Uint16Array(0) }, 'empty-mesh'],
    [{ trianglePart: new Uint16Array(12).fill(3) }, 'part-out-of-range'], [{ relief: new Float64Array(2) }, 'bad-length'], [{ positions: [...s.mesh.positions] }, 'bad-array'],
    [{ units: 'cm' }, 'bad-units'], [{ parts: [] }, 'bad-parts'], [{ positions: s.mesh.positions.map((x) => x * 1e9) }, 'out-of-scale'],
  ] as const) {
    const r = check(change(s, edit));
    assert.equal(r.valid, false, code);
    assert.ok(codes(r, 'topology').includes(code), `${code}: ${show(r)}`);
    for (const i of r.items.slice(1)) assert.equal(i.outcome, 'unresolved', `${code}/${i.name}`);
  }
  for (const junk of [undefined, null, {}, { mesh: null }, { mesh: {}, contacts: [], joins: [] }]) {
    assert.equal(check(junk as unknown as CheckSubject).valid, false);
  }
  const twice = subject([cube(), rename(map(cube(), ([x, y, z]) => [x + 5, y, z]), 'cube')]);
  assert.ok(codes(check(twice), 'topology').includes('duplicate-part'));
});

// ---------------------------------------------------------------- self-crossing

test('neighbours that share only a corner are still tested', () => {
  // Two triangles share point 0. The second one's far edge passes through the first.
  const s = (lift: number): CheckSubject => subject([{
    name: 'fan', closed: false, points: [[0, 0, 0], [4, 0, 0], [0, 4, 0], [2, 1, -1 + lift], [1, 2, 1 + lift]], triangles: [[0, 1, 2], [0, 3, 4]],
  }]);
  const r = fails(s(0), 'self-crossing', 'self-crossing');
  assert.deepEqual(item(r, 'self-crossing').issues[0].witnesses, [0, 1]);
  assert.equal(item(run(s(1.5)), 'self-crossing').outcome, 'pass');
});

test('neighbours folded flat onto each other overlap', () => {
  const r = run(subject([{ name: 'fold', closed: false, points: [[0, 0, 0], [2, 0, 0], [0, 2, 0], [0.5, 1.5, 0]], triangles: [[0, 1, 2], [1, 0, 3]] }]));
  assert.ok(codes(r, 'self-crossing').includes('coplanar-overlap'), show(r));
  assert.ok(codes(r, 'fold').includes('folded-surface'), show(r));
});

test('two layers of one part: overlapping, too close, and clear', () => {
  const layers = (gap: number): CheckSubject => subject([merge('leaf', [box('x', [0, 0, 0], [3, 3, 1]), box('y', [0.3, 0.4, 1 + gap], [2.1, 2.2, 2])])]);
  fails(layers(0), 'self-crossing', 'coplanar-overlap');
  fails(layers(1e-7), 'self-crossing', 'self-touching');
  valid(layers(1e-4));
});

test('coplanar neighbours that lie side by side are clean', () => {
  valid(subject([grid('plane', 12, 9, (i, j) => [i, j, 0])]));
  valid(subject([grid('tilted', 12, 9, (i, j) => [0.1 * i + 0.7 * j, 0.3 * i - 0.2 * j, 0.9 * i + 0.1 * j])]));
});

test('a crossing between parts names both, the place and the count', () => {
  const r = fails(subject([box('a', [0, 0, 0], [2, 2, 2]), box('b', [1.3, 0.4, 0.5], [3, 1.6, 1.7])]), 'self-crossing', 'self-crossing');
  const issue = item(r, 'self-crossing').issues[0];
  assert.deepEqual(issue.parts, ['a', 'b']);
  near((issue.at as Vec3)[0], 2, 1e-9, 'place on the wall of a');
  assert.equal(issue.limit, 0);
});

// ---------------------------------------------------------------- fold

const sheet = (z: (x: number, y: number) => number, x = (i: number, _j: number) => i): Piece => grid('leaf', 6, 6, (i, j) => [x(i, j), j, z(i, j)]);
/** One vertex dragged past its neighbour and lifted a little, so nothing crosses but a triangle turns over. */
const dragged = (): Piece => sheet((i, j) => (i === 3 && j === 3 ? 0.15 : 0), (i, j) => (i === 3 && j === 3 ? 4.6 : i));

test('a triangle turned against its surface normals', () => {
  const s = subject([dragged()]);
  const up = new Float64Array(s.mesh.surfaceNormals.length).map((_, i) => (i % 3 === 2 ? 1 : 0));
  fails(change(s, { surfaceNormals: up }), 'fold', 'turned-triangle');
});

test('the fold is found from triangles alone when the normals were bent to match', () => {
  const s = subject([dragged()]);
  const r = fails(s, 'fold', 'folded-surface');
  assert.equal(codes(r, 'fold').includes('relief-too-tall'), false);
});

test('sharp rims and sharp corners are not folds', () => {
  // A blade with a knife edge: the two faces meet at about 6 degrees.
  valid(subject([map(box('blade', [0, 0, 0], [4, 4, 1]), ([x, y, z]) => [x, y, z === 1 ? 0.2 + 0.1 * x : 0.2 - 0.1 * x])]));
  valid(subject([box('thin', [0, 0, 0], [5, 5, 0.05])]));
});

test('relief as tall as the bend radius, on either side of the surface', () => {
  const s = subject([sheet(() => 0)]);
  const with_ = (h: number, k: number): CheckSubject => change(s, { relief: s.mesh.relief.map(() => h), bend: s.mesh.bend.map(() => k) });
  valid(with_(0.5, 1.99));
  const r = fails(with_(0.5, 2), 'fold', 'relief-too-tall');
  assert.equal(item(r, 'fold').issues[0].observed, 1);
  fails(with_(-0.5, 2), 'fold', 'relief-too-tall');
  fails(with_(0.5, -1), 'fold', 'bad-surface-data');
  fails(with_(NaN, 1), 'fold', 'bad-surface-data');
  fails(change(s, { surfaceNormals: s.mesh.surfaceNormals.map(() => 0) }), 'fold', 'bad-surface-data');
});

// ---------------------------------------------------------------- contact

const boxes = (depth: number, more: Partial<CheckSubject> = {}): CheckSubject =>
  subject([box('a', [0, 0, 0], [3, 3, 3]), box('b', [3 - depth, 0.7, 0.6], [5, 2.1, 2.2])], more);

test('declared contact rests up to 0.02 mm, deeper is penetration', () => {
  for (const [depth, state] of [[-0.001, 'apart'], [0, 'resting'], [0.01, 'resting'], [0.0199, 'resting'], [0.0201, 'fault'], [0.05, 'fault'], [0.4, 'fault']] as const) {
    const r = run(boxes(depth, contact('b', 'a')));
    assert.equal(r.contacts.length, 1);
    assert.equal(r.contacts[0].state, state, `${depth}: ${show(r)}`);
    assert.equal(r.valid, state !== 'fault');
    near(r.contacts[0].depth, Math.max(0, depth), 1e-4, `depth of ${depth}`);
    if (state === 'fault') assert.ok(codes(r, 'penetration').includes('penetration'));
  }
});

test('undeclared parts must stay apart, even when they only touch', () => {
  assert.deepEqual(valid(boxes(-0.001)).contacts, []);
  for (const depth of [0, 0.01, 0.5]) {
    const r = fails(boxes(depth), 'penetration', 'undeclared-contact');
    assert.equal(r.contacts[0].state, 'fault');
    assert.equal(r.contacts[0].declared, false);
  }
});

test('depth is found where only edges cross', () => {
  // Two long ridges, one pointing up and one down at right angles to it. No vertex is near the crossing.
  const ridge = (name: string, tip: number, up: number, along: 0 | 1): Piece => {
    const at = (s: number, w: number, z: number): Vec3 => (along ? [w, s, z] : [s, w, z]);
    const p: Piece = {
      name, points: [-5, 5].flatMap((s) => [at(s, 0, tip), at(s, -2, tip - 2 * up), at(s, 2, tip - 2 * up)]),
      triangles: [[0, 1, 2], [3, 5, 4], [0, 3, 4], [0, 4, 1], [1, 4, 5], [1, 5, 2], [2, 5, 3], [2, 3, 0]],
    };
    return (up > 0) === (along === 0) ? p : reversed(p);
  };
  const cross = (overlap: number): CheckSubject => {
    const pieces = [ridge('low', overlap, 1, 0), ridge('high', 0, -1, 1)];
    const s = subject(pieces, contact('low', 'high'));
    return item(check(s), 'topology').outcome === 'pass' ? s : subject(pieces.map(reversed), contact('low', 'high'));
  };
  // The tip lies `overlap` under a wedge with 45 degree sides, so its depth is overlap / sqrt(2).
  for (const [overlap, state] of [[0.02, 'resting'], [0.04, 'fault']] as const) {
    const r = run(cross(overlap));
    assert.equal(r.contacts[0].state, state, show(r));
    near(r.contacts[0].depth, overlap / Math.SQRT2, 1e-4, 'ridge depth');
  }
});

test('a body inside another is a fault although nothing crosses', () => {
  const inside = [box('pod', [0, 0, 0], [5, 5, 5]), box('seed', [1, 1, 1], [2, 2, 2])];
  for (const s of [subject(inside), subject(inside, contact('pod', 'seed')), subject([...inside].reverse())]) {
    const r = fails(s, 'penetration', 'swallowed');
    assert.equal(item(r, 'self-crossing').outcome, 'pass');
    assert.equal(r.contacts[0].state, 'fault');
  }
  // Just under the skin: shallower than 0.02 mm, still swallowed.
  fails(subject([inside[0], box('seed', [1, 1, 4.985], [2, 2, 4.995])], contact('pod', 'seed')), 'penetration', 'swallowed');
  // In a real hollow it is simply apart.
  valid(subject([merge('pod', [inside[0], reversed(box('x', [0.5, 0.5, 0.5], [3, 3, 3]))]), inside[1]]));
});

test('blades too thin to be deep still may not pass through each other', () => {
  const blade = (name: string, turn: number): Piece => map(box(name, [-5, -0.005, -5], [5, 0.005, 5]), ([x, y, z]) => [
    x * Math.cos(turn) - y * Math.sin(turn), x * Math.sin(turn) + y * Math.cos(turn), turn ? 1.1 * z + 0.3 : z,
  ]);
  for (const deg of [90, 45, 20]) {
    const r = fails(subject([blade('a', 0), blade('b', deg * DEG)], contact('a', 'b')), 'penetration', 'same-side-contact');
    assert.ok(r.contacts[0].depth < 0.02);
  }
});

test('coincident surfaces must face each other to rest', () => {
  const r = fails(subject([box('a', [0, 0, 0], [5, 5, 5]), box('b', [1, 1, 4.99], [2, 2, 5])], contact('a', 'b')), 'penetration', 'same-side-contact');
  assert.equal(r.contacts[0].state, 'fault');
  const same = [box('a', [0, 0, 0], [2, 2, 2]), box('b', [0, 0, 0], [2, 2, 2])];
  assert.equal(run(subject(same, contact('a', 'b'))).contacts[0].state, 'fault');
});

test('depth against an open surface cannot be measured, so it is unresolved', () => {
  const a = map(grid('a', 4, 4, (i, j) => [i, j, 0]), (p) => p);
  const b = map(grid('b', 4, 4, (i, j) => [i + 0.3, 1.7, j - 2.2]), (p) => p);
  const r = run(subject([a, b], contact('a', 'b')));
  assert.equal(r.valid, false);
  assert.equal(item(r, 'penetration').outcome, 'unresolved', show(r));
  assert.equal(item(r, 'self-crossing').outcome, 'unresolved');
  assert.equal(r.contacts[0].state, 'unresolved');
  assert.equal(item(run(subject([a, b])), 'penetration').outcome, 'fail');
});

/** Conforming blocks: faces that two blocks share vanish, within a part and between fused parts. */
function blocks(parts: Record<string, [Vec3, Vec3][]>): Piece[] {
  const key = (p: Piece, t: number): string => p.triangles.slice(t, t + 2).flat().map((i) => p.points[i].join()).filter((x, i, all) => all.indexOf(x) === i).sort().join('|');
  const all = Object.entries(parts).flatMap(([name, list]) => list.map(([lo, hi]) => box(name, lo, hi)));
  const seen = new Map<string, number>();
  for (const p of all) for (let t = 0; t < 12; t += 2) seen.set(key(p, t), (seen.get(key(p, t)) ?? 0) + 1);
  return Object.keys(parts).map((name) => merge(name, all.filter((p) => p.name === name).map((p) => ({ ...p, triangles: p.triangles.filter((_, t) => seen.get(key(p, t - (t % 2))) === 1) }))));
}

test('two parts of one joined body may rest on each other, within the same limit', () => {
  // A base with two prongs whose arms reach towards each other and overlap by `depth` in the middle.
  const prongs = (depth: number, declared: boolean): CheckSubject => subject(blocks({
    base: [0, 2, 4, 6, 8].map((x): [Vec3, Vec3] => [[x, 0, 0], [x + 2, 3, 1]]),
    left: [[[2, 0, 1], [4, 3, 3]], [[2, 0, 3], [4, 3, 4]], [[4, 0, 3], [5 + depth, 3, 4]]],
    right: [[[6, 0, 1], [8, 3, 3]], [[6, 0, 3], [8, 3, 4]], [[5, 0, 3], [6, 3, 4]]],
  }), { fused: [['base', 'left', 'right']], joins: [{ a: 'base', b: 'left', radius: 1 }, { a: 'base', b: 'right', radius: 1 }], ...(declared ? contact('left', 'right') : {}) });
  for (const [depth, declared, state] of [[-0.01, true, 'apart'], [0.01, true, 'resting'], [0.05, true, 'fault'], [0.01, false, 'fault']] as const) {
    const r = run(prongs(depth, declared));
    assert.equal(item(r, 'topology').outcome, 'pass', show(r));
    assert.equal(r.contacts[0].state, state, `${depth} ${declared}: ${show(r)}`);
    near(r.contacts[0].depth, Math.max(0, depth), 1e-4, `depth of ${depth}`);
    assert.equal(item(r, 'penetration').outcome, state === 'fault' ? 'fail' : 'pass');
  }
});

test('contacts must name two real parts', () => {
  fails(subject([cube()], contact('cube', 'ghost')), 'penetration', 'bad-declaration');
  fails(subject([cube()], contact('cube', 'cube')), 'penetration', 'bad-declaration');
});

test('a solved leaf rests on its branch; pressing the branch 0.05 mm further is a fault', () => {
  // The case that gave 252 false crossings to exact rules. The vendored solver only makes the shape.
  const core = leafCore as unknown as { build(r: unknown, f: unknown): any; createBranch(b: unknown): any };
  const solved = core.build({ route: { wrap: 120 } }, {});
  assert.equal(solved.status, 'ok');
  const branch = solved.fixture.branch;
  const piece = (name: string, m: { positions: ArrayLike<number>; indices: ArrayLike<number> }): Piece => ({
    name,
    points: Array.from({ length: m.positions.length / 3 }, (_, i): Vec3 => [m.positions[3 * i], m.positions[3 * i + 1], m.positions[3 * i + 2]]),
    triangles: Array.from({ length: m.indices.length / 3 }, (_, i): [number, number, number] => [m.indices[3 * i], m.indices[3 * i + 1], m.indices[3 * i + 2]]),
  });
  const scene = (radius: number): CheckSubject => subject([piece('leaf', solved.mesh), piece('branch', core.createBranch({ ...branch, radius }).mesh(60, 128))], contact('leaf', 'branch'));
  const rests = valid(scene(branch.radius));
  assert.equal(rests.contacts[0].state, 'resting');
  const pressed = fails(scene(branch.radius + 0.05), 'penetration', 'penetration');
  near(pressed.contacts[0].depth, 0.05, 0.01, 'planted depth');
});

// ---------------------------------------------------------------- join

const joined = (a: Piece, b: Piece, radius = 5): CheckSubject => subject([a, b], { fused: [['a', 'b']], joins: [{ a: 'a', b: 'b', radius }] });
/** A round stem and a cone that leaves it at `kink` degrees. */
const cone = (sides: number, kink: number, step: number): CheckSubject => joined(
  turned('a', [-3, -2, -1, 0].map((i): [number, number] => [5, i * step]), sides, true, false),
  turned('b', [0, 1, 2, 3].map((i): [number, number] => [5 - Math.sin(kink * DEG) * i * step, Math.cos(kink * DEG) * i * step]), sides, false, true),
);
/** Two halves of a ball, the upper one tipped inwards by `kink` all round. */
const ball = (rows: number, kink: number): CheckSubject => {
  const step = 90 / rows * DEG;
  const lower = Array.from({ length: rows }, (_, i): [number, number] => [10 * Math.cos((i + 1 - rows) * step), 10 * Math.sin((i + 1 - rows) * step)]);
  const upper = Array.from({ length: rows }, (_, i): [number, number] => {
    const x = 10 * Math.cos(i * step) - 10, z = 10 * Math.sin(i * step), k = kink * DEG;
    return [10 + x * Math.cos(k) - z * Math.sin(k), x * Math.sin(k) + z * Math.cos(k)];
  });
  return joined(turned('a', lower, 4 * rows, true, false), turned('b', upper, 4 * rows, false, true));
};

test('curvature is not a crease, however coarse', () => {
  for (const rows of [3, 4, 8]) {
    // Neighbouring triangles turn by up to 30 degrees here; the surface is smooth.
    const r = valid(ball(rows, 0));
    assert.ok(item(r, 'join').measured.largestCreaseDeg < 0.1, `${rows}: ${show(r)}`);
  }
  valid(cone(6, 0, 3));
});

test('a real crease is measured on straight and on curved surfaces', () => {
  for (const kink of [3, 8, -8, 20]) {
    const s = cone(24, kink, 0.8), r = run(s);
    near(item(r, 'join').measured.largestCreaseDeg, Math.abs(kink), 0.3, `cone ${kink}`);
    assert.equal(item(r, 'join').outcome, Math.abs(kink) > 5 ? 'fail' : 'pass');
  }
  for (const rows of [4, 8]) {
    const r = fails(ball(rows, 8), 'join', 'join-crease');
    near(item(r, 'join').measured.largestCreaseDeg, 8, 0.3, `ball ${rows}`);
    near((item(r, 'join').issues[0].at as Vec3)[2], 0, 1e-9, 'the crease is at the seam');
  }
});

test('joined parts must share edges, and shared edges must be declared', () => {
  const s = cone(12, 0, 1);
  fails({ ...s, joins: [] }, 'join', 'undeclared-join');
  const loose = { ...subject([turned('a', [[5, 0], [5, 3]], 12, true, true), turned('b', [[5, 4], [5, 7]], 12, true, true)]), joins: s.joins };
  fails(loose, 'join', 'not-joined');
  fails({ ...s, joins: [{ a: 'a', b: 'b', radius: 0 }] }, 'join', 'bad-declaration');
  fails({ ...s, joins: [...s.joins, { a: 'a', b: 'ghost', radius: 1 }] }, 'join', 'bad-declaration');
  // Open rims that only lie at the same place are not joined at all.
  const split = subject([turned('a', [[5, 0], [5, 3]], 12, true, false), turned('b', [[5, 3], [5, 7]], 12, false, true)], { joins: s.joins });
  assert.ok(codes(run(split), 'topology').includes('open-edge'));
});

test('a blend may reach one local radius', () => {
  const s = (radius: number): CheckSubject => {
    const blend = (p: Vec3): boolean => Math.abs(p[2]) <= 2 && Math.hypot(p[0], p[1]) > 1;
    return joined({ ...turned('a', [[5, -5], [5, -4], [5, -3], [5, -2], [5, -1], [5, 0]], 16, true, false), blend }, { ...turned('b', [[5, 0], [5, 1], [5, 2], [5, 3], [5, 4]], 16, false, true), blend }, radius);
  };
  near(item(valid(s(2)), 'join').measured.largestReachRadii, 1, 1e-9, 'reach');
  const r = fails(s(1.9), 'join', 'blend-too-wide');
  near(item(r, 'join').issues[0].observed as number, 2, 1e-9, 'reach in mm');
});

// ---------------------------------------------------------------- address

const flat = (): CheckSubject => {
  const s = subject([grid('leaf', 10, 10, (i, j) => [i, j, 0])]);
  return { ...change(s, { uv: s.mesh.uv.map((_, i) => s.mesh.positions[3 * Math.floor(i / 2) + (i % 2)] / 10) }), resolve: (_p, _c, u, v) => [10 * u, 10 * v, 0] };
};

test('addresses are recovered by share of area', () => {
  const r = valid(flat());
  assert.equal(item(r, 'address').measured.recoveredShare, 1);
  // Everything with x under 0.5 mm is off: the first column of vertices, and with it the first column of squares, a tenth
  // of the area. A triangle whose one corner is off lies off its surface as a whole, not just by a third.
  const shifted = (upTo: number, by: number): CheckSubject => ({ ...flat(), resolve: (_p, _c, u, v) => [10 * u, 10 * v, 10 * u < upTo ? by : 0] });
  near(item(run(shifted(0.5, 1)), 'address').measured.recoveredShare, 0.9, 1e-9, 'one column');
  const bad = fails(shifted(1.5, 1), 'address', 'address-lost');
  near(item(bad, 'address').measured.recoveredShare, 0.8, 1e-9, 'two columns');
  valid(shifted(20, 0.049));
  fails(shifted(20, 0.051), 'address', 'address-lost');
});

test('addresses that cannot be right', () => {
  const s = flat();
  fails(change(s, { uv: s.mesh.uv.map((x, i) => (i === 6 ? 1.01 : x)) }), 'address', 'address-out-of-range');
  fails(change(s, { uv: s.mesh.uv.map((x, i) => (i === 6 ? NaN : x)) }), 'address', 'address-out-of-range');
  fails(change(s, { vertexChart: s.mesh.vertexChart.map(() => 1) }), 'address', 'unknown-chart');
  fails(change(s, { vertexChart: s.mesh.vertexChart.map(() => NO_CHART) }), 'address', 'blend-without-join');
  fails({ ...s, resolve: () => undefined }, 'address', 'address-lost');
  fails({ ...s, resolve: () => [NaN, 0, 0] }, 'address', 'address-lost');
  valid({ ...s, resolve: undefined });
  const two = subject([cube(), box('far', [5, 0, 0], [6, 1, 1])]);
  fails(change(two, { vertexPart: two.mesh.vertexPart.map(() => 0) }), 'address', 'foreign-vertex');
});

test('a lookup that throws leaves the address undecided, never valid', () => {
  const r = run({ ...flat(), resolve: () => { throw new Error('no such chart'); } });
  assert.equal(item(r, 'address').outcome, 'unresolved');
  assert.match(item(r, 'address').issues[0].message, /no such chart/);
  assert.equal(r.valid, false);
});

// ---------------------------------------------------------------- caps, report

test('caps count only when set', () => {
  const s = subject([cube()]);
  assert.equal(item(valid(s), 'caps').outcome, 'skipped');
  valid({ ...s, caps: PLANT_CAPS, bones: 75 });
  fails({ ...s, caps: { ...PLANT_CAPS, triangles: 11 } }, 'caps', 'too-many-triangles');
  fails({ ...s, caps: PLANT_CAPS, bones: 76 }, 'caps', 'too-many-bones');
  fails({ ...s, caps: PLANT_CAPS, bones: NaN }, 'caps', 'too-many-bones');
  valid({ ...s, caps: PLANT_CAPS, textureSize: 2048 });
  fails({ ...s, caps: PLANT_CAPS, textureSize: 2049 }, 'caps', 'texture-too-large');
});

test('the same subject gives the same report, and the hash follows every input', () => {
  const s = boxes(0.05, contact('a', 'b'));
  const strip = (r: CheckReport): unknown => ({ ...r, ms: 0 });
  assert.deepEqual(strip(check(s)), strip(check(s)));
  const base = check(s).subjectHash;
  assert.match(base, /^[0-9a-f]{64}$/);
  const moved = s.mesh.positions.slice();
  moved[0] -= 1e-12;
  const others = [change(s, { positions: moved }), { ...s, contacts: [] }, { ...s, caps: PLANT_CAPS }, { ...s, bones: 1 }, { ...s, textureSize: 1 }, { ...s, resolve: () => undefined }, change(s, { relief: s.mesh.relief.map(() => 1) })];
  assert.equal(new Set([base, ...others.map((x) => check(x).subjectHash)]).size, others.length + 1);
});

test('the checker does not change what it is given', () => {
  const s = boxes(0.05, contact('a', 'b'));
  const copy = structuredClone(s.mesh);
  check(s);
  assert.deepEqual(s.mesh, copy);
});
