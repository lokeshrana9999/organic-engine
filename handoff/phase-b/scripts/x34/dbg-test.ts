// More of what near-misses.test.ts holds: faults that passed and good shapes that were refused, on parts as
// the carriers make them.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { makeBulk, makeSheet, makeTube } from 'file:///E:/projects/personal/engine/src/carriers/index.ts';
import { check, checkInterval } from 'file:///C:/Users/lokes/AppData/Local/Temp/claude/s/622419409127/scratchpad/x34/dbg/src/check/index.ts';
import { NO_CHART, type Carrier, type CheckReport, type CheckSubject, type Mesh, type Vec3 } from 'file:///E:/projects/personal/engine/src/contract/types.ts';
import { assemble, surfaceLookup } from 'file:///E:/projects/personal/engine/src/mesh/index.ts';
import { add, len, mul, random, sub } from 'file:///E:/projects/personal/engine/test/support.ts';
import { box, codes, contact, item, map, rename, subject, turned, type Piece } from 'file:///E:/projects/personal/engine/test/check/shapes.ts';

const show = (r: CheckReport): string => JSON.stringify([r.items.filter((i) => i.issues.length).map((i) => [i.name, i.outcome, i.issues]), r.contacts]);
const valid = (s: CheckSubject, what: string): CheckReport => {
  const r = check(s);
  assert.equal(r.valid, true, `${what} ${show(r)}`);
  return r;
};
const made = (r: { carrier?: Carrier; issues: readonly unknown[] }): Carrier => {
  assert.ok(r.carrier, JSON.stringify(r.issues));
  return r.carrier;
};
const corner = (m: Mesh, i: number): Vec3 => [m.positions[3 * i], m.positions[3 * i + 1], m.positions[3 * i + 2]];

// ---------------------------------------------------------------- address

test('one vertex pulled out of a small body is no rounding matter', () => {
  const bud = made(makeBulk({ part: 'bud', spine: [[0, 0, 0], [6, 0, 2]], sections: [{ at: 0.5, width: 5, height: 4 }] })), mesh = bud.tessellate(2.4), resolve = surfaceLookup([bud]);
  valid({ mesh, contacts: [], joins: [], resolve }, 'as made');
  for (let v = 0; v < mesh.pointId.length; v += 3) {
    const positions = mesh.positions.map((x, i) => (mesh.pointId[Math.floor(i / 3)] === mesh.pointId[v] ? x + 3 * mesh.surfaceNormals[3 * v + (i % 3)] : x));
    assert.equal(check({ mesh: { ...mesh, positions }, contacts: [], joins: [], resolve }).valid, false, `vertex ${v} by 3 mm`);
  }
});

// ---------------------------------------------------------------- contact

const tetra = (name: string, points: Vec3[]): Piece => ({ name, points, triangles: [[0, 2, 1], [0, 1, 3], [1, 2, 3], [0, 3, 2]] });

test('two parts inside a third are found there, also when they touch each other', () => {
  const big = box('big', [-10, -10, -10], [10, 10, 10]);
  for (const size of [0.5, 3, 5]) for (const gap of [0, 1]) {
    const a = tetra('a', [[0, 0, 0], [size, 0, 0], [0, size, 0], [0, 0, size]]), b = rename(map(a, ([x, y, z]) => [-x - gap, y, -z]), 'b');
    const r = check(subject([big, a, b], contact('a', 'b'))), what = `${size} mm, ${gap} mm apart: ${show(r)}`;
    assert.equal(r.valid, false, what);
    for (const part of ['a', 'b']) assert.equal(r.contacts.find((c) => c.a === 'big' && c.b === part)?.state, 'fault', what);
  }
});

test('a pointed solid rests on a table however it leans', () => {
  const table = box('table', [-20, -20, -5], [20, 20, 0]);
  for (let seed = 1; seed <= 60; seed++) {
    const next = random(seed), p = (a: number, b: number): number => a + (b - a) * next();
    // The point is the lowest corner, but one side of the solid leans out over it and faces down like the table's floor.
    const lean = p(1.4, 2.4), turn = p(0, 6.28), up = p(1, 3), wide = p(1.2, 2), base = [0, 2.1, 4.2].map((a): Vec3 => {
      const x = lean + wide * Math.cos(a), y = wide * Math.sin(a);
      return [x * Math.cos(turn) - y * Math.sin(turn), x * Math.sin(turn) + y * Math.cos(turn), up];
    });
    for (const sink of [0.004, 0.015]) {
      const r = valid(subject([table, map(tetra('point', [base[0], base[2], base[1], [0, 0, 0]]), ([x, y, z]) => [x, y, z - sink])], contact('table', 'point')), `seed ${seed}, ${sink} mm`);
      assert.equal(r.contacts[0].state, 'resting');
    }
    const deep = check(subject([table, map(tetra('point', [base[0], base[2], base[1], [0, 0, 0]]), ([x, y, z]) => [x, y, z - 0.1])], contact('table', 'point')));
    assert.equal(deep.valid, false, `seed ${seed}, 0.1 mm`);
  }
});

