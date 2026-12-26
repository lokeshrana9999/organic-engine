// What the fourth review of the checker found: faults that passed, each beside the honest shape it is close to.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { check, checkInterval } from 'file:///C:/Users/lokes/AppData/Local/Temp/claude/s/622419409127/scratchpad/x34/old/src/check/index.ts';
import type { CheckReport, CheckSubject, Vec3 } from 'file:///E:/projects/personal/engine/src/contract/types.ts';
import { box, codes, contact, item, merge, subject, turned, type Piece } from 'file:///E:/projects/personal/engine/test/check/shapes.ts';

const show = (r: CheckReport): string => JSON.stringify([r.items.filter((i) => i.issues.length).map((i) => [i.name, i.outcome, i.issues]), r.contacts]);
const joined = (r: CheckReport): string => item(r, 'join').outcome;
/** The same shape with an honest address for every vertex. */
function addressed(s: CheckSubject): CheckSubject {
  const P = s.mesh.positions, n = P.length / 3;
  return {
    ...s, mesh: { ...s.mesh, uv: Float64Array.from({ length: 2 * n }, (_, i) => (i % 2 ? 0 : i / 2 / n)) },
    resolve: (_part, _chart, u) => { const v = Math.round(u * n); return [P[3 * v], P[3 * v + 1], P[3 * v + 2]]; },
  };
}
const twice = (s: CheckSubject): [string, CheckSubject][] => [['no addresses', s], ['honest addresses', addressed(s)]];

// ---------------------------------------------------------------- joins

/** A stem that leans out by `kink` degrees `collar` mm below the seam. Every second ring is turned by `twist` of a side. */
function leaning(sides: number, kink: number, collar: number, down: number, twist: number): CheckSubject {
  const slope = Math.tan((kink * Math.PI) / 180), off = (z: number): number => (Math.abs(z) % 2 === 1 ? (twist * 2 * Math.PI) / sides : 0), rad = (z: number): number => (z < -collar ? 5 + (-collar - z) * slope : 5);
  const wall = (name: string, zs: number[], a: boolean, b: boolean): Piece => {
    const points: Vec3[] = [], triangles: [number, number, number][] = [];
    for (const z of zs) for (let i = 0; i < sides; i++) { const t = (2 * Math.PI * i) / sides + off(z); points.push([rad(z) * Math.cos(t), rad(z) * Math.sin(t), z]); }
    for (let j = 0; j + 1 < zs.length; j++) for (let i = 0; i < sides; i++) {
      const c = j * sides + i, d = j * sides + ((i + 1) % sides);
      if (off(zs[j]) <= off(zs[j + 1])) triangles.push([c, d, c + sides], [d, d + sides, c + sides]);
      else triangles.push([c, d, d + sides], [c, d + sides, c + sides]);
    }
    for (const [cap, j] of [[a, 0], [b, zs.length - 1]] as const) if (cap) {
      const o = points.length, q = j * sides;
      points.push([0, 0, zs[j]]);
      for (let i = 0; i < sides; i++) triangles.push(j ? [q + i, q + ((i + 1) % sides), o] : [(i + 1) % sides, i, o]);
    }
    return { name, points, triangles };
  };
  const rows = Array.from({ length: down }, (_, i) => -collar - ((i + 1) * 4) / down).reverse();
  return subject([wall('a', [...rows, -collar, 0], true, false), wall('b', [0, 1, 2, 3, 5, 8], false, true)], { joins: [{ a: 'a', b: 'b', radius: 4.9 }], fused: [['a', 'b']] });
}

test('a crease beside the seam does not pass where the mesh is too coarse to measure it: one row beyond it, or turned rings', () => {
  for (const twist of [0, 0.5]) for (const sides of [12, 24]) for (const collar of [0.5, 1]) for (const down of [1, 2, 4]) {
    for (const kink of [20, 45, 75]) for (const [how, s] of twice(leaning(sides, kink, collar, down, twist))) {
      const r = check(s);
      assert.ok(['fail', 'unresolved'].includes(joined(r)), `${kink} degrees, ${sides} sides, ${collar} mm below, ${down} rows, twist ${twist}, ${how}: ${show(r)}`);
    }
    const honest = check(leaning(sides, 0, collar, down, twist));
    assert.ok(!codes(honest, 'join').includes('join-crease'), show(honest));
    if (!twist) assert.equal(honest.valid, true, `${sides} sides, ${collar} mm, ${down} rows: ${show(honest)}`);
  }
});

