// Review cases 1 to 4 and the general checks. Each function gets check(name, pass, data).
import * as core from '../core/index.js';
import * as M from './measure.mjs';
import { audit, resample } from './sweeps.mjs';

const { build, digest, merge } = core;
const STRIP = { blade: { profile: 'strip', length: 160, maxWidth: 12, rootWidth: 12, tipWidth: 12 } };
const LINES = ['spine', 'left', 'right'];
const pct = (got, want) => 100 * (got - want) / want;
const top = (a, f = (x) => x) => a.reduce((m, q) => Math.max(m, f(q)), -Infinity);
const measured = (request, fixture) => { const r = build(request, fixture), e = M.exported(r); return { r, e, mid: M.midSheet(e), branch: M.branchFrom(e.fixture.branch) }; };
const codes = (r) => r.issues.map((i) => i.code);

/** The measuring tools against known answers, then against planted faults they must notice. */
export function instruments(check) {
  const b0 = { ...core.DEFAULT_FIXTURE.branch, center: [3, -2, 5], yaw: 20, tilt: -35, roll: 15, radius: 11 }, B = M.branchFrom(b0), R = M.prng(5); let e = 0;
  for (let i = 0; i < 300; i++) { const p = M.add(M.add(b0.center, B.axis, 100 * R() - 50), M.unit(M.cross(B.axis, [R() - 0.5, R() - 0.5, R() - 0.5])), 0.5 + 25 * R()), v = M.sub(p, b0.center), r = M.len(M.add(v, B.axis, -M.dot(v, B.axis))); e = Math.max(e, Math.abs(B.distance(p) - (r - 11))); }
  check('own distance: straight round branch against the exact value', e < 1e-6, { value: e, unit: 'mm', limit: '< 1e-6', note: '300 points inside and outside' });
  const c1 = { ...b0, bend: 0.01, oval: 0.65, ovalAngle: 40, taper: 0.06 }, C = M.branchFrom(c1), T = core.createBranch(c1); let on = 0, against = 0;
  for (let i = 0; i < 300; i++) { const s = C.world(C.surf(100 * R() - 50, 7 * R())); on = Math.max(on, Math.abs(C.distance(s))); const q = M.add(s, [R() - 0.5, R() - 0.5, R() - 0.5], 8); against = Math.max(against, Math.abs(C.distance(q) - T.clearance(q))); }
  check('own distance: curved, tapered, oval branch', on < 1e-6 && against < 1e-5, { value: against, unit: 'mm', limit: '< 1e-5', note: `points on the surface read ${on.toExponential(1)}; 300 nearby points against createBranch().clearance` });
  const plant = (edit) => { const r = build({}, {}), k = { ...r, mesh: { ...r.mesh, positions: r.mesh.positions.slice(), indices: r.mesh.indices.slice() } }; edit(k.mesh); return audit(k, { closed: true }).against.map((q) => q.what); }, clean = plant(() => {}), row = core.DEFAULT_REQUEST.sampling.across + 1, at = (s) => Math.round(s / 160 * core.DEFAULT_REQUEST.sampling.stations) * row, back = at(160) + row;
  const faults = { 'penetration': (m) => { m.positions[3 * (back + at(75) + 6) + 1] -= 0.05; }, 'stretch': (m) => { for (const o of [0, back]) m.positions[3 * (o + at(30)) + 2] += 0.4; }, 'spine length': (m) => { for (let i = 0; i < m.positions.length; i += 3) m.positions[i] += 0.002 * Math.min(m.rest[i], 60); }, 'root moved': (m) => { for (const o of [0, back]) m.positions[3 * (o + 6) + 1] += 0.002; }, 'mesh': (m) => { [m.indices[0], m.indices[1]] = [m.indices[1], m.indices[0]]; }, 'self-crossing': (m) => { m.positions[3 * (at(150) + 6)] = 30; m.positions[3 * (at(150) + 6) + 1] = 5; } };
  const missed = Object.entries(faults).filter(([k, edit]) => !plant(edit).includes(k)).map(([k]) => k); check('planted faults are noticed, a clean pose is not accused', !clean.length && !missed.length, { value: Object.keys(faults).length, note: missed.length || clean.length ? `missed ${missed}; false alarms ${clean}` : Object.keys(faults).join(', ') });
}

