import { rng, makeLeaf, why, makeTube, makeBulk, carrierObstacle, deepest, cloud, judge } from './libq.ts';
// 200 cases of my own: bent, tapered, flattened, twisted tubes and pads, all blade densities.
const N = Number(process.argv[2] ?? 200), J = Number(process.argv[3] ?? 20), first = 90000 + Number(process.argv[4] ?? 0), plain = process.argv[5] === 'default';
const tally: Record<string, number> = {}; let worst = 0, n = 0, bad = 0, judged = 0, fine = 0;
for (let seed = first; n < N; seed++) {
  const r = rng(seed), b = (x: number, y: number) => x + (y - x) * r(), face = r() < 0.5 ? 'back' : 'front', side = face === 'back' ? -1 : 1;
  const R = b(10, 26), as = b(1, 2.4), rl = b(0, Math.PI), x = b(45, 95), y = side * (R * 1.2 * Math.hypot(Math.sin(rl), Math.cos(rl) / as) + b(-3, 5)), up = [Math.cos(rl), Math.sin(rl), 0];
  const P = (z: number) => [x + b(-9, 9), y + b(-9, 9), z];
  const made = r() < 0.8 ? makeTube({ part: 'sup', points: [P(-100), [x, y, -35], [x, y, 35], P(100)], radius: [[0, R * b(0.8, 1.4)], [0.5, R], [1, R * b(0.8, 1.4)]], oval: [[0, 1 / b(1, 2.4)], [0.5, 1 / as], [1, 1 / b(1, 2.4)]], twist: [[0, 0], [1, b(-90, 90)]], up })
    : makeBulk({ part: 'sup', spine: [P(-55), [x, y, 0], P(55)], up, sections: [{ at: 0.35, width: 2 * R * b(0.8, 1.1), height: 2 * R / as }, { at: 0.6, width: 2 * R, height: 2 * R / as }] });
  if (made.status !== 'ok') continue;
  n++;
  const spec: any = { part: 'leaf', blade: { length: b(140, 280), maxWidth: b(6, 40), thickness: b(0.2, 1.2), profile: r() < 0.8 ? 'leaf' : 'strip' }, base: { position: [0, 0, b(-12, 12)], direction: [1, b(-0.12, 0.12), b(-0.3, 0.3)], facing: [0, 1, b(-0.3, 0.3)], locked: r() < 0.5 },
    route: { face, wrap: b(20, 200) }, controls: { cup: b(-20, 40), tipBend: b(-90, 90), curlLeft: b(-40, 40), curlRight: b(-40, 40), looseTip: b(0, 30) }, sampling: { stations: Math.round(b(120, 500)), across: [4, 6, 8, 12][Math.floor(r() * 4)] } };
  if (plain) spec.sampling = undefined;
  let m: any; try { m = makeLeaf(spec, carrierObstacle(made.carrier)); } catch (e: any) { m = { status: 'THROWN', issues: [{ code: e.message }] }; }
  tally[why(m)] = (tally[why(m)] ?? 0) + 1;
  if (m.status !== 'ok') { if (m.status !== 'infeasible') console.log(seed, m.status, m.issues[0].message ?? m.issues[0].code); continue; }
  const d = deepest(m.carrier, cloud(made.carrier, 120, 500), 701, 41); worst = Math.max(worst, -d.least); if (d.least < -0.02) { bad++; console.log('DEEP', seed, d); }
  if (judged < J) { judged++; const j = judge(m.carrier, made.carrier); if (j.valid) fine++; else console.log('checker', seed, j.state, j.valid, j.depth, j.note.slice(0, 300)); }
}
console.log(tally, { cases: n, deepestOk: worst, over: bad, judged, valid: fine });
