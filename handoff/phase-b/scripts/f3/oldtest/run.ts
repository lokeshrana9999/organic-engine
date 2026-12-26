// Measures experiment 2 (research/06-experiment-obstacle.md). Prints; asserts nothing.
//   node test/solvers/leaf/run.ts [depth] [study] [seeded] [time]      no word: everything
import { check } from 'file:///E:/projects/personal/engine/src/check/index.ts';
import type { Carrier, Mesh, Vec3 } from 'file:///E:/projects/personal/engine/src/contract/types.ts';
import { makeTube } from 'file:///E:/projects/personal/engine/src/carriers/index.ts';
import { assemble, surfaceLookup } from 'file:///E:/projects/personal/engine/src/mesh/index.ts';
import { carrierObstacle, facesOf, makeLeaf, type LeafCarrier, type LeafResult } from '../before/index.ts';
import { random } from 'file:///E:/projects/personal/engine/test/support.ts';
import { seeded } from './cases.ts';
import { branchObstacle, carrierOf, measurer, specOf, stem, study } from './setup.ts';

/** Least signed distance of the leaf's exact faces to a support, by the search that shares no code with the solver. */
export function deepest(leaf: LeafCarrier, support: Carrier, from: number, to: number): number {
  const distance = measurer(support), L = leaf.lattice.length;
  let least = Infinity;
  for (const chart of ['front', 'back']) for (let i = 0; i <= 90; i++) for (let j = 0; j <= 16; j++) {
    // Uneven steps, so the samples do not fall on the lattice's own points.
    const s = from - 8 + ((to - from + 16) * (i + 0.37 * Math.sin(5 * i + j))) / 90, v = Math.min(1, Math.max(0, s / L));
    least = Math.min(least, distance(leaf.evaluate(chart, j / 16, v).point));
  }
  return least;
}

export function verdict(leaf: Carrier, support: Carrier, leafEdge: number, stemEdge: number) {
  const made = assemble([support.tessellate(stemEdge), leaf.tessellate(leafEdge)]);
  if (made.status !== 'ok') throw new Error(made.issues[0].message);
  const report = check({ mesh: made.mesh as Mesh, contacts: [{ a: leaf.part, b: support.part }], joins: [], resolve: surfaceLookup([leaf, support]) });
  return { valid: report.valid, state: report.contacts[0]?.state ?? 'apart', depth: report.contacts[0]?.depth ?? 0, triangles: made.mesh.indices.length / 3, failed: report.items.filter((i) => i.outcome === 'fail' || i.outcome === 'unresolved').map((i) => `${i.name}: ${i.issues[0]?.message}`) };
}

export function difference(a: ArrayLike<number>, b: ArrayLike<number>): number {
  let most = a.length === b.length ? 0 : Infinity;
  for (let i = 0; i < a.length; i++) most = Math.max(most, Math.abs(a[i] - b[i]));
  return most;
}

/** A round branch and a leaf for it, in the study's words: tapered and bent within its ranges. */
export function studyCase(seed: number): { request: any; fixture: any } {
  const r = random(seed), between = (a: number, b: number) => a + (b - a) * r(), face = r() < 0.7 ? 'back' : 'front', radius = between(8, 22);
  return {
    request: {
      base: { yaw: between(-20, 20), pitch: between(-10, 10), roll: between(-20, 20), lockDirection: r() < 0.7 }, route: { wrap: between(40, 180), face },
      controls: { cup: between(0, 30), tipBend: between(-45, 45), rootBend: r() < 0.3 ? between(-20, 20) : 0 },
    },
    fixture: {
      blade: { length: between(140, 220), maxWidth: between(10, 30) },
      branch: { radius, center: [between(50, 80), (face === 'back' ? -1 : 1) * (radius + between(-7, 7)), between(-10, 10)], yaw: between(-20, 20), tilt: between(-15, 15), taper: between(-0.05, 0.05), bend: between(-0.01, 0.01) },
    },
  };
}

const LONG = { blade: { length: 200 } };

