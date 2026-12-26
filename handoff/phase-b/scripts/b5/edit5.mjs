// Tests: new relief kinds, and the cases of the second check.
import { readFileSync, writeFileSync } from 'node:fs';
const dir = 'E:/projects/personal/engine/test/solvers/bud/';
function edit(file, pairs) {
  let s = readFileSync(dir + file, 'utf8');
  for (const [a, b] of pairs) {
    if (s.split(a).length !== 2) throw new Error(`${file}: ${s.split(a).length - 1} times: ${a}`);
    s = s.replace(a, () => b);
  }
  writeFileSync(dir + file, s);
}
edit('patterns.ts', [
  [`// independent check of experiment 1; the seeds and shapes are kept as they were.`, `// independent check of experiment 1, the ridges, cones and the wild flower from a second one; the seeds
// and shapes are kept as they were.`],
  [`function table(f: Field, nu = 257, nv = 512): Table {`, `/** The same, but free from \`from\` of the length on, with shorter ramps. */
const fadeFrom = (from: number): Field => (u, v) => step((v - from) / 0.06) * step((1 - v) / 0.04) * step(Math.min(u, 1 - u) / 0.03);

function table(f: Field, nu = 257, nv = 512): Table {`],
  [`/** The table as relief on one outer face,`, `/** The table as relief on one face,`],
  [`function layer(part: string, { values, nu, nv, max }: Table, amplitude: number): DetailLayer {`, `function layer(part: string, { values, nu, nv, max }: Table, amplitude: number, face: 'front' | 'back' = 'back'): DetailLayer {`],
  [`      return chart === 'back' ? {`, `      return chart === face ? {`],
  [`      if (chart !== 'back') return 0;`, `      if (chart !== face) return 0;`],
  [`/** The default flower with other sizes,`, `/** \`k\` parallel ridges across the petal, turned by \`turn\`. */
const ridges = (k: number, turn: number, from = 0.2): Table =>
  table((u, v) => fadeFrom(from)(u, v) * Math.abs(Math.cos(Math.PI * k * (Math.cos(turn) * (u - 0.5) * 0.5 + Math.sin(turn) * v))) ** 4, 385, 769);

/** \`n\` pointed cones at random places. */
function cones(seed: number, n = 40, r = 0.02): Table {
  const next = random(seed), at = Array.from({ length: n }, () => [0.06 + 0.88 * next(), 0.26 + 0.68 * next(), 0.5 + 0.5 * next()]);
  return table((u, v) => fadeFrom(0.2)(u, v) * at.reduce((most, [a, b, h]) => Math.max(most, h * Math.max(0, 1 - Math.hypot((u - a) / 1.8, v - b) / r)), 0), 385, 769);
}

/** A flower whose inner petals, with cones on them, turn over within half a millimetre near the tip. */
function wildFlower(): BudRequest {
  const next = random(424223), between = (a: number, b: number) => a + (b - a) * next(), request = defaultRequest(), size = between(0.8, 1.3);
  request.clearance = between(0.03, 0.12);
  request.apexLean = { amount: between(0, 4), direction: between(0, 360) };
  request.base.radiusX *= size;
  request.base.radiusY *= size;
  for (const r of request.rings) {
    r.count = Math.max(3, r.count + Math.floor(between(-2, 3)));
    r.radius *= size;
    r.angularOffset = between(0, 360);
    r.overlapDirection = next() < 0.4 ? -1 : 1;
    r.petal.length *= size * between(0.95, 1.05);
    r.petal.width *= size * between(0.8, 1.15);
    r.petal.thickness = between(0.3, 0.6);
    r.petal.taper = between(0.8, 1.5);
    r.closed.bellyRadius *= size;
    r.open.cup = between(-10, 30);
    r.open.edgeRoll = between(-15, 20);
  }
  return request;
}

/** The default flower with other sizes,`],
  [`/** Relief of \`amplitude\` mm on every outer face: 'veins' (the study's), 'seven', 'dense', 'plateau', 'bumps<seed>'; 'flower<seed>' is the study's veins on a random flower. */`, `/**
 * Relief of \`amplitude\` mm on every outer face: 'veins' (the study's), 'seven', 'dense', 'plateau', 'bumps<seed>', 'cones<seed>',
 * 'lengthwise', 'slanted' and 'low' ridges, and 'front' ridges on every inner face; 'flower<seed>' is the study's veins
 * on a random flower, 'wild' has cones on another.
 */`],
  [`  const one = name === 'seven' ?`, `  if (name === 'wild') {
    const wild = wildFlower(), table = cones(23, 30, 0.03);
    return { request: wild, layers: partsOf(wild).map((id) => layer(id, table, amplitude)) };
  }
  const ridged: Record<string, () => Table> = { lengthwise: () => ridges(9, 0), slanted: () => ridges(14, 0.5), front: () => ridges(12, 0.8), low: () => ridges(12, 0.8, 0.1) };
  if (ridged[name]) {
    const table = ridged[name]();
    return { request, layers: partsOf(request).map((id) => layer(id, table, amplitude, name === 'front' ? 'front' : 'back')) };
  }
  if (name.startsWith('cones')) return { request, layers: partsOf(request).map((id, i) => layer(id, cones(900 * +name.slice(5) + i), amplitude)) };
  const one = name === 'seven' ?`],
]);
edit('measure.ts', [
  [`    opening, solver: pose.status, passes:`, `    opening, solver: pose.status, room: pose.room, passes:`],
]);
edit('survey.ts', [
  [`// Usage: node test/solvers/bud/survey.ts <name[@opening],...> [mesh edge]
// Names as in patterns.ts,`, `// Usage: node test/solvers/bud/survey.ts <name[:amplitude][@opening],...> [mesh edge]
// Names as in patterns.ts,`],
  [`  const [name, at = '0'] = item.split('@'), opening = +at, { request, layers } = sample(name),`, `  const [kind, at = '0'] = item.split('@'), [name, tall] = kind.split(':'), opening = +at, { request, layers } = sample(name, tall ? +tall : undefined),`],
  [`JSON.stringify({ name, opening, solver: pose.status, noMesh`, `JSON.stringify({ name: kind, opening, solver: pose.status, room: pose.room, noMesh`],
  [`    name, opening, solver: m.solver, bare`, `    name: kind, opening, solver: m.solver, room: m.room, bare`],
]);
edit('bud.test.ts', [
  [`import { sample } from './patterns.ts';`, `import { sample } from './patterns.ts';
import { validateRequest } from '../../../src/solvers/bud/params.ts';`],
  [`  const layers = veined(0.45), loose = mergeRequest(`, `  // Local room throughout: these are cases that even room would solve.
  const local = { room: 'local' } as const;
  const layers = veined(0.45), loose = mergeRequest(`],
  [`  const rushed = ok(makeBud(hasty, dense)).pose(0);`, `  const rushed = ok(makeBud(hasty, dense, local)).pose(0);`],
  [`  // A face raised as a whole has no room where the petals are held.
  const { layers: plateau } = sample('plateau'), full = ok(makeBud(defaultRequest(), plateau)).pose(0);
  assert.notEqual(full.status, 'ok');
});`, `  // A face raised as a whole has no room where the petals are held.
  const { layers: plateau } = sample('plateau'), full = ok(makeBud(defaultRequest(), plateau, local)).pose(0);
  assert.notEqual(full.status, 'ok');
});

// Local room alone refused every one of these flowers, most of them after pushing petals 38 mm away, although
// a clearance larger by the relief's height holds them all.
test('relief that local room cannot hold gets even room, and never a wider bud than that', () => {
  for (const [name, amplitude] of [['lengthwise', 0.44], ['slanted', 0.44], ['front', 0.3], ['low', 0.1], ['low', 0.2], ['low', 0.44], ['plateau', 0.45]] as const) {
    const { request, layers } = sample(name, amplitude), bud = ok(makeBud(request, layers)), where = \`\${name} \${amplitude}\`;
    const m = measure(bud, 0, layers, 0.6), said = JSON.stringify(m);
    assert.equal(m.solver, 'ok', \`\${where}: \${said}\`);
    assert.equal(m.room, 'even', where);
    assert.equal(m.valid, true, \`\${where}: \${said}\`);
    assert.equal(m.receptacle, 0, where);
    assert.ok(m.gap >= leastGap(request.clearance, 0.6), \`\${where}: gap \${m.gap}\`);
    const alone = ok(makeBud(request, layers, { room: 'local' })).pose(0);
    assert.equal(alone.status, 'infeasible', where);
    assert.ok(alone.solution.push < 2 * request.fit.maxOffset, \`\${where}: pushed \${alone.solution.push} mm\`);
  }
});

test('where both kinds of room work, the slimmer bud is taken', () => {
  for (const [name, amplitude] of [['veins', 0.45], ['lengthwise', 0.2], ['slanted', 0.3]] as const) {
    const { request, layers } = sample(name, amplitude), size = (room?: 'local' | 'even') => {
      const bud = ok(makeBud(request, layers, { room })), pose = bud.pose(0);
      assert.equal(pose.status, 'ok');
      return radius(pose.solution.positions, bud.receptacle.vertex);
    };
    assert.equal(size(), Math.min(size('local'), size('even')), name);
  }
});

test('a fit past its budget is given up at once, and says so', () => {
  const { request, layers } = sample('low', 0.2), { status, issues, solution } = ok(makeBud(request, layers, { room: 'local' })).pose(0);
  assert.equal(status, 'infeasible');
  assert.equal(solution.fit.stopped, true);
  assert.equal(issues.length, 1, JSON.stringify(issues));
  assert.ok(issues[0].observed! > 5 && issues[0].observed! < 7 && issues[0].limit === 5 && issues[0].message.includes('given up'), JSON.stringify(issues));
  // A wall of 2 mm fits neither way. The reason for both is given.
  const { layers: wall } = sample('plateau', 2), pose = ok(makeBud(defaultRequest(), wall)).pose(0);
  assert.notEqual(pose.status, 'ok');
  assert.match(pose.issues[0].hint!, /Even room for the tallest relief does not help either/);
});

test('one bud keeps one kind of room, so attachments stay put from pose to pose', () => {
  const { request, layers } = sample('low', 0.2), bud = ok(makeBud(request, layers)), first = bud.pose(0.6), other = ok(makeBud(request, layers));
  assert.equal(first.room, 'even');
  for (const opening of [0, 0.25, 1]) {
    const pose = bud.pose(opening);
    assert.equal(pose.room, 'even');
    pose.carriers.forEach((c, k) => {
      for (const chart of [FRONT, BACK, RIM]) for (let i = 0; i <= 20; i++) for (let j = 0; j <= 40; j++) {
        if (c.held(chart, i / 20, j / 40) < 1) continue;
        assert.ok(len(sub(c.evaluate(chart, i / 20, j / 40).point, first.carriers[k].evaluate(chart, i / 20, j / 40).point)) < 1e-9, \`\${c.part} \${chart} \${i} \${j} at \${opening}\`);
      }
    });
  }
  // The choice is made at the first pose, whichever that is.
  assert.ok(bytes(bud.pose(0.6).solution.positions).equals(bytes(other.pose(0.6).solution.positions)));
});

test('relief as tall as a bend is reported before it is applied', () => {
  const { request, layers } = sample('cones1'), local = ok(makeBud(request, layers, { room: 'local' })).pose(0.22);
  assert.equal(local.status, 'unverified');
  const tall = local.issues.filter((i) => i.code === 'relief-taller-than-bend');
  assert.ok(tall.length && tall.length === local.issues.length && tall.every((i) => i.observed! >= 1 && i.limit === 1 && i.at), JSON.stringify(local.issues));
  assert.throws(() => petalMesh(local, layers, 0.3), /relief-folds/);
  // Even room leaves the petals smooth enough for the same cones.
  const bud = ok(makeBud(request, layers));
  for (const opening of [0, 0.22]) for (const edge of [0.6, 0.3]) {
    const m = measure(bud, opening, layers, edge);
    assert.equal(m.solver, 'ok');
    assert.equal(m.valid, true, JSON.stringify(m));
  }
});

test('a petal that turns over in a small spot is found', () => {
  const { request, layers } = sample('wild'), pose = ok(makeBud(request, layers, { room: 'local' })).pose(0), inner = pose.carriers.find((c) => c.part === 'R2P0')!;
  assert.throws(() => inner.tessellate(0.6), { name: 'IssueError' });
  assert.equal(pose.status, 'infeasible');
  assert.ok(pose.issues.some((i) => i.code === 'too-thick-for-bend' && i.parts[0] === 'R2P0' && i.observed! > 1), JSON.stringify(pose.issues));
});`],
  [`  const { status, issues } = ok(makeBud(defaultRequest(), [rooted])).pose(0);`, `  const { status, issues } = ok(makeBud(defaultRequest(), [rooted], { room: 'local' })).pose(0);`],
]);
