// The room a ring keeps free for relief, as plain tables. Built once from the layers' bounds
// (relief.ts), read by the height field (field.ts) and the contact fit (fit.ts).

/** Room for one face of one petal. */
export interface FacePad {
  /**
   * Coefficients of a cubic B-spline over the flat pattern, rows along, columns across. Each one is
   * the layer's bound over the whole stretch the spline can carry it to, so the spline, a weighted
   * mean of them, is nowhere below the relief under it.
   */
  coef: Float64Array;
  /**
   * What the contact fit asks for: the bound around each point of the grid at half its spacing, out to
   * the next points. Between four of them the bilinear mean is still nowhere below the relief.
   */
  room: Float64Array;
  max: number;
}

export interface PetalPad {
  inner: FacePad | null;
  outer: FacePad | null;
}

export interface Pads {
  /** Distance between spline knots, mm. */
  step: number;
  rows: number;
  columns: number;
  /** Signed arc length across at which the first cell begins. */
  from: number;
  /** Further than this from the spine every pad is 0. */
  reachAcross: number;
  petals: PetalPad[];
  /** Share of the facet allowance each face may count towards its relief: all of it when only one of two facing sides has any. */
  sagShare: number;
  /** Most room any two facing faces can ask for. */
  most: number;
  /** At each node: secant of the slope, which turns a distance into a height, and extra spacing the slope alone could ask for. */
  sec: Float64Array;
  slope: Float64Array;
}

const B = new Float64Array(4), C = new Float64Array(4);

function weights(f: number, w: Float64Array): void {
  const g = 1 - f, f2 = f * f, f3 = f2 * f;
  w[0] = (g * g * g) / 6;
  w[1] = (3 * f3 - 6 * f2 + 4) / 6;
  w[2] = (-3 * f3 + 3 * f2 + 3 * f + 1) / 6;
  w[3] = f3 / 6;
}

/** Room at arc length s and signed distance v across. */
export function padAt(pads: Pads, face: FacePad | null, s: number, v: number): number {
  if (!face) return 0;
  const p = s / pads.step, q = (v - pads.from) / pads.step, i = Math.floor(p), j = Math.floor(q);
  if (i < 0 || j < 0 || i + 3 >= pads.rows || j + 3 >= pads.columns) return 0;
  weights(p - i, B);
  weights(q - j, C);
  const c = face.coef;
  let sum = 0;
  for (let a = 0; a < 4; a++) {
    const o = (i + a) * pads.columns + j;
    sum += B[a] * (C[0] * c[o] + C[1] * c[o + 1] + C[2] * c[o + 2] + C[3] * c[o + 3]);
  }
  return sum;
}
