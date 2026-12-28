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
  /** Stretches of time it holds for: seconds of a clip, or shares of a single interval. */
  during?: [number, number][];
  /** More numbers by name, where one is not enough to say what was found. */
  numbers?: Readonly<Record<string, number>>;
  hint?: string;
}

/** What a builder returns instead of a result: every reason there is none. */
export interface Refusal {
  status: Exclude<Status, 'ok' | 'unverified'>;
  issues: Issue[];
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
  /** The faces of a hole in the part start with its name: 'hole:side' is its wall, 'hole:rim' and 'hole:rim-far' its roundings, only the first where it stops inside, with v from 0 on the part to 1 on the wall. */
  id: string;
  /** Whether u and v wrap around. */
  periodic: readonly [boolean, boolean];
  /** Rest length in mm along u and v, measured through the chart's middle. */
  restSize: Vec2;
  /** On the wall of a hole that stops inside its part: v up to which it is the floor and the rounding beside that. The wall itself begins there. */
  floor?: number;
}

/** The exact surface at one address. */
export interface SurfacePoint {
  point: Vec3;
  /** Unit, pointing out of the part. */
  normal: Vec3;
  /**
   * Derivatives of the point by u and v (not normalised). They may vanish or line up at single
   * places, such as the pole of a tube, and du x dv may point into the part. Use `normal` for facing.
   */
  du: Vec3;
  dv: Vec3;
  /** Principal curvatures in 1/mm, the larger number first. Positive bends towards the normal (concave seen from outside). */
  curvature: Vec2;
}

/** A number that depends on u and v: its value, its slopes by u and v, and its second derivatives uu, uv and vv. */
export type Jet2 = readonly [number, number, number, number, number, number];

/** Where an address lies on a shape at rest, before it is bent. The same on both faces of a sheet, whose rim belongs to its outline. */
export interface RestPoint {
  /** Share of the length: 0 at the start, 1 at the end. End caps reach beyond both. */
  along: Jet2;
  /** On a sheet: mm from the middle line, above 0 towards u = 0. Otherwise the share of the turn around, which is u. */
  across: Jet2;
  /**
   * On a sheet: distance in mm from the outline, a smooth lesser of the way along the row and the way along the length, so
   * smooth across the middle line and never more than half the width of the row. Otherwise the way along to the nearer end,
   * which has a crease halfway and is below 0 on the end caps.
   */
  edge: Jet2;
}

/** A shape at rest: what "along", "across" and "from the edge" mean on it. */
export interface RestShape {
  part: string;
  sheet: boolean;
  /** Its faces meet its sides in an edge with two normals, so nothing can be raised across that edge. */
  sharp?: true;
  /** A hollow shape: which of its ends are open. Its faces run along together, and the edge counts from the nearer end. */
  open?: { start: boolean; end: boolean };
  /** A ring: its length runs on from 1 into 0, and it has no ends. The edge is its whole length away everywhere. */
  round?: boolean;
  /** Length of the middle line, mm. */
  length: number;
  /** Largest half width of a sheet, or the length once around any other shape, mm. */
  wide: number;
  at(chart: string, u: number, v: number): RestPoint;
}

/** sheet: thin leaf or petal, exported as a closed thin shell. tube: stem, limb. bulk: body, pad. */
export type CarrierKind = 'sheet' | 'tube' | 'bulk';

/** A shape with addresses. Evaluation is exact: it never depends on a mesh. */
export interface Carrier {
  part: string;
  kind: CarrierKind;
  charts: readonly Chart[];
  /** Throws an error with an `issue: Issue` for an address the part does not have. So does `held`. */
  evaluate(chart: string, u: number, v: number): SurfacePoint;
  /** 1 = may not move, falling smoothly to 0. */
  held(chart: string, u: number, v: number): number;
  /**
   * Mesh with edges of about `edge` mm. The same input gives the same bytes. Another pose may get
   * other triangles; to move a mesh without changing its triangles, look its addresses up again.
   * Edges are shorter in `fine` places where the kind of shape can do that; others leave it out.
   */
  tessellate(edge: number, fine?: readonly FineZone[]): Mesh;
  /** Left out by shapes that cannot say. */
  rest?: RestShape;
  /** Its mesh has edges of one length everywhere: it knows nothing of `fine`. */
  even?: true;
}

