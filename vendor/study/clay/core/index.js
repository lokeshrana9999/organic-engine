export { build, createContext, MAX_DISPLAY_TRIANGLES } from './build.js';
export { importFixture } from './topology.js';
export { createSession } from './session.js';
export { subdivideUniform, MAX_UNIFORM_LEVEL } from './uniform.js';
export { refineAdaptive } from './refine.js';
export { estimateError } from './errors.js';
export { errorIndicators } from './indicators.js';
export { relateMeshes, transferAttributes } from './transfer.js';
export { createSupport, distanceField, tracePath } from './support.js';
export { exportSnapshot, loadSnapshot } from './snapshot.js';
export { createSurface } from './surface.js';
export { anchorFromHit, computeNormals } from './mesh.js';
export { hashMesh } from './hash.js';
export { createDefaultScene, createMinimalScene } from './scenes.js';
export { normalizeRequest, DEFAULTS, fitCamera } from './request.js';
export { presets } from './presets.js';
export { D as ANCHOR_DENOMINATOR, anchorIdOf, anchorFromId, decodeFaceId, parentFaceId, isAncestorFace } from './anchors.js';

import { importFixture } from './topology.js';
import { normalizeRequest } from './request.js';
import { CoreError } from './status.js';

// A complete request with every default spelled out and no strokes.
export function defaultRequest(fixture) {
  const r = importFixture(fixture);
  if (r.status !== 'ok') throw new CoreError(r.status, r.code, r.message, r.stage, r.witnesses);
  return normalizeRequest({ schema: 'clay-request/1', id: 'default', units: 'du', strokes: [] }, r.topology, fixture).request;
}
