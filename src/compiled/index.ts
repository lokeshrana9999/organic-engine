// The compiled half of the engine: exact shapes, the fields that move them or raise relief on them, and the strip between two of
// them, in WebAssembly.
//
// native/ holds the Rust source and `npm run compiled` makes shapes.wasm from it. One file runs on every system, and with its
// own sine and cosine it gives the same numbers on each. The TypeScript formulas stay the reference and serve every shape and field
// that has no numbers to send; test/compiled holds the two against each other.
//
// Shapes and fields are sent as lists. A field's list holds those of what it is made of, so a new combination needs nothing new here.
import { readFileSync } from 'node:fs';
import { NO_CHART } from '../contract/types.ts';
import type { Carrier, Mesh, SurfacePoint, Vec3 } from '../contract/types.ts';
import type { Strip } from '../join/blend.ts';
import type { Spot } from '../join/shape.ts';

interface Library {
  memory: { buffer: ArrayBuffer };
  room(numbers: number): number;
  result(): number;
  add_shape(numbers: number): number;
  drop_shape(shape: number): void;
  evaluate(shape: number, chart: number, u: number, v: number): void;
  whole(shape: number, u: number, v: number): void;
  middle(shape: number, s: number, w: number): void;
  add_field(numbers: number): number;
  drop_field(field: number): void;
  height(field: number, shape: number, chart: number, u: number, v: number): void;
  strip(a: number, b: number, radius: number, reach: number, edge: number): number;
}

/** Positions from 0 to 1 and the value at each. */
interface Row { readonly x: readonly number[]; readonly y: readonly number[] }
export interface RoundTube { points: readonly Vec3[]; up: Vec3; radius: Row }
export interface FlatSheet {
  length: number; baseRadius: number; tipRadius: number; thickness: number;
  position: Vec3; direction: Vec3; facing: Vec3;
  width: Row; bend: Row; sway: Row; twist: Row; cup: Row;
}

const { WebAssembly } = globalThis as unknown as { WebAssembly: { Module: new (code: Uint8Array) => object; Instance: new (module: object) => { exports: unknown } } };
let loaded: Library | undefined;
/** Loaded when first needed: a thread that builds nothing does without it. */
const library = (): Library => loaded ??= new WebAssembly.Instance(new WebAssembly.Module(readFileSync(new URL('./shapes.wasm', import.meta.url)))).exports as Library;

function send(numbers: readonly number[]): void {
  const lib = library(), at = lib.room(numbers.length);
  new Float64Array(lib.memory.buffer, at, numbers.length).set(numbers);
}

/** What the last call left behind. */
function answer(count: number): Float64Array {
  const lib = library();
  return new Float64Array(lib.memory.buffer, lib.result(), count);
}
const vector = (o: Float64Array, i: number): Vec3 => [o[i], o[i + 1], o[i + 2]];

/** A place of a closed surface as src/carriers/sweep.ts works with it, and how the normal turns along `a` and `b`. */
export interface WholePlace { point: Vec3; normal: Vec3; a: Vec3; b: Vec3; forms: readonly [number, number, number]; turns: readonly [Vec3, Vec3]; wide: number; kept: number; same: boolean }
/** A place of the middle surface of a sheet, as src/carriers/sheet.ts works with it. */
export interface MiddlePlace { point: Vec3; s: Vec3; w: Vec3; ss: Vec3; sw: Vec3; ww: Vec3; n: Vec3; ns: Vec3; nw: Vec3; stretch: number; same: boolean }

/** One shape in the library. `on`: shapes that it is made from, whose numbers in the library follow its kind. */
export class Compiled {
  readonly at: number;
  constructor([kind, ...numbers]: readonly number[], on: readonly Compiled[] = []) {
    send([kind, ...on.map((s) => s.at)].concat(numbers));
    this.at = library().add_shape(1 + on.length + numbers.length);
    gone.register(this, this.at);
  }

  evaluate(chart: number, u: number, v: number): SurfacePoint {
    library().evaluate(this.at, chart, u, v);
    const o = answer(14);
    return { point: vector(o, 0), normal: vector(o, 3), du: vector(o, 6), dv: vector(o, 9), curvature: [o[12], o[13]] };
  }

  whole(u: number, v: number): WholePlace {
    library().whole(this.at, u, v);
    const o = answer(24);
    return { point: vector(o, 0), normal: vector(o, 3), a: vector(o, 6), b: vector(o, 9), forms: [o[12], o[13], o[14]], turns: [vector(o, 15), vector(o, 18)], wide: o[21], kept: o[22], same: o[23] === 1 };
  }

