/** prepare / solve / build / rebind: the public pose pipeline. */
import { clone, mergeRequest, validateRequest, refineRequest } from './params.js';
import { makeRings, leanOf, MI } from './field.js';
import { solveRings, seedsFrom } from './fit.js';
import { MATERIALS, buildConnectivity, flowerPositions, restPositions, basePositions } from './mesh.js';
import { buildTree, refit, crossBlocks, blockDistance } from './collide.js';
import { attachSwaps, findConflicts } from './order.js';
import { DEG } from './profile.js';

const REPAIRS = 4;
const now = () => (globalThis.performance ? globalThis.performance.now() : Date.now());
const round = (v, d = 4) => (Number.isFinite(v) ? Math.round(v * 10 ** d) / 10 ** d : v);

const layoutKey = (r) => JSON.stringify([r.resolution, r.rings.map((g) => [g.id, g.count])]);
const shapeKey = (r) => { const { opening, name, ...rest } = r; return JSON.stringify(rest); };

function invalidResult(errors, code = 'INVALID_REQUEST') {
  return {
    status: 'invalid', messages: errors.map((e) => ({ level: 'error', code: e.code || code, text: e.text, path: e.path, ids: e.ids || [], expected: e.expected, observed: e.observed })),
    requested: null, achieved: null, mesh: null, materials: MATERIALS, petals: [], base: null, timings: { generateMs: 0, fitMs: 0, validateMs: 0 },
  };
}

/** Validate a request and freeze ids, connectivity and rest data. Returns {status:'invalid', messages} when malformed. */
export function prepare(input) {
  const v = validateRequest(input);
  if (!v.ok) return { ...invalidResult(v.errors), prepared: false };
  const t0 = now();
  const request = v.request;
  const tight = {};
  const rings = makeRings(request, tight);
  const conn = buildConnectivity(rings, request.resolution);
  const rest = restPositions(rings, conn);
  basePositions(request, conn, rest);
  const trees = conn.petals.map((p) => buildTree(rest, conn.indices, p.indexStart / 3, p.indexCount / 3));
  const baseTree = buildTree(rest, conn.indices, conn.base.indexStart / 3, conn.base.indexCount / 3);
  return {
    status: 'ok', prepared: true, messages: [], request, conn, trees, baseTree, layoutKey: layoutKey(request),
    connectivityHash: conn.hash, petals: conn.petals, prepareMs: now() - t0,
    cache: { key: null, rings: null, rest: null, tight },
  };
}

function ringsFor(prepared, request) {
  const key = shapeKey(request);
  const c = prepared.cache;
  if (c.key !== key) {
    c.key = null;
    c.rings = makeRings(request, c.tight);
    c.rest = restPositions(c.rings, prepared.conn);
    basePositions(request, prepared.conn, c.rest);
    c.order = attachSwaps(c.rings, request);
    c.key = key;
  }
  return c;
}

/**
 * Solve one pose. `change` is merged over the prepared request (objects merge, arrays replace, petals merge by id);
 * pass `{request: fullRequest}` to replace the request instead. Options: `validate:false` skips the exact check and
 * yields status `unverified`; `gaps:true` adds the exact smallest surface distance.
 */
