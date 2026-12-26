import { readFileSync } from 'node:fs';
const r = readFileSync(process.argv[2], 'utf8').trim().split('\n').map((l) => JSON.parse(l)), ok = r.filter((x) => x.status === 'ok'), n = (l) => l.reduce((s, x) => s + x.times, 0);
console.log('all', n(r), 'ok', n(ok), 'distinct requests ok', ok.length, 'distinct meshes', new Set(ok.map((x) => x.hash)).size, 'valid', n(ok.filter((x) => x.valid)));
const by = {}; for (const x of ok) for (const y of x.refused) { const k = `${y.item} ${y.outcome} ${y.codes}`; (by[k] ??= { n: 0, l: [] }).n += x.times; by[k].l.push(`${x.tag}(${y.observed})`); }
for (const [k, v] of Object.entries(by)) console.log(v.n, k, v.l.slice(0, 14).join(' '));
const gate = ok.filter((x) => x.refused.some((y) => ['self-crossing', 'penetration', 'topology'].includes(y.item))); console.log('refused by the crossing gate', n(gate), 'of', n(ok), (100 * n(gate) / n(ok)).toFixed(2) + '%');
const c = {}; for (const x of ok) { const k = x.contacts.join(); c[k] = (c[k] ?? 0) + x.times; } console.log(c, 'ms median', ok.map((x) => x.ms).sort((a, b) => a - b)[ok.length >> 1]);
