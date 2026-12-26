// How far bone motion strays from exact motion (plan D33), as a share of each part's length. Judged from plain points.
import { MARKS, type CheckItem, type Issue, type Vec3 } from '../contract/types.ts';

export interface Track { part: string; /** Its length, mm. */ length: number; /** Where vertices are, and where the exact shape has them: x, y, z of one after another. */ moved: Float64Array; exact: Float64Array }

export function checkBones(tracks: readonly Track[]): CheckItem {
  const measured: Record<string, number> = { worstShare: 0, worstMm: 0 }, issues: Issue[] = [];
  for (const { part, length, moved, exact } of tracks) {
    let worst = moved.length === exact.length ? 0 : NaN, at = 0;
    for (let i = 0; i < moved.length; i += 3) {
      const d = Math.hypot(moved[i] - exact[i], moved[i + 1] - exact[i + 1], moved[i + 2] - exact[i + 2]);
      if (!(d <= worst)) { worst = d; at = i; }
    }
    const share = worst / length;
    if (!(share <= measured.worstShare)) { measured.worstShare = share; measured.worstMm = worst; }
    if (share <= MARKS.boneError) continue;
    issues.push({ code: 'bones-stray', parts: [part], at: [exact[at], exact[at + 1], exact[at + 2]] as Vec3, observed: share, limit: MARKS.boneError, unit: 'ratio', message: `The bones of '${part}' stray ${worst.toFixed(2)} mm from its exact motion, ${(100 * share).toFixed(1)}% of its length.` });
  }
  return { name: 'bone-motion', outcome: issues.length ? 'fail' : 'pass', measured, issues };
}