export function case1(check) {
  const curl0 = { cup: 0, looseTip: 0 };
  for (const refine of [1, 2]) {
    const tag = refine === 1 ? 'baseline' : 'double sampling', limits = { kind: 'measured' };
    { // straight strip
      const { r, e, mid } = measured({ mode: 'free', controls: curl0, sampling: { refine } }, { ...STRIP, branch: { center: [60, -60, 0] } });
      const cut = [-5.9, -3.3, 0.37, 2.1, 5.7].map((z) => M.section(mid, [0, 0, 1], z)[0]), off = top(cut.flat(), (q) => Math.abs(q.p[1])), L = cut.map((c) => M.lineLength(c));
      const thick = top(LINES, (w) => { const f = M.materialLine(M.sheet(e, 'front'), w), b = M.materialLine(M.sheet(e, 'back'), w); return top(f, (q) => Math.abs(M.dist(q.p, b[f.indexOf(q)].p) - 0.6)); });
      check(`flat strip, ${tag}`, r.status === 'ok' && off < 1e-9 && L.every((v) => Math.abs(v - 160) < 1e-9) && thick < 1e-9, { ...limits, value: Math.max(...L), unit: 'mm', note: `5 offset cuts, height off plane ${off.toExponential(1)}, thickness error ${thick.toExponential(1)} mm` });
    }
    for (const face of ['back', 'front']) { // 90 deg wrap; the second route is the reversed one
      const { r, e, mid, branch } = measured({ route: { wrap: 90, face }, controls: curl0, sampling: { refine } }, { ...STRIP, branch: { center: [60, face === 'back' ? -14.3 : 14.3, 0] } });
      const want = 14.3 * Math.PI / 2, name = `90 deg wrap, ${face}, ${tag}`; check(`${name}: status`, r.status === 'ok', { note: codes(r).join() });
      const arcs = LINES.map((w) => M.contactArc(M.materialLine(mid, w), branch));
      LINES.forEach((w, i) => check(`${name}: contact arc, ${w}`, Math.abs(pct(arcs[i].length, want)) < 1, { ...limits, value: pct(arcs[i].length, want), unit: '%', limit: '< 1', note: `${arcs[i].length.toFixed(3)} mm, circular arc ${want.toFixed(3)}; turned ${arcs[i].angle.toFixed(3)} deg at mid radius ${arcs[i].radius.toFixed(4)}` }));
      const faces = LINES.map((w) => (M.contactArc(M.materialLine(M.sheet(e, 'front'), w), branch).length + M.contactArc(M.materialLine(M.sheet(e, 'back'), w), branch).length) / 2), fe = top(faces, (v) => Math.abs(pct(v, want)));
      check(`${name}: average of front and back faces`, fe < 1, { ...limits, value: fe, unit: '%', limit: '< 1' });
      // Section planes across the width; none passes through a vertex.
      const cuts = [-5.93, -4.31, -1.27, 0.37, 2.9, 5.61].map((z) => M.contactArc(M.section(mid, branch.axis, z)[0], branch)), ce = top(cuts, (c) => Math.abs(pct(c.length, want)));
      check(`${name}: 6 offset cuts`, ce < 1, { ...limits, value: ce, unit: '%', limit: '< 1', note: 'plane offsets -5.93 to 5.61 mm' });
      const tilt = M.section(mid, [0.03, 0.02, 1], 0.03 * 60 + 0.41)[0], iso = pct(M.lineLength(tilt, 'p'), M.lineLength(tilt, 'r'));
      check(`${name}: oblique cut keeps its rest length`, Math.abs(iso) < 0.1, { ...limits, value: iso, unit: '%', limit: '< 0.1' });
      const a = arcs[0], b = r.budget, parts = [[a.start, b.pinned + b.approach], [a.length, b.contact], [a.exit, b.exit + b.looseTip]], be = top(parts, ([x, y]) => Math.abs(x - y));
      check(`${name}: approach + contact + exit fill the blade`, Math.abs(a.start + a.length + a.exit - 160) < 0.05 && Math.abs(b.pinned + b.approach + b.contact + b.exit + b.looseTip - 160) < 1e-9 && be < 0.05, { ...limits, value: be, unit: 'mm', limit: '< 0.05', note: `${parts.map(([x]) => x.toFixed(2)).join(' + ')} = ${a.total.toFixed(3)} mm of polyline` });
      // 10 mm marks: place each on the ideal line, arc, line path built from measured tangent points.
      const line = M.materialLine(mid, 'spine'), cum = M.lengths(line), n0 = M.unit(M.sub(a.startPoint, branch.center)), R = M.dist(a.startPoint, branch.center); let me = 0, pe = 0, n = 0;
      for (let s = 10; s < 160; s += 10, n++) {
        const i = line.findIndex((q) => Math.abs(q.r[0] - s) < 1e-9), th = (s - a.start) / R, m = i >= 0 ? line[i].p : null; if (!m) { me = Infinity; break; }
        const c = Math.min(Math.max(th, 0), Math.PI / 2), arc = M.add(M.add(branch.center, n0, R * Math.cos(c)), a.inDir, R * Math.sin(c));
        const ideal = th < 0 ? M.add(a.startPoint, a.inDir, s - a.start) : c < th ? M.add(arc, a.outDir, (th - c) * R) : arc;
        me = Math.max(me, Math.abs(cum[i] - s)); pe = Math.max(pe, M.dist(m, ideal));
      }
      check(`${name}: 10 mm marks`, n === 15 && me < 0.05 && pe < 0.05, { ...limits, value: Math.max(me, pe), unit: 'mm', limit: '< 0.05', note: `${n} marks: arc position error ${me.toFixed(4)}, place on the ideal path ${pe.toFixed(4)} mm` });
    }
  }
}