/** A place that needs a finer mesh than the rest, such as where another part grows out. Edges get longer again beyond `reach`. */
export interface FineZone {
  at: Vec3;
  reach: number;
  edge: number;
  /** Longest edge across the rim of a sheet, mm, all the way round. Left out, the rim goes by the edge of the whole. */
  rim?: number;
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
  /** For a layer made of several named effects: their names, and which of them raises or sinks most at a place. */
  names?: readonly string[];
  most?(chart: string, u: number, v: number): string;
  /** The same height before anything keeps it off places such as joins. */
  asked?(chart: string, u: number, v: number): { h: number };
  /** Lines or stamps that want a finer mesh than the rest: the edge length wanted at an address (Infinity for any), how far apart to look for them, mm, and the narrowest of them. */
  finer?: { edgeAt(chart: string, u: number, v: number): number; probe: number; narrowest: { name: string; width: number; edges: number } };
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

/**
 * Two different parts that are allowed to touch. Anything undeclared must stay apart. A declared
 * pair that does not touch is fine.
 */
export interface ContactDeclaration {
  a: string;
  b: string;
}

/** A named place on the surface of one part, as outlines in u and v of its charts. */
export interface PlaceArea {
  id: string;
  part: string;
  /** Closed polygons; what lies on their border belongs to them. No outline: the whole chart. */
  areas: readonly { chart: string; outline?: readonly Vec2[] }[];
}

/** Two places of one part, by their ids, that may rest on each other. The rest of the part still may not touch itself. */
export interface TouchDeclaration {
  a: string;
  b: string;
}

/** One side of a chart, from one address to another in a straight line of u and v. */
export interface ChartSide { chart: string; from: Vec2; to: Vec2 }
/** Two charts of one part that meet along a named curve: `from` of one lies at `from` of the other. */
export interface SharedEdge {
  part: string;
  name: string;
  a: ChartSide;
  b: ChartSide;
  /** The surface runs on without a crease. Otherwise it may have one, and need not. */
  smooth: boolean;
}

/** Two parts that are meant to be one surface. */
export interface JoinDeclaration {
  a: string;
  b: string;
  /** Local radius at the join in mm. The blend band may reach at most this far on each side (D31). */
  radius: number;
}

// ---------------------------------------------------------------- mesh

/** Chart index meaning "blended surface, belongs to no chart". Only a part named in a join may use it. */
export const NO_CHART = 0xffff;

/** No coordinate may exceed this, 10 km. Past it, rounding nears the smallest distances the checker judges. */
export const MAX_COORDINATE_MM = 1e7;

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
  /**
   * Largest curvature bending towards the side the relief goes to, 1/mm, at least 0. Outwards where
   * relief is 0. |relief| * bend < 1 or it folds.
   */
  bend: Float64Array;
}

// ---------------------------------------------------------------- checker

/** Limits for a finished asset (D16). */
export interface Caps {
  triangles: number;
  bones: number;
  /** Longest side of any texture, pixels. */
  textureSize: number;
}

/** What a finished asset is held to when it names no limits of its own. */
export const DEFAULT_CAPS: Caps = { triangles: 30_000, bones: 75, textureSize: 2048 };
/** The same for the two kinds of asset that older recipes name. */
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
  /** Largest distance between a vertex and the point its address names for it to count as recovered, mm. */
  addressError: 0.05,
  /** Share of the surface outside blend bands, by area, whose address must be recovered. */
  addressShare: 0.95,
  /** Movement below which a part counts as unmoved, mm. */
  unmoved: 1e-6,
  /** Bone motion against exact motion, as a share of the part's length. */
  boneError: 0.01,
} as const;

/** One side of a rule: named places by their ids, or whole parts of the mesh. */
export interface RuleSide { /** What the recipe calls it. */ name: string; places?: readonly string[]; parts?: readonly string[] }
/** What two places, or whole parts, may, must and must not do. Lengths in mm. */
export interface RuleDeclaration {
  name: string;
  is: 'never' | 'may' | 'must';
  a: RuleSide;
  b: RuleSide;
  /** never: the least room between them. must: how far off `b` may lie and still cover `a`. */
  gap?: number;
  /** must: least width of what is covered, everywhere along `a`, and least area of it in mm2. */
  width?: number;
  area?: number;
  /** must: how far the two faces may be from facing each other squarely, degrees. */
  facing?: number;
  /** The two parts may rest on each other because of this rule alone, so only between these places. */
  only?: true;
  /** Asked for in this stretch of a clip only, and not here: a must counts as may, and a never not at all. */
  during?: During;
}

