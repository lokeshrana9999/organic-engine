// Rules, seals and walls at every instant between two meshes.
//
// Each is judged on the mesh in the middle of a piece of time, and more strictly than a still: by as much as anything near the
// places in question can shift against each other during the piece. That much is bounded from the control points of the paths, in
// the frame of the one triangle, so a movement that both make together costs nothing. Along the face and square to it are kept
// apart, since a face that slides over a flat one stays as far from it as it was.
//  - must: covered is what `b` covers with the shift taken off the distance allowed, and the shift along the face off the width.
//  - seals: near another surface every surface is drawn in by the shift before the test. A contact that still closes is made of
//    places that lie deeper in the other part than they can move, so they stay in it, and so does the surface they span.
//  - walls: the least thickness less the shift.
//  - never: no middle is needed. One direction in which all control points of the two triangles lie further apart than asked.
// What is not certain is halved. A loss counts only when a mesh on the way shows it; the rest is undecided.
import type { CheckItem, CheckSubject, Issue, Mesh, RuleDeclaration, Vec3 } from '../contract/types.ts';
import { boxesOver, eachPair, type Controls } from './interval-curve.ts';
import { Shift, between, blossom, dotted, middle } from './interval-shift.ts';
import { NEAR_MM, corner, normalOf, prepare, type Prepared } from './prepare.ts';
import { FACING, coverOver, inBox, regionOf, roomBetween, rulesItem, type Tight } from './rules.ts';
import { sealsItem, sealed } from './seal.ts';
import { acrossFrom, wallsItem } from './walls.ts';
import { distance, dot, lerp, scale, sub } from './vec.ts';

/** Shortest piece of time, as a share of the interval, and how often something is judged before it is left undecided. */
const PIECE = 2 ** -10, MOST = 600;
/** Up to this much, mm, a width, a gap or a wall may be proven to less than what is asked. */
const SLACK = 1e-3;
/** How near another surface has to be to count for a contact, mm. What moves further than that in a piece is not certain. */
const NEAR = 0.05;
/** How often the borders of a loss are halved. */
const BORDER = 8;


interface Moment { mesh: Mesh; m: Prepared }
/** Something that is asked for: whether it is certain for a piece of time, and what is wrong with it at an instant. */
interface Asked { parts: string[]; what: string; certain(shift: Shift, at: Moment, a: number, b: number): boolean; wrong(at: Moment): Issue | undefined }

export function checkRules(from: CheckSubject, to: CheckSubject, controls?: Controls): CheckItem {
  try { return judge(from, to, controls); } catch (error) { return { name: 'between-frames', outcome: 'unresolved', measured: {}, issues: [{ code: 'internal-error', message: `The check broke off: ${error instanceof Error ? error.message : String(error)}`, parts: [] }] }; }
}