export function case2(check) {
  const { r, mid, branch } = measured({ route: { wrap: 180 }, controls: { looseTip: 25 } }, {}), line = M.materialLine(mid, 'spine'), cum = M.lengths(line), a = M.contactArc(line, branch);
  check('180 deg wrap, 25 mm free end: status', r.status === 'ok', { note: codes(r).join() });
  check('180 deg wrap: contact arc', Math.abs(pct(a.length, 14.3 * Math.PI)) < 1, { value: pct(a.length, 14.3 * Math.PI), unit: '%', limit: '< 1', note: `${a.length.toFixed(3)} mm, turned ${a.angle.toFixed(2)} deg` });
  const end = line.filter((_, i) => cum[i] > a.end + 0.5), gaps = end.map((q) => branch.distance(q.p)), rising = gaps.every((g, i) => !i || g > gaps[i - 1]), bend = top(end, (q) => M.len(M.cross(M.sub(q.p, a.endPoint), a.outDir)));
  check('180 deg wrap: free end leaves below, heading back to the root, and stays straight', a.endPoint[1] < branch.center[1] && a.outDir[0] < -0.999 && rising && bend < 1e-3 && a.exit >= 25, { value: gaps.at(-1), unit: 'mm', note: `gap grows steadily to the tip; ${a.exit.toFixed(1)} mm free, off-line ${bend.toExponential(1)} mm` });
  const side = (face) => { const q = measured({ route: { wrap: 180, face }, controls: { looseTip: 25 } }, { branch: { center: [60, face === 'back' ? -14.3 : 14.3, 0] } }), c = M.contactArc(M.materialLine(q.mid, 'spine'), q.branch); return { ok: q.r.status === 'ok', y: Math.sign(c.endPoint[1] - q.branch.center[1]) }; };
  const b = side('back'), f = side('front'); check('requested face picks the exit side', b.ok && f.ok && b.y === -1 && f.y === 1, { note: 'back exits under the branch, front exits over it' });

  const R = 20.3, fix = { branch: { radius: 20, center: [60, -20.3, 0] } }, ses = core.createSession({ route: { wrap: 180 }, controls: { looseTip: 25 } }, fix);
  let prev = ses.current, first = null, worst = 0, kept = true, n = 0; const start = prev.status;
  for (let wrap = 181; wrap <= 230; wrap++) {
    const q = ses.edit({ request: { route: { wrap } } }); n++;
    if (q.status === 'ok') { if (first) kept = false; prev = q; continue; }
    if (!first) first = { wrap, codes: codes(q), shortage: q.budget.shortage, prev: prev.request.route.wrap, digest: digest(prev) };
    worst = Math.max(worst, Math.abs(q.budget.shortage - (60 + R * wrap * M.DEG + 25 - 160))); if (ses.valid !== prev || digest(ses.valid) !== first.digest) kept = false;
  }
  const limit = (160 - 25 - 60) / R / M.DEG; // tangent starts at 60 mm because the branch top is level with the root
  check('raising wrap: runs out of length where expected', start === 'ok' && first?.wrap === Math.ceil(limit) && first.codes.join() === 'length-shortage', { value: first?.wrap, unit: 'deg', note: `length alone allows ${limit.toFixed(2)} deg; first refusal: ${first?.codes.join()}` });
  check('raising wrap: shortage value', worst < 0.02, { value: worst, unit: 'mm', limit: '< 0.02', note: `against 60 + 20.3 x angle + 25 - 160 for all refused steps; first shortage ${first?.shortage.toFixed(3)} mm` });
  check('raising wrap: previous feasible pose is kept', kept && first.prev === first.wrap - 1, { note: `${n} edits; still ${first?.prev} deg` });
}