/** A stretch of a clip, s. */
export interface During { clip: string; from: number; to: number }
/** Two places in free space that the contact of a rule has to keep apart. With `during`, not here. */
export interface SealDeclaration { name: string; rule: string; from: Vec3; to: Vec3; during?: During }

/** Triangles of a part that hang together and are larger than was asked for, and how far they may lie off the shape at most, mm. */
export interface CoarsePlace { part: string; triangles: Uint32Array; at: Vec3; mm: number }

/** Everything the checker is given. Plain data plus one lookup; no solver objects. */
/** The inside of a hollow part. */
export interface PassageDeclaration {
  part: string;
  /** Charts of its inside and its outside. */
  inner: string;
  outer: string;
  /** Wall that has to be left everywhere, mm. */
  least?: number;
  /** The middle of the inside from one end to the other, where it has to be a way through. */
  line?: readonly Vec3[];
  /** Whether its first and its last stretch lie outside already, beyond an open end. */
  out?: readonly [boolean, boolean];
  /** Openings from the inside to the outside, holes through its wall included. */
  openings: number;
  /** It stops inside the part, with one way in: the first stretch of the line. */
  blind?: true;
  /** Charts of holes through its wall. A cut that meets one shows no whole outline, and needn't. */
  holes?: readonly string[];
}

/** The wall between two faces of a part, wherever they were bent. */
export interface WallDeclaration {
  part: string;
  /** Least share of the thickness asked for that has to be left, above 0 and at most 1. */
  keep: number;
  /** Vertices of either face, and for each the chart across from it, the address there, u and v, and the thickness asked for, mm. */
  at: Uint32Array;
  across: Uint16Array;
  uv: Float64Array;
  mm: Float64Array;
  /** Vertices of rounded rims, each with the two on the edges of both faces beside it, and the radius asked for there, mm. */
  rim: Uint32Array;
  radius: Float64Array;
}

/** The shape a part had before anything pulled at it, and what of it may change. Shares of 1, all optional. */
export interface MaterialDeclaration {
  part: string;
  /** How much longer or thicker, and how much shorter or thinner, any place may have become. */
  stretch?: number;
  squeeze?: number;
  /** How far the whole area and the whole volume may have drifted. */
  area?: number;
  volume?: number;
  /** Vertices with their places at rest, mm, and the chart across the wall from each: its own where there is no wall. */
  at: Uint32Array;
  places: Float64Array;
  /** Normals of the surface there. */
  normals: Float64Array;
  across: Uint16Array;
  /** The middle line: stations along the part, each the middle of a few addresses. Empty where a part has none. */
  line: readonly (readonly { chart: number; u: number; v: number }[])[];
}

export interface CheckSubject {
  mesh: Mesh;
  contacts: readonly ContactDeclaration[];
  joins: readonly JoinDeclaration[];
  /** Named places, and the pairs of them that may rest on each other. */
  places?: readonly PlaceArea[];
  touches?: readonly TouchDeclaration[];
  /** What two places may, must and must not do. */
  rules?: readonly RuleDeclaration[];
  /** Shapes at rest, for parts whose material may only give so much. */
  rest?: readonly MaterialDeclaration[];
  /** Contacts that have to close a space off. */
  seals?: readonly SealDeclaration[];
  /** How far along its part an address lies: as a share of the length that shows, and in mm. For the widths and stretches of rules. */
  along?: (part: string, chart: string, u: number, v: number) => readonly [share: number, mm: number] | undefined;
  /** Insides that have to be ways through, and walls that have to be left round them. */
  passages?: readonly PassageDeclaration[];
  /** Walls that have to keep their thickness. */
  walls?: readonly WallDeclaration[];
  /** Where the mesh is coarser than was asked for. What depends on such a place is not decided. */
  coarse?: readonly CoarsePlace[];
  /** Where charts of one part share an edge because both are made on the same curve. */
  edges?: readonly SharedEdge[];
  /** Set when the asset is marked finished. */
  caps?: Caps;
  /** What the finished asset has of each. Left out means it has none. */
  bones?: number;
  textureSize?: number;
  /** The surface point an address names, relief included. Without it, addresses are only range-checked. */
  resolve?: (part: string, chart: string, u: number, v: number) => Vec3 | undefined;
  /** The same while something moves, for places beside shared edges only: nothing else is held to it. */
  beside?: (part: string, chart: string, u: number, v: number) => Vec3 | undefined;
}

