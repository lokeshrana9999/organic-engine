// Pictures of a method's results on both joints, for a person to look at. Plants only.
// Usage: node test/joint/pictures.ts   draws the bare union, the control that fails
import { fileURLToPath } from 'node:url';
import type { JoinMethod } from '../../src/join/types.ts';
import { savePng, type View } from '../../tools/render.ts';
import { bareUnion } from './bare-union.ts';
import { JOINTS, inputOf } from './fixtures.ts';

const FOLDER = fileURLToPath(new URL('../../captures/plant/', import.meta.url));

/** Four pictures per joint, at the finer density: whole, close by key light, close by grazing light, close with the blend marked. */
export async function pictures(method: JoinMethod, prefix: string): Promise<string[]> {
  const out: string[] = [];
  for (const joint of JOINTS) {
    const result = await method.join(inputOf(joint, joint.edges[1]));
    if (result.status !== 'ok') continue;
    const close: View = { target: joint.at, height: 9 * joint.radius, from: [0.9, -0.8, 0.7] };
    const views: Record<string, View> = {
      whole: { from: [0.3, -1, 0.3] }, key: close, grazing: { ...close, light: 'grazing', tint: 'plain' }, blend: { ...close, tint: 'blend' },
    };
    for (const [name, view] of Object.entries(views)) {
      const path = `${FOLDER}${prefix}-${joint.name}-${name}.png`;
      savePng(path, result.mesh, view);
      out.push(path);
    }
  }
  return out;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) console.log((await pictures(bareUnion, 'joint-control')).join('\n'));