const ASYM = [
  ['curled leaf', { route: { wrap: 130 }, controls: { curlLeft: 50, curlRight: -10, cup: 20, roll: 25, tipBend: 40 } }, {}],
  ['turned branch', { route: { wrap: 110 }, controls: { curlLeft: 20 } }, { branch: { center: [62, -20, 3], yaw: 12, tilt: 6 } }],
  ['curved tapered branch', { route: { wrap: 100 } }, { branch: { center: [60, -20, 4], yaw: 10, tilt: 8, oval: 0.8, ovalAngle: 0, taper: 0.05, bend: 0.004 } }],
];
export function case3(check) {
  for (const [name, q, f] of ASYM) {
    const m0 = core.mirrorSetup(q, f), A = measured(q, f), B = measured(m0.request, m0.fixture), key = (i, e, sg) => [e.rest[3 * i], sg * e.rest[3 * i + 1], e.rest[3 * i + 2]].map((v) => Math.round(v * 1e6)).join('|').replaceAll('-0', '0'), map = new Map();
    for (let i = 0; i < B.e.ids.length; i++) map.set(key(i, B.e, 1), i);
    let differ = 0, err = 0, swapped = map.size === B.e.ids.length, same = swapped;
    for (let i = 0; i < A.e.ids.length; i++) {
      const a = M.at(A.e.pos, i), j = map.get(key(i, A.e, -1)), k = map.get(key(i, A.e, 1)); if (j === undefined || k === undefined) { swapped = same = false; err = Infinity; break; } const b = M.at(B.e.pos, j); err = Math.max(err, M.dist([a[0], a[1], -a[2]], b)); differ = Math.max(differ, M.dist(a, M.at(B.e.pos, i)));
      if (A.e.rest[3 * i + 1] !== 0 && A.e.ids[i] === B.e.ids[j]) swapped = false; if (A.e.ids[i] !== B.e.ids[k]) same = false; // an id keeps its place on the blade
    }
    const c = (r) => r.contact.route.end - r.contact.route.start, sp = Math.abs(c(A.r) - c(B.r)), ta = M.materialLine(A.mid, 'spine'), tb = M.materialLine(B.mid, 'spine'), dl = Math.abs(M.lineLength(ta) - M.lineLength(tb)), tip = M.dist(ta.at(-1).p, [tb.at(-1).p[0], tb.at(-1).p[1], -tb.at(-1).p[2]]);
    check(`mirror, ${name}: shape, length, span and tip`, A.r.status === B.r.status && A.r.status === 'ok' && Math.max(err, sp, dl, tip) < 1e-5 && differ > 0.5, { value: err, unit: 'mm', limit: '< 1e-5', note: `status ${A.r.status}/${B.r.status}; the mirrored blade differs from the original by up to ${differ.toFixed(1)} mm; span ${sp.toExponential(1)}, length ${dl.toExponential(1)}, tip ${tip.toExponential(1)}` });
    check(`mirror, ${name}: left and right ids swap sides`, swapped && same, { note: 'each world place holds the opposite edge id; each id keeps its rest place' });
  }
  const [, q, f] = ASYM[0], s = core.createSession(q, f), d0 = digest(s.current), ids0 = s.current.mesh.materialIds, m = core.mirrorSetup(q, f), arc = (r) => { const e = M.exported(r); return M.contactArc(M.materialLine(M.midSheet(e), 'spine'), M.branchFrom(e.fixture.branch)).length; };
  const L0 = arc(s.current); s.replace(m.request, m.fixture); const dm = digest(s.current), Lm = arc(s.current); s.replace(core.reverseRoute(s.current.request), s.current.fixture); const rev = s.current, Lr = rev.mesh ? arc(rev) : NaN;
  check('reverse: same contact arc on the other face', rev.mesh && Math.abs(Lr - L0) < 0.05 && Math.abs(Lm - L0) < 1e-6, { value: Lr - L0, unit: 'mm', limit: '< 0.05', note: `measured ${L0.toFixed(3)}, mirrored ${Lm.toFixed(3)}, reversed ${Lr.toFixed(3)} mm; reversed status ${rev.status} ${codes(rev).join()}` });
  const root = M.rootError(M.exported(rev), rev.request); s.undo(); const u1 = digest(s.current); s.undo(); const u2 = digest(s.current);
  check('undo restores mirror, then the original', u1 === dm && u2 === d0 && s.current.mesh.materialIds.every((v, i) => v === ids0[i]) && root < 0.001, { note: `digests ${u1}, ${u2}; reversed root error ${root.toExponential(1)} mm` });
  s.redo(); s.redo(); check('redo returns to the reversed route', digest(s.current) === digest(rev), {});
}

