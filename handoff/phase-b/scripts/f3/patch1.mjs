import { readFileSync, writeFileSync } from 'node:fs';
const file = 'E:/projects/personal/engine/src/solvers/leaf/obstacle.ts';
let t = readFileSync(file, 'utf8');
const swap = (a, b) => { const n = t.split(a).length - 1; if (n !== 1) throw new Error(`${n} matches: ${a.slice(0, 80)}`); t = t.replace(a, () => b); };
const between = (a, z, b) => { const i = t.indexOf(a), j = t.indexOf(z, i); if (i < 0 || j < 0) throw new Error('no ' + a.slice(0, 60)); t = t.slice(0, i) + b + t.slice(j); };

swap(`// Every answer depends on the point`, `// Searches start at even steps along the body. That is enough where the surface runs smoothly. Where it
// turns quickly, as at the raised ring of a grass stem, a search can settle on the wrong side of the
// ring. Those stretches are cut into short pieces, the distance to the ring in the middle of each piece
// is worked out, and every piece that could still hold the closest point is searched.
//
// Every answer depends on the point`);

swap(`   * Least signed distance from p to any stretch of the obstacle other than the one closest to p, never
   * more than the true one. Infinity when there is none within \`within\` mm. A stem that hooks back may
   * hide a thin shoot from a leaf that only asks for the closest point.`,
`   * Least signed distance from p to any stretch of the obstacle other than the one closest to p, never
   * more than the true one. Infinity when there is none within \`within\` mm. A stem that hooks back may
   * hide a thin shoot from a leaf that only asks for the closest point. A narrow ring or groove counts as
   * another stretch where it stands out past the tangent plane at the closest point.`);

swap(`const FIRST_CELLS = 64;
`, `const FIRST_CELLS = 64;
/** The carrier is looked at in this many more places per first cell: a narrow ring may miss a cell's ends and middle. */
const PROBES = 32;
/** Where around the ring, u. Any place will do that sees both C, U and W. */
const PROBE_U = 0.137;
`);
swap(`const BUCKETS = 1024;`, `/** A stretch between two starts is rough when its surface turns outwards, or turns at all, by more than this, radians. */
const HOLLOW = 0.1;
const SHARP = 0.6;
/** Turning of the surface within one piece of a rough stretch, radians. */
const PIECE_TURN = 0.2;
/** Lines along the body on which that is looked at. */
const LINES = 8;
/** A piece counts as standing out past a tangent plane from this height on, mm. */
const RISE = 1e-3;
const BUCKETS = 1024;`);

swap(`  const cell = (a: number, b: number, p: number[], q: number[], depth: number): void => {`, `  const probes: Vec3[] = Array.from({ length: FIRST_CELLS * PROBES }, (_, i) => carrier.evaluate(chart, PROBE_U, (i + 0.5) / (FIRST_CELLS * PROBES)).point);
  const probeC = Math.cos(TAU * PROBE_U), probeS = Math.sin(TAU * PROBE_U);
  /** Whether the cubics c over a..b miss the carrier at a probe. */
  const missed = (a: number, b: number, c: readonly number[]): boolean => {
    for (let i = Math.max(0, Math.ceil(a * probes.length - 0.5)); i < probes.length && (i + 0.5) / probes.length < b; i++) {
      const t = ((i + 0.5) / probes.length - a) / (b - a), at = (k: number): number => c[k] + t * (c[k + 1] + t * (c[k + 2] + t * c[k + 3]));
      for (let d = 0; d < 3; d++) if (Math.abs(at(4 * d) + probeC * at(4 * d + 12) + probeS * at(4 * d + 24) - probes[i][d]) > 2 * TABLE_ERROR) return true;
    }
    return false;
  };
  const cell = (a: number, b: number, p: number[], q: number[], depth: number): void => {`);
swap(`    if (off > TABLE_ERROR && depth < HALVINGS) {`, `    if (depth < HALVINGS && (off > TABLE_ERROR || missed(a, b, c))) {`);

