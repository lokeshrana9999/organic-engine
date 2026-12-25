/**
 * Mesh measurements over plain {positions, indices}. No DOM, no dependencies, no knowledge of how a mesh was built.
 * Conventions: CCW = front, right-handed, distances in the mesh's units, screen distances in output pixels.
 * Functions throw TypeError/RangeError on malformed arguments and return a `status` when there was nothing to measure.
 */
export { sectionMesh, compareSections } from './section.js';
export { topologyReport } from './topology.js';
export { cameraBasis, projectPoint, cameraRay } from './camera.js';
export { renderIds, BACKGROUND } from './raster.js';
export { silhouetteDeviation, releaseSilhouetteBuffers } from './silhouette.js';
export { createTriangleIndex } from './bvh.js';
export { contactProbe, selectFaces } from './contact.js';
export { branchOrder, compareBranchOrder } from './branch.js';
