import * as core from 'file:///E:/projects/personal/engine/vendor/study/clay/core/index.js';
import { clone, gridOn, anchorsNear } from 'file:///E:/projects/personal/engine/Engine-Study/projects/clay-workbench/clay-workbench/scripts/verify/lib/trial.mjs';
const fx = core.createMinimalScene(), base0 = clone(core.defaultRequest(fx)), E = core.build({ ...base0, strokes: [] }, fx).meshes.eval, g = gridOn(E);
const front = E.faceComponent[g.closest([0, 0, 5], Infinity)?.face ?? 0], gp = gridOn(E, f => E.faceComponent[f] === front), box = [0, 1].map(j => { let a = Infinity, b = -Infinity; E.faceComponent.forEach((c, f) => { if (c === front) for (let k = 0; k < 3; k++) { const x = E.rest[3 * E.indices[3 * f + k] + j]; a = Math.min(a, x); b = Math.max(b, x); } }); return [a, b]; });
const P = (u, v) => anchorsNear(E, gp, [[box[0][0] + u * (box[0][1] - box[0][0]), box[1][0] + v * (box[1][1] - box[1][0]), 0.05]])[0].anchor;
console.log(JSON.stringify([P(0.28, 0.42), P(0.55, 0.5), P(0.62, 0.72)]), front, JSON.stringify(box));
const r = core.build({ ...base0, strokes: [{ id: 's', kind: 'groove', points: [P(0.28, 0.42), P(0.55, 0.5), P(0.62, 0.72)], radius: .1, strength: .03, falloff: .8, spacing: .05 }] }, fx);
console.log(r.status, Object.entries(r.meshes.work).map(([k, v]) => k + ':' + (v?.length ?? v)).join(' '), JSON.stringify(base0).slice(0, 700));
