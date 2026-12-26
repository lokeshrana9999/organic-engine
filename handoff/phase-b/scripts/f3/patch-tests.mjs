import { readFileSync, writeFileSync } from 'node:fs';
const dir = 'E:/projects/personal/engine/test/solvers/leaf/';
let t = '';
const swap = (a, b) => { const n = t.split(a).length - 1; if (n !== 1) throw new Error(`${n} matches: ${a.slice(0, 80)}`); t = t.replace(a, () => b); };
const edit = (f, g) => { t = readFileSync(dir + f, 'utf8'); g(); writeFileSync(dir + f, t); };
edit('setup.ts', () => swap(`export function carrierOf(`, `/** Radius of a stem of radius r with rings at the given places: middle, height and width as shares of the length or mm. A height below 0 is a groove. */
export function ringed(r: number, length: number, rings: readonly (readonly [at: number, high: number, wide: number])[]): [number, number][] {
  return [[0, r], ...rings.flatMap(([at, high, wide]): [number, number][] => [[at - wide / 2 / length, r], [at, r + high], [at + wide / 2 / length, r]]), [1, r]];
}

/**
 * Signed distance to a straight round tube along z through (x, y), from points of its outline alone, 0.004 mm apart
 * between z0 and z1. Never less than the true distance, and within 1e-4 mm of it for points 0.05 mm away or more.
 */
export function outlineDistance(tube: Carrier, x: number, y: number, z0: number, z1: number): (p: Vec3) => number {
  const at = (v: number) => tube.evaluate('side', 0, v), place = (z: number): number => {
    let lo = 0, hi = 1;
    for (let k = 0; k < 50; k++) { const m = (lo + hi) / 2; if (at(m).point[2] < z) lo = m; else hi = m; }
    return lo;
  };
  const a = place(z0), b = place(z1), n = Math.ceil((z1 - z0) / 0.004), line = Array.from({ length: n + 1 }, (_, i) => {
    const s = at(a + ((b - a) * i) / n);
    return [Math.hypot(s.point[0] - x, s.point[1] - y), s.point[2], Math.hypot(s.normal[0], s.normal[1]), s.normal[2]];
  });
  return (p) => {
    const q = Math.hypot(p[0] - x, p[1] - y);
    let least = Infinity, best = line[0];
    for (const s of line) { const d = (s[0] - q) ** 2 + (s[1] - p[2]) ** 2; if (d < least) { least = d; best = s; } }
    return Math.sqrt(least) * ((q - best[0]) * best[2] + (p[2] - best[1]) * best[3] < 0 ? -1 : 1);
  };
}

export function carrierOf(`));
edit('obstacle.test.ts', () => {
  swap(`import { carrierOf, measurer, stem } from './setup.ts';`, `import { carrierOf, measurer, outlineDistance, ringed, stem } from './setup.ts';`);
  swap(`test('elsewhere finds the other`, `test('raised rings, grooves and steps: every point beside them gets the distance to the closest one', () => {
  const L = 200, one = (high: number, wide: number, at = 0.5) => ringed(16, L, [[at, high, wide]]);
  const stems: [string, [number, number][]][] = [
    ['0.5 high, 2 wide', one(0.5, 2)], ['1 high, 1.5 wide', one(1, 1.5)], ['2 high, 3 wide', one(2, 3)], ['3 high, 8 wide', one(3, 8)],
    // Between two places where the table once looked, so that it never saw the ring at all.
    ['narrow, off the grid', one(1, 0.8, 0.4925)],
    ['groove', one(-3, 3)], ['shallow groove', one(-0.6, 5)], ['three close rings', ringed(16, L, [[0.47, 1.5, 3], [0.5, 2, 4], [0.53, 1, 2]])],
    ['step', [[0, 16], [0.49, 16], [0.51, 7], [1, 7]]],
  ];
  for (const [name, radius] of stems) {
    const tube = carrierOf(makeTube({ part: 'stem', points: [[0, 0, -L / 2], [0, 0, L / 2]], radius })), on = carrierObstacle(tube), slow = outlineDistance(tube, 0, 0, -30, 30), r = random(11);
    for (let k = 0; k < 250; k++) {
      const s = tube.evaluate('side', r(), 0.5 + (r() - 0.5) * 0.1), h = k % 5 ? 0.05 + r() * (k % 2 ? 2 : 14) : -0.05 - 0.2 * r(), p = add(s.point, mul(s.normal, h)), d = on.clearance(p), real = slow(p);
      assert.ok(Math.abs(d - real) < 1e-3, \`\${name}: \${d} at \${p}, but a point of the surface is \${real} away\`);
    }
    // From as far as a leaf's root, too.
    assert.ok(Number.isFinite(on.clearance([60, 16.3, 0])), name);
  }
});

test('elsewhere sees a ring that stands out past the surface beside it', () => {
  const tube = carrierOf(makeTube({ part: 'stem', points: [[0, 0, -100], [0, 0, 100]], radius: ringed(16, 200, [[0.5, 1, 2]]) })), on = carrierObstacle(tube);
  // 0.3 mm off the plain stem, 3 mm along from the top of the ring: the ring is at least 2 mm away, and its top 3.08 mm.
  const other = on.elsewhere([16.3, 0, 3], Infinity);
  assert.ok(other > 1.5 && other <= Math.hypot(3, 0.7), String(other));
  // On top of the ring nothing stands out.
  assert.equal(on.elsewhere([17.3, 0, 0], Infinity), Infinity);
});

test('elsewhere finds the other`);
});
edit('leaf.test.ts', () => {
  swap(`import { branchObstacle, carrierOf, hooked, specOf, stem, study } from './setup.ts';`, `import { branchObstacle, carrierOf, hooked, outlineDistance, ringed, specOf, stem, study } from './setup.ts';`);
  swap(`test('a refusal at the very edge`, `test('a leaf on a stem with a raised ring gets a true answer, and rests when it is ok', () => {
  let ok = 0;
  for (const [high, wide, z] of [[1, 1.5, 0], [1, 3, 0], [2, 3, 0], [2, 6, 0], [1, 6, 3], [3, 12, 0], [0.5, 2, 9]]) {
    const y = -16.3, tube = carrierOf(makeTube({ part: 'stem', points: [[60, y, -100], [60, y, 100]], radius: ringed(16, 200, [[0.5 + z / 200, high, wide]]) }));
    const made = makeLeaf(specOf({ route: { wrap: 100 } }, { blade: { length: 200, maxWidth: 30 } }), carrierObstacle(tube)), name = \`\${high} high, \${wide} wide at \${z}: \${made.status} \${made.issues[0]?.message}\`;
    // The axis is 62 mm from the root.
    assert.notEqual(made.issues[0]?.code, 'root-inside-support', name);
    assert.notEqual(made.issues[0]?.code, 'no-distance', name);
    if (made.status !== 'ok') continue;
    ok++;
    const slow = outlineDistance(tube, 60, y, z - 12, z + 12);
    let least = Infinity;
    for (let i = 0; i <= 250; i++) for (let j = 0; j <= 40; j++) {
      const p = made.carrier!.evaluate('back', j / 40, 0.2 + (0.5 * i) / 250).point;
      // Only what may touch is worth the slow search.
      if (Math.abs(p[2] - z) < 10 && Math.hypot(p[0] - 60, p[1] - y) < 16 + high + 0.01) least = Math.min(least, slow(p));
    }
    assert.ok(least >= -MARKS.restingDepth, \`\${name}: \${least}\`);
  }
  assert.ok(ok >= 3, String(ok));
});

test('no distance at the root is no answer, not a refusal', () => {
  const nowhere: Vec3 = [NaN, NaN, NaN], mute: Obstacle = { part: 'mute', facetError: 0, clearance: () => NaN, foot: () => ({ point: nowhere, normal: nowhere, curvature: [NaN, NaN] }) };
  const good = carrierObstacle(stem(18, 1, 0)), ahead: Obstacle = { ...good, clearance: (p) => (p[0] > 5 && p[0] < 20 ? NaN : good.clearance(p)) };
  for (const on of [mute, ahead]) {
    const made = makeLeaf(specOf({}, LONG), on);
    assert.deepEqual([made.status, made.issues[0].code], ['numerical-failure', 'no-distance']);
  }
});

test('a leaf that only touches, without any wrap, has a mesh', () => {
  const on = carrierObstacle(stem(18, 1.4, 45));
  for (const wrap of [0, 0.001]) {
    const { leaf } = solved(specOf({ route: { wrap } }, LONG), on), mesh = leaf.tessellate(1);
    assert.ok(mesh.indices.length > 0);
  }
});

test('a refusal at the very edge`);
});
