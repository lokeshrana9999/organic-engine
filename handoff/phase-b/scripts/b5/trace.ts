import { all, ridges, studyVeins } from './kit.ts';
import { defaultRequest, makeBud } from './trace/solvers/bud/index.ts';
const d = (): any => defaultRequest();
const K: any = { lengthwise: [ridges(9, 0), 'back'], slanted: [ridges(14, 0.5), 'back'], front: [ridges(12, 0.8), 'front'], low: [ridges(12, 0.8, 4, 0.1), 'back'], veins: [studyVeins(), 'back'] };
const [t, chart] = K[process.argv[2]], bud: any = makeBud(d(), all(d(), chart, t, +process.argv[3]));
const p = bud.pose(0);
console.log(p.status, p.issues.map((i: any) => i.message));
