// Tries extra conditions for a conviction on the rows of convict.ts: how many smooth meshes stay convicted, how many creased ones do.
import { readFileSync } from 'node:fs';
const all = readFileSync(process.argv[2], 'utf8').trim().split('\n').map((l) => JSON.parse(l));
const u = (r) => (r.seen ? r.seen.angle : Infinity), lim = (r) => Math.max(r.a ?? 0, r.b ?? 0), top = (r) => r.worst.angle - r.worst.error;
const rules = { none: () => true, linesOnly: (r) => r.way < r.of, patchOnly: (r) => r.way >= r.of, wide: (r) => r.wide, narrow: (r) => !r.wide };
for (const c of [0.7, 1, 1.5, 2]) rules['reach ' + c] = (r) => lim(r) <= c * r.worst.angle;
for (const c of [8, 12, 16, 20, 30]) rules['sweep ' + c] = (r) => lim(r) <= c;
for (const c of [0.5, 1, 1.5]) rules['stand ' + c] = (r) => !r.wide || r.plain - r.usual > 5 + c * r.usual;
for (const c of [0.5, 1]) for (const e of [1, 1.5]) rules[`stand ${c} reach ${e}`] = (r) => (!r.wide || r.plain - r.usual > 5 + c * r.usual) && lim(r) <= e * r.worst.angle;

const size = (rows) => { const g = new Map(), f = (x) => { while (g.has(x) && g.get(x) !== x) x = g.get(x); return x; }; for (const { e: [p, q] } of rows) { if (!g.has(p)) g.set(p, p); if (!g.has(q)) g.set(q, q); g.set(f(p), f(q)); } const c = {}; let m = 0; for (const { e } of rows) m = Math.max(m, c[f(e[0])] = (c[f(e[0])] ?? 0) + 1); return m; };
const n = {}; for (const m of all) n[m.kink] = (n[m.kink] ?? 0) + 1; console.log(n);
for (const [k, f] of Object.entries(rules)) for (const need of [1, 2, 3, 4, 6]) { const c = {}; for (const m of all) if (size(m.rows.filter((r) => top(r) > 5 && f(r))) >= need) c[m.kink] = (c[m.kink] ?? 0) + 1; console.log(k.padEnd(22), 'chain', need, JSON.stringify(c)); }