swap(`  /** How much closer than a seed says its stretch of the body may be: half the way to its neighbours, and a tenth for the bend. */
  const slack = new Float64Array(SEEDS);
  for (let i = 0; i < SEEDS; i++) for (const v of [i / SEEDS, (i + 1) / SEEDS]) {
    load(v);
    const k = 5 * i, wider = Math.max(Math.hypot(ring[3], ring[4], ring[5]), Math.hypot(ring[6], ring[7], ring[8])) - seed[k + 3];
    slack[i] = Math.max(slack[i], 1.1 * Math.hypot(ring[0] - seed[k], ring[1] - seed[k + 1], ring[2] - seed[k + 2]) + Math.max(0, wider));
  }
`, `  /** How much closer than a seed says its stretch of the body may be: half the way to its neighbours, and a tenth for the bend. */
  const slack = new Float64Array(SEEDS);
  const widen = (i: number, v: number): void => {
    load(v);
    const k = 5 * i, wider = Math.max(Math.hypot(ring[3], ring[4], ring[5]), Math.hypot(ring[6], ring[7], ring[8])) - seed[k + 3];
    slack[i] = Math.max(slack[i], 1.1 * Math.hypot(ring[0] - seed[k], ring[1] - seed[k + 1], ring[2] - seed[k + 2]) + Math.max(0, wider));
  };

  // ---- rough stretches and their pieces
  /** Direction along the body on every line at v, and whether it turned outwards since \`last\`, as a share of the angle. */
  const directions = (v: number): Vec3[] => {
    load(v);
    return Array.from({ length: LINES }, (_, j) => {
      const c = Math.cos((TAU * j) / LINES), n = Math.sin((TAU * j) / LINES);
      return unit([0, 1, 2].map((d) => ring[9 + d] + c * ring[12 + d] + n * ring[15 + d]) as unknown as Vec3);
    });
  };
  const outwards = (j: number): Vec3 => {
    const c = Math.cos((TAU * j) / LINES), n = Math.sin((TAU * j) / LINES), a: number[] = [], b: number[] = [];
    for (let d = 0; d < 3; d++) { a.push(c * ring[6 + d] - n * ring[3 + d]); b.push(ring[9 + d] + c * ring[12 + d] + n * ring[15 + d]); }
    return mul(unit(cross(a as unknown as Vec3, b as unknown as Vec3)), outward);
  };
  const rough = new Uint8Array(SEEDS), firstPiece = new Uint32Array(SEEDS + 1), ends: number[] = [0];
  for (let i = 0, k = 0; i < SEEDS; i++) {
    const a = i / SEEDS, b = (i + 1) / SEEDS, places: number[] = [];
    while (k + 1 < cells && starts[k + 1] <= a) k++;
    for (let m = k; m < cells && starts[m] < b; m++) for (let j = 0; j < 4; j++) {
      const v = starts[m] + (j / 4) * (starts[m + 1] - starts[m]);
      if (v > a && v < b) places.push(v);
    }
    places.push(b);
    let last = directions(a === 0 ? NEAR_POLE : a), thin = Infinity, widest = 0;
    const hollow = new Float64Array(LINES), whole = new Float64Array(LINES), part = new Float64Array(LINES), cuts: number[] = [];
    widen(i, a);
    for (const v of places) {
      widen(i, v);
      const here = directions(v === 1 ? 1 - NEAR_POLE : v), size = Math.hypot(ring[3], ring[4], ring[5]);
      thin = Math.min(thin, size);
      widest = Math.max(widest, size);
      let most = 0;
      for (let j = 0; j < LINES; j++) {
        const turned = angle(last[j], here[j]);
        whole[j] += turned;
        part[j] += turned;
        most = Math.max(most, part[j]);
        if (dot(sub(here[j], last[j]), outwards(j)) > 0) hollow[j] += turned;
      }
      if (most > PIECE_TURN && v < b) { cuts.push(v); part.fill(0); }
      last = here;
    }
    // An end cap turns a lot as well, but always inwards and down to a point: one start is enough there.
    rough[i] = Number(Math.max(...hollow) > HOLLOW || (thin > 0.5 * widest && Math.max(...whole) > SHARP));
    // The others are only cut for a search that fails.
    if (rough[i]) ends.push(...cuts, b);
    else for (let j = 1; j <= 4; j++) ends.push(a + ((b - a) * j) / 4);
    firstPiece[i + 1] = ends.length - 1;
  }
  const PIECES = ends.length - 1;
  if (PIECES > 4 * TOO_MANY_SEEDS) refuse('support-too-coiled', \`'\${carrier.part}' turns too often along its length to be rested on.\`);
  /** Of each piece its middle ring: C, the directions of U and W, their lengths. Then how far a line runs in half the piece, and its speed and bend by v over that half. */
  const PIECE = 14, piece = new Float64Array(PIECE * PIECES);
  for (let j = 0; j < PIECES; j++) {
    const half = (ends[j + 1] - ends[j]) / 2, middle = ends[j] + half;
    let speed = 0, bend = 0;
    for (let m = 0; m <= 8; m++) {
      load(Math.min(1 - NEAR_POLE, Math.max(NEAR_POLE, middle + (m / 4 - 1) * half)));
      for (let l = 0; l < LINES; l++) {
        const c = Math.cos((TAU * l) / LINES), n = Math.sin((TAU * l) / LINES);
        speed = Math.max(speed, Math.hypot(...[0, 1, 2].map((d) => ring[9 + d] + c * ring[12 + d] + n * ring[15 + d])));
        bend = Math.max(bend, Math.hypot(...[0, 1, 2].map((d) => ring[18 + d] + c * ring[21 + d] + n * ring[24 + d])));
      }
    }
    load(middle);
    const a = Math.hypot(ring[3], ring[4], ring[5]), b = Math.hypot(ring[6], ring[7], ring[8]);
    // A tenth more, for what lies between the places looked at.
    piece.set([ring[0], ring[1], ring[2], ring[3] / a, ring[4] / a, ring[5] / a, ring[6] / b, ring[7] / b, ring[8] / b, a, b, 1.1 * speed * half, (1.1 * speed * half) ** 2 / 2, (1.1 * bend * half * half) / 2], PIECE * j);
  }
`);

