// Plain-text output.
export const HELP = `Usage: node verify/cli.mjs <snapshot.json> [...more] [options]
  --pairs            list every petal pair, not only crossing and closest ones
  --touch mm         distance still labelled as contact (default 0.02)
  --coverage         test whether a target disc at the bud centre is hidden
  --target x,y,z     target centre (default: just above the middle of the base)
  --target-radius r  target radius in mm (default 1.5)
  --elevation deg    height of the six oblique views above the horizon (default 45)
  --sections N       N azimuths and N heights, each also moved by half a cell (default 6, 0 = off)
  --compare file     compare with a second snapshot (repeat, other pose, or double resolution)
  --strict           treat warnings as defects
  --json file        write the full report as JSON
  --quiet            one line per file
Exit code: 0 claim confirmed and mesh clean, 1 disagreement or defect, 2 unreadable input`;

const f = (x, d = 3) => (x === null || x === undefined ? '-' : !Number.isFinite(x) ? 'none' : x !== 0 && Math.abs(x) < 0.5 * 10 ** -d ? x.toExponential(1) : x.toFixed(d));
export function table(head, rows) {
  if (!rows.length) return;
  const w = head.map((h, i) => Math.max(h.length, ...rows.map((r) => String(r[i]).length)));
  const line = (r) => `  ${r.map((c, i) => (i ? String(c).padStart(w[i]) : String(c).padEnd(w[i]))).join('  ')}`;
  console.log(line(head)); console.log(`  ${w.map((n) => '-'.repeat(n)).join('  ')}`); for (const r of rows) console.log(line(r));
}
const list = (title, L, n = 12) => { if (!L.length) return; console.log(`${title}:`); for (const d of L.slice(0, n)) console.log(`  ${d.code}  ${d.text}`); if (L.length > n) console.log(`  ... ${L.length - n} more (see --json)`); };

