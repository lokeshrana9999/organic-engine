// Leaf solver: lays a leaf on whatever it rests on. Adapted from vendor/study/leaf/core, which could
// only wrap a round or oval branch. Here the support is any Obstacle of the contract.
//
//   const stem = carrierObstacle(tube);
//   const made = makeLeaf({ part: 'leaf', base: {...}, route: { wrap: 120 } }, stem);
//
// Everything is a pure function of the spec and the obstacle: no hidden warm starts, so the same
// input always gives the same bytes, whatever was built before.
import type { Issue, Status } from 'file:///E:/projects/personal/engine/src/contract/types.ts';
import { DEG } from 'file:///E:/projects/personal/engine/src/math/vec.ts';
import { buildLattice, facesOf, sectionsOf } from './blade.ts';
import { LeafCarrier } from './carrier.ts';
import { findClips, findSelfCrossing, measureClearance, measureStretch, solveMargins, touching, type Clearance, type Stretch } from './measure.ts';
import type { Support } from './obstacle.ts';
import { proveSkin, type SkinReading } from './skin.ts';
import { chainOf, rootPose, solveRoute, stationsOf, type Route } from './spine.ts';
import { readLeaf, type Leaf, type LeafSpec } from './spec.ts';

export { carrierObstacle, type CarrierObstacle, type ObstacleOptions, type Support } from './obstacle.ts';
export { LeafCarrier } from './carrier.ts';
export { facesOf, type Lattice } from './blade.ts';
export type { LeafSpec } from './spec.ts';

/** What the solver itself measured. None of it makes a leaf valid: that is for the checker to say. */
export interface LeafReadings {
  /** Blade length by use, mm. `required` is only a lower bound when the wrap was never reached. */
  budget: { available: number; approach: number; contact: number; exit: number; required: number; shortage: number };
  /** Spine length where contact starts and ends, and the wrap in degrees that the blade reaches. */
  contact: { start: number; end: number; wrap: number; touching: { start: number; end: number }[] };
  /** Turn of an unlocked root, degrees. */
  turned?: { pitch: number; roll: number };
  /**
   * Signed distance to the support, mm. `least`: at the lattice's points, in the middle of its facets and
   * wherever the exact skin was measured.
   */
  clearance: { least: number; atPoints: number; evaluated: number; unresolved: number };
  /** Largest and smallest change of length of the middle surface, as a share. */
  stretch: { max: number; min: number };
  /** Most that the spine strayed from its distance to the support, mm. */
  drift: number;
  solver: { residual: number; iterations: number; attempts: number };
}

export interface LeafResult {
  /**
   * 'ok': every check of the solver ran and passed. 'unverified': there is a shape, but a check could
   * not decide. 'infeasible': the request cannot be met. 'numerical-failure': no answer was found, and
   * nothing is claimed about whether there is one.
   */
  status: Status;
  issues: Issue[];
  /** Only with 'ok' and 'unverified'. */
  carrier?: LeafCarrier;
  /** The shape that was refused, when one could be built, so that the conflict can be looked at. */
  rejected?: LeafCarrier;
  readings?: LeafReadings;
}

