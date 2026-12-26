// Public API of the numerical core. No DOM, no Node-only imports.

export { build } from './build.js';
export { prepare } from './rest.js';
export { defaultRequest, validateRequest, DEFAULT_WIDTH, WIDTH_RANGE } from './request.js';
export { createSample, damageFixture, rebindAnchors, sampleKinds } from './samples.js';
export { signedVolume, sectionLoops, sectionArea, volumeFromSections, boundingBox } from './measure.js';
export { validateMesh } from './validate.js';
export { selfIntersections } from './intersect.js';
export {
  encode, decode, exportFixture, loadFixture, exportSnapshot, loadSnapshot, sharedMotionRequest,
  measurementRow, toCSV, runComparison, exportComparison, loadComparison,
} from './snapshot.js';
export { CONTACT_TOLERANCE } from './observe.js';

import { prepare } from './rest.js';
import { describePress } from './press.js';

/** Press surface as used by the core, for drawing: {heightAt, outline, profile, centre, normal, ...}. */
export function pressSurface(request, fixture) {
  const rest = prepare(fixture);
  if (!rest.ok) throw new Error('The rest mesh is not usable; see prepare(fixture).issues');
  return describePress(request, rest.height);
}
