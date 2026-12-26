// Sweeps, paired extremes and seeded mixed requests. Runs inside worker threads.
import { build } from '../../core/index.js';
import { largestMove, outputs } from './audit.mjs';
import { ROOT, defaultRequest, evaluate, failureRecord, fixtureOf, shortRequest, suspicions } from './run.mjs';
import { pinchSweep } from './cases.mjs';
import { seeded } from './random.mjs';

const stopsAt = (gaps) => Object.fromEntries(Object.entries(gaps).map(([side, gap]) => [side, { enabled: true, gap }]));
const WIDTHS = { broad: [60, 140], bar: [6, 40], pad: [10, 50] };

/** The primary scalars with their full ranges and how to set them. */
export const SCALARS = {
  compression: { range: () => [0, 0.5], unit: '', set: (r, v) => { r.compression = v; } },
  tilt: { range: () => [-15, 15], unit: '°', set: (r, v) => { r.press.tiltDeg = v; } },
  x: { range: () => [-40, 40], unit: 'mm', set: (r, v) => { r.press.x = v; } },
  y: { range: () => [-25, 25], unit: 'mm', set: (r, v) => { r.press.y = v; } },
  width: { range: (r) => WIDTHS[r.press.type], unit: 'mm', set: (r, v) => { r.press.width = v; } },
  softness: { range: () => [1, 12], unit: 'mm', set: (r, v) => { r.press.softness = v; } },
  spread: { range: () => [-1, 1], unit: '', set: (r, v) => { r.spread = v; } },
  volumeRatio: { range: () => [0.5, 1.2], unit: '', set: (r, v) => { r.volume = { mode: 'compressible', targetRatio: v }; } },
  stopGap: { range: () => [0, 40], unit: 'mm', set: (r, v) => { for (const s of ['left', 'right']) if (s === 'left' || r.stops[s].enabled) r.stops[s] = { enabled: true, gap: v }; } },
  phase: { range: () => [0, 2], unit: '', set: (r, v) => { r.phase = v; } },
};

export const SETUPS = [
  ['block, pad 30%, centre', 'rounded-block', { compression: 0.3, press: { type: 'pad' } }],
  ['block, bar 35%, 8°, x 8, sliding, left stop 5', 'rounded-block', { compression: 0.35, press: { type: 'bar', tiltDeg: 8, x: 8 }, base: 'slide', stops: stopsAt({ left: 5 }) }],
  ['block, plate 30%, 5°, spread 0.3, stops left 4 and back 6', 'rounded-block', { compression: 0.3, press: { type: 'broad', tiltDeg: 5 }, spread: 0.3, stops: stopsAt({ left: 4, back: 6 }) }],
  ['pear, pad 30%, x 10, y 5', 'pear', { compression: 0.3, press: { type: 'pad', x: 10, y: 5 } }],
  ['pear, plate 25%, −4°, sliding, 90% volume', 'pear', { compression: 0.25, press: { type: 'broad', tiltDeg: -4 }, base: 'slide', volume: { mode: 'compressible', targetRatio: 0.9 } }],
];

const sameBits = (a, b) => (a === null || b === null ? a === b : Buffer.compare(Buffer.from(a.buffer, a.byteOffset, a.byteLength), Buffer.from(b.buffer, b.byteOffset, b.byteLength)) === 0);
const count = (list) => list.reduce((c, k) => { c[k] = (c[k] ?? 0) + 1; return c; }, {});

