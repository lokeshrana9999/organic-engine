// Plain wording for core outcomes: status names, failure explanations and check names.
import { formatNumber } from './dom.js';

export const STATUS = {
  verified: { label: 'Verified', title: 'All geometry checks ran and passed for this pose.' },
  unverified: { label: 'Unverified', title: 'A shape was found. The full geometry checks have not finished yet.' },
  infeasible: { label: 'Infeasible', title: 'No shape can meet this request. The limit is given as a number.' },
  numerical: { label: 'Numerical failure', title: 'No valid shape was found, but the request is not proven impossible.' },
  invalid: { label: 'Invalid input', title: 'A setting or the sample file is outside what the tool accepts.' },
};

/** Which of the distinct outcomes the latest request of a sample is in. */
export function statusOf({ attempt }) {
  if (!attempt) return 'unverified';
  if (attempt.status === 'ok') return attempt.verification === 'verified' ? 'verified' : 'unverified';
  return { infeasible: 'infeasible', 'numerical-failure': 'numerical', 'invalid-input': 'invalid' }[attempt.status];
}

/** Check names with what each one looks for. */
export const CHECKS = {
  finite: ['Valid coordinates', 'Every point has finite coordinates.'],
  'index-range': ['Valid point references', 'Every triangle refers to points that exist.'],
  closed: ['Closed surface', 'No open edges, so the volume is defined.'],
  manifold: ['Two faces per edge', 'No edge is shared by more than two triangles.'],
  oriented: ['Consistent facing', 'Neighbouring triangles face the same way.'],
  degenerate: ['No collapsed triangles', 'Every triangle has area.'],
  outward: ['Faces point outward', 'The signed volume is positive.'],
  'inverted-faces': ['No inverted faces', 'The material just behind each face was not turned inside out. The value is the smallest local volume ratio.'],
  'interior-orientation': ['No inverted interior', 'Sample cells inside the body keep a positive volume.'],
  connected: ['One piece', 'The sample is a single closed surface.'],
  'on-support': ['Stands on support', 'The lowest point of the sample is at height 0.'],
  'self-intersection': ['No self-crossing', 'No two triangles of the surface cross.'],
  'min-thickness': ['Thickness left', 'The thinnest place is at least the required thickness.'],
  'support-penetration': ['Stays above support', 'Deepest point below the support plane.'],
  'press-penetration': ['Stays below press', 'Deepest point inside the press.'],
  'press-facets': ['Triangles clear the press', 'Deepest triangle interior inside the rounded press edge.'],
  'stop-left': ['Stays inside left stop', 'Deepest point past the stop.'],
  'stop-right': ['Stays inside right stop', 'Deepest point past the stop.'],
  'stop-front': ['Stays inside front stop', 'Deepest point past the stop.'],
  'stop-back': ['Stays inside back stop', 'Deepest point past the stop.'],
  volume: ['Volume on target', 'Difference between the mesh volume and the target volume.'],
  'pinned-base': ['Base stays pinned', 'Largest movement of the pinned bottom.'],
};

const checkName = (id) => CHECKS[id]?.[0] ?? id;
const amount = ({ value, unit }) => `${formatNumber(value, unit === 'mm³' ? 0 : 2)} ${unit}`.trim();

const FIELDS = {
  compression: 'Compression', 'press.type': 'Press', 'press.x': 'Position X', 'press.y': 'Position Y', 'press.tiltDeg': 'Tilt',
  'press.width': 'Contact width', 'press.softness': 'Edge softness', spread: 'Spread', base: 'Base', 'volume.targetRatio': 'Target ratio', 'recovery.set': 'Remaining',
};

function inputProblem({ path, message }, request) {
  if (path === 'compression') return `This travel is ${formatNumber(request.compression * 100, 1)}% of the sample height. The range is 0 to 50%.`;
  const stop = path.match(/^stops\.(\w+)\.(\w+)/);
  const name = stop ? `${stop[1][0].toUpperCase()}${stop[1].slice(1)} stop${stop[2] === 'gap' ? ' gap' : ''}` : FIELDS[path] ?? path;
  return `${name}: ${message[0].toLowerCase()}${message.slice(1)}.`;
}

/** Plain sentences for a failed request: what was asked, what the limit is. */
export function failureText({ attempt }) {
  const { failure, request, checks } = attempt;
  const { code, bound, requested } = failure;
  switch (code) {
    case 'enclosure-bound':
      return ['The space between the press, the support and the four stops is too small.', `Asked for ${amount(requested)}. Limit: at most ${amount(bound)}.`];
    case 'thickness-bound':
      return ['The press would come too close to the support.', `Asked to leave ${amount(requested)}. This press position leaves ${amount(bound)}.`];
    case 'volume-not-reached':
      return [bound.sense === 'min' ? 'The model could not make the sample small enough.' : 'The model could not move enough material sideways.', `Asked for ${amount(requested)}. Reached ${amount(bound)}. This is a limit of the model, not proof that the pose is impossible.`];
    case 'request':
      return failure.witnesses.map((issue) => inputProblem(issue, request));
    default:
  }
  const failed = checks.find((c) => c.status === 'fail');
  if (!failed) return [`${failure.message}.`];
  if (code === 'mesh-connected') return ['The sample mesh cannot be used.', `It has ${failed.observed} separate pieces. A sample must be one closed surface.`];
  if (code === 'mesh-self-intersection') return ['The sample mesh cannot be used.', `Its surface crosses itself in ${failed.observed} places.`];
  if (code === 'mesh-on-support') return ['The sample mesh cannot be used.', 'It must stand on the support, with its lowest point at height 0.'];
  if (code === 'check-press-facets') return [
    'The triangles are too coarse to follow the rounded press edge here.',
    `One cuts ${formatNumber(failed.observed, 2)} mm into the press; ${failed.limit} mm is allowed. The 2× finer mesh may solve it.`,
  ];
  if (code.startsWith('mesh-')) return ['The sample mesh cannot be used.', `Check "${checkName(failed.id)}" failed: found ${failed.observed} ${failed.unit}, allowed ${failed.limit}.`];
  return [
    `A shape was found, but the check "${checkName(failed.id)}" failed.`,
    `Observed ${Number(failed.observed.toPrecision(3))} ${failed.unit}, limit ${failed.limit}. This does not prove that the pose is impossible.`,
  ];
}