  middle(s: number, w: number): MiddlePlace {
    library().middle(this.at, s, w);
    const o = answer(29);
    return { point: vector(o, 0), s: vector(o, 3), w: vector(o, 6), ss: vector(o, 9), sw: vector(o, 12), ww: vector(o, 15), n: vector(o, 18), ns: vector(o, 21), nw: vector(o, 24), stretch: o[27], same: o[28] === 1 };
  }
}
/** Takes a shape out of the library once nothing refers to it any more. */
const gone = new FinalizationRegistry<number>((at) => library().drop_shape(at)), goneFields = new FinalizationRegistry<number>((at) => library().drop_field(at));

/** One field in the library: its value at an address of a shape there, and its slope by u and v. */
export class CompiledField {
  private readonly at: number;
  constructor(numbers: readonly number[]) {
    send(numbers);
    this.at = library().add_field(numbers.length);
    goneFields.register(this, this.at);
  }
  on(shape: Compiled, chart: number, u: number, v: number): [number, number, number] {
    library().height(this.at, shape.at, chart, u, v);
    const o = answer(3);
    return [o[0], o[1], o[2]];
  }
}

/** A list of numbers as the library reads one: its length, then the numbers. */
export const counted = (numbers: readonly number[]): number[] => [numbers.length, ...numbers];
const listed = ({ x, y }: Row): number[] => [x.length, ...x.flatMap((t, i) => [t, y[i]])];
let on = true;
/** Turns the library off for shapes made from now on, so that a test can compare the two. */
export function useCompiled(yes: boolean): void { on = yes; }
export const usesCompiled = (): boolean => on;

export const compiledTube = ({ points, up, radius }: RoundTube): Compiled | undefined => (on ? new Compiled([0, points.length, ...points.flat(), ...up, ...listed(radius)]) : undefined);
export const compiledSheet = (s: FlatSheet): Compiled | undefined => (on ? new Compiled([
  1, s.length, s.baseRadius, s.tipRadius, s.thickness, ...s.position, ...s.direction, ...s.facing, ...[s.width, s.bend, s.sway, s.twist, s.cup].flatMap(listed),
]) : undefined);

/** A side of a join: its shape, and the mesh whose vertices of part `part` the search for a nearest place starts from. */
export interface StripSide { shape: Compiled; mesh: Mesh; part: number }

/** What layStrip makes, along the loop where the two meshes cross. Undefined where the strip folds. */
export function compiledStrip(sides: readonly [StripSide, StripSide], loop: readonly Vec3[], radius: number, reach: number, edge: number): Strip | undefined {
  send([loop.length, ...loop.flat(), ...sides.flatMap(starts)]);
  const lib = library(), count = lib.strip(sides[0].shape.at, sides[1].shape.at, radius, reach, edge);
  if (!count) return undefined;
  const o = new Float64Array(lib.memory.buffer, lib.result(), count).slice(), [rows, columns, middle, first, last] = o;
  let at = 5;
  const next = (): number => o[at++], place = (): Vec3 => [next(), next(), next()];
  const spot = (): Spot => ({ chart: next(), u: next(), v: next(), s: { point: place(), normal: place(), du: place(), dv: place(), curvature: [next(), next()] } });
  const node = () => {
    const p = place(), normal = place(), bend = next(), known = next(), both = [spot(), spot()];
    return { p, normal, bend, spots: both.slice(0, known) };
  };
  return { rows: Array.from({ length: rows }, () => Array.from({ length: columns }, node)), middle, blend: [first, last] };
}

function starts({ mesh, part }: StripSide): number[] {
  const out = [0];
  for (let i = 0; i < mesh.vertexPart.length; i++) if (mesh.vertexPart[i] === part && mesh.vertexChart[i] !== NO_CHART) {
    out[0]++;
    out.push(mesh.positions[3 * i], mesh.positions[3 * i + 1], mesh.positions[3 * i + 2], mesh.uv[2 * i], mesh.uv[2 * i + 1], mesh.vertexChart[i]);
  }
  return out;
}

const inLibrary = (x: unknown): Compiled | undefined => (x instanceof Compiled ? x : undefined);
/** The compiled twin of a carrier, if it has one. */
export const compiledOf = (carrier: Carrier): Compiled | undefined => inLibrary((carrier as { compiled?: unknown }).compiled);
/** The twin that knows what lies along and across the carrier. A shape that has its own formulas in the library gets one more for that, and one that keeps to TypeScript too. */
export const compiledUnder = (carrier: Carrier): Compiled | undefined => (on ? inLibrary((carrier as { listed?: unknown }).listed) : undefined);