export function solve(prepared, change = {}, options = {}) {
  if (!prepared || !prepared.prepared) return invalidResult([{ code: 'NOT_PREPARED', text: 'prepare(request) did not succeed', path: 'prepared' }]);
  const { validate: v0, gaps: g0, request: full, ...partial } = change;
  const validate = options.validate ?? v0 ?? true;
  const gaps = options.gaps ?? g0 ?? false;
  const merged = mergeRequest(full || prepared.request, partial);
  const v = validateRequest(merged);
  if (!v.ok) return invalidResult(v.errors);
  const request = v.request;
  if (layoutKey(request) !== prepared.layoutKey) {
    return invalidResult([{ code: 'REBUILD_REQUIRED', path: 'rings', text: 'petal counts, ring ids or resolution changed: call rebind(prepared, request) first', expected: prepared.layoutKey, observed: layoutKey(request) }]);
  }
  const t0 = now();
  const { rings, rest, order } = ringsFor(prepared, request);
  const conn = prepared.conn;
  const messages = [];
  const bad = rings.find((r) => r.profileError);
  if (bad) {
    const e = bad.profileError;
    const r = invalidResult([]);
    return { ...r, status: 'infeasible', requested: requestedOf(request, rings), request, connectivityHash: conn.hash, petals: conn.petals,
      messages: [{ level: 'error', code: 'PROFILE_UNREACHABLE', text: `${bad.id}: closed ${e.what} ${e.requested} mm cannot be reached with this length and attachment (reachable ${e.reachable.map((x) => round(x, 2)).join(' to ')} mm)`, ids: [bad.id], expected: e.requested, observed: e.reachable.map((x) => round(x, 3)) }] };
  }
  const closedness = 1 - Math.min(1, Math.max(0, request.opening));
  const lean = leanOf(request, rings, closedness);
  let found = solveRings(rings, request, request.opening, lean);
  const t1 = now();
  let positions = flowerPositions(rings, conn);
  basePositions(request, conn, positions);
  const t2 = now();

  let status = 'ok';
  let finite = true;
  for (let i = 0; i < positions.length; i++) if (!Number.isFinite(positions[i])) { finite = false; break; }
  const add = (m) => messages.push({ level: 'error', ...m });
  let crossings = null; let repairs = 0; let validateMs = 0;
  if (finite && validate) {
    const v = now();
    crossings = allCrossings(prepared, positions, 64);
    validateMs += now() - v;
    // The fit works on nodes and slopes. Where the exact check still finds a crossing, ask for more room there and solve again.
    let seeds = null;
    while (crossings.count > 0 && request.fit.enabled && !order.conflicts.length && repairs < REPAIRS) {
      if (largestPush(rings) > request.fit.maxOffset) break;
      seeds = seedsFrom(rings, crossings.list.filter((c) => c.b !== 'base').map((c) => locate(conn, rings, c)), seeds);
      if (!seeds) break;
      repairs++;
      found = solveRings(rings, request, request.opening, lean, seeds);
      positions = flowerPositions(rings, conn);
      basePositions(request, conn, positions);
      const w = now();
      crossings = allCrossings(prepared, positions, 64);
      validateMs += now() - w;
    }
  }
  const petalData = achievedOf(rings, request);
  if (!finite) { status = 'numerical-failure'; add({ code: 'NOT_FINITE', text: 'the solver produced non-finite coordinates', ids: [] }); }

  for (const c of order.conflicts) { status = status === 'ok' ? 'infeasible' : status; add({ code: c.code, text: c.text, ids: c.ids, at: c.area }); }

  const budget = request.fit.maxOffset;
  if (finite && request.fit.enabled) {
    let worst = null;
    for (const a of petalData) if (a.push.amount > budget && (!worst || a.push.amount > worst.push.amount)) worst = a;
    if (worst) {
      if (status === 'ok') status = 'infeasible';
      add(budgetMessage(worst, rings, request, positions, conn, budget));
    }
    if (!found.converged) {
      const l = found.left;
      add({ code: 'FIT_NOT_CONVERGED', text: `contact fit stopped after ${request.fit.iterations} passes with ${round(l.amount, 3)} mm still missing between ${l.inner} and ${l.outer}`, ids: [l.inner, l.outer],
        at: { s: round(l.s), point: nodePoint(l.ring, l.at) }, expected: round(l.expected), observed: round(l.observed) });
      if (status === 'ok') status = 'numerical-failure';
    }
  }
  if (crossings) {
    if (crossings.count > 0) {
      const first = crossings.list[0];
      const rooted = crossings.list.find((c) => c.b === 'base' || isRoot(rings, conn, c));
      const w = rooted || first;
      const explained = !request.fit.enabled || messages.some((m) => m.level === 'error');
      const more = `${crossings.count}${crossings.count >= 64 ? ' or more' : ''} triangle pairs`;
      const where = { s: w.s, point: w.point.map((x) => round(x)) };
      if (explained) add({ code: 'CROSSING', text: `${first.a} and ${first.b} cross (${more})`, ids: [first.a, first.b], at: { s: first.s, point: first.point.map((x) => round(x)) }, expected: request.clearance, observed: 0, triangles: [first.triA, first.triB] });
      else if (rooted) add({ code: 'BASE_CROWDED', text: `${w.a} and ${w.b} cross next to their fixed attachment strips, where nothing may move (${more})`, ids: [w.a, w.b], at: where, expected: request.clearance, observed: 0, triangles: [w.triA, w.triB] });
      else add({ code: 'FIT_UNRESOLVED', text: `${first.a} and ${first.b} still cross after ${repairs} repair rounds although the displacement budget is not used up (${more}); this is not a proof that the request cannot fit`, ids: [first.a, first.b], at: where, expected: request.clearance, observed: 0, triangles: [first.triA, first.triB] });
      if (status === 'ok') status = explained || rooted ? 'infeasible' : 'numerical-failure';
    }
  } else if (finite && status === 'ok') { status = 'unverified'; messages.push({ level: 'warning', code: 'CHECK_SKIPPED', text: 'the exact crossing check was skipped', ids: [] }); }
  let minGap = null;
  if (finite && gaps) {
    minGap = smallestGap(prepared, positions);
    if (minGap && status === 'ok' && minGap.distance < 0.75 * request.clearance) messages.push({ level: 'warning', code: 'CLEARANCE_SHORT', text: `${minGap.a} and ${minGap.b} are ${round(minGap.distance, 3)} mm apart, less than the requested ${request.clearance} mm; no surfaces cross`, ids: [minGap.a, minGap.b], at: { point: minGap.point.map((x) => round(x)) }, expected: request.clearance, observed: round(minGap.distance, 5) });
  }

  for (const a of petalData) {
    const q = a.shape;
    if (Math.abs(q.tipCurl.requested) > 0 && Math.abs(q.tipCurl.achieved - q.tipCurl.requested) > 5)
      messages.push({ level: 'info', code: 'SHAPE_LIMITED', text: `${a.id}: tip curl ${round(q.tipCurl.achieved, 1)} deg of the requested ${round(q.tipCurl.requested, 1)} deg fits at this opening`, ids: [a.id], expected: q.tipCurl.requested, observed: round(q.tipCurl.achieved, 2) });
  }
  return {
    status, messages, request, opening: request.opening,
    requested: requestedOf(request, rings),
    achieved: { units: { length: 'mm', angle: 'deg' }, petals: Object.fromEntries(petalData.map((a) => [a.id, a.values])), clearance: minGap ? round(minGap.distance, 6) : null,
      ringProgress: Object.fromEntries(rings.map((r) => [r.id, r.p])), maxNeighbourPush: round(Math.max(...petalData.map((a) => a.push.amount)), 4) },
    minGap,
    mesh: { positions, restPositions: rest, indices: conn.indices, triangleMaterial: conn.triangleMaterial, connectivityHash: conn.hash },
    materials: MATERIALS, petals: conn.petals, base: conn.base,
    crossings: crossings ? { count: crossings.count, list: crossings.list } : null,
    fit: { passes: found.passes, converged: found.converged, repairs },
    timings: { generateMs: t2 - t1, fitMs: t1 - t0, validateMs, totalMs: now() - t0 },
  };
}

