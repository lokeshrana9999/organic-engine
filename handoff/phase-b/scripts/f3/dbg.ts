import { makeTube } from '../v06c/lib.ts';
import { carrierObstacle } from './dbg/index.ts';
const R=16,[high,wide,z]=[1,1.5,0];
const m = makeTube({ part: 'stem', points: [[60, -R - 0.3, -100], [60, -R - 0.3, 100]], up: [1, 0, 0], radius: [[0, R], [0.5 + (z - wide / 2) / 200, R], [0.5 + z / 200, R + high], [0.5 + (z + wide / 2) / 200, R], [1, R]] } as any);
const on = carrierObstacle((m as any).carrier);
console.log(on.clearance([0,0,0]));
