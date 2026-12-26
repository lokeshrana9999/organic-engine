import { readFileSync, writeFileSync } from 'node:fs';
let s = readFileSync('convict.ts', 'utf8');
s = s.replaceAll('why?.({ wide,', 'why?.({ e: [edge.p, edge.q], wide,'); writeFileSync('convict.ts', s);
let r = readFileSync('rules.mjs', 'utf8');
r = r.split('const n = {};')[0] + `
const size = (rows) => { const g = new Map(), f = (x) => { while (g.has(x) && g.get(x) !== x) x = g.get(x); return x; }; for (const { e: [p, q] } of rows) { if (!g.has(p)) g.set(p, p); if (!g.has(q)) g.set(q, q); g.set(f(p), f(q)); } const c = {}; let m = 0; for (const { e } of rows) m = Math.max(m, c[f(e[0])] = (c[f(e[0])] ?? 0) + 1); return m; };
const n = {}; for (const m of all) n[m.kink] = (n[m.kink] ?? 0) + 1; console.log(n);
for (const [k, f] of Object.entries(rules)) for (const need of [1, 2, 3, 4, 6]) { const c = {}; for (const m of all) if (size(m.rows.filter((r) => top(r) > 5 && f(r))) >= need) c[m.kink] = (c[m.kink] ?? 0) + 1; console.log(k.padEnd(22), 'chain', need, JSON.stringify(c)); }`;
writeFileSync('rules.mjs', r);
