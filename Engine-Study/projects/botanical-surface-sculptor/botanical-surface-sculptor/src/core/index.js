// Public entry of the Botanical Surface Sculptor core. No DOM, no dependencies.
export { build } from './build.js';
export { defaultFixture, heartFixture, flatPatchFixture, defaultRequest, defaultLayer, duplicateLayer } from './fixtures.js';
export { PARAMETER_RANGES, validateRequest } from './schema.js';
export { sectionMesh, locate } from './section.js';
export { bakeShadingDetail } from './shading.js';
export { toSnapshot, loadSnapshot, toOBJ } from './files.js';
export { compareResults } from './integrity.js';
export { toRecipe, applyRecipe, transferRecipe } from './recipe.js';
export { MIN_SAMPLES } from './checks.js';
export { JUNCTION_POWER } from './curves.js';
