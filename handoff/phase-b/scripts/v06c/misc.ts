import { straight, makeLeaf, carrierObstacle, why, deepest, judge, cloud, makeTube, makeBulk, rng } from './lib.ts';
import { createHash } from 'node:crypto';
const S = straight(19, 1.8, 35, 'back'), on = carrierObstacle(S.carrier);
const spec = (more: any = {}): any => ({ part: 'leaf', blade: { length: 210, maxWidth: 26, ...more.blade }, base: { position: [0, 0, 0], direction: [1, 0, 0], facing: [0, 1, 0], ...more.base }, route: { wrap: 110, ...more.route }, controls: more.controls, limits: more.limits, response: more.response, sampling: more.sampling });
const hash = (c: any) => createHash('sha256').update(Buffer.from(c.tessellate(1).positions.buffer)).digest('hex').slice(0, 16);
// Same input, same bytes, also after other questions and on a fresh obstacle.
{ const a = hash(makeLeaf(spec(), on).carrier); makeLeaf(spec({ route: { wrap: 60 } }), on); for (let i = 0; i < 1000; i++) on.clearance([i % 90, -i % 40, i % 30]); const b = hash(makeLeaf(spec(), on).carrier), c = hash(makeLeaf(spec(), carrierObstacle(straight(19, 1.8, 35, 'back').carrier)).carrier); console.log('same bytes', a === b && b === c, a); }
// Settings at their ends.
const T = (name: string, f: () => any, d = S.dist, stem = S.carrier) => { let m: any; try { m = f(); } catch (e: any) { console.log(name, 'THROWS', e.message); return; } const q = m.carrier ? deepest(m.carrier, d, 801, 49) : null; const j = m.status === 'ok' ? judge(m.carrier, stem) : null; console.log(name.padEnd(34), why(m), 'solver', m.readings?.clearance.least?.toFixed(4), 'skin', q?.least.toFixed(4), j ? `checker ${j.state} ${j.valid} ${j.depth?.toFixed(4)} ${j.note.slice(0, 160)}` : ''); };
for (const st of [20, 60, 120, 1000]) for (const ac of [2, 6, 12]) T(`stations ${st} across ${ac}`, () => makeLeaf(spec({ sampling: { stations: st, across: ac } }), on));
for (const width of [1, 45, 60]) for (const cup of [-60, 0, 60]) T(`width ${width} cup ${cup}`, () => makeLeaf(spec({ blade: { maxWidth: width }, controls: { cup } }), on));
for (const th of [0.05, 3]) T(`thickness ${th}`, () => makeLeaf(spec({ blade: { thickness: th } }), on));
for (const wrap of [0, 5, 200, 270]) T(`wrap ${wrap}`, () => makeLeaf(spec({ route: { wrap }, blade: { length: 330 } }), on));
T('allowed depth raised to 0.5, rigid', () => makeLeaf(spec({ limits: { penetration: 0.5 }, response: { margins: 'rigid' }, controls: { cup: 4 } }), on));
T('rigid margins, cup 30', () => makeLeaf(spec({ response: { margins: 'rigid' }, controls: { cup: 30 } }), on));
T('locked false, tilted', () => makeLeaf(spec({ base: { direction: [1, 0.2, 0.3], locked: false } }), on));
// Must fail: root in the stem, wall in the way, stem that answers nothing or lies.
T('root inside the stem', () => makeLeaf(spec({ base: { position: [60, -20, 0] } }), on));
T('obstacle says NaN', () => makeLeaf(spec(), { part: 'x', facetError: 0, clearance: () => NaN, foot: () => ({ point: [NaN, NaN, NaN], normal: [NaN, NaN, NaN], curvature: [NaN, NaN] }) } as any));
T('obstacle NaN near 90 mm only', () => makeLeaf(spec(), { ...on, clearance: (p: any) => (p[2] > 5 && p[1] < -10 ? NaN : on.clearance(p)) } as any));
{ const far = { ...on, clearance: (p: any) => on.clearance(p) + 1, foot: (p: any) => on.foot(p) }; T('obstacle that says 1 mm too much', () => makeLeaf(spec(), far as any)); }
// Hourglass and bulging stems: supports that curve towards the leaf along z.
for (const [n, prof] of [['waist', [[0, 26], [0.5, 14], [1, 26]]], ['tight waist', [[0, 20], [0.42, 20], [0.5, 15], [0.58, 20], [1, 20]]], ['wavy', [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10].map((i) => [i / 10, i % 2 ? 18 : 16])]] as any) for (const face of ['back', 'front']) {
  const sg = face === 'back' ? -1 : 1, top = n === 'wavy' ? 18 : n === 'waist' ? 14 : 15;
  for (const lift of [0.3, 4]) { const m = makeTube({ part: 'stem', points: [[60, sg * (top + lift), -80], [60, sg * (top + lift), 80]], up: [1, 0, 0], radius: prof, oval: 0.8 }); if (m.status !== 'ok') { console.log(n, 'refused'); continue; } const o = carrierObstacle(m.carrier); T(`${n} ${face} ${lift}`, () => makeLeaf(spec({ route: { face, wrap: 80 }, limits: { maxStretch: 0.3 } }), o), cloud(m.carrier, 120, 900), m.carrier); }
}