swap(`  /**
   * Newton's method on the distance, from the place on the axis v0. True when it settles at a least distance.`, `  /**
   * Newton's method on the distance, from the place on the axis v0, or from v0 itself when \`slide\` is false.
   * True when it settles at a least distance.`);
swap(`(px: number, py: number, pz: number, v0: number): boolean => {`, `(px: number, py: number, pz: number, v0: number, slide = true): boolean => {`);
swap(`    if (cc > 0) {
      const slide = `, `    if (slide && cc > 0) {
      const by = `);
swap(`Math.max(-1 / SEEDS, slide))`, `Math.max(-1 / SEEDS, by))`);

between(`  const score = new Float64Array(SEEDS);`, `  // Several questions in a row`, `  /** Distance from p to the middle ring of a piece. */
  const toRing = (px: number, py: number, pz: number, j: number): number => {
    const k = PIECE * j, ex = px - piece[k], ey = py - piece[k + 1], ez = pz - piece[k + 2], a = piece[k + 9], b = piece[k + 10];
    return fromOval(ex * ex + ey * ey + ez * ez, ex * piece[k + 3] + ey * piece[k + 4] + ez * piece[k + 5], ex * piece[k + 6] + ey * piece[k + 7] + ez * piece[k + 8], a, b);
  };
  const toRingAt = (px: number, py: number, pz: number, v: number): number => {
    load(v);
    const a = Math.hypot(ring[3], ring[4], ring[5]), b = Math.hypot(ring[6], ring[7], ring[8]), ex = px - ring[0], ey = py - ring[1], ez = pz - ring[2];
    return fromOval(ex * ex + ey * ey + ez * ez, (ex * ring[3] + ey * ring[4] + ez * ring[5]) / a, (ex * ring[6] + ey * ring[7] + ez * ring[8]) / b, a, b);
  };
  /** Search from piece j. It must end closer than the ring it started from; if not, close in on the closest ring first. */
  const descendFrom = (px: number, py: number, pz: number, j: number, start: number): boolean => {
    const closer = (): boolean => Math.sqrt((px - X) ** 2 + (py - Y) ** 2 + (pz - Z) ** 2) <= start + SETTLED, width = ends[j + 1] - ends[j];
    if (descend(px, py, pz, ends[j] + width / 2, false) && closer()) return true;
    let lo = Math.max(NEAR_POLE, ends[j] - width / 2), hi = Math.min(1 - NEAR_POLE, ends[j + 1] + width / 2);
    for (let i = 0; i < 30; i++) {
      const p = lo + 0.382 * (hi - lo), q = lo + 0.618 * (hi - lo);
      if (toRingAt(px, py, pz, p) < toRingAt(px, py, pz, q)) hi = q; else lo = p;
    }
    return descend(px, py, pz, (lo + hi) / 2, false) && closer();
  };

  const score = new Float64Array(SEEDS), near = new Float64Array(PIECES);
  /** Whether seed i is the closest of its stretch: only those are worth a search. Rough neighbours are searched by themselves. */
  const leads = (i: number): boolean => !((i > 0 && !rough[i - 1] && score[i - 1] < score[i]) || (i + 1 < SEEDS && !rough[i + 1] && score[i + 1] <= score[i]));
  const landedRough = (): boolean => rough[Math.min(SEEDS - 1, Math.floor(place * SEEDS))] === 1;
  /**
   * The closest point in the stretches from..to, as far as they may hold one closer than \`limit\`, by looking at every
   * piece. The distance, Infinity when there is none that close, or NaN when a piece that may be closer gave no answer.
   */
  const scan = (px: number, py: number, pz: number, from: number, to: number, limit: number): number => {
    let floor = Infinity, got = Infinity, doubt = Infinity;
    for (let i = from; i <= to; i++) {
      const out = score[i] - slack[i] > limit;
      for (let j = firstPiece[i]; j < firstPiece[i + 1]; j++) {
        near[j] = out ? Infinity : toRing(px, py, pz, j);
        if (near[j] < floor) floor = near[j];
      }
    }
    let x = NaN, y = NaN, z = NaN, a = NaN, b = NaN, c = NaN, f = NaN, v = NaN;
    for (let j = firstPiece[from]; j < firstPiece[to + 1]; j++) {
      const k = PIECE * j, d = near[j], way = piece[k + 11];
      if (d === Infinity) continue;
      // A closest point inside the piece has the lines through it level with p there, so the middle ring is at most this much further.
      const low = d - (d > way ? Math.min(way, piece[k + 12] / (d - way) + piece[k + 13]) : way);
      if (low > got || low > floor) continue;
      if (!descendFrom(px, py, pz, j, d)) { if (low < doubt) doubt = low; continue; }
      const found = Math.sqrt((px - X) ** 2 + (py - Y) ** 2 + (pz - Z) ** 2);
      if (found < got) { got = found; x = X; y = Y; z = Z; a = nx; b = ny; c = nz; f = phi; v = place; }
    }
    if (doubt < got || got > floor + SETTLED) return NaN;
    X = x; Y = y; Z = z; nx = a; ny = b; nz = c; phi = f; place = v;
    return got;
  };
`);