/** Unit cubes of two parts as one surface, without the faces between them. */
function cubes(cell: (x: number, y: number, z: number) => string | undefined, nx: number, ny: number, nz: number): CheckSubject {
  const pieces = new Map<string, Piece>(), at = (x: number, y: number, z: number): string | undefined => (x < 0 || y < 0 || z < 0 || x >= nx || y >= ny || z >= nz ? undefined : cell(x, y, z));
  for (let x = 0; x < nx; x++) for (let y = 0; y < ny; y++) for (let z = 0; z < nz; z++) {
    const name = at(x, y, z);
    if (!name) continue;
    const p = pieces.get(name) ?? { name, points: [], triangles: [] };
    pieces.set(name, p);
    for (let axis = 0; axis < 3; axis++) for (const way of [1, -1]) {
      const next = [x, y, z];
      next[axis] += way;
      if (at(next[0], next[1], next[2])) continue;
      const n = p.points.length;
      for (const [u, v] of [[0, 0], [1, 0], [1, 1], [0, 1]]) {
        const q: [number, number, number] = [x, y, z];
        q[axis] += way > 0 ? 1 : 0;
        q[(axis + 1) % 3] += u;
        q[(axis + 2) % 3] += v;
        p.points.push(q);
      }
      p.triangles.push(...(way > 0 ? [[n, n + 1, n + 2], [n, n + 2, n + 3]] : [[n, n + 2, n + 1], [n, n + 3, n + 2]]) as [number, number, number][]);
    }
  }
  return subject([...pieces.values()].map(welded), { fused: [[...pieces.keys()]], joins: [{ a: 'a', b: 'b', radius: 4 }] });
}
/** One point for all that lie at the same place. */
function welded(p: Piece): Piece {
  const ids = new Map<string, number>(), points: Vec3[] = [], to = p.points.map((q) => {
    const k = q.join();
    if (!ids.has(k)) ids.set(k, points.push(q) - 1);
    return ids.get(k) as number;
  });
  return { ...p, points, triangles: p.triangles.map(([a, b, c]) => [to[a], to[b], to[c]]) };
}

test('a square step at the seam is a crease, also where the part itself goes on with the same step', () => {
  for (const goesOn of [true, false]) {
    const s = cubes((x, y, z) => (z < 4 ? 'a' : x < 5 && y < 10 ? 'b' : x < 5 && goesOn ? 'a' : undefined), 10, 20, 8);
    for (const [how, t] of twice(s)) { const r = check(t); assert.ok(codes(r, 'join').includes('join-crease'), `goes on: ${goesOn}, ${how}: ${show(r)}`); }
  }
});

test('a bar cut along its own edge is no coarse round', () => {
  // Four corners alike round about it, as a tube of four sides would have.
  const s = cubes((x, _y, z) => (x < 3 && z < 3 ? 'a' : undefined), 3, 8, 3), n = s.mesh.trianglePart.length;
  const top = (t: number): boolean => [0, 1, 2].every((k) => s.mesh.positions[3 * s.mesh.indices[3 * t + k] + 2] === 3);
  // Its top face becomes the other part.
  const pieces: Piece[] = [false, true].map((up): Piece => {
    const triangles = Array.from({ length: n }, (_, t) => t).filter((t) => top(t) === up).map((t): [number, number, number] => [s.mesh.indices[3 * t], s.mesh.indices[3 * t + 1], s.mesh.indices[3 * t + 2]]);
    return { name: up ? 'b' : 'a', points: Array.from({ length: s.mesh.positions.length / 3 }, (_, i): Vec3 => [s.mesh.positions[3 * i], s.mesh.positions[3 * i + 1], s.mesh.positions[3 * i + 2]]), triangles };
  });
  const r = check(subject(pieces.map(used), { fused: [['a', 'b']], joins: [{ a: 'a', b: 'b', radius: 1.5 }] }));
  assert.ok(codes(r, 'join').includes('join-crease'), show(r));
});
/** Without the points no triangle has. */
function used(p: Piece): Piece {
  const keep = [...new Set(p.triangles.flat())], to = new Map(keep.map((x, i) => [x, i] as const));
  return { ...p, points: keep.map((i) => p.points[i]), triangles: p.triangles.map((t) => t.map((x) => to.get(x) as number) as [number, number, number]) };
}