export interface CheckItem {
  /** 'topology' | 'self-crossing' | 'fold' | 'penetration' | 'join' | 'address' | 'caps' | 'interval' */
  name: string;
  /** 'unresolved' = could not decide. It never counts as a pass. */
  outcome: 'pass' | 'fail' | 'unresolved' | 'skipped';
  /**
   * Named numbers with units in the key, e.g. { deepestMm: 0.004 }. For 'interval', certifiedShare is
   * the share of the time from the start up to the first instant that is not certified.
   */
  measured: Record<string, number>;
  issues: Issue[];
}

export interface ContactFinding {
  a: string;
  b: string;
  /** 'apart' = more than 1e-6 mm between them. 'unresolved' = could not decide; never counts as resting. */
  state: 'apart' | 'resting' | 'fault' | 'unresolved';
  declared: boolean;
  /** Set when these are two places of one part: their ids. Then `a` and `b` name the same part. */
  places?: readonly [string, string];
  /**
   * Overlap in mm: the largest distance from a point of one part that lies inside the other to that
   * other's surface. 0 when apart. Only a lower bound when the state is 'fault' or 'unresolved'.
   */
  depth: number;
}

/** A stretch along a place where it is not covered as its rule asks: from and to as shares of the length, and how long it is. */
export interface OpenStretch { from: number; to: number; mm: number }
export interface RuleFinding {
  rule: string;
  is: RuleDeclaration['is'];
  a: string;
  b: string;
  state: 'kept' | 'broken';
  /** never: the least distance between the two, mm. */
  apartMm?: number;
  /** must: how far off still counted as covered, mm; what is covered, mm2; and the size of the place itself. */
  withinMm?: number;
  coveredMm2?: number;
  ofMm2?: number;
  /** must, on a part that runs along its length: the least width of what is covered, and where. */
  leastWidth?: { mm: number; along: number; at: Vec3 };
  /** must: the stretches along `a` that are left open. */
  open?: OpenStretch[];
}

export interface SealFinding {
  seal: string;
  rule: string;
  /** 'closed': the two places are in different spaces. 'unresolved' never counts as closed. */
  state: 'closed' | 'leaks' | 'unresolved';
  /** Of the contact it rests on: how much is covered, mm2, its least width with the place, and the stretches that are open. */
  coveredMm2: number;
  leastWidth?: { mm: number; along: number; at: Vec3 };
  open?: OpenStretch[];
  /** For a leak: a way from one place to the other, where it is tightest, and how wide it is there. */
  line?: Vec3[];
  at?: Vec3;
  roomMm?: number;
}

/** A share of what a place was at rest, and where. */
export interface Extreme { share: number; at: Vec3 }
export interface Total { rest: number; now: number }
/** What a part became, compared with its shape at rest. */
export interface MaterialMeasure {
  part: string;
  /** Largest and least of the two stretches of any place, as shares of what it was at rest: 1 is unchanged. */
  longest?: Extreme;
  shortest?: Extreme;
  /** The same for the thickness of its wall. */
  thickest?: Extreme;
  thinnest?: Extreme;
  /** Of the middle line, mm. */
  length?: Total;
  /** Of the middle of the wall, or of the surface where there is none, mm2. */
  area: Total;
  /** mm3. Of the closed mesh; `sections` where it is added up from the wall instead, which leaves out rims and joins. */
  volume?: Total & { from: 'mesh' | 'sections' };
  /** Share of its triangles that have a place at rest. The others belong to joins and holes. */
  known: number;
}

export interface CheckReport {
  /** True only when every item is 'pass' or 'skipped'. */
  valid: boolean;
  items: CheckItem[];
  contacts: ContactFinding[];
  /** What became of each rule. Missing when the subject has none. */
  rules?: RuleFinding[];
  /** What became of each seal. Missing when the subject has none. */
  seals?: SealFinding[];
  /** What became of the material of each part that has limits for it. */
  material?: MaterialMeasure[];
  /** Hash of the mesh bytes and declarations this verdict belongs to. */
  subjectHash: string;
  ms: number;
}
