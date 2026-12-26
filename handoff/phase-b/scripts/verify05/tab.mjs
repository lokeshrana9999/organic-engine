import { readFileSync } from 'node:fs';
const r = (x, n = 2) => (typeof x === 'number' ? +x.toFixed(n) : x);
for (const l of readFileSync(process.argv[2], 'utf8').trim().split('\n')) {
  const o = JSON.parse(l), m = o.mine; if (!o.status) { console.log(l.slice(0, 700)); continue; }
  console.log(`## ${o.name} ${o.spoil ?? ''} ${o.status} runs ${o.runs} hashes ${o.hashes} join ${o.joinMs}ms ${o.inputChanged ? 'INPUT CHANGED' : ''}`);
  if (!m) { console.log('  ', JSON.stringify(o.issues)); continue; }
  console.log('   checker', o.checker.valid ? 'VALID' : JSON.stringify(o.checker.bad), 'crease', r(o.checker.join.largestCreaseDeg), 'reach', r(o.checker.join.largestReachRadii, 3));
  console.log(`   tris ${o.inTriangles}->${m.triangles} cross ${m.crossingPairs} fold ${m.foldedPairs} shells ${m.shells} open ${m.openEdges} crowded ${m.crowdedEdges} flip ${m.flippedEdges} euler ${m.euler} pinched ${m.pinchedPoints} dup ${m.unweldedSamePlace} thin ${r(m.thinnestMm, 5)} vol ${r(m.volume)}`);
  console.log(`   band ${r(m.bandBlendVertices, 3)} moved ${m.bandMovedVertices} tri ${r(m.bandBlendTriangles, 3)} meanR ${r(m.curveMeanRadius, 3)} | addr worst ${m.worstAddressMm.toExponential(1)} share ${JSON.stringify(m.addressShare)} before ${JSON.stringify(m.addressShareBeforeJoin)}`);
  console.log(`   seam plain ${r(m.seamPlainDeg)} jump ${r(m.seamJumpDeg)} | band plain ${r(m.bandPlainDeg)} jump ${r(m.bandJumpDeg)} (raw ${r(m.rawJumpDeg)}) ${JSON.stringify(m.jumpAt)} | beside plain ${r(m.nearPlainDeg)} jump ${r(m.besideJumpDeg)} | over5 ${m.edgesOver5} blendN ${r(m.blendNormalOffDeg)}`);
}