function largestPush(rings) {
  let m = 0;
  for (const rg of rings) for (let q = 0; q < rg.h.length; q++) { const d = Math.abs(rg.h[q] - rg.S[q] - rg.alone[q]); if (d > m) m = d; }
  return m;
}

/** True when both petals of a crossing are at a place that the fixed strip keeps from moving. */
function isRoot(rings, conn, c) {
  const { ringA, atA, ringB, atB } = locate(conn, rings, c);
  const m = (r, at) => { const g = rings[r]; return (g.sig[Math.floor(at / g.NC)] - g.a) / (0.13 * g.maxL); };
  return Math.min(m(ringA, atA), m(ringB, atB)) < 0.3;
}

/** Grid nodes behind the two triangles of a crossing. */
function locate(conn, rings, c) {
  const node = (tri) => {
    const v = conn.indices[tri * 3]; const T = conn.topo;
    let k = Math.floor(v / T.V); let q = v - k * T.V;
    q = q < 2 * T.G ? q % T.G : T.loop[Math.floor((q - 2 * T.G) / (T.rim - 1))];
    let r = 0;
    while (k >= rings[r].n) { k -= rings[r].n; r++; }
    return [r, k * T.G + q];
  };
  const [ringA, atA] = node(c.triA); const [ringB, atB] = node(c.triB);
  return { ringA, atA, ringB, atB };
}


