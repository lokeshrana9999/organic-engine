// Seeded cases for the leaf solver. Written down before the solver was tried on them.
import type { Carrier, Vec3 } from 'file:///E:/projects/personal/engine/src/contract/types.ts';
import { makeBulk, makeTube } from 'file:///E:/projects/personal/engine/src/carriers/index.ts';
import type { LeafSpec } from '../before/index.ts';
import { random } from 'file:///E:/projects/personal/engine/test/support.ts';

export interface Case {
  seed: number;
  support: Carrier;
  spec: LeafSpec;
}

/**
 * Leaf and support for a seed: four in five a tube with a bent, tapered, twisted, flattened stem, the rest a
 * bulk body. The support lies beside the leaf's way, up to 5 mm in it or out of it. Null when
 * the drawn support itself is refused by its builder, which says nothing about the leaf.
 */
export function seeded(seed: number): Case | null {
  const r = random(seed), between = (a: number, b: number) => a + (b - a) * r();
  const face = r() < 0.7 ? 'back' : 'front', side = face === 'back' ? -1 : 1, radius = between(9, 20), aspect = between(1, 2.4), sway = () => between(-10, 10);
  const x = between(50, 80), roll = between(0, Math.PI), out = radius * Math.hypot(Math.sin(roll) * 1.2, Math.cos(roll) * (1.2 / aspect)), y = side * (out + between(-5, 5));
  const up: Vec3 = [Math.cos(roll), Math.sin(roll), 0], tilt = between(-0.3, 0.3), lean = between(-0.3, 0.3);
  const at = (z: number, dx = 0, dy = 0): Vec3 => [x + tilt * z + dx, y + lean * z + dy, z];
  const made = seed % 5
    ? makeTube({
      part: 'support', points: [at(-90, sway(), sway()), at(-30), at(30), at(90, sway(), sway())], up, twist: [[0, 0], [1, between(-60, 60)]],
      radius: [[0, 1.2 * radius * between(0.85, 1.15)], [0.5, 1.2 * radius], [1, 1.2 * radius * between(0.85, 1.15)]], oval: [[0, 1 / between(1, 2.4)], [0.5, 1 / aspect], [1, 1 / between(1, 2.4)]],
    })
    : makeBulk({
      part: 'support', spine: [at(-40, sway() / 2, sway() / 2), at(0), at(40, sway() / 2, sway() / 2)], up,
      sections: [{ at: 0.3, width: 2.4 * radius * between(0.8, 1), height: (2.4 * radius * between(0.8, 1)) / aspect }, { at: 0.6, width: 2.4 * radius, height: (2.4 * radius) / aspect }],
    });
  const turn = between(-0.2, 0.2), rise = between(-0.1, 0.1);
  const spec: LeafSpec = {
    part: 'leaf', blade: { length: between(150, 260), maxWidth: between(8, 28), thickness: between(0.3, 0.9) },
    base: { position: [0, 0, between(-10, 10)], direction: [1, rise, turn], facing: [0, 1, between(-0.3, 0.3)], locked: r() < 0.7 },
    route: { face, wrap: between(40, 150) }, controls: { cup: between(-5, 30), tipBend: between(-60, 60), looseTip: 20 },
  };
  return made.status === 'ok' ? { seed, support: made.carrier, spec } : null;
}