function judge(from: CheckSubject, to: CheckSubject, controls?: Controls): CheckItem {
  const p = from.mesh.positions, q = to.mesh.positions, { indices } = from.mesh;
  const c = [p, controls?.second ?? p.map((x, i) => x + (q[i] - x) / 3), controls?.third ?? p.map((x, i) => x + (2 * (q[i] - x)) / 3), q];
  const moments = new Map<number, Moment>(), at = (u: number): Moment => {
    let got = moments.get(u);
    if (!got) {
      if (moments.size > 12) moments.clear();
      const mesh = { ...from.mesh, positions: p.map((x, i) => blossom(x, c[1][i], c[2][i], q[i], u, u, u)) };
      moments.set(u, (got = { mesh, m: prepare(mesh) }));
    }
    return got;
  };
  const all = [...mustOf(from), ...neverOf(from, c, at), ...sealsOf(from, c), ...wallsOf(from)], measured: Record<string, number> = { asked: all.length }, lost: Issue[] = [], open: Issue[] = [];
  let pieces = 0;
  for (const one of all) {
    const undecided: [number, number][] = [];
    let left = MOST, found: { issue: Issue; u: number } | undefined, good = 0;
    const go = (a: number, b: number): void => {
      if (found) return;
      const u = (a + b) / 2;
      if (--left < 0) { undecided.push([a, b]); return; }
      pieces++;
      if (one.certain(new Shift(c, indices, a, b), at(u), a, b)) { if (!undecided.length) good = b; return; }
      const issue = one.wrong(at(u));
      if (issue) { found = { issue, u }; return; }
      if (b - a <= PIECE) { undecided.push([a, b]); return; }
      go(a, u);
      go(u, b);
    };
    go(0, 1);
    if (found) {
      // Where it is lost, and where it comes back, as far as looking tells: the frames themselves have been judged.
      const border = (was: number, not: number): number => { for (let i = 0; i < BORDER; i++) { const x = (was + not) / 2; if (one.wrong(at(x))) not = x; else was = x; } return was; };
      const { issue, u } = found, begin = one.wrong(at(good)) ? good : border(good, u), end = one.wrong(at(1)) ? 1 : border(1, u);
      lost.push({ ...issue, message: `Between frames: ${issue.message}`, during: [[begin, end]] });
    } else if (undecided.length) open.push({ code: 'undecided-between-frames', message: `Could not certify between frames: ${one.what}.`, parts: one.parts, during: joined(undecided), hint: 'Leave more room: a contact pressed deeper within 0.02 mm, a larger gap, or a smaller least width. Something that slides far in a short time takes the most.' });
  }
  return { name: 'between-frames', outcome: lost.length ? 'fail' : open.length ? 'unresolved' : 'pass', measured: { ...measured, timePieces: pieces }, issues: [...lost, ...open] };
}
const joined = (list: readonly [number, number][]): [number, number][] => list.reduce<[number, number][]>((out, [a, b]) => { const last = out.at(-1); if (last && last[1] >= a) last[1] = b; else out.push([a, b]); return out; }, []).slice(0, 32);

// ---------------------------------------------------------------- must

const partsOfRule = (subject: CheckSubject, r: RuleDeclaration): string[] => [...new Set([r.a, r.b].flatMap((s) => s.parts ?? s.places!.map((id) => subject.places!.find((x) => x.id === id)!.part)))];
const NOTHING = { data: new Int32Array() } as unknown as Parameters<typeof rulesItem>[2];

function mustOf(subject: CheckSubject): Asked[] {
  return (subject.rules ?? []).filter((r) => r.is === 'must' && !r.during).map((r) => ({
    parts: partsOfRule(subject, r), what: `'${r.b.name}' covers '${r.a.name}' as rule '${r.name}' asks`,
    wrong: ({ mesh, m }) => rulesItem(m, { ...subject, mesh, rules: [r] }, NOTHING, []).item.issues.find((i) => i.code === 'rule-broken'),
    certain(shift, { m }) {
      const [a, b] = [regionOf(m, subject, r.a), regionOf(m, subject, r.b)], own = new Set(b.triangles), cos = Math.cos(((r.facing ?? FACING) * Math.PI) / 180), { indices } = m.mesh;
      const less = new Map<number, number>(), unsure = new Set<number>();
      let slid = 0, strain = 0;
      for (const t of a.triangles) {
        let far = 0;
        const wide = Math.max(NEAR, r.gap ?? 0) + NEAR;
        around(m, t, wide, (u) => {
          if (!own.has(u) || u === t || dot(normalOf(m, t), normalOf(m, u)) > -cos) return;
          if (!shift.facing(t, u, cos)) { unsure.add(t * m.nt + u); return; }
          for (let k = 0; k < 3; k++) { const [x, y] = shift.of(indices[3 * t + k], u); far = Math.max(far, y); if (y < wide) slid = Math.max(slid, x); }
        });
        less.set(t, far);
        if (far < wide) for (const k of [1, 2]) { const [x, y] = shift.of(indices[3 * t + k], t); strain = Math.max(strain, (4 * Math.hypot(x, y)) / heightOf(m, t)); }
      }
      if (!(slid < 1e3) || !(strain < 0.5)) return false;
      const got = coverOver(m, subject, r, { less, unsure } satisfies Tight), kept = got.pieces.reduce((sum, x) => sum + Math.max(0, x.mm2 * (1 - 2 * strain) - x.round * slid), 0);
      if (!(kept > 0) || (r.area !== undefined && kept < r.area - SLACK)) return false;
      return r.width === undefined || (!!got.cover.least && got.cover.least.mm * (1 - strain) - 2 * slid >= r.width - SLACK);
    },
  }));
}
const heightOf = (m: Prepared, t: number): number => (2 * m.area[t]) / Math.max(...[0, 1, 2].map((k) => distance(corner(m, t, k), corner(m, t, (k + 1) % 3))));
const around = (m: Prepared, t: number, wide: number, take: (u: number) => void): void => inBox(m.tree(), [0, 1, 2].map((k) => m.boxes[6 * t + k] - wide) as unknown as Vec3, [0, 1, 2].map((k) => m.boxes[6 * t + 3 + k] + wide) as unknown as Vec3, take);

