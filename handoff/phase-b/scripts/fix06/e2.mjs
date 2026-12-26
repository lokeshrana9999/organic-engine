import { readFileSync, writeFileSync } from 'node:fs';
const root = 'E:/projects/personal/engine/src/solvers/leaf/';
const edit = (file, pairs) => {
  let t = readFileSync(root + file, 'utf8');
  for (const [a, b] of pairs) {
    if (t.split(a).length !== 2) throw new Error(`${file}: ${t.split(a).length - 1} x ${a.slice(0, 70)}`);
    t = t.replace(a, () => b);
  }
  writeFileSync(root + file, t);
};
edit('skin.ts', [
  [`  n?: Vec3;
`, `  n?: Vec3;
  /** Distance to the closest other stretch of the support. */
  other?: number;
`],
  [`    spot.c = dot(sub(spot.p, f.point), f.normal);
`, `    spot.c = dot(sub(spot.p, f.point), f.normal);
    // A support that cannot say is taken to be one smooth body: the contract has no way to ask.
    spot.other = on.elsewhere?.(spot.p, Infinity) ?? Infinity;
`],
  [`    if (on.elsewhere && on.elsewhere(me.p, reach) < reach) return false;
    const n = me.n!;
`, `    if (me.other! < reach) return false;
    const n = me.n!;
`],
  [`k++) if (k !== i && q[k].n) concave = Math.max(concave, me.c + dot(n, sub(q[k].p, me.p)) - q[k].c);`, `k++) {
      if (!q[k].n) measure(q[k]);
      concave = Math.max(concave, me.c + dot(n, sub(q[k].p, me.p)) - q[k].c);
    }`],
]);
edit('index.ts', [
  [`import type { Support } from './obstacle.ts';`, `import type { Support } from './obstacle.ts';
import { proveSkin, type SkinReading } from './skin.ts';`],
  [`  /** Signed distance to the support, mm: least at the lattice's points and in the middle of its facets. */
  clearance: {`, `  /**
   * Signed distance to the support, mm. \`least\`: at the lattice's points, in the middle of its facets and
   * wherever the exact skin was measured.
   */
  clearance: {`],
  [`  // Shape.
  const chain`, `  // Shape. A support may slip between the places where the margins looked for it: then they look closer.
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
    return { status: 'numerical-failure', issues: [{ code: 'shape-not-finite', message: \`The shape of '\${leaf.part}' could not be worked out.\`, parts: both }] };
  }
  return { status, issues: found.issues, readings, ...(status === 'infeasible' ? { rejected: shape } : { carrier: shape }) };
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

/** Builds the blade along a route and checks it. \`known\` is what is already wrong with the route. */
function shapeOf(leaf: Leaf, on: Support, route: Route, fine: boolean, known: readonly Issue[]): Shaped {
  const { blade, limits } = leaf, { contactStart, contactEnd } = route, L = blade.length, both = [leaf.part, on.part], issues = [...known];
  const refuse = (code: string, message: string, more: Partial<Issue> = {}): void => { issues.push({ code, message, parts: both, ...more }); };
  const chain`],
  [`leaf.route.face === 'back' ? 1 : -1);`, `leaf.route.face === 'back' ? 1 : -1, fine);`],
  [`    return shape.evaluate('front', (1 - w / half) / 2, i / lattice.stations).point;`, `    // At the edge itself, rounding may take u just past the end.
    return shape.evaluate('front', Math.min(1, Math.max(0, (1 - w / half) / 2)), i / lattice.stations).point;`],
  [`  let status: Status = issues.length ? 'infeasible' : 'ok';
  if (status === 'ok') {`, `  let skin: SkinReading | undefined;
  if (!issues.length && !clear.unresolved) {
    skin = proveSkin(leaf, shape, faces, clear, spineRoom, on);
    if (skin.hit) {
      const c = skin.hit;
      refuse(c.part === 'spine' ? 'support-clip' : 'margin-clip', \`Between its stations the \${c.part} cuts at least \${c.depth.toFixed(3)} mm into '\${on.part}' near \${c.s.toFixed(1)} mm.\`, { at: c.at, observed: c.depth, limit: limits.penetration, unit: 'mm' });
    }
  }
  let status: Status = issues.length ? 'infeasible' : 'ok';
  if (status === 'ok') {`],
  [`points of the leaf.\`, { observed: clear.unresolved, limit: 0, unit: 'count' });
    }
  }
`, `points of the leaf.\`, { observed: clear.unresolved, limit: 0, unit: 'count' });
    } else if (skin?.open) {
      status = 'unverified';
      refuse('check-incomplete', \`Whether '\${on.part}' stays out of the leaf near \${skin.open.s.toFixed(1)} mm could not be settled.\`, { at: skin.open.at, hint: 'Use more stations.' });
    }
  }
  return { status, issues, shape, clear, stretch, skin };
}
`],
  [`import { findClips, findSelfCrossing, measureClearance, measureStretch, solveMargins, touching } from './measure.ts';`,
   `import { findClips, findSelfCrossing, measureClearance, measureStretch, solveMargins, touching, type Clearance, type Stretch } from './measure.ts';`],
  [`import { chainOf, rootPose, solveRoute, stationsOf } from './spine.ts';
import { readLeaf, type LeafSpec } from './spec.ts';`, `import { chainOf, rootPose, solveRoute, stationsOf, type Route } from './spine.ts';
import { readLeaf, type Leaf, type LeafSpec } from './spec.ts';`],
]);
// The old tail of makeLeaf is now above.
let t = readFileSync(root + 'index.ts', 'utf8');
const a = t.lastIndexOf('  const reached = route.trace'), last = t.indexOf('  const reached = route.trace');
if (a === last) throw new Error('no second tail');
t = t.slice(0, a).trimEnd() + '\n';
writeFileSync(root + 'index.ts', t);