function depth(): void {
  console.log('\n## Depth on a flattened stem');
  console.log('| Girth radius | Aspect | Long axis to root line, deg | Face | Status | Least distance, solver | Least distance, second search | Drift | Checker, leaf edge 0.5, stem edge 1 | Checker depth |\n|---|---|---|---|---|---|---|---|---|---|');
  for (const r of [18, 14, 25]) for (const aspect of [1, 1.4, 2.4]) for (const turn of [0, 45, 90]) for (const face of ['back', 'front'] as const) {
    const support = stem(r, aspect, turn, 0.3, 0, face), made = makeLeaf(specOf({ route: { face } }, LONG), carrierObstacle(support)), leaf = made.carrier, q = made.readings;
    if (!leaf || !q) { console.log(`| ${r} | ${aspect} | ${turn} | ${face} | ${made.status}: ${made.issues[0].message} | | | | | |`); continue; }
    const c = verdict(leaf, support, 0.5, 1);
    console.log(`| ${r} | ${aspect} | ${turn} | ${face} | ${made.status} | ${q.clearance.least.toFixed(5)} | ${deepest(leaf, support, q.contact.start, q.contact.end).toFixed(5)} | ${q.drift.toExponential(1)} | ${c.state}, valid ${c.valid} ${c.failed.join('; ')} | ${c.depth.toFixed(5)} |`);
  }
  console.log('\n## Control: the same leaf, the stem 1 mm further up');
  for (const aspect of [1, 1.4, 2.4]) {
    const made = makeLeaf(specOf({}, LONG), carrierObstacle(stem(18, aspect, 0))), leaf = made.carrier as LeafCarrier, moved = stem(18, aspect, 0, 0.3, 1), c = verdict(leaf, moved, 0.5, 1);
    console.log(`aspect ${aspect}: second search ${deepest(leaf, moved, made.readings!.contact.start, made.readings!.contact.end).toFixed(5)} mm, checker ${c.state}, valid ${c.valid}, depth at least ${c.depth.toFixed(5)}`);
  }
  console.log('\n## Coarser meshes, with the obstacle told the edge (aspect 2.4, long axis along the root line)');
  for (const edge of [0.5, 1, 1.5, 2]) for (const told of [false, true]) {
    const support = stem(18, 2.4, 0), on = carrierObstacle(support, told ? { edge } : {}), made = makeLeaf(specOf({}, LONG), on);
    if (!made.carrier) { console.log(`edge ${edge}, told ${told}: ${made.status} ${made.issues[0].message}`); continue; }
    const c = verdict(made.carrier, support, edge, edge);
    console.log(`edge ${edge}, told ${told}: facetError ${on.facetError.toFixed(4)}, checker ${c.state}, depth ${c.depth.toFixed(5)}, valid ${c.valid}, triangles ${c.triangles} ${c.failed.join('; ')}`);
  }
}

function againstStudy(): void {
  console.log('\n## Against the study, round branches');
  const tally = new Map<string, number>();
  let same = 0, over = 0, worst = 0;
  for (let seed = 1; seed <= 200; seed++) {
    const { request, fixture } = studyCase(seed), old = study.build(request, fixture), made = makeLeaf(specOf(request, fixture), branchObstacle(old.fixture.branch, true));
    const key = `${old.status} ${old.issues[0]?.code ?? ''} -> ${made.status} ${made.issues[0]?.code ?? ''}`;
    tally.set(key, (tally.get(key) ?? 0) + 1);
    if (old.status !== 'ok') continue;
    const off = made.carrier ? difference(old.mesh.positions, facesOf(made.carrier.lattice)) : Infinity;
    worst = Math.max(worst, off);
    if (off <= 1e-6) { same++; continue; }
    over++;
    const jumps = [1e-11, -1e-11, 1e-10, -1e-10].map((e) => {
      const f = structuredClone(fixture);
      f.branch.center[0] += e;
      return difference(old.mesh.positions, study.build(request, f).mesh.positions).toExponential(2);
    });
    console.log(`seed ${seed}: ${key}, ${off.toExponential(2)} mm off. The study against itself with the branch moved 1e-11, -1e-11, 1e-10, -1e-10 mm: ${jumps.join(', ')}`);
  }
  console.log([...tally].map(([k, n]) => `${n} x ${k}`).join('\n'));
  console.log(`within 1e-6 mm: ${same}, over: ${over}, worst ${worst.toExponential(3)} mm`);
  console.log('Real tubes of this engine, straight and round, against the study:');
  for (const [name, taper] of [['cylinder', 0], ['cone', 0.03]] as const) {
    const branch = { taper }, old = study.build({}, { branch }), tube = carrierOf(makeTube({ part: 'stem', points: [[60, -14.3, -70], [60, -14.3, 70]], radius: [[0, 14 - 70 * taper], [1, 14 + 70 * taper]] }));
    const made = makeLeaf(specOf({}, {}), carrierObstacle(tube));
    console.log(`${name}: ${old.status} -> ${made.status}, ${made.carrier ? difference(old.mesh.positions, facesOf(made.carrier.lattice)).toExponential(2) : '-'} mm`);
  }
}

