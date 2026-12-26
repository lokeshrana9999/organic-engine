import { cpus } from 'node:os';
const R = process.argv[2] === 'old' ? new URL('./old/src/check/', import.meta.url).href : 'file:///E:/projects/personal/engine/src/check/', T = 'file:///E:/projects/personal/engine/test/';
const { findHits } = await import(R + 'crossings.ts'), { prepare } = await import(R + 'prepare.ts'), { check } = await import(R + 'index.ts');
const { subject, turned } = await import(T + 'check/shapes.ts'), { claySubject } = await import(T + 'library/clay.ts'), { sweepBuilds, sweepMesh, sweepSubject } = await import(T + 'library/sweep.ts');
const time = (what: string, f: () => void) => { for (let i = 0; i < 10; i++) f(); const t = Array.from({ length: 20 }, () => { const a = performance.now(); f(); return performance.now() - a; }).sort((a, b) => a - b); console.log(what, 'median', ((t[9] + t[10]) / 2).toFixed(1), 'worst', t[19].toFixed(1), 'best', t[0].toFixed(1)); };
console.log(cpus()[0].model);
const wavy = subject([turned('stem', Array.from({ length: 200 }, (_, i): [number, number] => [5 + Math.sin(i / 9), i * 0.3]), 100, true, true)]).mesh;
const full = sweepSubject(sweepMesh({ tag: '', times: 1, request: { ...sweepBuilds()[0].request, budget: { triangles: 40_000 }, strokes: [{ ...sweepBuilds()[0].request.strokes[0], radius: 0.1 }] } }).mesh).mesh;
for (const [n, m] of [['wavy stem', wavy], ['sheet pair, groove', full], ['sleeve 0.3', claySubject(0.3).mesh], ['sleeve 1.4', claySubject(1.4).mesh]] as const) time(`${n} ${m.indices.length / 3} triangles: gate`, () => { findHits(prepare(m)); });
