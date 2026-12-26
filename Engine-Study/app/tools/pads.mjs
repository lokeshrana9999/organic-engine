import * as p from '../src/core/pads.js';
const t = performance.now(); p.warmPads(); console.log('warm ms', performance.now() - t);
for (const d of [1.75, 3.5, 7]) console.log(d, 'mid-height bulge', p.padShift(12, 0, d).map((x) => x.toFixed(3)), 'side', p.padShift(12, Math.PI / 2, d).map((x) => x.toFixed(3)), 'vol', p.padVolumeRatio(d));
console.log(p.admitBulk(p.padSolid()).status);