function convergence(): void {
  console.log('\n## 200 seeded cases');
  const tally = new Map<string, number>();
  let n = 0, seed = 0, drawn = 0, deepestOk = Infinity, deepestSecond = Infinity, failed = 0, faults = 0, checked = 0;
  for (; n < 200; seed++) {
    const c = seeded(seed);
    if (!c) { drawn++; continue; }
    n++;
    const made: LeafResult = makeLeaf(c.spec, carrierObstacle(c.support)), key = `${made.status} ${made.issues[0]?.code ?? ''}`;
    tally.set(key, (tally.get(key) ?? 0) + 1);
    if (made.status === 'numerical-failure' || made.status === 'unverified') { failed++; console.log(`seed ${seed}: ${key} ${made.issues[0].message}`); }
    if (made.status !== 'ok' || !made.carrier || !made.readings) continue;
    deepestOk = Math.min(deepestOk, made.readings.clearance.least);
    const second = deepest(made.carrier, c.support, made.readings.contact.start, made.readings.contact.end);
    deepestSecond = Math.min(deepestSecond, second);
    if (checked >= 40) continue;
    checked++;
    const v = verdict(made.carrier, c.support, 0.5, 1);
    if (!v.valid || second < -0.02) { faults++; console.log(`seed ${seed}: ok, but checker ${v.state} ${v.depth.toFixed(5)} ${v.failed.join('; ')}; second search ${second.toFixed(5)}`);
      const again = makeLeaf(c.spec, carrierObstacle(c.support, { edge: 0.5 })), w = again.carrier && verdict(again.carrier, c.support, 0.5, 1);
      console.log(`  with the obstacle told that edge: ${again.status}, checker ${w?.state}, depth ${w?.depth.toFixed(5)}, valid ${w?.valid}`);
    }
  }
  console.log([...tally].sort((a, b) => b[1] - a[1]).map(([k, m]) => `${m} x ${k}`).join('\n'));
  console.log(`cases ${n} from seeds 0 to ${seed - 1} (${drawn} supports refused by their own builder); not converged ${failed} = ${((100 * failed) / n).toFixed(1)}%; least distance of an 'ok' leaf ${deepestOk.toFixed(5)} mm between lattice points, ${deepestSecond.toFixed(5)} mm by the second search on the exact faces; of the first ${checked} 'ok' leaves ${faults} not confirmed`);
}

function time(): void {
  console.log('\n## Time, ms, warm');
  const pick = (t: number[]) => { const s = t.sort((a, b) => a - b), at = (q: number) => s[Math.floor(q * (s.length - 1))].toFixed(1); return `least ${at(0)}, median ${at(0.5)}, p95 ${at(0.95)}`; };
  const runs = 120;
  for (const aspect of [1, 1.4, 2.4]) for (const face of ['back', 'front'] as const) {
    const spec = specOf({ route: { face } }, LONG), support = stem(18, aspect, 0, 0.3, 0, face), on = carrierObstacle(support), leaf: number[] = [], obstacle: number[] = [], old: number[] = [];
    for (let i = 0; i < runs; i++) {
      const a = performance.now();
      makeLeaf(spec, on);
      const b = performance.now();
      study.build({}, { ...LONG, branch: { radius: 18, center: [60, -18.3, 0] } });
      const c = performance.now();
      if (i % 4 === 0) carrierObstacle(support);
      const d = performance.now();
      if (i < 20) continue;
      leaf.push(b - a);
      old.push(c - b);
      if (i % 4 === 0) obstacle.push(d - c);
    }
    // The study's own build beside it tells a slow solver from a busy machine.
    console.log(`aspect ${aspect}, ${face}: leaf ${pick(leaf)}; obstacle, once per stem ${pick(obstacle)}; the study's round build, same loop ${pick(old)}`);
  }
  const middles: number[] = [];
  for (let seed = 0; seed < 60; seed++) {
    const c = seeded(seed);
    if (!c) continue;
    const on = carrierObstacle(c.support), t: number[] = [];
    let status = '';
    for (let i = 0; i < 12; i++) { const a = performance.now(); status = makeLeaf(c.spec, on).status; t.push(performance.now() - a); }
    if (status === 'ok') middles.push(t.sort((a, b) => a - b)[6]);
  }
  console.log(`${middles.length} 'ok' cases of seeds 0 to 59, bent stems and bulk bodies, middle time of 12 each: ${pick(middles)}, most ${Math.max(...middles).toFixed(1)}`);
}

if (import.meta.main) {
  const words = process.argv.slice(2), jobs = { depth, study: againstStudy, seeded: convergence, time };
  for (const [name, job] of Object.entries(jobs)) if (!words.length || words.includes(name)) job();
}
export type { Vec3 };
