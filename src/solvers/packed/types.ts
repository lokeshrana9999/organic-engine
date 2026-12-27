// Shapes of the pack solver's own data. The request format is the prototype's, unchanged.
import type { Skin } from './clearance.ts';
import type { Pads } from './pads.ts';
import type { Profile } from './profile.ts';

export type Easing = 'linear' | 'smooth' | 'easeIn' | 'easeOut';

export interface Schedule {
  start: number;
  duration: number;
  easing: Easing;
}

/** One whorl of sheets or leaves. Angles in degrees, lengths in mm. */
export interface RingRequest {
  id: string;
  count: number;
  radius: number;
  angularOffset: number;
  attachAngle: number;
  /** +1: each sheet lies over the next counter-clockwise one; -1: under it; 0: no overlap. */
  overlapDirection: 1 | 0 | -1;
  petal: { length: number; width: number; thickness: number; baseWidth: number; attachLength: number; taper: number; /** The outline instead of the formula: half widths as shares of the largest, at even steps from base to tip. `baseWidth` must agree with it. */ widths?: readonly number[] };
  closed: { bellyRadius: number; bellyPosition: number; tipRadius: number; cup: number; edgeRoll: number };
  open: { angle: number; recurve: number; recurveStart: number; cup: number; edgeRoll: number };
  schedule: Schedule;
}

export interface SheetEdit {
  lengthScale?: number;
  widthScale?: number;
  thickness?: number;
  sideBias?: number;
  cup?: number;
  edgeRoll?: number;
  tipCurl?: number;
  hold?: number;
  azimuthShift?: number;
}

export interface OrderException {
  above: string;
  below: string;
  sMin: number;
  sMax: number;
}

/** Rings run from the outermost to the innermost. A part is called ring id + 'P' + index. */
export interface PackedRequest {
  version: 1;
  units: 'mm';
  name: string;
  base: { radiusX: number; radiusY: number; height: number };
  clearance: number;
  resolution: { along: number; across: number; rim: number; strip: number };
  apexLean: { amount: number; direction: number };
  rings: RingRequest[];
  petals: Record<string, SheetEdit>;
  orderExceptions: OrderException[];
  fit: { enabled: boolean; maxOffset: number; iterations: number };
  opening: number;
}

/** A sheet's fixed data; angles in radians. */
export interface RingSheet {
  id: string;
  i: number;
  L: number;
  W: number;
  t: number;
  bias: number;
  baseW: number;
  widths?: readonly number[];
  taper: number;
  cup: number;
  roll: number;
  curl: number;
  hold: number;
  phi: number;
  phiNominal: number;
  /** Azimuth at which the sheet sits at height 0 of the shared spiral. */
  c: number;
}

export interface ProfilePoint {
  R: number;
  Z: number;
  st: number;
  ct: number;
  kap: number;
}

/** Everything the height field needs at one arc length. */
export interface Row {
  s: number; lift: number; R: number; Z: number; Nr: number; Nz: number; k0: number; kR: number; ramp: number; room: number; gap: number;
  /** Part of the spacing that is there only because the solver's own coarse facets cut corners. */
  sag: number;
  Dc: Float64Array; Ec: Float64Array; dOn: boolean; eOn: boolean;
  wL: Float64Array; wR: Float64Array; cL: Float64Array; cR: Float64Array;
  rL: Float64Array; rR: Float64Array; cu: Float64Array; out: Float64Array; act: Uint8Array; any: boolean;
  nAct: number; list: Int32Array; span: Float64Array;
  pr: ProfilePoint;
  owner?: Ring | null;
}

export interface Lean {
  amount: number;
  cx: number;
  cy: number;
  z0: number;
  z1: number;
}

export interface Swap {
  sMin: number;
  sMax: number;
  L: number;
}

/** The largest demand seen, and between whom. */
export interface Demand {
  amount: number;
  inner?: string;
  outer?: string;
  ring?: Ring;
  at?: number;
  s?: number;
  expected?: number;
  observed?: number;
}

export interface ProfileError {
  what: string;
  reachable: number[];
  requested: number;
}

export interface Ring {
  index: number; id: string; g: RingRequest; n: number; petals: RingSheet[]; rx: number; ry: number; rm: number;
  NR: number; NC: number; half: number; along: number; across: number; strip: number; a: number;
  dir: number; total: number; clearance: number; sMax: number; maxL: number; minL: number; maxW: number; z0: number; ovalSec: number;
  tMax: number;
  /** Gap the finished faces have to keep. `clearance`, on which the spacing is built, is wider when relief gets the same room everywhere. */
  asked: number;
  profileError: ProfileError | null;
  profile: Profile;
  thetaClosed: (s: number) => number;
  pitchOpen: Float64Array;
  wrap: Float64Array;
  rowStep: Float64Array;
  /** Material place of each node: signed arc length across, and arc length along per row. */
  rest: Float64Array;
  srow: Float64Array;
  EXT: number; extI: Int32Array; extPhi: Float64Array; extC: Float64Array;
  swaps: Map<number, Swap> | null;
  sig: Float64Array; gapRow: Float64Array; k0Row: Float64Array; nrRow: Float64Array;
  phi: Float64Array; h: Float64Array; own: Float64Array; pin: Float64Array; alone: Float64Array; S: Float64Array;
  rho: Float64Array; z: Float64Array; x: Float64Array; y: Float64Array; nrm: Float64Array;
  D: Float64Array; E: Float64Array; D2: Float64Array; E2: Float64Array; add: Float64Array; dOn: boolean; eOn: boolean;
  row: Row; row2: Row;
  lo: Float64Array; hi: Float64Array; p: number; cupA: Float64Array; rollA: Float64Array; curlA: Float64Array; shaped: boolean;
  lean: Lean; fit: boolean; give: number;
  demand: Demand; root: Demand;
  /** Room asked for by detail layers. Null when no layer raises anything, and then nothing below differs from the prototype. */
  pads: Pads | null;
  /** Samples for measuring real gaps; there for every ring as soon as any ring of the pack has pads. */
  skins: Skin[] | null;
  /** The largest shortfall that measuring found and the fit could not mend, against its own sheets and all rings inside it. */
  tight: Demand;
}

export interface Seed {
  kind: 'D' | 'E';
  s: number;
  phi: number;
  value: number;
}

export interface Found {
  core: { amount: number; id?: string; s?: number; need?: number; have?: number };
  left: Demand;
  passes: number;
  converged: boolean;
  /** The displacement passed its budget, so the fit was given up there and the pose is unfinished. */
  stopped: boolean;
}

export interface Crossing {
  triA: number;
  triB: number;
  point: [number, number, number];
  a: string;
  b: string;
  s: number;
}
