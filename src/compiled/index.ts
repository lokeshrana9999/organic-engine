// The compiled half of the engine: round tubes, sheets that do not curl, and the strip between two of them, in WebAssembly.
//
// native/ holds the Rust source and `npm run compiled` makes shapes.wasm from it. One file runs on every system, and with its
// own sine and cosine it gives the same numbers on each. The TypeScript formulas stay the reference and serve every other
// shape; test/compiled holds the two against each other.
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

/** One shape in the library. */
export class Compiled {
  readonly at: number;
  constructor(numbers: readonly number[]) {
    send(numbers);
    this.at = library().add_shape(numbers.length);
    gone.register(this, this.at);
  }

  evaluate(chart: number, u: number, v: number): SurfacePoint {
    const lib = library();
    lib.evaluate(this.at, chart, u, v);
    const o = new Float64Array(lib.memory.buffer, lib.result(), 14);
    return { point: [o[0], o[1], o[2]], normal: [o[3], o[4], o[5]], du: [o[6], o[7], o[8]], dv: [o[9], o[10], o[11]], curvature: [o[12], o[13]] };
  }
}
/** Takes a shape out of the library once nothing refers to it any more. */
const gone = new FinalizationRegistry<number>((at) => library().drop_shape(at));

const listed = ({ x, y }: Row): number[] => [x.length, ...x.flatMap((t, i) => [t, y[i]])];
let on = true;
/** Turns the library off for shapes made from now on, so that a test can compare the two. */
export function useCompiled(yes: boolean): void { on = yes; }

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
  const next = (): number => o[at++], vector = (): Vec3 => [next(), next(), next()];
  const spot = (): Spot => ({ chart: next(), u: next(), v: next(), s: { point: vector(), normal: vector(), du: vector(), dv: vector(), curvature: [next(), next()] } });
  const node = () => {
    const p = vector(), normal = vector(), bend = next(), known = next(), both = [spot(), spot()];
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

/** The compiled twin of a carrier, if it has one. */
export function compiledOf(carrier: Carrier): Compiled | undefined {
  const { compiled } = carrier as { compiled?: unknown };
  return compiled instanceof Compiled ? compiled : undefined;
}
