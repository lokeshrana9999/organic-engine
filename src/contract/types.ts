// The one language shared by solvers, checker, store, tools and viewer.
// Types and plain data only: no geometry code lives here, so the checker can import
// this file without depending on any solver (plan step 4).
//
// Units: float64, millimetres, right-handed, +Z up. Angles in radians unless a name says Deg.

export type Vec3 = readonly [number, number, number];
export type Vec2 = readonly [number, number];

/** What a solver or a job may claim about its own work. 'ok' never means "valid": only the checker says that. */
export type Status = 'ok' | 'infeasible' | 'numerical-failure' | 'unverified' | 'invalid-input';

/** A reason something was refused or found broken, precise enough for an agent to act on. */
export interface Issue {
  /** Stable kebab-case code, e.g. 'self-crossing'. */
  code: string;
  message: string;
  /** Names of the parts involved, in the recipe's own words. */
  parts: string[];
  /** Where, in model space. */
  at?: Vec3;
  /** How much was found, and the limit it broke, in `unit`. */
  observed?: number;
  limit?: number;
  unit?: 'mm' | 'deg' | 'mm3' | 'count' | 'ratio' | 's';
  /** Triangle ids that show the fault, at most 32. */
  witnesses?: number[];
  hint?: string;
}

// ---------------------------------------------------------------- addresses

/** A named place on a part's surface. Survives edits, poses and changes of mesh density. */
export interface Address {
  part: string;
  chart: string;
  /** 0..1 on both axes. On a periodic axis 0 and 1 are the same place. */
  u: number;
  v: number;
}

export interface Chart {
  id: string;
  /** Whether u and v wrap around. */
  periodic: readonly [boolean, boolean];
  /** Rest length in mm along u and v, measured through the chart's middle. */
  restSize: Vec2;
}

/** The exact surface at one address. */
export interface SurfacePoint {
  point: Vec3;
  /** Unit, pointing out of the part. */
  normal: Vec3;
  /** Derivatives of the point by u and v (not normalised). */
  du: Vec3;
  dv: Vec3;
  /** Principal curvatures in 1/mm. Positive bends towards the normal (concave seen from outside). */
  curvature: Vec2;
}

/** sheet: thin leaf or petal, exported as a closed thin shell. tube: stem, limb. bulk: body, pad. */
export type CarrierKind = 'sheet' | 'tube' | 'bulk';

/** A shape with addresses. Evaluation is exact: it never depends on a mesh. */
export interface Carrier {
  part: string;
  kind: CarrierKind;
  charts: readonly Chart[];
  /** Undefined only for an address the part does not have. */
  evaluate(chart: string, u: number, v: number): SurfacePoint;
  /** 1 = may not move, falling smoothly to 0. */
  held(chart: string, u: number, v: number): number;
  /** Mesh with edges of about `edge` mm. The same input gives the same bytes. */
  tessellate(edge: number): Mesh;
}

// ---------------------------------------------------------------- detail

export interface Region {
  chart: string;
  u: Vec2;
  v: Vec2;
}

/** Relief added along the normal. Its bound is told to the contact solver before anything is packed. */
export interface DetailLayer {
  id: string;
  part: string;
  height(chart: string, u: number, v: number): { h: number; slope: Vec2 };
  /** Never less than the largest |h| inside the region. */
  bound(region: Region): number;
  /** Smallest feature size in mm. Drives refinement. */
  wavelength: number;
}

// ---------------------------------------------------------------- contact

/** What a contact solver may ask of any neighbour. */
export interface Obstacle {
  part: string;
  /** Signed distance in mm: positive outside, negative inside. */
  clearance(p: Vec3): number;
  /** Closest surface point with its outward normal and curvature. */
  foot(p: Vec3): { point: Vec3; normal: Vec3; curvature: Vec2 };
  /** Margin in mm needed so two faceted meshes do not interleave. */
  facetError: number;
}

/** Two parts that are meant to touch. Anything undeclared must stay apart. */
export interface ContactDeclaration {
  a: string;
  b: string;
}

/** Two parts that are meant to be one surface. */
export interface JoinDeclaration {
  a: string;
  b: string;
  /** Local radius at the join in mm. The blend band may reach at most this far on each side (D31). */
  radius: number;
}

