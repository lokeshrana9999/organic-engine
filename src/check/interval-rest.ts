// Declared contact while it moves along curves.
//
// At the middle of a piece of time the still check says how deep the two lie in each other and whether they face each other. From
// there on nothing near the contact shifts against the other by more than can be bounded from the paths (interval-shift.ts). So
// the two rest on each other all through the piece when that depth and that shift together stay within the resting mark. Pairs of
// triangles that are further apart in the middle than they shift stay clear. What is not certain is halved in time.
import { MARKS, type CheckSubject, type ContactFinding, type Vec3 } from '../contract/types.ts';
import { findBodies } from './bodies.ts';
import { judgeContacts } from './contact.ts';
import { findHits } from './crossings.ts';
import { Shift, between, blossom } from './interval-shift.ts';
import { judgeTouches } from './places.ts';
import { prepare } from './prepare.ts';

/** `shown`: the instant at which it lies too deep. */
export interface RestRun { from: number; to: number; pair: [number, number]; shown?: [number, number]; why?: { depth: number } }

/** The stretches in which a contact is not certain. `pairs` are the triangles that come near each other, each with the cut of the interval in which it does. */
export function restLasts(subject: CheckSubject, c: readonly Float64Array[], indices: Uint32Array, source: Uint32Array, controls: readonly Float64Array[], pairs: readonly (readonly [number, number, number])[], cuts: number, clear: (i: number, j: number, a: number, b: number) => boolean, shortest: number): RestRun[] {
  const runs: RestRun[] = [], names = new Set(pairs.flatMap(([i, j]) => [i, j].map((t) => subject.mesh.parts[subject.mesh.trianglePart[source[t]]].name)));
  const go = (a: number, b: number, list: readonly [number, number][]): void => {
    const near = list.filter(([i, j]) => !clear(i, j, a, b));
    if (!near.length || runs.some((r) => r.shown)) return;
    const u = (a + b) / 2, [p, q, r, s] = controls, positions = p.map((x, i) => blossom(x, q[i], r[i], s[i], u, u, u)), shift = new Shift(c, indices, a, b), last = b - a <= shortest;
    /** The most that any two near each other shift. What is further apart than it shifts stays clear. */
    let most = 0;
    for (const [i, j] of near) {
      const by = Math.min(...[[i, j], [j, i]].map(([t, o]) => Math.max(...[0, 1, 2].map((k) => Math.hypot(...shift.of(indices[3 * t + k], o))))));
      if (by > most) { const [x, y] = [i, j].map((t) => [0, 1, 2].map((k): Vec3 => { const v = 3 * subject.mesh.indices[3 * source[t] + k]; return [positions[v], positions[v + 1], positions[v + 2]]; })); if (!(Math.hypot(...between(x, y)) > by)) most = by; }
      if (most > MARKS.restingDepth && !last) break;
    }
    // The still check takes far longer, so it is left out where it can't settle anything.
    if (most > MARKS.restingDepth && !last) { go(a, u, near); go(u, b, near); return; }
    const own: CheckSubject = { mesh: { ...subject.mesh, positions }, contacts: subject.contacts, joins: subject.joins, ...(subject.places ? { places: subject.places, touches: subject.touches } : {}) };
    const m = prepare(own.mesh), hits = findHits(m), found: ContactFinding[] = [...judgeContacts(m, own, findBodies(m, own), hits).findings, ...judgeTouches(m, own, hits).findings].filter((f) => names.has(f.a) && names.has(f.b));
    const fault = found.find((f) => f.state === 'fault');
    if (fault) { runs.push({ from: a, to: b, pair: near[0], shown: [u, u], why: { depth: fault.depth } }); return; }
    const lasts = found.every((f) => f.state !== 'unresolved') && Math.max(0, ...found.map((f) => f.depth)) + most <= MARKS.restingDepth;
    if (lasts) return;
    if (last) { runs.push({ from: a, to: b, pair: near[0] }); return; }
    go(a, u, near);
    go(u, b, near);
  };
  for (let k = 0; k < cuts; k++) { const own = pairs.filter((x) => x[2] === k).map(([i, j]): [number, number] => [i, j]); if (own.length) go(k / cuts, (k + 1) / cuts, own); }
  return runs;
}