/** Lays a leaf on an obstacle. Any Obstacle will do; `axis` is only used to count the wrap. */
export function makeLeaf(spec: LeafSpec, on: Support): LeafResult {
  const got = readLeaf(spec);
  if (!('leaf' in got)) return got;
  const { leaf } = got, { blade, limits } = leaf, L = blade.length, loose = leaf.controls.looseTip, both = [leaf.part, on.part], issues: Issue[] = [];
  if (on.part === leaf.part) {
    return { status: 'invalid-input', issues: [{ code: 'same-part', message: `The leaf and what it rests on are both called '${leaf.part}'.`, parts: [leaf.part] }] };
  }
  if (!(on.facetError >= 0 && on.facetError < Infinity)) {
    return { status: 'invalid-input', issues: [{ code: 'bad-obstacle', message: `The facet error of '${on.part}' must be a number of mm, at least 0, got ${on.facetError}.`, parts: [on.part] }] };
  }
  const refuse = (code: string, message: string, more: Partial<Issue> = {}): void => { issues.push({ code, message, parts: both, ...more }); };

  const route = solveRoute(leaf, on);
  if ('issue' in route) return { status: route.status, issues: [route.issue] };
  const { contactStart, contactEnd } = route, exit = leaf.route.minExit + loose, required = contactEnd + exit, shortage = Math.max(0, required - L);
  if (route.unsupported) {
    refuse('unsupported-bend', `'${on.part}' stops curving away from the leaf at ${route.unsupported.s.toFixed(1)} mm, so the leaf cannot stay in contact.`, { at: route.unsupported.at, hint: 'Ask for less wrap, or start the contact elsewhere.' });
  } else if (!route.complete) {
    refuse('length-shortage', `This heading runs almost along '${on.part}' and does not reach a wrap of ${leaf.route.wrap} degrees within ${(contactEnd - contactStart).toFixed(0)} mm.`, { at: route.end.P, observed: L, limit: required, unit: 'mm' });
  } else if (required > L + 1e-9) {
    refuse('length-shortage', `The route needs ${shortage.toFixed(1)} mm more blade: ${required.toFixed(1)} mm for ${L.toFixed(1)} mm.`, { at: route.end.P, observed: L, limit: required, unit: 'mm', hint: 'Make the blade longer, or ask for less wrap or a shorter loose tip.' });
  }

  // Shape. A support may slip between the places where the margins looked for it: then they look closer.
  const coarse = shapeOf(leaf, on, route, false, issues);
  const found = coarse.skin?.hit ? shapeOf(leaf, on, route, true, issues) : coarse;
  const { status, shape, clear, stretch, skin } = found;
  const reached = route.trace.filter((q) => q.s <= L).pop();
  const readings: LeafReadings = {
    budget: { available: L, approach: contactStart - blade.pinned, contact: contactEnd - contactStart, exit: Math.max(0, L - contactEnd - loose), required, shortage },
    contact: { start: contactStart, end: contactEnd, wrap: (reached?.swept ?? 0) / DEG, touching: touching(leaf, clear, limits.contactGap + on.facetError) },
    ...(route.adjust ? { turned: { pitch: route.adjust.pitch / DEG, roll: route.adjust.roll / DEG } } : {}),
    clearance: { least: Math.min(clear.min, clear.faceMin, skin?.least ?? Infinity), atPoints: clear.min, evaluated: clear.evaluated + (skin?.evaluated ?? 0), unresolved: clear.unresolved },
    stretch: { max: stretch.max, min: stretch.min }, drift: route.drift, solver: route.solver,
  };
  // Numbers that are not finite are no shape, whatever the checks made of them.
  if (!shape.lattice.middle.every(Number.isFinite) || !shape.lattice.normals.every(Number.isFinite)) {
    return { status: 'numerical-failure', issues: [{ code: 'shape-not-finite', message: `The shape of '${leaf.part}' could not be worked out.`, parts: both }] };
  }
  return { status, issues: found.issues, readings, ...(status === 'infeasible' || status === 'numerical-failure' ? { rejected: shape } : { carrier: shape }) };
}

interface Shaped {
  status: Status;
  issues: Issue[];
  shape: LeafCarrier;
  clear: Clearance;
  stretch: Stretch;
  /** Only looked at when nothing else was wrong. */
  skin?: SkinReading;
}

