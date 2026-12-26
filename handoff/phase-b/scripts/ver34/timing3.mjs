// Verifier: the mark itself. Self-crossing gate at 40,000 triangles, warm, 20 runs, on the study's clay meshes: all sleeves and the largest sheet pair.
import { ROOT } from './lib.mjs';
import { sleeve, subjectOf } from './sleeve.mjs';
const { findHits } = await import(ROOT + 'src/check/crossings.ts'), { prepare } = await import(ROOT + 'src/check/prepare.ts');
const c = await import(ROOT + 'vendor/study/clay/core/index.js'), fx = c.createMinimalScene();
const points = [{ face: 1, bary: [0.15994643547526402, 0.5601195071728048, 0.2799340573519312] }, { face: 3, bary: [0, 0.09999817575078812, 0.9000018242492118] }, { face: 7, bary: [0.5601376758147845, 0.2399187245886712, 0.1999435995965444] }];
const sheets = (kind) => { const w = c.build({ ...c.defaultRequest(fx), budget: { triangles: 40000 }, strokes: [{ id: 's', kind, ...(kind === 'stamp' ? { stamp: 'dimple' } : {}), points, radius: 0.1, strength: 0.03, falloff: 0.8, spacing: 0.05 }] }, fx).meshes.work; const s = subjectOf(w); s.mesh.trianglePart = Uint16Array.from(w.faceComponent); s.mesh.parts = ['f', 'b'].map((name) => ({ ...s.mesh.parts[0], name })); return s; };
for (const [name, s] of [...[0.3, 0.5, 0.8, 1.1, 1.4].map((k) => [`sleeve ${k}`, subjectOf(sleeve(k).w)]), ['pair of sheets, groove', sheets('groove')], ['pair of sheets, stamp', sheets('stamp')]]) {
  const run = () => { const a = performance.now(); findHits(prepare(s.mesh)); return performance.now() - a; };
  for (let i = 0; i < 10; i++) run();
  const x = Array.from({ length: 20 }, run).sort((p, q) => p - q);
  console.log(`${name}: ${s.mesh.trianglePart.length} tris, median ${((x[9] + x[10]) / 2).toFixed(1)} worst ${x[19].toFixed(1)} ms`);
}
