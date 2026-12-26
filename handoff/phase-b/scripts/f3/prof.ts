import * as L from '../verify06/lib.ts';
const { a, b } = L.oval(25, 1.4), on = L.carrierObstacle(L.flat(a, b, [62, b + 0.4, 0], [0, 0, 1], [1, 0, 0]).carrier);
for (let i = 0; i < 900; i++) L.makeLeaf({ part: 'leaf', blade: { length: 160 }, route: { face: 'front', wrap: 100 }, base: { position: [0, 0, 0.001 * i], direction: [1, 0, 0], facing: [0, 1, 0] } } as any, on);