export function case4(check) {
  const split = (request, fixture) => { const q = measured(request, fixture), half = (s) => core.widthAt(q.r.fixture.blade, s) / 2; return { ...q, spine: M.minClearance(q.e, q.branch, { only: (s, w) => Math.abs(w) < 0.2 * half(s) }), all: M.minClearance(q.e, q.branch) }; };
  const tol = 0.02, clip = { route: { wrap: 120 }, controls: { curlLeft: -60, cup: 0 } };
  const a = split({ ...clip, response: { margins: 'rigid' } }, {}), w = a.r.issues.find((i) => i.code === 'margin-clip');
  check('rigid margins: spine clears, curled left edge clips', a.spine.d >= -tol && a.all.d < -0.5 && a.all.w > 0 && a.r.status === 'infeasible' && !!w && w.witness.w > 0, { value: a.all.d, unit: 'mm', note: `spine band ${a.spine.d.toFixed(4)} mm; core says ${codes(a.r).join()} depth ${w?.witness.depth.toFixed(3)}, id ${w?.witness.materialId}` });
  check('rigid margins: core depth agrees with own measurement', !!w && Math.abs(-w.witness.depth - a.all.d) < 0.05, { value: a.all.d + (w?.witness.depth ?? 0), unit: 'mm', limit: '< 0.05' });
  const l = split(clip, {}); check('lifting margins: same request clears', l.r.status === 'ok' && l.all.d >= -tol, { value: l.all.d, unit: 'mm', limit: '>= -0.02', note: `${l.r.status} ${codes(l.r).join()}` });
  const fr = split({ mode: 'free', controls: { curlRight: -70, cup: 0 } }, { branch: { center: [70, -15, 0] } });
  check('free pose near the branch: spine clears, right edge clips', fr.spine.d > 0.3 && fr.all.d < -0.5 && fr.all.w < 0 && codes(fr.r).includes('margin-clip'), { value: fr.all.d, unit: 'mm', note: `spine band ${fr.spine.d.toFixed(3)} mm; core says ${codes(fr.r).join()}` });

  // Branch moved while the blade stands still. Dense own sampling translates the branch, not the core.
  const free = { mode: 'free', controls: { cup: 0 } }, flat = M.exported(build(free, { branch: { center: [70, -60, 0] } }));
  const sweep = (c0, c1, steps = 200) => { let d = Infinity, t = 0; for (let i = 0; i <= steps; i++) { const c = c0.map((v, k) => v + (c1[k] - v) * i / steps), q = M.minClearance(flat, M.branchFrom({ ...flat.fixture.branch, center: c }), { refine: 1 }); if (q.d < d) { d = q.d; t = i / steps; } } return { d, t }; };
  for (const [name, c0, c1, want] of [
    ['branch passes up through the blade', [70, -40, 0], [70, 45, 0], 'hit'], ['same pass, long travel, off centre', [70, -350, 0], [70, 90, 0], 'hit'], ['branch end sweeps through a margin', [70, -40, 81], [70, 30, 81], 'hit'],
    ['branch drops away', [70, -20, 0], [70, -60, 0], 'miss'], ['branch slides past below', [30, -25, 0], [130, -25, 0], 'miss'],
  ]) {
    const e0 = build(free, { branch: { center: c0 } }).status, e1 = build(free, { branch: { center: c1 } }).status, t = core.checkTransition({ request: free, fixture: { branch: { center: c0 } } }, { request: free, fixture: { branch: { center: c1 } } }), own = sweep(c0, c1);
    const agree = want === 'hit' ? own.d < -tol && t.state !== 'clear' : own.d > 0 && t.state === 'clear';
    check(`transition: ${name}`, e0 === 'ok' && e1 === 'ok' && agree, { value: own.d, unit: 'mm', note: `ends ${e0}/${e1}; core ${t.state}${t.guaranteed ? ' (guaranteed)' : ''} in ${t.posesBuilt} poses; own minimum over 201 samples at t = ${own.t.toFixed(3)}` });
  }
  const fb = core.checkTransition({ request: { route: { face: 'back', wrap: 90 } }, fixture: { branch: { center: [60, -14.3, 0] } } }, { request: { route: { face: 'back', wrap: 90 } }, fixture: { branch: { center: [60, 14.3, 0] } } });
  check('transition: following blade, branch crosses the root line', fb.state !== 'clear', { note: `core ${fb.state}, ${fb.intervals.length} intervals` });
}

export function freeFollow(check) {
  const sets = [['default', {}, {}], ['strip', { route: { wrap: 90 }, controls: { cup: 0 } }, STRIP], ...ASYM, ['front route', { route: { face: 'front', wrap: 100 }, controls: { cup: -14 } }, { branch: { center: [60, 14.3, 0] } }], ['unlocked base', { base: { lockDirection: false }, route: { wrap: 100 } }, { branch: { center: [60, -20, 0], yaw: 5 } }]];
  const done = [];
  for (const [name, q, f] of sets) {
    const r = build(q, f), g = build(core.toFree(r), f), a = M.exported(r), b = M.exported(g); let e = 0; for (let i = 0; i < a.ids.length; i++) e = Math.max(e, M.dist(M.at(a.pos, i), M.at(b.pos, i)));
    check(`free posing keeps the followed shape: ${name}`, e < 1e-6 && r.status === 'ok' && g.status === 'ok', { value: e, unit: 'mm', limit: '< 1e-6', note: `status ${r.status}/${g.status} ${codes(r).join()}` }); done.push([name, r, g]);
  }
  const same = (r, s) => { let e = 0; for (let i = 0; i < r.mesh.positions.length; i++) e = Math.max(e, Math.abs(r.mesh.positions[i] - s.mesh.positions[i])); return e; };
  for (const [x, y] of [[0, 2], [2, 3], [0, 6]]) {
    const A = done[x][1], B = done[y][1], pose = (t) => build(core.blendPose(A, B, t), B.fixture), ends = Math.max(same(A, pose(0)), same(B, pose(1))); let le = 0, step = 0, last = null;
    for (let i = 0; i <= 20; i++) { const line = M.materialLine(M.midSheet(M.exported(pose(i / 20))), 'spine'), L = M.arcLength(line).length; le = Math.max(le, Math.abs(L - 160)); if (last) step = Math.max(step, M.dist(last, line.at(-1).p)); last = line.at(-1).p; }
    check(`blend ${done[x][0]} to ${done[y][0]}: ends`, ends < 1e-6, { value: ends, unit: 'mm', limit: '< 1e-6' }); check(`blend ${done[x][0]} to ${done[y][0]}: spine length at 21 steps`, le < 0.02, { value: le, unit: 'mm', limit: '< 0.02', note: `largest tip step ${step.toFixed(1)} mm` });
  }
  const again = done.map(([, r]) => digest(build(r.request, r.fixture))); check('same input gives the same digest whatever was built before', again.every((d, i) => d === digest(done[i][1])), { note: `${again.length} poses rebuilt in another order of history` });
  const s = core.createSession({}, {}), d0 = digest(s.current); s.edit({ request: { route: { wrap: 200 }, controls: { curlLeft: 60 } } }); s.edit({ fixture: { branch: { radius: 18 } } }); s.reset(); check('reset restores the first pose', digest(s.current) === d0, {});
}