/** A bent leaf coming down on a stem or on another leaf, `sink` mm past the first touch. */
function laid(seed: number): (sink: number) => CheckSubject {
  const next = random(seed * 31 + 7), p = (a: number, b: number): number => a + (b - a) * next();
  const under = seed % 2
    ? made(makeSheet({ part: 'under', length: 40, width: [[0.5, 16]], thickness: 0.2, bend: p(-60, 60), cup: p(-40, 40), base: { position: [0, 0, 0], direction: [1, 0, 0], facing: [0, 0, 1] } }))
    : made(makeTube({ part: 'under', points: [[0, 0, 0], [20, p(-3, 3), p(-3, 3)], [40, 0, 0]], radius: [[0, 2.5], [1, 1.2]] }));
  const leaf = made(makeSheet({
    part: 'leaf', length: 24, width: [[0.5, 9]], thickness: p(0.1, 0.25), bend: p(-70, 70), cup: p(-80, 80), twist: p(-50, 50),
    base: { position: [p(14, 26), p(-15, -8), 0], direction: [p(-0.3, 0.3), 1, p(-0.4, 0.4)], facing: [p(-0.3, 0.3), 0, 1] },
  }));
  const low = under.tessellate(1.8), high = leaf.tessellate(1.8);
  const at = (z: number): CheckSubject => {
    const both = assemble([low, { ...high, positions: high.positions.map((x, i) => (i % 3 === 2 ? x + z : x)) }]);
    assert.ok(both.mesh);
    return { mesh: both.mesh, contacts: [{ a: 'under', b: 'leaf' }], joins: [] };
  };
  const apart = (z: number): boolean => check(at(z)).contacts.every((c) => c.state === 'apart');
  let above = 25;
  while (above > -25 && apart(above - 0.15)) above -= 0.15;
  assert.ok(above > -25, `seed ${seed}: the leaf misses`);
  let below = above - 0.15;
  for (let i = 0; i < 30; i++) { const z = (above + below) / 2; if (apart(z)) above = z; else below = z; }
  return (sink) => at(above - sink);
}

test('a leaf at rest on a stem or on a leaf is certified while it lies still, is lifted off and settles', () => {
  for (let seed = 1; seed <= 12; seed++) {
    const scene = laid(seed);
    for (const sink of [0.002, 0.008, 0.015]) {
      const s = scene(sink), what = `seed ${seed}, ${sink} mm`;
      assert.equal(valid(s, what).contacts[0].state, 'resting', what);
      for (const [name, from, to] of [['still', s, s], ['lifted', s, scene(-4)], ['settling', scene(0.001), s]] as const) {
        const r = checkInterval(from, to);
        assert.equal(r.outcome, 'pass', `${what}, ${name}: ${JSON.stringify(r)}`);
      }
    }
    assert.equal(checkInterval(scene(0.008), scene(0.3)).outcome, 'fail', `seed ${seed}, pushed in`);
  }
});

// ---------------------------------------------------------------- joins

/**
 * One body cut into two parts along a row of its mesh, where `side` passes 0, with a blend that takes in `share`
 * of a local radius on both sides. The surface stays as it was, so it has no crease.
 */
function halved(c: Carrier, mesh: Mesh, side: (i: number) => number, share: number): CheckSubject {
  const nt = mesh.trianglePart.length, trianglePart = new Uint16Array(nt), vertexPart = new Uint16Array(mesh.pointId.length), across = new Map<string, number>(), seam: [Vec3, Vec3][] = [];
  for (let t = 0; t < nt; t++) trianglePart[t] = [0, 1, 2].reduce((s, k) => s + side(mesh.indices[3 * t + k]), 0) < 0 ? 0 : 1;
  for (let i = 0; i < mesh.indices.length; i++) {
    const t = Math.floor(i / 3), a = mesh.indices[i], b = mesh.indices[i % 3 === 2 ? i - 2 : i + 1], pair = [mesh.pointId[a], mesh.pointId[b]].sort((x, y) => x - y).join();
    vertexPart[a] = trianglePart[t];
    const other = across.get(pair);
    if (other === undefined) across.set(pair, t);
    else if (trianglePart[other] !== trianglePart[t]) seam.push([corner(mesh, a), corner(mesh, b)]);
  }
  const long = seam.map(([a, b]) => len(sub(a, b))), total = long.reduce((x, y) => x + y, 0);
  const middle = seam.reduce((s, [a, b], i) => add(s, mul(add(a, b), long[i] / 2 / total)), [0, 0, 0] as Vec3);
  const radius = seam.reduce((s, [a, b], i) => s + ((len(sub(a, middle)) + len(sub(b, middle))) * long[i]) / 2 / total, 0);
  const vertexChart = mesh.vertexChart.map((x, i) => (seam.some(([a]) => len(sub(a, corner(mesh, i))) < share * radius) ? NO_CHART : x)), lookup = surfaceLookup([c]);
  return {
    mesh: { ...mesh, parts: ['a', 'b'].map((name) => ({ ...mesh.parts[0], name })), trianglePart, vertexPart, vertexChart },
    contacts: [], joins: [{ a: 'a', b: 'b', radius }], resolve: (_part, chart, u, v) => lookup(c.part, chart, u, v),
  };
}

