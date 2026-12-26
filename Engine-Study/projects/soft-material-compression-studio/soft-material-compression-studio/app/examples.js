// Review cases from examples/. Served pages fetch them; the single-file build carries them inline.
import { sampleKinds } from '../core/index.js';
import { readFixture, sampleFromRequest, motionFromRequest } from './files.js';
import { defaultSample } from './state.js';

async function readProjectFile(path) {
  if (typeof INLINE_FILES !== 'undefined') return INLINE_FILES[path];
  const response = await fetch(new URL(`../${path}`, import.meta.url));
  if (!response.ok) throw new Error(`Could not read ${path}.`);
  return response.json();
}

/** [{id, name, file, fixture}] in review order. */
export async function listReviewCases() {
  const { cases } = await readProjectFile('examples/index.json');
  return cases.map(({ file, fixture, note }) => ({ id: `case-${file}`, name: `${file.split('-')[0]}. ${note}`, file, fixture }));
}

/** The case goes into sample A. Sample B is the plain rounded block under the same press motion. */
export async function loadReviewCase({ file, fixture }, engine) {
  const request = await readProjectFile(`examples/${file}`);
  const path = fixture.replace('../', '');
  const kind = path.match(/([\w-]+)\.json$/)[1];
  const shape = sampleKinds.includes(kind) ? { shape: kind, level: 0 } : engine.shapeOf(readFixture(await readProjectFile(path)));
  return { motion: motionFromRequest(request), samples: { A: sampleFromRequest(request, shape), B: defaultSample() } };
}
