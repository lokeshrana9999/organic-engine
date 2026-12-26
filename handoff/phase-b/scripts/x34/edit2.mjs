import { readFileSync, writeFileSync } from 'node:fs';
const R = 'E:/projects/personal/engine/src/check/';
const edit = (f, pairs) => { let s = readFileSync(R + f, 'utf8'); for (const [a, b] of pairs) { if (s.split(a).length !== 2) throw new Error(f + ': ' + s.split(a).length + ' ' + a.slice(0, 80)); s = s.replace(a, () => b); } return () => writeFileSync(R + f, s); };
const one = edit('contact.ts', [
 [`  /** Area lying flat on a face that looks the same way, by the same key. */
  flat: Map<number, number>;
  swallowed: number;
  /** A place where one part goes right through the other. */
  through: Through | null;`,
 `  /** Area lying flat on a face that looks the same way, by the same key, and on one that looks back at it. */
  flat: Map<number, number>;
  facing: Map<number, number>;
  swallowed: number;
  /** A place where one part goes right through the other, and no short push undoes it. */
  through: Through | null;
  /** A connected piece of one surface that lies the wrong way round inside the other part. */
  patch: { share: number; triangles: number[] } | null;
  /** Ways to push the parts apart, or one connected surface (by its number) from the other part. Found on first use. */
  lifts: Map<number, Lift[]>;`],
 [`flat: new Map(), swallowed: 0, through: null, undecided: null,`, `flat: new Map(), facing: new Map(),
        swallowed: 0, through: null, patch: null, lifts: new Map(), undecided: null,`],
 [`    measure(m, bodies, p);
    tallyFlatAreas(m, p);
`, `    measure(m, bodies, p);
`],
 [`    const area = p.same + p.sideways + p.opposing;
    if (!p.declared`, `    const area = areaOf(p);
    if (!p.declared`],
 [`p.same > SAME_SIDE_AREA && !comesApart(m, bodies, p, area)) {`, `p.same > SAME_SIDE_AREA && !comesApart(m, bodies, p)) {`],
 [`    } else if (p.through && !comesApart(m, bodies, p, area)) {`, `    } else if (p.patch) {
      issues.push({
        code: 'same-side-contact', message: 'a connected piece of the touching surfaces faces the same way as the other part instead of facing it', parts: names,
        at: centroidOf(m, p.patch.triangles[0]), observed: p.patch.share, limit: SAME_SIDE_SHARE, unit: 'ratio', witnesses: capWitnesses([...p.patch.triangles, ...witnesses]),
      });
    } else if (p.through) {`],
 [` * a push that short cannot have undone the passage through a body several times as thick.
 */
function comesApart(m: Prepared, bodies: Bodies, p: Pair, area: number): boolean {
  const corners`, ` * a push that short cannot have undone the passage through a body several times as thick.
 *
 * \`tally\` may be a piece of the contact; with \`surface\` set, only that connected surface has to come free.
 */
function comesApart(m: Prepared, bodies: Bodies, p: Pair, tally: Tally = p, surface = -1): boolean {
  let lifts = p.lifts.get(surface);
  if (!lifts) p.lifts.set(surface, lifts = waysApart(m, p, surface));
  return lifts.some((lift) => undoesARest(m, bodies, p, tally, lift));
}

function waysApart(m: Prepared, p: Pair, surface: number): Lift[] {
  const corners`],
 [`      const s = ids ? ids[i] : i;
      if (!m.degenerate[s]) pairs.push([corners(s), corners(t)]);
    });
  }
  return liftsApart(pairs, MARKS.restingDepth).some((lift) => undoesARest(m, bodies, p, area, lift));
}`, `      const s = ids ? ids[i] : i;
      if (!m.degenerate[s] && (surface < 0 || m.component[s] === surface || m.component[t] === surface)) pairs.push([corners(s), corners(t)]);
    });
  }
  return liftsApart(pairs, MARKS.restingDepth);
}`],
 [`function undoesARest(m: Prepared, bodies: Bodies, p: Pair, area: number, lift: Lift): boolean {`,
 `function undoesARest(m: Prepared, bodies: Bodies, p: Pair, tally: Tally, lift: Lift): boolean {
  const area = areaOf(tally);`],
 [`const astray = [...p.buried]`, `const astray = [...tally.buried]`],
 [`  for (const [key, size] of p.flat) if (away`, `  for (const [key, size] of tally.flat) if (away`],
 [`  const at = p.through?.at, bothSolid`, `  const at = tally.through?.at, bothSolid`],
 [`  if (!bothSolid && (!p.through?.crossed || tooMuch())) return false;`, `  if (!bothSolid && (!tally.through?.crossed || tooMuch())) return false;`],
 [`interface Pair {
  a: number;`, `/** What a contact, or a piece of one, is judged by. */
type Tally = Pick<Pair, 'opposing' | 'sideways' | 'same' | 'buried' | 'flat' | 'through'>;

const areaOf = (t: Pick<Pair, 'opposing' | 'sideways' | 'same'>): number => t.same + t.sideways + t.opposing;

interface Pair {
  a: number;`],
 [`  const patchesOf = (own: number, other: number): number[][] => {
    const patches: number[][] = [], now = searches++;
    for (const t of cuts.get(\`\${own}/\${other}\`) ?? []) done[t] = now;`, `  /** \`whole\`: no triangle of the patch has a neighbour that meets the other body, so it is a closed surface of its own. */
  const patchesOf = (own: number, other: number): { list: number[]; whole: boolean }[] => {
    const patches: { list: number[]; whole: boolean }[] = [], now = searches++, cut = new Set(cuts.get(\`\${own}/\${other}\`));
    for (const t of cut) done[t] = now;`],
 [`      const list = [s];
      done[s] = now;
      for (let i = 0; i < list.length; i++) {
        for (let k = 0; k < 3; k++) {
          const u = m.neighbour[3 * list[i] + k];
          if (u < 0`, `      const list = [s];
      let whole = true;
      done[s] = now;
      for (let i = 0; i < list.length; i++) {
        for (let k = 0; k < 3; k++) {
          const u = m.neighbour[3 * list[i] + k];
          if (cut.has(u)) whole = false;
          if (u < 0`],
 [`      patches.push(list);`, `      patches.push({ list, whole });`],
 [`    for (const list of patchesOf(own, other)) {`, `    for (const { list, whole } of patchesOf(own, other)) {`],
 [`        if (!crossing) pair.swallowed++;`, `        // A surface that nowhere meets the other body is wholly under, whatever else its part touches.
        if (!crossing || whole) pair.swallowed++;`],
 [`  const targetsOf = (part: number): { parts: number[]; own: boolean; closed: boolean } => {
    const other = part === pair.a ? pair.b : pair.a;
    const own = bodies.of[part] === bodies.of[other];`, `  const own = bodies.of[pair.a] === bodies.of[pair.b];
  const targetsOf = (part: number): { parts: number[]; own: boolean; closed: boolean } => {
    const other = part === pair.a ? pair.b : pair.a;`],
 [`  const targets = (t: number): { parts: number[]; own: boolean } => target.get(m.part[t]) as { parts: number[]; own: boolean };`,
 `  /** For any triangle of the two bodies: a surface followed inside the other one may lead on into a joined part. */
  const targets = (t: number): { parts: number[] } | undefined =>
    target.get(m.part[t]) ?? (own ? undefined : target.get(bodies.of[m.part[t]] === bodies.of[pair.a] ? pair.a : pair.b));`],
 [`    const { parts, own } = targets(t);
    const close`, `    const side = targets(t);
    if (!side) {
      // Three parts of one body: which of the other two this one should be measured against has no answer.
      undecidedPoints++;
      return { depth: 0, far: 0, near: -1, q: p, known: false };
    }
    const { parts } = side;
    const close`],
 [`heightOver(m, targets(t).parts,`, `heightOver(m, targets(t)?.parts ?? [],`],
 [`  if (pair.declared && pair.depth <= limit + SLACK && !pair.swallowed) {
    const side`, `  const facingAway = pair.same + pair.sideways, all = areaOf(pair);
  tallyFlatAreas(m, pair);
  if (pair.declared && pair.depth <= limit + SLACK && !pair.swallowed) {
    const side`],
 [`(t, p) => depthAt(t, p).depth);
    pair.through = seen.through;`, `(t, p) => depthAt(t, p).depth, (through) => !comesApart(m, bodies, pair, { ...pair, through }));
    pair.through = seen.through;
    for (const i of [0, 1] as const) pair.patch ??= wrongPatch(m, bodies, pair, seen.pieceOf(i));`],
 [`    else if (!seen.settled && pair.same + pair.sideways > NOT_FACING_SHARE * (pair.same + pair.sideways + pair.opposing)) {`, `    else if (!seen.settled && facingAway > NOT_FACING_SHARE * all) {`],
 [`    if (facing < 0) pair.opposing += size;
    else {`, `    if (facing < 0) {
      pair.opposing += size;
      pair.facing.set(s * m.nt + t, size);
    } else {`],
 [`/**
 * A part without an inside gives no depth,`, `/**
 * The contact as a whole may look right because an honest rest elsewhere outweighs a sheet that is stuck in the
 * other part. So each connected piece of buried surface is weighed alone, by the same rule. \`pieces\` names the
 * piece each triangle of one side belongs to.
 */
function wrongPatch(m: Prepared, bodies: Bodies, pair: Pair, pieces: ReadonlyMap<number, number>): Pair['patch'] {
  const groups = new Map<number, Tally>();
  const groupOf = (key: number): Tally | undefined => {
    const id = pieces.get(Math.floor(key / m.nt)) ?? pieces.get(key % m.nt);
    if (id === undefined) return undefined; // counted with the other side's pieces
    let g = groups.get(id);
    if (!g) groups.set(id, g = { opposing: 0, sideways: 0, same: 0, buried: new Map(), flat: new Map(), through: null });
    return g;
  };
  for (const [key, size] of pair.buried) {
    const g = groupOf(key);
    if (!g) continue;
    g[facingOf(m, Math.floor(key / m.nt), key % m.nt)] += size;
    g.buried.set(key, size);
  }
  for (const [key, size] of pair.facing) {
    const g = groupOf(key);
    if (g) g.opposing += size;
  }
  for (const [key, size] of pair.flat) {
    const g = groupOf(key);
    if (!g) continue;
    g.same += size;
    g.flat.set(key, size);
  }
  if (groups.size < 2) return null; // that is the contact as a whole
  for (const [id, g] of groups) {
    if (!(g.same > SAME_SIDE_SHARE * areaOf(g)) || !(g.same > SAME_SIDE_AREA)) continue;
    if (comesApart(m, bodies, pair, g) || comesApart(m, bodies, pair, g, m.component[id])) continue;
    return { share: g.same / areaOf(g), triangles: [id, ...[...g.buried.keys()].flatMap((key) => [Math.floor(key / m.nt), key % m.nt])] };
  }
  return null;
}

/**
 * A part without an inside gives no depth,`],
]);
const two = edit('through.ts', [
 [`  /** Both only run between each other's sides, as crossed blades do, and so do two ridges that rest on each other. */
  crossed: boolean;`, `  /** Both only run between each other's sides, as crossed blades do, and so do two ridges that rest on each other. */
  crossed: boolean;
  /** Straight distance through the pierced part, from where the other surface goes in to where it comes out, mm. */
  length: number;`],
 [` * point of a triangle lies in it. \`settled\` counts`, ` * point of a triangle lies in it. A place only counts when it \`stands\`; one that is excused does not end the search,
 * so an honest place cannot hide a bad one. \`settled\` counts`],
 [`  depth: (t: number, p: Vec3) => number,
): { through: Through | null; settled: number; complete: boolean } {`, `  depth: (t: number, p: Vec3) => number,
  stands: (found: Through) => boolean,
): { through: Through | null; settled: number; complete: boolean; pieceOf(side: 0 | 1): ReadonlyMap<number, number> } {`],
 [`    if (steps >= STEPS) return { through: crossed, settled, complete: false };`, `    if (steps >= STEPS) return { through: crossed, settled, complete: false, pieceOf };`],
 [`    const found = (blades: boolean): Through => ({
      triangles: [a, b, ...(alongA ? [alongA.exit] : []), ...(alongB ? [alongB.exit] : [])], at: line.start, crossed: blades,
    });
    if (
      (acrossA && alongA && !together(0, alongA.on, alongB.exit, alongB.end))
      || (acrossB && alongB && !together(1, alongB.on, alongA.exit, alongA.end))
    ) return { through: found(false), settled, complete: true };`, `    const found = (blades: boolean, length: number): Through => ({
      triangles: [a, b, ...(alongA ? [alongA.exit] : []), ...(alongB ? [alongB.exit] : [])], at: line.start, crossed: blades, length,
    });
    for (const length of [
      acrossA && alongA && !together(0, alongA.on, alongB.exit, alongB.end) ? distance(line.start, alongB.end) : -1,
      acrossB && alongB && !together(1, alongB.on, alongA.exit, alongA.end) ? distance(line.start, alongA.end) : -1,
    ]) {
      if (length < 0) continue;
      const passage = found(false, length);
      if (stands(passage)) return { through: passage, settled, complete: true, pieceOf };
    }`],
 [`sides[0].mask) > OVERLAP) crossed = found(true);`, `sides[0].mask) > OVERLAP) {
      const blades = found(true, 0);
      if (stands(blades)) crossed = blades;
    }`],
 [`  return { through: crossed, settled, complete: steps < STEPS };`, `  return { through: crossed, settled, complete: steps < STEPS, pieceOf };`],
]);
one(); two();