function requestedOf(request, rings) {
  const petals = {};
  for (const r of rings) for (const p of r.petals) {
    petals[p.id] = { spineLength: p.L, width: p.W, thickness: p.t, sideBias: round(p.bias / 0.35, 6), cup: round(p.cup / DEG, 6), edgeRoll: round(p.roll / DEG, 6), tipCurl: round(p.curl / DEG, 6), azimuth: round(p.phi / DEG, 6) };
  }
  return { units: { length: 'mm', angle: 'deg' }, petals, clearance: request.clearance, opening: request.opening };
}

const nodePoint = (rg, at) => [round(rg.x[at]), round(rg.y[at]), round(rg.z[at])];

function achievedOf(rings) {
  const list = [];
  for (const rg of rings) {
    const { NR, NC, half, n } = rg;
    for (const p of rg.petals) {
      const b = p.i * NR * NC;
      let len = 0;
      for (let j = 1; j < NR; j++) { const u = b + j * NC + half; const v = u - NC; len += Math.hypot(rg.x[u] - rg.x[v], rg.y[u] - rg.y[v], rg.z[u] - rg.z[v]); }
      let wid = 0; let wj = 0;
      for (let j = 0; j < NR; j++) {
        let w = 0;
        for (let m = 1; m < NC; m++) { const u = b + j * NC + m; w += Math.hypot(rg.x[u] - rg.x[u - 1], rg.y[u] - rg.y[u - 1], rg.z[u] - rg.z[u - 1]); }
        if (w > wid) { wid = w; wj = j; }
      }
      const push = { amount: 0, at: b, signed: 0 };
      for (let q = b; q < b + NR * NC; q++) { const d = rg.h[q] - rg.S[q] - rg.alone[q]; if (Math.abs(d) > push.amount) { push.amount = Math.abs(d); push.signed = d; push.at = q; } }
      // slope of the outer third of the last rows, relative to the ring profile
      const slope = (j) => { const u = b + j * NC + half; const v = u - NC; return Math.atan2(rg.h[u] - rg.h[v] - (rg.S[u] - rg.S[v]), rg.sig[p.i * NR + j] - rg.sig[p.i * NR + j - 1]); };
      const curl = -slope(NR - 1) / DEG;
      const mr = b + wj * NC;
      const edge = (o, c) => Math.atan2(rg.h[o] - rg.h[c] - (rg.S[o] - rg.S[c]), Math.abs(rg.rest[o] - rg.rest[c])) / DEG;
      const margin = -0.5 * (edge(mr, mr + 1) + edge(mr + NC - 1, mr + NC - 2));
      const alone = -0.5 * ((Math.atan2(rg.own[mr] - rg.own[mr + 1], Math.abs(rg.rest[mr] - rg.rest[mr + 1])) + Math.atan2(rg.own[mr + NC - 1] - rg.own[mr + NC - 2], Math.abs(rg.rest[mr + NC - 1] - rg.rest[mr + NC - 2]))) / DEG);
      list.push({
        id: p.id, rg, i: p.i, push,
        shape: { tipCurl: { requested: p.curl / DEG, achieved: curl } },
        values: { spineLength: round(len + 0.5 * p.t, 6), width: round(wid + p.t, 6), tipCurl: round(curl, 3), marginAngle: round(margin, 3), marginAngleAuthored: round(alone, 3), neighbourPush: round(push.signed, 4) },
      });
    }
  }
  return list;
}

