// node verify/repro.mjs <case.json>   rebuilds one case and measures it independently.
import { readFileSync } from 'node:fs';
import { build, digest } from '../core/index.js';
import { audit, resample } from './sweeps.mjs';

const file = process.argv[2]; if (!file) { console.error('usage: node verify/repro.mjs <case.json>'); process.exit(2); }
const c = JSON.parse(readFileSync(file, 'utf8')), res = build(c.request, c.fixture), a = audit(res, { closed: true });
if (c.what === 'verdict at double sampling') { const f = resample(c, res); if (f?.wrong) a.against.push({ what: c.what, ...f }); }
const { strip, ...measured } = a.measured;
console.log(JSON.stringify({ name: c.name, request: c.request, fixture: c.fixture, recorded: { what: c.what, expected: c.expected, observed: c.observed, ids: c.ids }, core: { status: res.status, issues: res.issues.map(({ code, message, witness }) => ({ code, message, witness })), clearance: res.clearance?.minSampled, stretch: res.stretch && [res.stretch.min, res.stretch.max], digest: digest(res) }, independent: measured, contradictions: a.against }, null, 1));
process.exitCode = a.against.length ? 1 : 0;
