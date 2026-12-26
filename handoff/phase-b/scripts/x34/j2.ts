import { check } from 'file:///E:/projects/personal/engine/src/check/index.ts';
import { subject, turned } from 'file:///E:/projects/personal/engine/test/check/shapes.ts';
const steps = +process.argv[2], width = 0.05, collar = 1;
const rho = width / (Math.PI / 2), arc = Array.from({ length: steps + 1 }, (_, i): [number, number] => { const a = (i / steps) * Math.PI / 2; return [5 + rho - rho * Math.sin(a), rho - rho * Math.cos(a)]; });
const low = turned('stem', [[20, -10], [20, 0], [14, 0], [10, 0], [7.5, 0], ...arc, [5, rho + (collar - rho) / 2], [5, collar]], 32, true, false);
const high = turned('twig', [[5, collar], [5, collar + 0.5], [5, collar + 1], [5, 6], [5, 9], [5, 12]], 32, false, true);
const s: any = subject([low, high], { joins: [{ a: 'stem', b: 'twig', radius: 5 }], fused: [['stem', 'twig']] });
const t = performance.now(), r = check(s); console.log(steps, r.valid, r.items.find((i: any) => i.name === 'join')!.issues.map((i) => i.code + i.observed), performance.now() - t);
