const R = 'file:///E:/projects/personal/engine/'; const { sweepBuilds, sweepMesh, sweepSubject } = await import(R + 'test/library/sweep.ts'); const { findHits } = await import(R + 'src/check/crossings.ts'), { prepare } = await import(R + 'src/check/prepare.ts');
for (const b of sweepBuilds().filter((b: any) => ['strength 41', 'strength 42', 'strength 43', 'mixed 110'].includes(b.tag))) {
  const { mesh } = sweepMesh(b), s = sweepSubject(mesh), h = findHits(prepare(s.mesh)), k = [0, 0, 0, 0]; for (let i = 2; i < h.data.length; i += 3) k[h.data[i]]++;
  // Independent: front and back are graphs over the same square, so compare heights over the back's own vertices: lowest front minus back at equal x, y.
  let lowF = Infinity, atF = 0; const P = mesh.positions; for (let i = 0; i < mesh.height.length; i++) { const d = P[3 * i + 2] - (0.06 * (1 - P[3 * i] ** 2 - P[3 * i + 1] ** 2) - 0.05); if (Math.abs(mesh.rest[3 * i + 2] - 0.06 * (1 - mesh.rest[3 * i] ** 2 - mesh.rest[3 * i + 1] ** 2)) < 0.02 && d < lowF) { lowF = d; atF = i; } }
  console.log(b.tag, b.request.strokes[0].strength.toFixed(4), 'cross/overlap/touch/near', k.join('/'), 'front lowest over the exact back surface, mm', (lowF * 10).toFixed(4));
}
