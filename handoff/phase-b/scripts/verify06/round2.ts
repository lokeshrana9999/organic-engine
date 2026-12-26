// Round branches against the vendored solver. Across 10 is left out (it gives NaN in both, see look.ts).
import * as L from './lib.ts';
import * as C from './cases.ts';
const N = Number(process.argv[2] ?? 1000);
const safe = (f: () => any) => { try { return f(); } catch (e: any) { return { status: 'THROWS', issues: [{ code: e.message.slice(0, 60), message: e.message }] }; } };
for (const bent of [false, true]) {
  const tally: Record<string, number> = {}; let ok = 0, noShape = 0, over = 0, worst = 0, overNo = 0, worstNo = 0, lostNo = 0, tubeOver = 0, tubeWorst = 0, tubeLost = 0;
  const moved: Record<string, number> = {};
  for (let i = 0; i < N; i++) {
    const { request, fixture } = C.draw(i, bent); if (!bent) fixture.branch.length = 400;
    const old = L.study.build(request, fixture), q = L.study.normalize(request, fixture), sp = C.spec(q);
    const mine = safe(() => L.makeLeaf(sp, C.wrap(q.fixture.branch, true)));
    const key = `${old.status}/${old.issues[0]?.code ?? ''} -> ${mine.status}/${mine.issues[0]?.code ?? ''}`; tally[key] = (tally[key] ?? 0) + 1;
    if (mine.status === 'THROWS' && tally[key] <= 2) console.log(`  THROWS on case ${i}, bent ${bent}: ${mine.issues[0].message}`);
    if (old.status !== 'ok') continue;
    ok++;
    const off = mine.carrier ? C.diff(old.mesh.positions, L.facesOf(mine.carrier.lattice)) : Infinity;
    if (off === Infinity) noShape++; else worst = Math.max(worst, off);
    if (!(off <= 1e-6)) {
      over++;
      const e0 = [1e-11, 1e-10, 1e-9, 1e-8, 1e-7].find((e) => [e, -e].some((d) => { const f = structuredClone(fixture); f.branch.center[0] += d; const z = L.study.build(request, f); return !(C.diff(old.mesh.positions, z.mesh?.positions ?? []) <= 1e-6); }));
      moved[String(e0)] = (moved[String(e0)] ?? 0) + 1;
      console.log(`  case ${i}: ${key} off ${off.toExponential(3)}; the study's own answer jumps by over 1e-6 when its branch moves ${e0 ?? 'more than 1e-7'} mm`);
    }
    const no = safe(() => L.makeLeaf(sp, C.wrap(q.fixture.branch, false))), offNo = no.carrier ? C.diff(old.mesh.positions, L.facesOf(no.carrier.lattice)) : Infinity;
    if (!(offNo <= 1e-6)) overNo++; if (offNo === Infinity) lostNo++; else worstNo = Math.max(worstNo, offNo);
    if (!bent) {
      const m = safe(() => L.makeLeaf(sp, L.carrierObstacle(C.tubeOf(fixture, 200)))), o = m.carrier ? C.diff(old.mesh.positions, L.facesOf(m.carrier.lattice)) : Infinity;
      if (!(o <= 1e-6)) { tubeOver++; console.log(`  engine tube, case ${i}: ${m.status} ${m.issues[0]?.message ?? ''} off ${o.toExponential(3)}`); }
      if (o === Infinity) tubeLost++; else tubeWorst = Math.max(tubeWorst, o);
    }
  }
  console.log(`\n${bent ? 'tapered and bent' : 'plain cylinders'}: ${N} drawn, study ok ${ok}; over 1e-6: ${over} (${noShape} without a shape), worst ${worst.toExponential(3)}`);
  console.log(`  contract-only obstacle, no axis: over 1e-6 ${overNo} of ${ok} (${lostNo} without a shape), worst ${worstNo.toExponential(3)} mm`);
  if (!bent) console.log(`  engine tube through carrierObstacle: over ${tubeOver} of ${ok} (${tubeLost} without a shape), worst ${tubeWorst.toExponential(3)}`);
  console.log(Object.entries(tally).sort((a, b) => b[1] - a[1]).map(([k, n]) => `  ${n} x ${k}`).join('\n'));
}