export function meshAndIds(check) {
  for (const [name, q, f] of [['strip', { controls: { cup: 0 } }, STRIP], ['leaf', {}, {}], ['leaf, double sampling', { sampling: { refine: 2 } }, {}], ['curled leaf', ASYM[0][1], {}]]) {
    const { r, e, mid } = measured(q, f), c = M.meshChecks(e), N = e.ids.length, fr = M.sheet(e, 'front'), bk = M.sheet(e, 'back');
    check(`closed mesh, no degenerate triangles: ${name}`, c.openEdges === 0 && c.duplicateEdges === 0 && c.euler === 2 && c.minArea > 1e-4 && c.volume > 0 && c.finite, { value: c.minArea, unit: 'mm2', note: `${c.vertices} vertices, ${c.triangles} triangles, smallest area shown, volume ${c.volume.toFixed(0)} mm3` });
    const b0 = M.boundaryOf(fr.idx, N), b1 = M.boundaryOf(bk.idx, N), n0 = e.loops.find((l) => l.name === 'front-outline').vertices, n1 = e.loops.find((l) => l.name === 'back-outline').vertices;
    check(`oriented boundary loops: ${name}`, b0.closed && b1.closed && M.sameLoop(b0.loop, n0) && M.sameLoop([...b1.loop].reverse(), n1), { note: 'front loop follows the front triangles; the back loop runs the same way seen from the front' });
    let hand = Infinity; for (let i = 0; i < fr.idx.length; i += 3) { const [a, b, d] = [0, 1, 2].map((k) => M.at(e.pos, fr.idx[i + k])), nrm = M.unit(M.cross(M.sub(b, a), M.sub(d, a))), v = fr.idx[i], g = bk.idx.length && M.at(mid.pos, v); hand = Math.min(hand, M.dot(nrm, M.unit(M.sub(a, g)))); }
    const P = (s, w) => { const l = M.materialLine(mid, w); return l[s].p; }, T = M.unit(M.sub(P(2, 'spine'), P(1, 'spine'))), B = M.unit(M.sub(P(1, 'left'), P(1, 'spine'))), Nn = M.cross(T, B), up = M.sub(M.materialLine(fr, 'spine')[1].p, P(1, 'spine'));
    check(`right-handed: ${name}`, hand > 0 && M.dot(Nn, up) > 0 && e.snap.coordinates.handedness === 'right', { value: hand, note: 'front normals point from the mid-surface to the front; root-to-tip x left = front' });
    check(`root strip and anchors: ${name}`, M.rootError(e, r.request) < 0.001 && e.anchors.every((id) => { const i = e.ids.indexOf(id); return i >= 0 && e.rest[3 * i] === 0; }), { value: M.rootError(e, r.request), unit: 'mm', limit: '< 0.001' });
  }
  const a = build({}, {}), b = build({ sampling: { refine: 2 } }, {}), map = core.rebind(a, b), idB = new Map(Array.from(b.mesh.materialIds, (id, i) => [id, i])); let keep = 0, re = 0;
  a.mesh.materialIds.forEach((id, i) => { const j = idB.get(id); if (j === undefined) return; keep++; re = Math.max(re, M.dist(M.at(a.mesh.rest, i), M.at(b.mesh.rest, j))); });
  const kept = map.table.filter((t) => t.kind === 'kept').length;
  check('rebind to double sampling keeps every baseline id', keep === a.mesh.materialIds.length && kept === keep && map.changed && !map.dropped.length && re < 1e-9, { value: kept, note: `${kept} kept, ${map.table.length - kept} new, rest shift ${re.toExponential(1)} mm` });
  const base = new Set(a.mesh.materialIds); check('refinement parents are baseline ids', b.mesh.parents.length === b.mesh.materialIds.length && b.mesh.parents.every((p) => p.length && p.every((id) => base.has(id))), {});
  const down = core.rebind(b, a); check('rebind back reports what it dropped', down.dropped.length === b.mesh.materialIds.length - a.mesh.materialIds.length, { value: down.dropped.length });
  const s = core.createSession({}, {}), t0 = s.current.mesh, edits = [{ request: { route: { wrap: 60 } } }, { request: { controls: { curlLeft: 70 } } }, { fixture: { branch: { yaw: 14, radius: 17, center: [66, -20, 2] } } }, { fixture: { blade: { maxWidth: 30, length: 180 } } }, { request: { mode: 'free' } }];
  check('connectivity and ids are frozen during edits', edits.every((e) => { const m = s.edit(e).mesh; return m && m.topology === t0.topology && m.indices.every((v, i) => v === t0.indices[i]) && m.materialIds.every((v, i) => v === t0.materialIds[i]); }), { note: `${edits.length} edits` });
}