export function printReport(r, opt) {
  console.log(`\n${r.exitCode ? 'FAIL' : 'PASS'}  ${r.file}`);
  console.log(`  claimed ${r.claimed}; ${r.verdict.reason}`);
  console.log(`  opening ${r.opening ?? '-'}, ${r.petals?.length ?? '?'} petals, ${r.vertices} vertices, ${r.triangles} triangles, checked in ${r.milliseconds.toFixed(0)} ms`);
  list('Defects', r.defects); if (r.claimed !== 'ok') list('Geometry failures (consistent with the claimed status)', r.geometryFailures); list('Warnings', r.warnings);
  if (!r.summary) return;
  const s = r.summary;
  console.log(`Pairs: ${s.crossingPairs} crossing, ${s.touching} edge-touching, ${s.projecting} overlapping-in-projection, ${s.separate} separate; ${s.inContact} in contact. Closest pair that does not cross: ${s.minFreePair?.join('-') ?? '-'} at ${f(s.minFreeDistance, 4)} mm (requested clearance ${f(s.clearance, 3)} mm)`);
  const show = opt.pairs ? r.pairs : [...r.pairs.filter((p) => p.crossing).sort((a, b) => b.depth - a.depth).slice(0, 8), ...r.pairs.filter((p) => !p.crossing).sort((a, b) => a.distance - b.distance).slice(0, 5)];
  table(['pair', 'verdict', 'gap mm', 'shared view <= mm2', 'depth mm', 'triangle pairs', 'witness triangles', 'at x,y,z'], show.map((p) => [`${p.a}-${p.b}`, p.verdict, f(p.distance, 4), f(p.projectedArea, 2), p.crossing ? f(p.depth, 4) : '-', p.crossingPairs || '-', p.witness?.triangles.join('/') ?? '-', (p.witness?.point ?? p.witness?.pointA ?? []).map((x) => x.toFixed(2)).join(',')]));
  console.log('Petals (measured from triangles; "asked" is the number in the request):');
  table(['petal', 'asked mm', 'rest mm', 'length mm', 'drift %', 'width mm', 'area mm2', 'area chg %', 'mid chg %', 'thick min', 'thick mean', 'near min', 'fold deg', 'strip vs rest', 'gap mm', 'to', 'tip'], r.petals.map((p) => [p.id, f(p.requestedLength), f(p.restLength), f(p.length), f(p.lengthDriftPct, 2), f(p.width, 2), f(p.area, 1), f(p.areaChangePct, 2), f(p.midAreaChangePct, 2), f(p.thickness.min), f(p.thickness.mean), f(p.thickness.nearestMin), f(p.sharpestFold.degrees, 0), f(p.stripShapeDrift, 4), f(p.minGap, 4), p.minGapTo ?? '-', p.tipState === 'outside' ? `outside ${f(p.tipOutsideEnvelope, 2)}` : p.tipState]));
  if (s.tipsOutsideEnvelope.length < r.petals.length) console.log(`Tip escape: ${s.tipsOutsideEnvelope.length ? `${s.tipsOutsideEnvelope.length} inner tip(s) outside the hull of the outermost ring: ${s.tipsOutsideEnvelope.join(', ')}` : 'none; every inner tip is inside the hull of the outermost ring'}${r.opening > 0.1 ? ' (expected in an open flower)' : ''}`);
  if (r.base?.length) { const n = r.base.filter((b) => b.crossingPairs).length; console.log(`Base: ${n} of ${r.base.length} petals enter the base at the attachment strip (by design); ${r.base.filter((b) => b.crossingOutsideStrip).length} do so outside the strip`); }
  if (r.sections) { const c = r.sections; console.log(`Sections: ${c.planes} planes (half-cell offset ${f(c.halfCell, 2)} mm), ${c.openLoops} open loops, ${c.overlaps.length} overlaps, thickness min ${f(c.thicknessMin)} (${c.thicknessAt}) mean ${f(c.thicknessMean)} mm`); for (const o of c.overlaps.slice(0, 6)) console.log(`  ${o.plane}: ${o.a}-${o.b} share ${f(o.area, 4)} mm2`); }
  if (r.coverage) { const c = r.coverage; console.log(`Coverage (separate from contact): target radius ${c.target.radius} mm at ${c.target.center.map((x) => x.toFixed(2)).join(',')}, ${c.samples} rays per view, oblique views ${c.elevation} deg above the horizon: ${c.hiddenFromAll ? 'hidden from every tested view' : 'VISIBLE'}`); console.log(`  ${c.views.map((v) => `${v.view} ${(100 * v.visibleFraction).toFixed(1)}%`).join(', ')}`); }
}

export function printCompare(c) {
  console.log(`Compared with ${c.file}: ${c.mode}; ids ${c.idsUnchanged ? 'unchanged' : 'CHANGED'}, connectivity ${c.connectivityHash[0] === c.connectivityHash[1] ? 'unchanged' : 'different'}`);
  if (c.maxVertexMove !== undefined) console.log(`  largest vertex difference ${f(c.maxVertexMove, 4)} mm, attachment strips ${f(c.maxStripMove, 4)} mm, base ${f(c.baseMove, 4)} mm`);
  if (c.mode === 'refinement' && c.triangles) {
    console.log(`  ${c.triangles.join(' -> ')} triangles; largest change: length ${f(c.maxLengthPct)}%, area ${f(c.maxAreaPct)}%; min distance ${c.minDistance.map((x) => f(x, 4)).join(' -> ')} mm; crossing pairs ${c.crossingPairs.join(' -> ')}`);
    if (c.parentage) console.log(`  parent map: ${c.parentage.mapped} of ${c.parentage.of} coarse vertices, moved mean ${f(c.parentage.meanMove, 4)} max ${f(c.parentage.maxMove, 4)} mm`);
  }
  list('  Comparison defects', c.defects);
}