// ---------------------------------------------------------------- seals

function sealsOf(subject: CheckSubject, c: readonly Float64Array[]): Asked[] {
  return (subject.seals ?? []).filter((s) => !s.during).map((s) => {
    const own = { ...subject, seals: [s] }, rule = subject.rules!.find((r) => r.name === s.rule)!;
    return {
      parts: partsOfRule(subject, rule), what: `seal '${s.name}' stays closed`,
      wrong: ({ mesh, m }) => sealsItem(m, { ...own, mesh }).item.issues.find((i) => i.code === 'seal-leaks'),
      certain(shift, { m }, a, b) {
        if (![s.from, s.to].every((p) => staysOff(c, m.mesh.indices, p, a, b))) return false;
        const { tp, mesh: { indices } } = m, less = new Float64Array(m.P.length), bends = new Map<number, number>();
        /** How steeply the surface about a triangle turns away from it. A shift along it brings a point that much nearer to the surface, and never more than the shift itself. */
        const steep = (t: number): number => {
          let had = bends.get(t);
          if (had === undefined) {
            let least = 1;
            for (let k = 0; k < 3; k++) for (let i = m.fanStart[tp[3 * t + k]]; i < m.fanStart[tp[3 * t + k] + 1]; i++) if (!m.degenerate[m.fan[i]]) least = Math.min(least, dot(normalOf(m, t), normalOf(m, m.fan[i])));
            bends.set(t, (had = least > 0.71 ? Math.sqrt(1 - least * least) / least : 1));
          }
          return had;
        };
        const moved = (t: number, u: number): number => { let [x, y] = [0, 0]; for (let k = 0; k < 3; k++) { const [p, q] = shift.of(indices[3 * t + k], u); x = Math.max(x, p); y = Math.max(y, q); } return y + x * steep(u); };
        for (let t = 0; t < m.nt; t++) if (!m.degenerate[t]) around(m, t, NEAR, (u) => {
          if (u <= t || m.degenerate[u] || [0, 1, 2].some((k) => [0, 1, 2].some((l) => tp[3 * t + k] === tp[3 * u + l]))) return;
          if (distance(...nearest(m, t, u)) > NEAR) return;
          const by = Math.min(NEAR, moved(t, u), moved(u, t));
          for (const x of [t, u]) for (let k = 0; k < 3; k++) less[tp[3 * x + k]] = Math.max(less[tp[3 * x + k]], by);
        });
        return sealed(m, [s], less);
      },
    };
  });
}
const nearest = (m: Prepared, t: number, u: number): [Vec3, Vec3] => { const [a, b] = [t, u].map((x) => [0, 1, 2].map((k) => corner(m, x, k))); return [[0, 0, 0], between(a, b)]; };

/** Whether no triangle comes to a place that stands still. */
function staysOff(c: readonly Float64Array[], indices: Uint32Array, p: Vec3, a: number, b: number): boolean {
  const boxes = boxesOver(c, indices, a, b, NEAR_MM), shift = new Shift(c, indices, a, b);
  for (let t = 0; t < indices.length / 3; t++) {
    if ([0, 1, 2].some((k) => boxes[6 * t + k] > p[k] || boxes[6 * t + 3 + k] < p[k])) continue;
    const ways = [0, 1, 2].map((k) => shift.way(indices[3 * t + k])), d = between([p, p, p], ways.map(middle));
    if (!ways.every((w) => w.every((x) => dot(sub(x, p), d) > 0))) return false;
  }
  return true;
}

// ---------------------------------------------------------------- never