export function negatives(check) {
  const good = core.saveSnapshot(build({}, {})), text = JSON.stringify(good), broken = (edit) => { const o = JSON.parse(text); edit(o); return JSON.stringify(o); };
  const types = { positions: 'Float64Array', indices: 'Uint32Array', rest: 'Float64Array', materialIds: 'Uint32Array' }, back = core.loadSnapshot(text);
  check('snapshot declares and restores typed arrays', Object.entries(types).every(([k, t]) => good.mesh[k].type === t && Array.isArray(good.mesh[k].data) && back.mesh[k].constructor.name === t && back.mesh[k].every((v, i) => v === good.mesh[k].data[i])) && good.version === 1 && good.units.length === 'mm', { note: 'bit-exact after JSON' });
  const bad = {
    'cut-off JSON': text.slice(0, 5000), 'other format': broken((o) => { o.format = 'something/else'; }), 'version 2': broken((o) => { o.version = 2; }), 'no version': broken((o) => { delete o.version; }),
    'NaN position (null in JSON)': broken((o) => { o.mesh.positions.data[7] = null; }), 'text position': broken((o) => { o.mesh.positions.data[7] = '1.5'; }), 'index past the end': broken((o) => { o.mesh.indices.data[3] = 1e6; }), 'negative index': broken((o) => { o.mesh.indices.data[3] = -1; }),
    'fractional index': broken((o) => { o.mesh.indices.data[3] = 1.5; }), 'half a triangle': broken((o) => { o.mesh.indices.data.pop(); }), 'missing region': broken((o) => { o.mesh.triangleRegions.data.pop(); }),
    'repeated id': broken((o) => { o.mesh.materialIds.data[1] = o.mesh.materialIds.data[0]; }), 'missing vertex': broken((o) => { o.mesh.positions.data.splice(0, 3); }), 'unknown array type': broken((o) => { o.mesh.rest.type = 'Float16Array'; }), 'no mesh': broken((o) => { delete o.mesh; }),
  };
  for (const [name, t] of Object.entries(bad)) { let msg = null; try { core.loadSnapshot(t); } catch (e) { msg = e.message; } check(`snapshot refused: ${name}`, !!msg, { note: msg ?? 'it was accepted' }); }
  const put = (path, v) => { const [root, ...k] = path.split('.'), o = { request: {}, fixture: {} }; let c = o[root]; k.slice(0, -1).forEach((n) => { c = c[n] = {}; }); c[k.at(-1)] = v; return o; }, get = (r, path) => path.split('.').reduce((o, k) => o[k], r);
  let tested = 0; const missed = [];
  for (const [path, q] of Object.entries(core.RANGES)) for (const v of [q.min - 1e-3, q.max + 1e-3, NaN, Infinity, null, '12']) {
    const o = put(path, v), r = build(o.request, o.fixture), i = r.issues.find((k) => k.code === 'out-of-range' && k.path === path); tested++;
    if (r.status !== 'infeasible' || !i || !Object.is(i.value, v) || !Object.is(get(r, path), v) || r.mesh) missed.push(`${path}=${v}`);
  }
  check('out-of-range and non-numeric values are reported, never clamped', !missed.length, { value: tested, note: missed.length ? `missed ${missed.slice(0, 5).join(', ')}` : `${tested} values over ${Object.keys(core.RANGES).length} fields` });
  const other = [['request.route.face', 'top'], ['request.mode', 'float'], ['request.base.position', [0, NaN, 0]], ['fixture.branch.center', [0, 0]], ['request.sampling.stations', 10.5], ['request.sampling.refine', 3]];
  check('bad choices, points and sampling are reported', other.every(([p, v]) => { const o = put(p, v), r = build(o.request, o.fixture); return r.status === 'infeasible' && r.issues.some((i) => i.path === p); }), { value: other.length });
  const skip = build({}, {}, { selfCross: false }); check('a skipped check cannot be ok', skip.status === 'unverified' && codes(skip).includes('check-incomplete'), { note: skip.status });
  const short = build({ route: { wrap: 200 } }, { blade: { length: 90 } }); check('blade too short is infeasible with a shortage', short.status === 'infeasible' && codes(short).includes('length-shortage') && short.budget.shortage > 0, { value: short.budget?.shortage, unit: 'mm' });
  const q = core.exportSequence([{ label: 'a', request: {}, fixture: {} }, { label: 'b', request: { route: { wrap: 200 } }, fixture: { blade: { length: 90 } } }]), rep = core.replaySequence(JSON.stringify(q)); check('a sequence replays with the same digests', rep.every((r) => r.matches && r.sameDigest), { value: rep.length }); 
  let refused = 0; for (const t of ['{', '{"format":"x"}', JSON.stringify({ ...q, version: 9 }), JSON.stringify({ ...q, steps: [] })]) try { core.loadSequence(t); } catch { refused++; } check('malformed sequences are refused', refused === 4, { value: refused });
}

