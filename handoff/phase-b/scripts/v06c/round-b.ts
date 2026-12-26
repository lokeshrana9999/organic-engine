import { rng, makeLeaf, why, ROOT, sub, makeTube, carrierObstacle, deepest } from './lib.ts';
// The study's branch behind the contract, against the study's own build. Own generator and own frame.
const study = await import(ROOT + 'vendor/study/leaf/core/index.js') as any;
const N = Number(process.argv[2] ?? 600), D = Math.PI / 180;
const obstacle = (desc: any, axis: boolean) => { const b = study.createBranch(desc); const o: any = { part: 'branch', facetError: 0, clearance: (p: any) => b.clearance(p), foot: (p: any) => { const f = b.foot(p); return { point: sub(p, f.n.map((x: number) => x * f.d)), normal: f.n, curvature: [0, 0] }; } }; if (axis) o.axis = (p: any) => b.frameAt(b.foot(p).u).t; return o; };
const rot = (v: number[], ax: number, a: number) => { const c = Math.cos(a * D), s = Math.sin(a * D), i = (ax + 1) % 3, j = (ax + 2) % 3, o = [...v]; o[i] = c * v[i] - s * v[j]; o[j] = s * v[i] + c * v[j]; return o; };
for (const mode of ['straight', 'tapered-bent', 'tube']) {
  let n = 0, same = 0, worst = 0, statusDiff = 0; const list: string[] = [];
  for (let seed = 20000; seed < 20000 + N; seed++) {
    const r = rng(seed), b = (x: number, y: number) => x + (y - x) * r();
    const face = r() < 0.6 ? 'back' : 'front', rad = b(9, 28), side = face === 'back' ? -1 : 1;
    const branch: any = { center: [b(45, 85), side * (rad + b(-3, 4)), b(-5, 5)], yaw: b(-20, 20), tilt: b(-15, 15), radius: rad, length: 260 };
    if (mode === 'tapered-bent') { branch.taper = b(-0.05, 0.05); branch.bend = b(-0.006, 0.006); branch.roll = b(-180, 180); }
    const base = { position: [b(-4, 4), 0, b(-5, 5)], yaw: b(-10, 10), pitch: b(-6, 6), roll: b(-12, 12), lockDirection: r() < 0.6 };
    const request: any = { base, controls: { cup: b(-10, 30), tipBend: b(-50, 50), rootBend: b(-15, 15), curlLeft: b(-20, 20), curlRight: b(-20, 20), looseTip: b(5, 35) }, route: { face, wrap: b(30, 170) } };
    const fixture: any = { blade: { length: b(140, 300), maxWidth: b(6, 32), thickness: b(0.2, 1) }, branch };
    const a = study.build(request, fixture); if (a.status !== 'ok') continue;
    n++;
    const q = study.normalize(request, fixture), place = (v: number[]) => rot(rot(rot(v, 0, base.roll), 2, base.pitch), 1, base.yaw);
    let on = obstacle(branch, true);
    if (mode === 'tube') { const f = study.createBranch(branch), p = f.frameAt(-130).c, z = f.frameAt(130).c; const m = makeTube({ part: 'branch', points: [p, z], radius: rad }); on = carrierObstacle(m.carrier); }
    const m = makeLeaf({ part: 'leaf', blade: q.fixture.blade, base: { position: base.position, direction: place([1, 0, 0]), facing: place([0, 1, 0]), locked: base.lockDirection }, controls: q.request.controls, route: q.request.route } as any, on);
    const c = m.carrier ?? m.rejected;
    if (m.status !== 'ok') { statusDiff++; }
    let e = Infinity;
    if (c) {
      // Compare the exact skin at lattice points with the study's vertices, front then back, columns either way round.
      const S = 320, A = 12, P = a.mesh.positions; e = 0;
      for (let g = 0; g < 2; g++) for (let i = 0; i <= S; i += 1) for (let j = 0; j <= A; j++) { const k = 3 * (g * (S + 1) * (A + 1) + i * (A + 1) + j), s = c.evaluate(g ? 'back' : 'front', 1 - j / A, i / S).point; e = Math.max(e, Math.hypot(s[0] - P[k], s[1] - P[k + 1], s[2] - P[k + 2])); }
    }
    if (e <= 1e-6 && m.status === 'ok') { same++; worst = Math.max(worst, e); }
    else { const f = study.createBranch(branch); list.push(`${seed} ${why(m)} differs ${e.toExponential(2)} mm; our skin depth ${m.carrier ? deepest(m.carrier, f.clearance, 801, 49).least.toFixed(4) : '-'}`); }
  }
  console.log(mode, { studyOk: n, within1e6: same, worstOfThose: worst, statusDiff }); console.log(list.join('\n'));
}