export function sweep({ setup, scalar, steps, auditEvery }) {
  const [name, kind, overrides] = SETUPS[setup], spec = { kind, level: 0 }, { fixture, rest } = fixtureOf(spec), axis = SCALARS[scalar];
  const [lo, hi] = axis.range(defaultRequest(overrides));
  const values = Array.from({ length: steps }, (_, i) => (i === steps - 1 ? hi : lo + ((hi - lo) * i) / (steps - 1)));
  const request = (v) => { const r = defaultRequest(overrides); axis.set(r, v); return r; };
  const poses = [], failures = [], odd = [];
  let audited = 0;
  values.forEach((v, i) => {
    const check = i % auditEvery === 0;
    const run = evaluate({ fixture: spec, request: request(v) }, { check });
    if (!['ok', 'infeasible'].includes(run.outcome)) failures.push(failureRecord(run, `sweep of ${scalar}: ${name}`));
    if (check && run.checks) { audited++; for (const s of suspicions(run)) odd.push({ ...s, fixture: spec, request: shortRequest(run.request), source: `sweep of ${scalar}` }); }
    poses.push({ v, outcome: run.outcome, status: run.status, code: run.code, boundKind: run.boundCheck?.kind ?? null, positions: run.mesh?.positions ?? null, out: run.mesh ? outputs(run.mesh, run.request, rest) : null, target: null });
  });
  const mismatches = [];
  for (let i = steps - 1; i >= 0; i--) {
    const again = build(request(values[i]), fixture, { validation: 'full' }), first = poses[i];
    if (again.status !== first.status || (again.failure?.code ?? null) !== (first.code ?? null) || !sameBits(again.mesh?.positions ?? null, first.positions)) {
      const run = { fixture: spec, request: request(values[i]), outcome: 'history', expected: `${first.status} with the same bits as in the forward pass`, observed: `${again.status} ${again.failure?.code ?? ''}`, witnesses: [{ scalar, value: values[i] }] };
      mismatches.push(failureRecord(run, `sweep of ${scalar}: ${name}`));
    }
  }
  // Neighbouring poses: a jump far above the usual step points at a discontinuity.
  const jumps = [];
  for (let i = 1; i < steps; i++) if (poses[i].positions && poses[i - 1].positions) jumps.push({ from: values[i - 1], to: values[i], mm: largestMove(poses[i].positions, poses[i - 1].positions).mm });
  const sorted = jumps.map((j) => j.mm).sort((a, b) => a - b), median = sorted[Math.floor(sorted.length / 2)] ?? null;
  const largest = jumps.reduce((m, j) => (m === null || j.mm > m.mm ? j : m), null);
  // Halve the interval of the largest step five times. A steep but continuous change shrinks to about 1/32.
  let halved = null;
  if (largest && largest.mm > 0.05) {
    const at = (v) => build(request(v), fixture, { validation: 'fast' }).mesh?.positions ?? null;
    let [a, b] = [largest.from, largest.to].map((v) => [v, at(v)]), mm = largest.mm;
    for (let i = 0; i < 5 && a[1] && b[1]; i++) {
      const v = (a[0] + b[0]) / 2, middle = [v, at(v)];
      if (!middle[1]) break;
      const [first, second] = [largestMove(a[1], middle[1]).mm, largestMove(middle[1], b[1]).mm];
      if (first > second) { b = middle; mm = first; } else { a = middle; mm = second; }
    }
    halved = { from: a[0], to: b[0], mm, share: mm / largest.mm };
  }
  const drift = poses.reduce((m, p) => (p.out ? Math.max(m, Math.abs(p.out.volume / ownTarget(request(p.v), rest) - 1) * 100) : m), 0);
  const outputJumps = {};
  for (const key of ['heightAtPress', 'left', 'right', 'front', 'back', 'largestMove']) {
    let best = { mm: 0 };
    for (let i = 1; i < steps; i++) {
      const [a, b] = [poses[i - 1].out?.[key], poses[i].out?.[key]];
      if (Number.isFinite(a) && Number.isFinite(b) && Math.abs(b - a) > best.mm) best = { mm: Math.abs(b - a), from: values[i - 1], to: values[i] };
    }
    outputJumps[key] = best;
  }
  return {
    setup: name, scalar, unit: axis.unit, range: [lo, hi], values: steps, builds: 2 * steps, audited, outcomes: count(poses.map((p) => p.outcome)), boundKinds: count(poses.filter((p) => p.boundKind).map((p) => p.boundKind)), codes: count(poses.filter((p) => p.code).map((p) => p.code)),
    pattern: poses.map((p) => ({ ok: '.', infeasible: 'I', 'numerical-failure': 'N' }[p.outcome] ?? '!')).join(''),
    mismatches: mismatches.length, volumeDriftPct: drift, largestJump: largest, medianJumpMm: median, halvedJump: halved, outputJumps,
    series: poses.map((p) => [p.v, p.outcome, ...(p.out ? Object.values(p.out).map((n) => (n === null ? null : Number(n.toPrecision(7)))) : [])]),
    failures: [...failures, ...mismatches], odd,
  };
}