// Same request at baseline and double linear sampling.
export function sampling(check) {
  for (const [name, q, f] of [['default leaf', {}, {}], ...ASYM]) {
    const [a, b, c2] = [{ refine: 1 }, { refine: 2 }, { stations: 640 }].map((sampling) => { const m = measured({ ...q, sampling }, f), l = M.materialLine(m.mid, 'spine'), back = M.materialLine(M.sheet(m.e, 'back'), 'spine').map((p) => ({ s: p.r[0], d: m.branch.distance(p.p) })), st = M.stretch(m.mid); return { ...m, tip: l.at(-1).p, L: M.arcLength(l).length, t: M.tangentByRoot(back), st: st.worst, c: M.minClearance(m.e, m.branch).d }; });
    const tip = Math.max(M.dist(a.tip, b.tip), M.dist(a.tip, c2.tip)), span = Math.max(Math.abs(a.t.start - b.t.start), Math.abs(a.t.end - b.t.end)), core1 = a.r.contact.route, own = Math.max(Math.abs(a.t.start - core1.start), Math.abs(a.t.end - core1.end));
    check(`double sampling, ${name}: tip and contact interval hold`, a.r.status === 'ok' && b.r.status === 'ok' && tip < 0.02 && span < 0.3, { value: tip, unit: 'mm', limit: '< 0.02', note: `refined mesh, then a finer solver grid (640 stations); status ${a.r.status}/${b.r.status}/${c2.r.status}; interval moves ${span.toFixed(3)} mm (limit 0.3); stretch ${(100 * a.st).toFixed(2)}% to ${(100 * b.st).toFixed(2)}%; clearance ${a.c.toFixed(4)} to ${b.c.toFixed(4)} mm` });
    check(`contact interval, ${name}: own gap fit against core`, own < 0.5, { value: own, unit: 'mm', limit: '< 0.5', note: `own ${a.t.start.toFixed(2)} to ${a.t.end.toFixed(2)}, core ${core1.start.toFixed(2)} to ${core1.end.toFixed(2)} mm` });
  }
}

// A turned, curved, oval branch: does the verdict survive double sampling while the wrap grows?
export function verdict(check) {
  const T = { request: {}, fixture: { branch: { center: [60, -20, 4], yaw: 10, tilt: 8, oval: 0.7, ovalAngle: 30, taper: 0.05, bend: 0.005 } } }, wrong = [], runs = []; let n = 0;
  for (let wrap = 20; wrap <= 160; wrap += 4) { const q = { ...T, request: { route: { wrap } } }, r = build(q.request, q.fixture), f = resample(q, r); if (runs.at(-1)?.t !== r.status) runs.push({ t: r.status, wrap }); if (!f) continue; n++; if (f.wrong) wrong.push({ wrap, was: r.stretch.max, now: f.stretch, codes: f.codes, q, at: f.at }); }
  const w = wrong[0]; check('verdict at double sampling, turned oval branch, wrap 20 to 160 deg', !wrong.length, { value: wrong.length, unit: `of ${n} accepted poses are refused at double sampling`, note: w ? `wrap ${wrong.map((x) => x.wrap).join(', ')}; first: stretch ${(100 * w.was).toFixed(1)}% becomes ${(100 * w.now).toFixed(1)}% at s ${w.at.s.toFixed(1)} mm` : '', ...(w && { repro: { request: w.q.request, fixture: w.q.fixture, what: 'verdict at double sampling' } }) });
// The accepted range has a gap in the middle. It is only acceptable if my own measurement refuses those poses too.
  const gap = []; for (let wrap = 40; wrap <= 92; wrap += 4) { const r = build({ route: { wrap }, sampling: { refine: 2 } }, T.fixture); gap.push({ wrap, own: M.stretch(measured({ route: { wrap }, sampling: { refine: 2 } }, T.fixture).mid).worst, core: r.stretch.max, status: r.status }); }
  const real = gap.filter((g) => g.status !== 'ok' && g.own > 0.12), least = gap.reduce((x, g) => (g.own < x.own ? g : x));
  check('refused wraps between accepted ones are confirmed by own stretch', real.length === gap.length, { value: real.length, unit: `of ${gap.length}`, note: `${runs.map((r) => `${r.t} from ${r.wrap}`).join(', ')}; smallest own stretch ${(100 * least.own).toFixed(1)}% at wrap ${least.wrap}` });
}

// The vertex sample can miss a face that dips between vertices. These requests stress that.
export function coarse(check) {
  for (const [name, q, f] of [['40 stations', { sampling: { stations: 40 } }, {}], ['80 stations', { sampling: { stations: 80 } }, {}], ['160 stations, 300 mm blade', { route: { wrap: 90 } }, { blade: { length: 300 }, branch: { radius: 10, center: [120, -10.3, 0] } }], ['oval 0.6, sharp side', { route: { wrap: 150 }, controls: { cup: 0 } }, { branch: { oval: 0.6, center: [60, -8.7, 0] } }]]) {
    const r = build(q, f); if (!r.mesh) { check(`faces between vertices: ${name}`, false, { note: `no mesh: ${codes(r).join()}` }); continue; }
    const e = M.exported(r), c = M.minClearance(e, M.branchFrom(e.fixture.branch)), tol = r.request.limits.penetration;
    check(`faces between vertices: ${name}`, r.status !== 'ok' || c.d >= -tol, { value: c.d, unit: 'mm', limit: `>= -${tol} if ok`, note: `status ${r.status} ${codes(r).join()}; core minimum at vertices ${r.clearance.minSampled.toExponential(1)}`, repro: { request: q, fixture: f } });
  }
}
