import { B, all, studyVeins } from './kit.ts';
const q = B.defaultRequest(), bud: any = B.makeBud(q, all(q, 'back', studyVeins(), 0.45), { room: 'local' });
bud.pose(0); bud.pose(0); bud.pose(0.1);
