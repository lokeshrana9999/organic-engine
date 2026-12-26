import { readFileSync, writeFileSync } from 'node:fs';
const root = 'E:/projects/personal/engine/test/solvers/leaf/';
const edit = (file, pairs) => {
  let t = readFileSync(root + file, 'utf8').replace(/\r\n/g, '\n');
  for (const [a, b] of pairs) {
    if (t.split(a).length !== 2) throw new Error(`${file}: ${t.split(a).length - 1} x ${a.slice(0, 70)}`);
    t = t.replace(a, () => b);
  }
  writeFileSync(root + file, t);
};
edit('setup.ts', [
  [`export function carrierOf(`, `/** A stem that hooks back beside the leaf, so that its thin end, of radius \`tip\`, crosses the blade's plane at (x, 0, z). */
export function hooked(tip: number, x: number, z: number, wide: boolean): Carrier {
  return carrierOf(wide
    ? makeTube({ part: 'stem', points: [[130, -20.4, -110], [130, -20.4, 0], [128, -26, 70], [95, -75, 85], [x, -75, 40], [x, -45, z], [x, -15, z], [x, 15, z]], radius: [[0, 20], [0.4, 20], [0.55, 6], [0.72, tip], [1, tip]] })
    : makeTube({ part: 'stem', points: [[120, -20, -90], [120, -20, 0], [115, -24, 60], [70, -60, 70], [x, -50, z], [x, -20, z], [x, 25, z]], radius: [[0, 14], [0.3, 14], [0.5, 5], [0.65, Math.max(tip, 1)], [0.8, tip], [1, tip]] }));
}

export function carrierOf(`],
]);
edit('leaf.test.ts', [
  [`import { branchObstacle, carrierOf, specOf, stem, study } from './setup.ts';`, `import { branchObstacle, carrierOf, hooked, specOf, stem, study } from './setup.ts';`],
  [`test('the same input gives`, `test('a thin shoot of the stem that runs through the blade never ends in ok', () => {
  for (const tip of [1, 0.6, 0.4]) for (const z of [9.8, 10.1]) {
    const made = makeLeaf(specOf({ controls: { cup: 0 } }, { blade: { length: 260, maxWidth: 60 } }), carrierObstacle(hooked(tip, 60, z, true)));
    assert.equal(made.carrier, undefined, \`radius \${tip} at \${z}: \${made.status}\`);
    assert.ok(made.rejected && made.issues.length);
  }
});

test('an ok leaf is clear on its exact skin, not only where its lattice has points', () => {
  let ok = 0;
  // Shoots that end beside the blade, thinner than its columns are wide.
  for (const tip of [1, 0.6, 0.3]) for (const [x, z] of [[30, 3], [30, 4.1], [31.3, 5.2]]) {
    const on = carrierObstacle(hooked(tip, x, z, false)), made = makeLeaf(specOf({}, { blade: { length: 260 } }), on);
    if (made.status !== 'ok') { assert.equal(made.carrier, undefined); continue; }
    ok++;
    let least = Infinity;
    for (let i = 0; i <= 500; i++) for (let j = 0; j <= 80; j++) for (const chart of ['front', 'back']) least = Math.min(least, on.clearance(made.carrier!.evaluate(chart, j / 80, 0.08 + (0.08 * i) / 500).point));
    assert.ok(least >= -MARKS.restingDepth, \`radius \${tip} at \${x}, \${z}: \${least}\`);
  }
  assert.ok(ok >= 3, String(ok));
});

test('a refusal at the very edge of the blade is a refusal, not an exception', () => {
  // Overstretched right at the margin, where rounding once put u at -1.1e-16.
  const request = {
    base: { position: [-3.274876056239009, 1.4011089666746557, -3.583444422110915], yaw: -10.520338558126241, pitch: 10.046215362846851, roll: -2.441344258841127, lockDirection: true },
    route: { wrap: 140.3568732831627, face: 'back', approachWindow: 9.994119387120008 },
    controls: { cup: 0.09220908861607313, tipBend: 51.79224852472544, curlLeft: 30.432907175272703, curlRight: -15.250200144946575, rootBend: 0, roll: -11.420002821832895, looseTip: 24.035102700581774 },
    sampling: { stations: 220, across: 12 },
  }, fixture = {
    blade: { length: 168.88754276325926, maxWidth: 33.10897823376581, thickness: 1.1090021564625203 },
    branch: { length: 400, radius: 12.782650168053806, center: [72.94575678068213, -10.679038356989622, 4.366948497481644], yaw: -21.994032070506364, tilt: -12.928267205134034, taper: 0, bend: 0 },
  };
  const made = makeLeaf(specOf(request, fixture), branchObstacle(study.normalize(request, fixture).fixture.branch, true));
  assert.deepEqual([made.status, made.issues[0].code], ['infeasible', 'overstretched']);
  assert.ok(made.issues[0].at!.every(Number.isFinite));
});

test('a column count that does not fit the section is refused, and the others give finite shapes', () => {
  const on = carrierObstacle(stem(18, 1, 0)), at = (across: number) => makeLeaf({ ...specOf({}, LONG), sampling: { across } }, on);
  for (const across of [2, 4, 6, 8, 12]) assert.ok(at(across).carrier!.lattice.middle.every(Number.isFinite), String(across));
  assert.deepEqual([at(10).status, at(10).issues[0].code], ['invalid-input', 'out-of-range']);
});

test('the same input gives`],
]);
edit('obstacle.test.ts', [
  [`test('there is an answer beside a pole`, `test('a long tight coil: no turn is overlooked', () => {
  // 40 turns, 3 mm apart. Points up to 12 mm off, so other turns are never far.
  const points = Array.from({ length: 481 }, (_, i): Vec3 => [10 * Math.cos((Math.PI * i) / 6), 10 * Math.sin((Math.PI * i) / 6), i / 4]);
  const coil = carrierOf(makeTube({ part: 'coil', points, radius: 0.8 })), on = carrierObstacle(coil), r = random(5), NV = 12000, cloud: Vec3[] = [];
  for (let i = 0; i <= NV; i++) for (let j = 0; j < 12; j++) cloud.push(coil.evaluate('side', j / 12, i / NV).point);
  for (let k = 0; k < 120; k++) {
    const s = coil.evaluate('side', r(), r()), h = 12 * r() ** 2 - 0.3, p = add(s.point, mul(s.normal, h)), d = on.clearance(p);
    let least = Infinity;
    for (const c of cloud) least = Math.min(least, (c[0] - p[0]) ** 2 + (c[1] - p[1]) ** 2 + (c[2] - p[2]) ** 2);
    assert.ok(Math.abs(d) <= Math.sqrt(least) + 1e-6, \`\${d} but the cloud is \${Math.sqrt(least)} away\`);
    if (h < 0) assert.ok(d < 0, \`\${h} inside, answered \${d}\`);
  }
});

test('elsewhere finds the other stretch of a stem that hooks back, and only that', () => {
  const hook = carrierOf(makeTube({ part: 'hook', points: [[0, 0, 0], [0, 0, 60], [15, 0, 80], [30, 0, 60], [30, 0, 0]], radius: 4 })), on = carrierObstacle(hook);
  const p: Vec3 = [6, 0, 20], d = on.clearance(p), other = on.elsewhere(p, Infinity);
  assert.ok(Math.abs(d - 2) < 0.5 && other > 15 && other < 21, \`\${d} \${other}\`);
  assert.equal(on.elsewhere(p, 5), Infinity);
  assert.equal(on.clearance(p), d);
  assert.equal(carrierObstacle(stem(18, 2.4, 0)).elsewhere([60, 1, 0], Infinity), Infinity);
});

test('there is an answer beside a pole`],
]);