/** Name the petal that asks for more displacement than the budget allows, and the petals on both sides of it. */
function budgetMessage(worst, rings, request, positions, conn, budget) {
  const { rg, push } = worst;
  const at = push.at;
  const { NR, NC, n } = rg;
  const j = Math.floor((at - worst.i * NR * NC) / NC);
  let s = rg.srow[worst.i * NR + j] / rg.petals[worst.i].L; let point = nodePoint(rg, at);
  let pusher = worst.id; let moved = null;
  const d = rg.demand;
  if (d.amount > 0.5 * push.amount) { pusher = d.inner; moved = d.outer; s = d.s; point = nodePoint(d.ring, d.at); }
  else {
    // a shaped petal of the same ring moves this one: take the strongest shape, weighted by its distance in the ring
    let best = 0;
    for (const p of rg.petals) if (p.i !== worst.i) { const c = Math.abs(p.curl) + Math.abs(p.roll) + Math.abs(p.cup); const dist = Math.min((p.i - worst.i + n) % n, (worst.i - p.i + n) % n); const w = c / dist; if (w > best) { best = w; pusher = p.id; moved = worst.id; } }
  }
  const tip = s > 0.8;
  const ids = [pusher];
  if (moved) ids.push(moved);
  const inside = innerNeighbour(rings, pusher, conn);
  if (tip && inside && !ids.includes(inside)) ids.push(inside);
  const need = `${round(push.amount, 2)} mm`; const pc = Math.round(s * 100);
  return {
    code: tip ? 'TIP_TRAPPED' : 'NO_ROOM',
    text: tip && moved
      ? `the tip of ${pusher} is trapped at ${pc}% of the length: ${moved} would have to move ${need}, the budget is ${budget} mm${ids[2] ? `, and ${ids[2]} lies on the other side` : ''}`
      : `${pusher}${moved ? ` and ${moved}` : ''} need ${need} of displacement at ${pc}% of the length; the budget is ${budget} mm`,
    ids, at: { s: round(s), point }, expected: request.clearance, observed: round(request.clearance - (push.amount - budget)), needed: round(push.amount), budget,
  };
}

function innerNeighbour(rings, id, conn) {
  const p = conn.petals.find((q) => q.id === id);
  const r = rings.findIndex((g) => g.id === p.ring);
  const g = rings[r];
  return `${g.id}P${(p.index + (g.dir >= 0 ? 1 : g.n - 1)) % g.n}`;
}

const pairBoxes = (prepared, positions) => {
  const conn = prepared.conn;
  if (!prepared.boxCache || prepared.boxCache.positions !== positions) {
    prepared.boxCache = { positions, boxes: prepared.trees.map((t) => refit(t, positions, conn.indices)), base: refit(prepared.baseTree, positions, conn.indices) };
  }
  return prepared.boxCache;
};

export function allCrossings(prepared, positions, limit, only = null) {
  const { conn, trees, baseTree } = prepared;
  const { boxes, base } = pairBoxes(prepared, positions);
  const list = []; let count = 0;
  const mat = conn.triangleMaterial;
  const skipStrip = (ta) => mat[ta] === 5;
  const per = conn.trianglesPerPetal;
  const note = (from, a, b) => {
    for (let i = from; i < list.length; i++) {
      const e = list[i]; e.a = a; e.b = b;
      const v = conn.indices[e.triA * 3] - Math.floor(e.triA / per) * conn.topo.V;
      const G = conn.topo.G;
      const j = v < 2 * G ? Math.floor((v % G) / conn.topo.NC) : Math.floor(conn.topo.loop[Math.floor((v - 2 * G) / (conn.topo.rim - 1))] / conn.topo.NC);
      e.s = round(j / (conn.topo.NR - 1));
    }
  };
  for (let i = 0; i < trees.length && count < limit; i++) {
    for (let j = i; j < trees.length && count < limit; j++) {
      if (only && !only(conn.petals[i].id, conn.petals[j].id)) continue;
      const from = list.length;
      count += crossBlocks(positions, conn.indices, trees[i], boxes[i], trees[j], boxes[j], limit - count, null, list);
      note(from, conn.petals[i].id, conn.petals[j].id);
    }
    if (count < limit && (!only || only(conn.petals[i].id, 'base'))) {
      const from = list.length;
      count += crossBlocks(positions, conn.indices, trees[i], boxes[i], baseTree, base, limit - count, skipStrip, list);
      note(from, conn.petals[i].id, 'base');
    }
  }
  return { count, list };
}