// ---------------------------------------------------------------- mesh

/** Chart index meaning "blended surface, belongs to no chart". */
export const NO_CHART = 0xffff;

export interface PartInfo {
  name: string;
  kind: CarrierKind;
  charts: readonly Chart[];
  /** The mesh of this part, together with everything it is joined to, must enclose a volume. */
  closed: boolean;
}

/**
 * One indexed triangle mesh for a whole asset. Counter-clockwise seen from outside.
 * Joined parts share vertices; parts that only touch do not.
 */
export interface Mesh {
  units: 'mm';
  parts: readonly PartInfo[];
  positions: Float64Array;
  indices: Uint32Array;
  /** Part index for each triangle. */
  trianglePart: Uint16Array;
  /** Part and chart index for each vertex. On a seam between parts, the vertex names one of them. */
  vertexPart: Uint16Array;
  vertexChart: Uint16Array;
  /** u,v for each vertex. Ignored where the chart is NO_CHART. A periodic seam may use duplicate vertices. */
  uv: Float64Array;
  /** Vertices at the same place that are one point of the surface share this id (uv seams). */
  pointId: Uint32Array;
  /** Outward unit normal of the exact surface at each vertex, before relief. */
  surfaceNormals: Float64Array;
  /** Relief height applied at each vertex, mm along the surface normal. */
  relief: Float64Array;
  /** Largest curvature bending towards the relief side, 1/mm, at least 0. relief * bend < 1 or it folds. */
  bend: Float64Array;
}

// ---------------------------------------------------------------- checker

/** Limits for a finished asset (D16). */
export interface Caps {
  triangles: number;
  bones: number;
  textureSize: number;
}

export const PLANT_CAPS: Caps = { triangles: 30_000, bones: 75, textureSize: 2048 };
export const CREATURE_CAPS: Caps = { triangles: 50_000, bones: 75, textureSize: 2048 };

/** Pass marks from D31 and D33. */
export const MARKS = {
  /** Deepest overlap of a declared contact that still counts as resting, mm. */
  restingDepth: 0.02,
  /** Largest change of tangent across a join, degrees, after curvature is accounted for. */
  joinAngleDeg: 5,
  /** Reach of a blend band on each side of a join, in local radii. */
  bandRadii: 1,
  /** Largest distance between a vertex and the point its address names, mm. */
  addressError: 0.05,
  /** Share of the surface outside blend bands whose address must be recovered. */
  addressShare: 0.95,
  /** Movement below which a part counts as unmoved, mm. */
  unmoved: 1e-6,
  /** Bone motion against exact motion, as a share of the part's length. */
  boneError: 0.01,
} as const;

/** Everything the checker is given. Plain data plus one lookup; no solver objects. */
export interface CheckSubject {
  mesh: Mesh;
  contacts: readonly ContactDeclaration[];
  joins: readonly JoinDeclaration[];
  /** Set when the asset is marked finished. */
  caps?: Caps;
  bones?: number;
  /** The surface point an address names, relief included. Without it, addresses are only range-checked. */
  resolve?: (part: string, chart: string, u: number, v: number) => Vec3 | undefined;
}

export interface CheckItem {
  /** 'topology' | 'self-crossing' | 'fold' | 'penetration' | 'join' | 'address' | 'caps' | 'interval' */
  name: string;
  /** 'unresolved' = could not decide. It never counts as a pass. */
  outcome: 'pass' | 'fail' | 'unresolved' | 'skipped';
  /** Named numbers with units in the key, e.g. { deepestMm: 0.004 }. */
  measured: Record<string, number>;
  issues: Issue[];
}

export interface ContactFinding {
  a: string;
  b: string;
  state: 'apart' | 'resting' | 'fault';
  declared: boolean;
  /** Overlap in mm; 0 when apart. */
  depth: number;
}

export interface CheckReport {
  /** True only when every item is 'pass' or 'skipped'. */
  valid: boolean;
  items: CheckItem[];
  contacts: ContactFinding[];
  /** Hash of the mesh bytes and declarations this verdict belongs to. */
  subjectHash: string;
  ms: number;
}