/** Builds the blade along a route and checks it. `known` is what is already wrong with the route. */
function shapeOf(leaf: Leaf, on: Support, route: Route, fine: boolean, known: readonly Issue[]): Shaped {
  const { blade, limits } = leaf, { contactStart, contactEnd } = route, L = blade.length, both = [leaf.part, on.part], issues = [...known];
  const refuse = (code: string, message: string, more: Partial<Issue> = {}): void => { issues.push({ code, message, parts: both, ...more }); };
  const chain = chainOf(leaf, route), frames = stationsOf(chain, rootPose(leaf.base, route.adjust), L, leaf.sampling.stations);
  const spineRoom = Float64Array.from(frames, (q) => on.clearance(q.P));
  const { margins, blocked } = solveMargins(leaf, frames, chain, on, spineRoom, leaf.route.face === 'back' ? 1 : -1, fine);
  const sections = sectionsOf(leaf, margins), lattice = buildLattice(leaf, frames, sections), faces = facesOf(lattice);
  const shape = new LeafCarrier(leaf.part, lattice, { length: blade.pinned, fade: 0.1 * L }, [blade.pinned / L, contactStart / L, contactEnd / L]);
  const placeAt = (s: number, w: number) => {
    const i = Math.round((s / L) * lattice.stations), half = lattice.widths[i] / 2;
    // At the edge itself, rounding may take u just past the end.
    return shape.evaluate('front', Math.min(1, Math.max(0, (1 - w / half) / 2)), i / lattice.stations).point;
  };

  // Checks.
  const stretch = measureStretch(leaf, chain, sections);
  let tight: { s: number; k: number } | undefined;
  for (const [a, b, bend] of chain) if (Math.abs(bend) > 1 / limits.minBendRadius && Math.abs(bend) > (tight?.k ?? 0)) tight = { s: (a + b) / 2, k: Math.abs(bend) };
  if (tight) {
    refuse('bend-too-tight', `The blade would bend to a radius of ${(1 / tight.k).toFixed(1)} mm at ${tight.s.toFixed(1)} mm.`, { at: placeAt(tight.s, 0), observed: 1 / tight.k, limit: limits.minBendRadius, unit: 'mm' });
  }
  const out = stretch.max >= -stretch.min, worst = out ? stretch.max : -stretch.min;
  if (worst > limits.maxStretch) {
    const at = out ? stretch.atMax : stretch.atMin;
    refuse('overstretched', `The middle surface would have to ${out ? 'stretch' : 'shrink'} by ${(100 * worst).toFixed(1)}% at ${at.s.toFixed(1)} mm.`, { at: placeAt(at.s, at.w), observed: worst, limit: limits.maxStretch, unit: 'ratio' });
  }
  const clear = measureClearance(leaf, faces, spineRoom, on);
  for (const c of findClips(leaf, clear, faces)) {
    refuse(c.part === 'spine' ? 'support-clip' : 'margin-clip', `The ${c.part} cuts ${c.depth.toFixed(3)} mm into '${on.part}' near ${c.s.toFixed(1)} mm.`, { at: c.at, observed: c.depth, limit: limits.penetration, unit: 'mm' });
  }
  for (const b of blocked.slice(0, 1)) {
    refuse('margin-blocked', `The ${b.side} margin cannot lift clear at ${b.s.toFixed(1)} mm within ${leaf.response.maxLift} degrees.`, { at: b.at, limit: leaf.response.maxLift, unit: 'deg' });
  }
  const crossing = findSelfCrossing(leaf, lattice, faces);
  if (crossing) refuse('self-crossing', `The leaf crosses itself where ${crossing.s1.toFixed(1)} mm meets ${crossing.s2.toFixed(1)} mm.`, { at: crossing.at, parts: [leaf.part] });

  let skin: SkinReading | undefined;
  if (!issues.length && !clear.unresolved) {
    skin = proveSkin(leaf, shape, faces, clear, spineRoom, on);
    if (skin.hit) {
      const c = skin.hit;
      refuse('clip-between-stations', `Between its stations the ${c.part} cuts at least ${c.depth.toFixed(3)} mm into '${on.part}' near ${c.s.toFixed(1)} mm.`, { at: c.at, observed: c.depth, limit: limits.penetration, unit: 'mm', hint: 'Use more stations, or keep thin parts of the support out of the way.' });
    }
  }
  // A clip that only shows between the stations says nothing about whether a finer shape would do.
  let status: Status = skin?.hit ? 'numerical-failure' : issues.length ? 'infeasible' : 'ok';
  if (status === 'ok') {
    if (clear.faceMin < -limits.penetration) {
      status = 'unverified';
      refuse('lattice-too-coarse', `Straight lines between stations sag ${(-clear.faceMin).toFixed(3)} mm into '${on.part}'.`, { at: clear.faceAt ?? undefined, observed: -clear.faceMin, limit: limits.penetration, unit: 'mm', hint: 'Use more stations.' });
    } else if (clear.unresolved) {
      status = 'unverified';
      refuse('check-incomplete', `'${on.part}' gave no distance for ${clear.unresolved} points of the leaf.`, { observed: clear.unresolved, limit: 0, unit: 'count' });
    } else if (skin?.open) {
      status = 'unverified';
      refuse('check-incomplete', `Whether '${on.part}' stays out of the leaf near ${skin.open.s.toFixed(1)} mm could not be settled.`, { at: skin.open.at, hint: 'Use more stations.' });
    }
  }
  return { status, issues, shape, clear, stretch, skin };
}