export function smallestGap(prepared, positions, only = null, bound = Infinity) {
  const { conn, trees } = prepared;
  const { boxes } = pairBoxes(prepared, positions);
  let best = { distance: bound, a: null, b: null };
  for (let i = 0; i < trees.length; i++) for (let j = i + 1; j < trees.length; j++) {
    if (only && !only(conn.petals[i].id, conn.petals[j].id)) continue;
    const r = blockDistance(positions, conn.indices, trees[i], boxes[i], trees[j], boxes[j], best.distance);
    if (r.triA >= 0 && r.distance < best.distance) best = { distance: r.distance, a: conn.petals[i].id, b: conn.petals[j].id, point: r.pointA, pointB: r.pointB, triA: r.triA, triB: r.triB };
    if (best.distance === 0) return best;
  }
  return best.a ? best : null;
}

/** One call from request to result. `fixture` is merged over the request. */
export function build(request, fixture) {
  const t0 = now();
  const merged = mergeRequest(request, fixture);
  const p = prepare(merged);
  if (!p.prepared) { const { prepared, ...r } = p; return r; }
  const r = solve(p, {}, {});
  r.prepared = p;
  r.timings.prepareMs = p.prepareMs;
  r.timings.totalMs = now() - t0;
  Object.defineProperty(r, 'prepared', { enumerable: false });
  return r;
}

/** Explicit rebuild after a count or resolution change, with old-to-new block mapping. */
export function rebind(prepared, newRequest) {
  const next = prepare(newRequest);
  if (!next.prepared) return { prepared: next, idMap: null };
  const byId = new Map(next.conn.petals.map((p) => [p.id, p]));
  const same = prepared.conn.topo.V === next.conn.topo.V && JSON.stringify(prepared.request.resolution) === JSON.stringify(next.request.resolution);
  const old = prepared.conn.petals.map((p) => {
    const q = byId.get(p.id); byId.delete(p.id);
    return { from: p.id, to: q ? q.id : null,
      vertices: q ? { from: [p.vertexStart, p.vertexCount], to: [q.vertexStart, q.vertexCount], identical: same } : null,
      triangles: q ? { from: [p.indexStart / 3, p.indexCount / 3], to: [q.indexStart / 3, q.indexCount / 3], identical: same } : null };
  });
  return { prepared: next, idMap: { fromHash: prepared.connectivityHash, toHash: next.connectivityHash, petals: old, added: [...byId.keys()], removed: old.filter((e) => !e.to).map((e) => e.from) } };
}

/** Prepared state at doubled linear sampling with a coarse-to-fine vertex map. */
export function refine(prepared) {
  const next = prepare(refineRequest(prepared.request));
  if (!next.prepared) return next;
  const a = prepared.conn.topo; const b = next.conn.topo;
  const map = new Int32Array(prepared.conn.vertexCount).fill(-1);
  for (let k = 0; k < prepared.conn.count; k++) {
    const u = k * a.V; const v = k * b.V;
    for (let j = 0; j < a.NR; j++) for (let m = 0; m < a.NC; m++) {
      map[u + j * a.NC + m] = v + 2 * j * b.NC + 2 * m;
      map[u + a.G + j * a.NC + m] = v + b.G + 2 * j * b.NC + 2 * m;
    }
    for (let q = 0; q < a.Q; q++) for (let r = 1; r < a.rim; r++) map[u + 2 * a.G + q * (a.rim - 1) + r - 1] = v + 2 * b.G + 2 * q * (b.rim - 1) + 2 * r - 1;
  }
  next.refinement = { parentHash: prepared.connectivityHash, coarseToFine: map };
  next.conn.petals.forEach((p, i) => { p.parent = { id: prepared.conn.petals[i].id, connectivityHash: prepared.connectivityHash }; });
  return next;
}
export { clone, MI };