between(`    distance = Infinity;
    let inside = false;`, `    X = sx; Y = sy; Z = sz;`, `    distance = Infinity;
    let inside = false, doubt = Infinity;
    let sx = NaN, sy = NaN, sz = NaN, sn = NaN, tn = NaN, un = NaN, sf = NaN, sv = NaN;
    const keep = (d: number): void => {
      const within = (px - X) * nx + (py - Y) * ny + (pz - Z) * nz < 0;
      // Inside one stretch is inside the body, however close the outside of another one is.
      if (within === inside ? d >= distance : inside) return;
      inside = within;
      distance = d; sx = X; sy = Y; sz = Z; sn = nx; tn = ny; un = nz; sf = phi; sv = place;
    };
    for (let i = 0; i < SEEDS; i++) {
      const low = score[i] - slack[i];
      if (rough[i]) {
        // Neighbouring rough stretches are one: behind the far side of a ring is not inside the body.
        let to = i;
        while (to + 1 < SEEDS && rough[to + 1]) to++;
        const d = scan(px, py, pz, i, to, Math.min(most, distance));
        if (Number.isNaN(d)) { for (; i <= to; i++) doubt = Math.min(doubt, score[i] - slack[i]); } else if (d < Infinity) keep(d);
        i = to;
        continue;
      }
      if (low > most || low > distance || !leads(i)) continue;
      if (descend(px, py, pz, (i + 0.5) / SEEDS)) {
        if (!landedRough()) keep(Math.sqrt((px - X) ** 2 + (py - Y) ** 2 + (pz - Z) ** 2));
        continue;
      }
      const d = scan(px, py, pz, i, i, Infinity);
      if (Number.isNaN(d)) doubt = Math.min(doubt, low); else if (!landedRough()) keep(d);
    }
    // A stretch that gave no answer may hold a closer point.
    if (doubt < distance) sx = NaN;
`);
swap(`      if (d - seed[k + 4] < most) most = d - seed[k + 4];`, `      // Level with a narrow ring says nothing about the surface beside it.
      if (!rough[i] && d - seed[k + 4] < most) most = d - seed[k + 4];`);

