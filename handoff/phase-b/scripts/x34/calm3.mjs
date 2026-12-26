import { readFileSync } from 'node:fs';
const rd = (f) => readFileSync(`logs/${f}.jsonl`, 'utf8').trim().split('\n').map((l) => JSON.parse(l)), L = process.argv[2];
const size = (rows) => { const g = new Map(), f = (x) => { while (g.has(x) && g.get(x) !== x) x = g.get(x); return x; }; for (const { e: [p, q] } of rows) { if (!g.has(p)) g.set(p, p); if (!g.has(q)) g.set(q, q); g.set(f(p), f(q)); } const c = {}; let m = 0; for (const { e } of rows) m = Math.max(m, c[f(e[0])] = (c[f(e[0])] ?? 0) + 1); return m; };
for (const calm of [16, 18, 20]) for (const flat of [1, 2, 2.5, 3, 4]) for (const chain of [6]) {
  const hit = (y) => { const C = y.feat.filter((x) => !x.usual); return C.some((x) => x.sw <= calm || x.near <= flat || x.grid) || size(C) >= chain; };
  const c = {}; for (const [n, l] of [['I', rd('SI-' + L)], ['F', rd('SF-' + L)]]) for (const y of l) { const must = n === 'I' && y.kink && +y.name.split(' ')[3] <= (y.kink === 8 ? 0.6 : 0.9), k = `${n}${y.kink}${must ? '!' : ''}`; (c[k] ??= [0, 0])[hit(y) ? 0 : 1]++; }
  console.log('calm', calm, 'flat', flat, JSON.stringify(c));
}
