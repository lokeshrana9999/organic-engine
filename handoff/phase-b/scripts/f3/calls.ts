import * as L from '../verify06/lib.ts';
Error.stackTraceLimit = 30;
for (const r of [18, 25]) for (const k of [1, 2.4]) for (const face of ['back', 'front']) {
  const { a, b } = L.oval(r, k), g = face === 'back' ? -1 : 1, on: any = L.carrierObstacle(L.flat(a, b, [62, g * (b + 0.4), 0], [0, 0, 1], [1, 0, 0]).carrier);
  const n: any = {};
  const who = () => { const s = new Error().stack!; return /solveMargins/.test(s) ? 'margins' : /proveSkin/.test(s) ? 'skin' : /measureClearance/.test(s) ? 'clear' : /grazes/.test(s) ? 'grazes' : /newton/.test(s) ? 'newton' : 'other'; };
  const wrap = (f: any, name: string) => (...x: any[]) => { const w = who() + ' ' + name; n[w] = (n[w] ?? 0) + 1; return f(...x); };
  const m = L.makeLeaf({ part: 'leaf', blade: { length: 160 }, route: { face, wrap: 100 }, base: { position: [0, 0, 0], direction: [1, 0, 0], facing: [0, 1, 0] } } as any, { ...on, foot: wrap(on.foot, 'foot'), clearance: wrap(on.clearance, 'clearance'), elsewhere: wrap(on.elsewhere, 'elsewhere'), axis: wrap(on.axis, 'axis') } as any);
  console.log(r, k, face, m.status, JSON.stringify(n));
}