test('a corner made of many small steps beside the seam is found, however little each one turns', () => {
  const made = (steps: number, width: number, collar: number): CheckSubject => {
    const rho = width / (Math.PI / 2), arc = Array.from({ length: steps + 1 }, (_, i): [number, number] => { const a = ((i / steps) * Math.PI) / 2; return [5 + rho - rho * Math.sin(a), rho - rho * Math.cos(a)]; });
    const low = turned('stem', [[20, -10], [20, 0], [14, 0], [10, 0], [7.5, 0], ...arc, [5, rho + (collar - rho) / 2], [5, collar]], 12, true, false);
    const high = turned('twig', [[5, collar], [5, collar + 0.5], [5, collar + 1], [5, 6], [5, 9], [5, 12]], 12, false, true);
    return subject([low, high], { joins: [{ a: 'stem', b: 'twig', radius: 5 }], fused: [['stem', 'twig']] });
  };
  for (const width of [0.02, 0.09]) for (const [how, s] of twice(made(95, width, 1))) {
    const r = check(s);
    assert.ok(codes(r, 'join').includes('join-crease'), `over ${width} mm, ${how}: ${show(r)}`);
  }
  // The same quarter circle 3 mm wide is a fillet.
  const wide = check(made(24, 3 * (Math.PI / 2), 6));
  assert.ok(!codes(wide, 'join').includes('join-crease'), show(wide));
});

/** Below a zigzag round the stem the surface flares out by `kink` degrees. */
function zigzag(kink: number, teeth: number): CheckSubject {
  const n = 2 * teeth, flare = Math.tan((kink * Math.PI) / 180), zig = (i: number): number => (i % 2 ? -0.4 : -1.9);
  const ring = (r: (i: number) => number, z: (i: number) => number): Vec3[] => Array.from({ length: n }, (_, i) => [r(i) * Math.cos((2 * Math.PI * i) / n), r(i) * Math.sin((2 * Math.PI * i) / n), z(i)]);
  const build = (name: string, rings: Vec3[][], capA: boolean, capB: boolean): Piece => {
    const points = rings.flat(), triangles: [number, number, number][] = [];
    for (let j = 0; j + 1 < rings.length; j++) for (let i = 0; i < n; i++) { const a = j * n + i, b = j * n + ((i + 1) % n); triangles.push([a, b, b + n], [a, b + n, a + n]); }
    for (const [cap, j] of [[capA, 0], [capB, rings.length - 1]] as const) if (cap) {
      const o = points.length;
      points.push([0, 0, rings[j][0][2]]);
      for (let i = 0; i < n; i++) triangles.push(j ? [j * n + i, j * n + ((i + 1) % n), o] : [(i + 1) % n, i, o]);
    }
    return { name, points, triangles };
  };
  const below = (d: number): Vec3[] => ring(() => 5 + flare * d, (i) => zig(i) - d);
  const low = build('stem', [ring(() => 5 + flare * 8, () => -10), below(4), below(2), below(1), ring(() => 5, zig), ring(() => 5, () => 0)], true, false);
  return subject([low, build('twig', [0, 1, 2, 4, 7, 10].map((z) => ring(() => 5, () => z)), false, true)], { joins: [{ a: 'stem', b: 'twig', radius: 5 }], fused: [['stem', 'twig']] });
}

