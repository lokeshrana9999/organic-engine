// Outcome of every well length, five stances: narrowest, shell and first complaint.
import { assess } from '../src/check/assess.js'; import { make } from '../verify/jobs.mjs';
for (let L = 75; L <= 135; L += 5) { const o = []; for (const stance of ['rest', 'narrow', 'wide', 'right-lift', 'left-lift']) { const r = assess(make({ stance, a: 1, set: { 'well.length': L } })), c = r.checks; o.push(`${stance} ${r.status === 'valid' ? 'ok' : r.reasons[0].code} ${c.probe?.narrowest.toFixed(1)}/${c.shell?.least.toFixed(1)}/${c.passage?.joinAngle.toFixed(1)}`); } console.log(L, o.join(' | ')); }
