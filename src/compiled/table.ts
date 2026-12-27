// Functions of one number as numbers: a short Chebyshev row for each stretch, close enough together that rounding is all that is
// left. So the compiled library can read any profile, spine or route without knowing how it was made.

/** Terms of a row, as DEGREE in native/src/math.rs. */
const TERMS = 9;
/** Largest miss, as a share of the size of the value it is about, and the shortest stretch that is still halved, as a share of the whole. */
const MISS = 1e-13, SHORTEST = 1e-12;
/** More stretches than this say that a function is not smooth enough for it. */
const MOST = 6000;
const ANGLES = Array.from({ length: TERMS }, (_, i) => (Math.PI * (i + 0.5)) / TERMS), NODES = ANGLES.map(Math.cos);
/** Share of the value at each node in each term. */
const WEIGHTS = Array.from({ length: TERMS }, (_, k) => ANGLES.map((a) => (Math.cos(k * a) * (k ? 2 : 1)) / TERMS));
/** Places between the nodes where a row is held against the function. */
const CHECKS = [-0.99, -0.55, 0.1, 0.75].map((x) => { const terms = [1, x]; while (terms.length < TERMS) terms.push(2 * x * terms.at(-1)! - terms.at(-2)!); return { x, terms }; });

/** The numbers of a table, as native/src/read.rs reads them, or undefined where the function is too rough. `exact`: places to keep as they are. */
export function tableOf(make: (x: number) => ArrayLike<number>, places: readonly number[], exact: readonly number[] = []): number[] | undefined {
  const at = [...new Set(places)].sort((a, b) => a - b), whole = at[at.length - 1] - at[0], wide = make(at[0]).length, size = new Float64Array(wide);
  const cuts = [at[0]], rows: number[] = [];
  for (const x of at) grow(make(x), size);
  const put = (a: number, b: number): boolean => {
    const mid = (a + b) / 2, half = (b - a) / 2, seen = NODES.map((x) => make(mid + half * x)), row = new Float64Array(TERMS * wide);
    for (const y of seen) grow(y, size);
    for (let k = 0; k < TERMS; k++) for (let i = 0; i < TERMS; i++) { const w = WEIGHTS[k][i], y = seen[i]; for (let d = 0; d < wide; d++) row[k * wide + d] += w * y[d]; }
    if (b - a > SHORTEST * whole && CHECKS.some(({ x, terms }) => {
      const y = make(mid + half * x);
      for (let d = 0; d < wide; d++) { let sum = 0; for (let k = 0; k < TERMS; k++) sum += terms[k] * row[k * wide + d]; if (!(Math.abs(sum - y[d]) <= MISS * size[d] + 1e-15)) return true; }
      return false;
    })) return cuts.length < MOST && put(a, mid) && put(mid, b);
    cuts.push(b);
    for (const x of row) { if (!Number.isFinite(x)) return false; rows.push(x); }
    return true;
  };
  for (let i = 1; i < at.length; i++) if (at[i] > at[i - 1] && !put(at[i - 1], at[i])) return undefined;
  return [wide, cuts.length, ...cuts, rows.length].concat(rows, [exact.length], exact.flatMap((x) => [x, ...Array.from(make(x))]));
}
function grow(y: ArrayLike<number>, size: Float64Array): void { for (let d = 0; d < size.length; d++) size[d] = Math.max(size[d], Math.abs(y[d])); }
