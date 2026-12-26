import { straight } from '../v06c/lib.ts';
import { carrierObstacle, makeLeaf } from './dbg/index.ts';
for (const face of ['back','front']) { const on = carrierObstacle(straight(25, 1.4, 20, face).carrier); makeLeaf({ part: 'leaf', blade: { length: 160 }, base: { position: [0, 0, 0], direction: [1, 0, 0], facing: [0, 1, 0] }, route: { wrap: 100, face } } as any, on); console.log(face, (globalThis as any).F); (globalThis as any).F = {}; }
