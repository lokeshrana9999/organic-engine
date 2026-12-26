// node verify/repro.js '<json>'   Re-runs one attempt exactly and prints what the core said and what was measured.
//   { panel, tube, request }                 one cold build
//   { panel, tube, base, path:[..], edit }   a session opened on base, stepped through path, then edited
//   { case }                                 a file in fixtures/negative; request overrides the one in the file
//   mirror: true                             reflect both parts across the u-n plane first
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { build, openSession, defaultRequest } from '../src/core/index.js';
import { ROOT, check, checkSolid, crossCheck, facts, fileUrl, readPart } from './checks.js';
import { FIXTURES, exported, loadPair, merge, mirrorPart } from './suite.js';
import * as M from './measure.js';

if (!process.argv[2]) { console.error("usage: node verify/repro.js '<json>'"); process.exit(2); }
const q = JSON.parse(process.argv[2]); let raw = { panel: q.panel, tube: q.tube }, request = q.request, truth;
if (q.case) { const c = JSON.parse(readFileSync(fileUrl(`fixtures/negative/${q.case}.json`), 'utf8')), rel = (p) => (typeof p === 'string' ? path.relative(ROOT, path.resolve(ROOT, 'fixtures/negative', p)) : p); raw = { panel: rel(c.panel), tube: rel(c.tube) }; request ??= c.request; const lid = typeof raw.panel === 'object' && raw.panel.regions?.lid; truth = [lid ? raw.panel : readPart(FIXTURES.round.panel), readPart(FIXTURES.round.tube)]; }
const plain = (p) => (typeof p === 'string' ? readPart(p) : p); if (q.mirror) { const f = plain(raw.panel).frame; raw = { panel: mirrorPart(plain(raw.panel), f), tube: mirrorPart(plain(raw.tube), f) }; }
truth ??= [plain(raw.panel), plain(raw.tube)];
let r; try { const fx = loadPair(raw); if (q.edit) { const s = openSession(fx, q.base ? merge(defaultRequest(fx), q.base) : undefined); for (const p of q.path ?? []) s.edit(p); r = s.edit(q.edit); } else r = build(request ?? defaultRequest(fx), fx); } catch (e) { if (!e.code) throw e; r = { status: 'rejected', reasons: [{ code: e.code, message: e.message }], repairs: [] }; }
console.log(`core says: ${r.status}`); for (const x of r.reasons) console.log(`  ${x.code}: ${x.message}  expected ${JSON.stringify(x.expected)} observed ${JSON.stringify(x.observed)} ${x.unit ?? ''} witness ${JSON.stringify((x.witnessIds ?? []).slice(0, 12))}`); if (r.repairs?.length) console.log(`  repairs: ${JSON.stringify(r.repairs.map((x) => [x.code, x.message]))}`);
if (r.mesh) { const snap = exported(r), F = facts(...truth), m = check(snap, F), all = [...m.fails, ...crossCheck(snap, m)]; if (snap.solid) all.push(...checkSolid(snap.solid, M.triangleStats(m.mesh).totalArea, snap.request.wall.thickness).fails); const { route, ...obs } = m.obs; if (obs.response?.profile) delete obs.response.profile; console.log('measured:', JSON.stringify(obs, null, 1)); for (const x of all) console.log(`FAIL ${x.check}: expected ${JSON.stringify(x.expected)} observed ${JSON.stringify(x.observed)} witness ${JSON.stringify(x.witnessIds)}`); console.log(all.length ? `${all.length} failed` : 'all measurements pass'); process.exitCode = all.length ? 1 : 0; }