test('a thin leaf cut across, with a wide blend, is no crease for its own rounded rim', () => {
  for (const [thickness, bend, cup] of [[0.1, 0, 0], [0.15, 0, 0], [0.12, 50, 30]]) for (const edge of [1.5, 0.8]) {
    const c = made(makeSheet({ part: 'x', length: 44, width: [[0.3, 16], [0.6, 20]], thickness, bend, cup, base: { position: [0, 0, 0], direction: [1, 0, 0], facing: [0, 0, 1] } })), m = c.tessellate(edge);
    const chart = (i: number): string => m.parts[0].charts[m.vertexChart[i]].id;
    // How far along the leaf a vertex lies, taken from where it is on the flat leaf the bent one comes from.
    const flat = made(makeSheet({ part: 'x', length: 44, width: [[0.3, 16], [0.6, 20]], thickness, base: { position: [0, 0, 0], direction: [1, 0, 0], facing: [0, 0, 1] } }));
    const along = (i: number): number => flat.evaluate(chart(i), m.uv[2 * i], m.uv[2 * i + 1]).point[0] - 21;
    valid(halved(c, m, along, 0.8), `${thickness} mm thick, bend ${bend}, edge ${edge}`);
  }
});

test('a smooth pad cut across is never called creased, and is certified when the mesh is fine enough', () => {
  for (const tall of [0.45, 1]) for (const cut of [0.4, 0.5, 0.6]) {
    const c = made(makeBulk({ part: 'x', spine: [[0, 0, 0], [0, 0, 20 * tall]], sections: [{ at: 0.5, width: 20, height: 18 }] }));
    for (const edge of [1.5, 0.7]) {
      const m = c.tessellate(edge), r = check(halved(c, m, (i) => m.uv[2 * i + 1] - cut, 0.8)), what = `${tall} as tall as wide, cut at ${cut}, edge ${edge}: ${show(r)}`;
      assert.ok(!codes(r, 'join').includes('join-crease'), what);
      if (tall === 1 && edge === 0.7) assert.equal(r.valid, true, what);
    }
  }
});

/** A tube of radius 2 cut at z = 0 with rows of vertices at these heights to both sides, blended up to `band` mm. */
function sleeve(heights: number[], band: number): CheckSubject {
  const blend = (p: Vec3): boolean => Math.abs(p[2]) <= band + 1e-9 && Math.hypot(p[0], p[1]) > 0.1;
  const low = turned('a', [...heights].reverse().map((z): [number, number] => [2, -z]), 24, true, false), high = turned('b', heights.map((z): [number, number] => [2, z]), 24, false, true);
  return subject([{ ...low, blend }, { ...high, blend }], { fused: [['a', 'b']], joins: [{ a: 'a', b: 'b', radius: 2 }] });
}

test('a blend may not run out in triangles that are much longer than the join is wide', () => {
  valid(sleeve([0, 1, 1.9, 3, 8], 1.9), 'next row at 3 mm');
  for (const far of [10, 40, 200]) {
    const r = check(sleeve([0, 1, 1.9, far, far + 5], 1.9)), issue = item(r, 'join').issues.find((i) => i.code === 'blend-too-wide');
    assert.ok(issue, `next row at ${far} mm: ${show(r)}`);
    assert.ok(Math.abs((issue.observed as number) - far) < 1e-9 && (issue.limit as number) < 5, show(r));
  }
});

test('a blend that ends at a sharp edge of the part says how to tell the two apart', () => {
  const r = check(sleeve([0, 0.59, 1.18, 1.77, 2.06], 1.77));
  assert.equal(r.valid, false);
  assert.match(item(r, 'join').issues[0].message, /end the blend at least one row of vertices before it/);
  valid(sleeve([0, 0.5, 1, 1.5, 2.06], 1), 'the blend ends earlier');
});