test('a crease that runs round the join in a zigzag does not count as leading away from it', () => {
  for (const teeth of [16, 24]) {
    for (const kink of [15, 30, 60]) for (const [how, s] of twice(zigzag(kink, teeth))) {
      const r = check(s);
      assert.ok(['fail', 'unresolved'].includes(joined(r)), `${kink} degrees, ${teeth} teeth, ${how}: ${show(r)}`);
    }
    const honest = check(zigzag(0, teeth));
    assert.ok(!codes(honest, 'join').includes('join-crease'), show(honest));
  }
});

/** A round branch on a wide pad, joined by a quarter circle of radius f in n even steps that start at `shift`. */
function fillet(f: number, n: number, sides: number, shift: number): CheckSubject {
  const r = 2.2, arc = (f * Math.PI) / 2, step = arc / n;
  const at = (s: number): [number, number] => {
    if (s > arc / 2) return [r, f + (s - arc / 2)];
    if (s < -arc / 2) return [r + f - s - arc / 2, 0];
    const a = Math.PI / 4 + (s / arc) * (Math.PI / 2);
    return [r + f - f * Math.sin(a), f - f * Math.cos(a)];
  };
  const k = Math.ceil((arc / 2 + r) / step) + 1, row = (j: number): [number, number] => at((j + shift) * step), low = Array.from({ length: k + 1 }, (_, j) => row(j - k)), high = Array.from({ length: k + 1 }, (_, j) => row(j));
  const rim = low[0][0] + 1, blend = (p: Vec3): boolean => { const q = Math.hypot(p[0], p[1]); return p[2] > 1e-9 && q > r + 1e-9 && q < r + f; };
  const seam = low[k][0];
  low.unshift([rim, -3], [rim, -1.5]);
  return subject([{ ...turned('pad', low, sides, true, false), blend }, { ...turned('branch', high, sides, false, true), blend }], { fused: [['pad', 'branch']], joins: [{ a: 'pad', b: 'branch', radius: Math.min(r, seam) }] });
}

test('a right-angled fillet in regular rows is not called creased, and is certified at 12 rows', () => {
  for (const share of [0.3, 0.45, 0.65, 1]) for (const n of [2, 3, 6, 12]) for (const sides of [16]) for (const shift of [0, 0.25, 0.5, 0.75]) {
    const r = check(fillet(share * 2.2, n, sides, shift)), what = `${share} radii in ${n} rows, ${sides} sides, shift ${shift}: ${show(r)}`;
    assert.ok(!codes(r, 'join').includes('join-crease'), what);
    if (n === 12) assert.equal(r.valid, true, what);
  }
});

// ---------------------------------------------------------------- contacts

test('an honest pad elsewhere does not hide what is wrong with one place of the contact', () => {
  for (const half of [0, 3, 6]) {
    const pad = half ? [box('b', [-half, -half * 1.01, -0.005], [half, half, 4])] : [];
    const against = (thick: number, other: Piece): CheckReport => check(subject([box('leaf', [-15, -15, -thick], [15, 15, 0]), merge('b', [...pad, other])], contact('leaf', 'b')));
    const refused = (r: CheckReport, what: string): void => {
      assert.equal(r.valid, false, `${what}, pad ${half}: ${show(r)}`);
      assert.equal(r.contacts[0].state, 'fault', `${what}, pad ${half}: ${show(r)}`);
    };
    // Wholly inside the leaf, a plate stuck through it on edge, and one resting on it from the far side.
    for (const thick of [0.03, 0.036]) for (const size of [0.3, 1, 2]) refused(against(thick, box('b', [8, 8, -thick / 2 - 0.002], [8 + size, 8.03 + size, -thick / 2 + 0.004])), `a flake of ${size} mm in a leaf of ${thick} mm`);
    refused(against(0.03, box('b', [8, 8, -0.4], [9.1, 8.02, 0.5])), 'a plate stuck through');
    // The honest twin: a second foot that rests as the pad does.
    const twin = against(0.03, box('b', [8, 8, -0.005], [9, 9.03, 4]));
    assert.equal(twin.valid, true, show(twin));
  }
});

