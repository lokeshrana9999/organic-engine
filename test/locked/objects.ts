// Four plain objects made straight from the carriers. The general-shape steps judge themselves on objects like these.
import type { Carrier } from '../../src/contract/types.ts';
import { makeBulk, makeSheet, makeTube, type Made } from '../../src/carriers/index.ts';

const base = { position: [0, 0, 0], direction: [0, 0, 1], facing: [1, 0, 0] } as const;
const made = ({ carrier, issues }: Made): Carrier => { if (!carrier) throw new Error(JSON.stringify(issues)); return carrier; };

export const OBJECTS = {
  ribbon: () => made(makeSheet({ part: 'ribbon', length: 120, width: [[0.05, 12], [0.95, 12]], thickness: 0.8, base, twist: 270, bend: 60 })),
  fan: () => made(makeSheet({ part: 'fan', length: 60, width: [[0.1, 8], [0.5, 34], [0.9, 60]], thickness: 1, base, cup: 30 })),
  pipe: () => made(makeTube({ part: 'pipe', points: [[0, 0, 0], [0, 0, 40], [30, 0, 70], [70, 0, 70]], radius: 6, oval: [[0, 1], [0.5, 0.6], [1, 1]] })),
  cushion: () => made(makeBulk({
    part: 'cushion', spine: [[-30, 0, 0], [0, 0, 0], [30, 0, 0]], up: [0, 1, 0],
    sections: [{ at: 0.1, width: 44, height: 12 }, { at: 0.5, width: 56, height: 20 }, { at: 0.9, width: 44, height: 12 }],
  })),
} satisfies Record<string, () => Carrier>;

/** Edge length the objects are meshed and judged at, mm. */
export const OBJECT_EDGE = 1.5;