function neverOf(subject: CheckSubject, c: readonly Float64Array[], at: (u: number) => Moment): Asked[] {
  return (subject.rules ?? []).filter((r) => r.is === 'never' && !r.during).map((r) => {
    const gap = Math.max(NEAR_MM, (r.gap ?? 0) - SLACK), sides = [r.a, r.b].map((s) => regionOf(at(0).m, subject, s));
    /** Pairs that are not certain yet, by the piece of time they were looked at in. */
    const waiting = new Map<string, [number, number][]>(), key = (a: number, b: number): string => `${a} ${b}`;
    const start = (a: number, b: number): [number, number][] => {
      const list = [...new Set(sides.flatMap((s) => s.triangles))], [one, two] = sides.map((s) => new Set(s.triangles)), own = Uint32Array.from(list.flatMap((t) => [...at(0).mesh.indices.subarray(3 * t, 3 * t + 3)])), out: [number, number][] = [];
      eachPair(boxesOver(c, own, a, b, gap / 2 + NEAR_MM), (i, j) => { const [t, u] = [list[i], list[j]]; if (one.has(t) && two.has(u)) out.push([t, u]); else if (one.has(u) && two.has(t)) out.push([u, t]); });
      return out;
    };
    return {
      parts: partsOfRule(subject, r), what: `'${r.a.name}' and '${r.b.name}' stay apart as rule '${r.name}' asks`,
      wrong: ({ mesh, m }) => rulesItem(m, { ...subject, mesh, rules: [r] }, NOTHING, []).item.issues.find((i) => i.code === 'rule-broken'),
      certain(shift, { m }, a, b) {
        // The two halves of a piece look only at what the whole left open. The first piece looks at all, cut finer in time.
        const size = b - a, whole = [2 * Math.floor(a / size / 2) * size, 2 * Math.floor(a / size / 2) * size + 2 * size], pairs = a === 0 && b === 1 ? start(a, b) : waiting.get(key(whole[0], whole[1])) ?? start(a, b), left: [number, number][] = [];
        const room = roomBetween(m);
        for (const [t, u] of pairs) {
          const [x, y] = [t, u].map((s) => [0, 1, 2].map((k) => corner(m, s, k))), d = between(x, y), far = Math.hypot(...d);
          if (far > 0) {
            const n = scale(d, 1 / far), ends = [t, u].map((s) => [0, 1, 2].flatMap((k) => shift.way(m.mesh.indices[3 * s + k]).map((p) => dot(p, n))));
            if (Math.min(...ends[1]) - Math.max(...ends[0]) >= gap) continue;
          }
          if (!sides.some((s) => s.partly.size) || (reaches(sides[0], t) && reaches(sides[1], u))) if (room(t, u)) left.push([t, u]);
        }
        waiting.set(key(a, b), left);
        return !left.length;
      },
    };
  });
}
const reaches = (s: ReturnType<typeof regionOf>, t: number): boolean => !s.partly.has(t) || s.has(t, [1 / 3, 1 / 3, 1 / 3]) || ([[1, 0, 0], [0, 1, 0], [0, 0, 1]] as const).some((w) => s.has(t, w));

// ---------------------------------------------------------------- walls

function wallsOf(subject: CheckSubject): Asked[] {
  return (subject.walls ?? []).map((w) => {
    const own = { ...subject, walls: [w] };
    return {
      parts: [w.part], what: `'${w.part}' keeps its wall`,
      wrong: ({ mesh, m }) => wallsItem(m, { ...own, mesh }).issues.find((i) => i.code !== 'no-pairs'),
      certain(shift, { m }) {
        const find = acrossFrom(m, m.partIndex.get(w.part)!), { positions } = m.mesh, place = (v: number): Vec3 => [positions[3 * v], positions[3 * v + 1], positions[3 * v + 2]];
        for (let i = 0; i < w.at.length; i++) {
          const v = w.at[i], p = place(v), other = find(p, w.across[i], w.uv[2 * i], w.uv[2 * i + 1]);
          if (other && distance(p, other.nearest) - Math.hypot(...shift.of(v, other.on)) < w.keep * w.mm[i] - SLACK) return false;
        }
        for (let i = 0; i < w.radius.length; i++) {
          const [p, x, y] = [0, 1, 2].map((k) => shift.way(w.rim[3 * i + k])), r = p.map((o, k): Vec3 => sub(o, lerp(x[k], y[k], 0.5)));
          if (Math.sqrt(Math.max(0, Math.min(...dotted(r, r)))) < w.keep * w.radius[i] - SLACK) return false;
        }
        return true;
      },
    };
  });
}