test('a thorn that comes out of the far side of a tapering rim does not rest on it', () => {
  for (const deg of [6, 16, 35]) for (const t of [0.008, 0.012]) for (const out of [-0.004, 0.002, 0.005]) {
    const k = Math.tan((deg * Math.PI) / 180), x0 = t / k, tip = -(t + out), n = 7;
    const leaf: Piece = { name: 'leaf', points: [[0, -5, 0], [0, 5, 0], [3, -5, 0], [3, 5, 0], [3, -5, -k * 3], [3, 5, -k * 3]], triangles: [[0, 2, 3], [0, 3, 1], [0, 1, 5], [0, 5, 4], [2, 4, 5], [2, 5, 3], [0, 4, 2], [1, 3, 5]] };
    const points: Vec3[] = [[x0, 0.031, tip], [x0, 0.031, tip + 4]], triangles: [number, number, number][] = [];
    for (let i = 0; i < n; i++) { const a = 0.2 + (2 * Math.PI * i) / n; points.push([x0 + 1.1 * Math.cos(a), 0.031 + 1.1 * Math.sin(a), tip + 4]); triangles.push([0, 2 + ((i + 1) % n), 2 + i], [1, 2 + i, 2 + ((i + 1) % n)]); }
    const r = check(subject([leaf, { name: 'thorn', points, triangles }], contact('leaf', 'thorn'))), what = `${deg} degrees, ${t} mm thick, tip ${out} mm out: ${show(r)}`;
    if (out > 0) assert.equal(r.valid, false, what);
    else assert.equal(r.contacts[0].state, 'resting', what);
  }
});

/** A leaf as one part or as an upper and a lower skin joined at the rim, and a thorn with its tip at (x, 0.07, z). */
function pierced(skins: 1 | 2, thick: number, x: number, z: number): CheckSubject {
  const slab = box('leaf', [-1, -3, -thick], [1, 3, 0]), low = (t: readonly number[]): boolean => t.every((i) => slab.points[i][2] < 0);
  const points: Vec3[] = [[x, 0.07, z]], triangles: [number, number, number][] = [];
  for (let i = 0; i < 5; i++) points.push([x + Math.cos(1.2566 * i + 0.3), 0.07 + Math.sin(1.2566 * i + 0.3), z + 2]);
  points.push([x, 0.07, z + 2]);
  for (let i = 0; i < 5; i++) triangles.push([0, 1 + ((i + 1) % 5), 1 + i], [6, 1 + i, 1 + ((i + 1) % 5)]);
  const thorn: Piece = { name: 'thorn', points, triangles };
  if (skins === 1) return subject([slab, thorn], contact('leaf', 'thorn'));
  return subject([{ ...slab, name: 'upper', triangles: slab.triangles.filter((t) => !low(t)) }, { ...slab, name: 'lower', triangles: slab.triangles.filter(low) }, thorn].map(used), {
    fused: [['upper', 'lower']], joins: [{ a: 'upper', b: 'lower', radius: 3 }], contacts: [{ a: 'upper', b: 'thorn' }, { a: 'lower', b: 'thorn' }],
  });
}

test('a thorn does not get through a leaf because its two skins are two parts', () => {
  for (const thick of [0.004, 0.008, 0.012]) for (const out of [0.002, 0.005]) for (const skins of [1, 2] as const) {
    const what = `${thick} mm, tip ${out} mm below, ${skins} part(s)`;
    for (const [how, a, b] of [['down', pierced(skins, thick, 0, 0.001), pierced(skins, thick, 0, -thick - out)], ['along', pierced(skins, thick, -1.5, -thick - out), pierced(skins, thick, 1.5, -thick - out)]] as const) {
      const r = checkInterval(a, b);
      assert.notEqual(r.outcome, 'pass', `${what}, ${how}: ${JSON.stringify(r)}`);
      // A contact with a body of several parts must be judged, not break the checker.
      assert.ok(!r.issues.some((i) => i.code === 'internal-error'), `${what}, ${how}: ${JSON.stringify(r.issues)}`);
    }
    // Above the leaf it may move as it likes.
    const free = checkInterval(pierced(skins, thick, 0, 0.5), pierced(skins, thick, 0.2, 0.3));
    assert.equal(free.outcome, 'pass', `${what}: ${JSON.stringify(free)}`);
  }
});
