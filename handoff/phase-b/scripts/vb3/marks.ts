import { B, all, run, studyVeins } from './kit.ts';
const q = B.defaultRequest(), s = +process.argv[2], of = +process.argv[3];
run('study', q, all(q, 'back', studyVeins(), 0.45), Array.from({ length: 21 }, (_, i) => i / 20).filter((_, i) => i % of === s));