function ownTarget(request, rest) {
  const load = request.phase <= 1 ? request.phase : Math.max(2 - request.phase, request.recovery.set);
  return (1 - (1 - (request.volume.targetRatio ?? 1)) * load) * rest.volume;
}

/** All pairs of scalars at both ends of their ranges, the rest at a moderate setting. */
export function extremeRequests() {
  const names = Object.keys(SCALARS), list = [];
  let n = 0;
  for (let i = 0; i < names.length; i++) for (let j = i + 1; j < names.length; j++) for (let ends = 0; ends < 4; ends++) for (const kind of ['rounded-block', 'pear']) {
    const type = ['broad', 'bar', 'pad'][n % 3];
    const request = defaultRequest({ compression: 0.3, press: { type } });
    [[names[i], ends & 1], [names[j], ends >> 1]].forEach(([s, end]) => SCALARS[s].set(request, SCALARS[s].range(request)[end]));
    list.push({ source: `extremes ${names[i]} × ${names[j]}`, fixture: { kind, level: 0 }, request });
    if (kind === 'pear') n++;
  }
  return list;
}

export function mixedRequests(total, seed) {
  const rand = seeded(seed), list = [];
  for (let i = 0; i < total; i++) {
    const type = ['broad', 'bar', 'pad'][i % 3], kind = i % 2 ? 'pear' : 'rounded-block';
    const stops = {};
    for (const side of ['left', 'right', 'front', 'back']) if (rand.chance(0.3)) stops[side] = { enabled: true, gap: rand.between(0, 20) };
    const compressible = rand.chance(0.35), residual = rand.chance(0.15);
    list.push({
      source: `mixed #${i}, seed ${seed}`, fixture: { kind, level: i % 12 === 11 || i % 12 === 0 ? 1 : 0 },
      request: defaultRequest({
        compression: rand.between(0, 0.5), press: { type, x: rand.between(-40, 40), y: rand.between(-25, 25), tiltDeg: rand.chance(0.3) ? 0 : rand.between(-15, 15), width: rand.between(...WIDTHS[type]), softness: rand.between(1, 12) },
        spread: rand.between(-1, 1), base: rand.chance(0.5) ? 'pinned' : 'slide', stops,
        volume: compressible ? { mode: 'compressible', targetRatio: rand.between(0.7, 1.15) } : {},
        recovery: residual ? { mode: 'residual', set: rand.between(0, 0.3) } : {}, phase: rand.chance(0.8) ? 1 : rand.between(0, 2),
      }),
    });
  }
  return list;
}

export function batch({ specs }) {
  return specs.map(({ source, fixture, request }) => {
    const run = evaluate({ fixture, request });
    const { type } = request.press;
    return {
      source, fixture, press: type, base: request.base, stops: Object.values(request.stops).filter((s) => s.enabled).length, compression: request.compression, tilt: request.press.tiltDeg, outcome: run.outcome, code: run.code, boundKind: run.boundCheck?.kind ?? null,
      drift: run.measured?.volumeDriftPct ?? null, thinnest: run.measured?.thinnestMm ?? null, facets: run.checks?.find((c) => c.id === 'press-facets')?.observed ?? null,
      coreFacets: run.core?.checks.find(([id]) => id === 'press-facets')?.[2] ?? null,
      // Sections measure the outline, the core follows material; on the straight-sided block they should be close.
      bulgeGap: run.measured && fixture.kind === 'rounded-block' ? Math.max(...Object.entries(run.measured.bulge).map(([side, v]) => Math.abs(v - run.core.bulge[side]))) : null,
      failure: ['ok', 'infeasible'].includes(run.outcome) ? null : failureRecord(run, source),
      odd: run.checks ? suspicions(run).map((s) => ({ ...s, fixture, request: shortRequest(request), source })) : [],
    };
  });
}

/** One stored failure again, against the current core. */
export function replay({ record }) {
  const run = evaluate({ fixture: record.fixture, request: record.request }, { full: true });
  return { id: record.id, outcome: run.outcome, code: run.code ?? null, expected: run.expected ?? null, observed: run.observed ?? null, witnesses: run.witnesses ?? [], checks: run.checks ?? null, bound: run.boundCheck ?? null };
}

export const pinchRow = ({ entry, steps }) => pinchSweep(entry, steps);
export { ROOT };