between(`      for (let i = 0; i < SEEDS; i++) {
        const low = score[i] - slack[i];`, `      X = x; Y = y;`, `      for (let i = 0; i < SEEDS; i++) {
        const low = score[i] - slack[i];
        if (!(low < within && low < least)) continue;
        if (rough[i]) {
          for (let j = firstPiece[i], k = PIECE * j; j < firstPiece[i + 1]; j++, k += PIECE) {
            const across = piece[k + 9] * (piece[k + 3] * a + piece[k + 4] * b + piece[k + 5] * c), over = piece[k + 10] * (piece[k + 6] * a + piece[k + 7] * b + piece[k + 8] * c);
            const height = (piece[k] - x) * a + (piece[k + 1] - y) * b + (piece[k + 2] - z) * c + Math.sqrt(across * across + over * over);
            if (!(height <= RISE)) least = Math.min(least, toRing(p[0], p[1], p[2], j) - piece[k + 11]);
          }
          continue;
        }
        if (!leads(i)) continue;
        if (!descend(p[0], p[1], p[2], (i + 0.5) / SEEDS)) { least = low; continue; }
        // A search that ends in the closest point has found nothing else, and rough stretches have their own turn.
        if (!landedRough() && Math.abs(X - x) + Math.abs(Y - y) + Math.abs(Z - z) > 1e-3) least = Math.min(least, (p[0] - X) * nx + (p[1] - Y) * ny + (p[2] - Z) * nz);
      }
`);
swap(`/** Angle, as the ring counts it,`, `/** Distance to an oval in space: \`square\` is the squared distance to its middle, x and y are the places along its axes. */
function fromOval(square: number, x: number, y: number, a: number, b: number): number {
  const off = Math.max(0, square - x * x - y * y);
  if (Math.abs(a - b) < 1e-9 * a) return Math.sqrt(off + (Math.sqrt(x * x + y * y) - a) ** 2);
  const f = ovalAngle(x, y, a, b);
  return Math.sqrt(off + (x - a * Math.cos(f)) ** 2 + (y - b * Math.sin(f)) ** 2);
}

/** Angle, as the ring counts it,`);
swap(`import { angle, cross, dist, dot, len, mul, unit }`, `import { angle, cross, dist, dot, len, mul, sub, unit }`);
writeFileSync(file, t);
