// The two fixed joints of D12. Every method is judged on these and on nothing easier; do not change
// them to suit a method.
import type { Carrier, Vec3 } from '../../src/contract/types.ts';
import { makeSheet, makeTube, type Made } from '../../src/carriers/index.ts';
import type { JoinInput } from '../../src/join/types.ts';

export interface Joint {
  name: string;
  a: () => Carrier;
  b: () => Carrier;
  /** Local radius at the join, mm: what D31 calls "one local radius". Kept no larger than the crossing of the exact shapes. */
  radius: number;
  /** The two mesh densities, coarse first, as edge lengths in mm. */
  edges: readonly [number, number];
  /** Middle of the join, for pictures. */
  at: Vec3;
}

function built(made: Made): Carrier {
  if (made.status !== 'ok') throw new Error(`fixture cannot be built: ${JSON.stringify(made.issues)}`);
  return made.carrier;
}

/** A stem that leans one way and a thinner branch that leaves it the other way: radii 3.6 and 2.2 mm at the fork. */
export const FORK: Joint = {
  name: 'y-fork',
  a: () => built(makeTube({ part: 'stem', points: [[0, 0, 0], [0, 0, 20], [-4, 0, 42], [-11, 0, 62]], radius: [[0, 4.2], [0.4, 3.6], [1, 2.6]] })),
  b: () => built(makeTube({ part: 'branch', points: [[-0.5, 0, 22], [6, 0.5, 32], [13, 1, 46], [17, 1, 60]], radius: [[0, 2.3], [1, 1.5]] })),
  radius: 2.2,
  edges: [0.9, 0.45],
  at: [2, 0, 27],
};

/** A leaf 0.6 mm thick that grows out of a 3 mm stem at a slant, with no stalk between. */
export const LEAF_BASE: Joint = {
  name: 'leaf-base',
  a: () => built(makeTube({ part: 'stem', points: [[0, 0, 0], [0.5, 0, 20], [0, 0.5, 40]], radius: [[0, 3.2], [1, 2.8]] })),
  b: () => built(makeSheet({
    part: 'leaf', length: 34, width: [[0.12, 3.6], [0.5, 12], [0.8, 8]], baseRadius: 1.2, tipRadius: 0.6, thickness: 0.6,
    base: { position: [0.5, 0, 18], direction: [1, 0, 0.8], facing: [-0.8, 0, 1] }, bend: -40, cup: 25,
  })),
  radius: 1.1,
  edges: [0.6, 0.3],
  at: [3.2, 0, 20.5],
};

export const JOINTS: readonly Joint[] = [FORK, LEAF_BASE];

/** Everything a method gets. Built afresh each time, so nothing can be carried from one run to the next. */
export function inputOf(joint: Joint, edge: number): JoinInput {
  const a = joint.a(), b = joint.b();
  return {
    a: { mesh: a.tessellate(edge), carrier: a }, b: { mesh: b.tessellate(edge), carrier: b },
    join: { a: a.part, b: b.part, radius: joint.radius }, edge,
  };
}
