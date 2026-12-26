// Plain-language wording for states, checks and measurements. The core's own text is the fallback.
import { format } from './controls.js';

export const STATUS = {
  valid: { label: 'Checked', icon: 'ok', text: 'The leaf was built as asked and passed every check.' },
  unverified: { label: 'Built, not fully checked', icon: 'question', text: 'A leaf was built, but one of its claims could not be confirmed.' },
  infeasible: { label: 'Cannot be built as asked', icon: 'cross', text: 'These settings do not describe a possible surface.' },
  'numerical-failure': { label: 'Calculation failed', icon: 'warn', text: 'The calculation did not give usable numbers.' },
};

const FORM_WORDS = {
  length: 'Length', widthLeft: 'Left width', widthRight: 'Right width', fullnessLeft: 'Left fullness', fullnessRight: 'Right fullness',
  cupping: 'Cupping', tipCurl: 'Tip curl', waviness: 'Edge waviness', wavinessCount: 'Waves along the edge', arch: 'Arch', bend: 'Sideways bend', bendAngle: 'Bend', bendDirection: 'Bend direction',
};
export const formWord = (key) => FORM_WORDS[key] ?? humanise(key);
export const humanise = (key) => {
  const text = String(key).replace(/^.*:/, (m) => m).replace(/([a-z])([A-Z])/g, '$1 $2').replace(/[._-]+/g, ' ').toLowerCase();
  return text.charAt(0).toUpperCase() + text.slice(1);
};
const unitWord = (u) => ({ deg: '°', mm: ' mm', count: '', ratio: '', '%': ' %', fraction: '' }[u] ?? (u ? ` ${u}` : ''));
export const quantity = (value, units, digits = 2) => (typeof value === 'number' ? `${format(value, digits)}${unitWord(units)}` : Array.isArray(value) ? value.map((v) => (typeof v === 'number' ? format(v, digits) : v)).join(' to ') + unitWord(units) : String(value ?? '–'));

/** The core's message with names in place of ids, as a full sentence. */
export function sentence(d, layerName = (id) => id) {
  let text = String(d.message ?? '');
  if (/mask ranges must be ordered/.test(text)) return `${layerName(d.layers?.[0] ?? '')}: under “Where it appears”, each start must come before its end, both between 0 and 100 %.`;
  for (const id of d.layers ?? []) text = text.replace(`Layer ${id}`, layerName(id));
  text = text.replace(/[\w-]+:(midrib|[LRS]\d+)\b/g, (id) => branchName(id).toLowerCase());
  text = text.replace(/^Form /, '').replace(/ \([a-zA-Z]+\) is /, ' is ').trim();
  return text ? `${text.charAt(0).toUpperCase()}${text.slice(1)}${/[.!?]$/.test(text) ? '' : '.'}` : '';
}

/** @returns {{title:string, body:string, tone:string}} */
export function explain(d, layerName) {
  const names = (d.layers ?? []).map(layerName);
  const list = names.length > 1 ? `${names.slice(0, -1).join(', ')} and ${names.at(-1)}` : names[0];
  const tone = d.severity;
  const edge = /mask edge/.test(d.message ?? '');
  switch (d.code) {
    case 'BAD_SCHEMA': return { tone, title: 'A setting is not usable', body: sentence(d, layerName) };
    case 'STOPPED': return { tone, title: 'The calculation stopped', body: 'Something unexpected happened. Undo the last change; nothing was guessed in its place.' };
    case 'FOLDED': return { tone, title: 'The surface folds over itself', body: `${list ? `${list} pushes the leaf too far where it bends tightly.` : 'The form bends more tightly than the surface allows.'} Lower the relief there, or open the bend.` };
    case 'SELF_INTERSECTION': return { tone, title: 'Parts of the leaf pass through each other', body: `${list ? `${list} contributes most. ` : ''}Reduce the curl or the relief until the surfaces separate.` };
    case 'UNDERSAMPLED':
      if (!list) return { tone, title: 'The leaf bends more sharply than this mesh', body: 'Its shape is not confirmed in the striped areas. Calm the curl or the waves, or choose a finer mesh.' };
      if (edge) return { tone, title: 'A soft edge is too narrow for this mesh', body: `${list} fades out over a very short distance, so that edge is not confirmed. Widen its soft edge or margin fade, or choose a finer mesh.` };
      return { tone, title: 'Some detail is too fine for this mesh', body: `${list} has features that the mesh cannot carry, so their shape is not confirmed. Make them larger, choose a finer mesh, or make the layer from shading only.` };
    case 'MASKED_OUT': return { tone, title: 'A pattern is mostly hidden by its limits', body: `The area set for ${list} is narrower than its soft edge, or lies beside the pattern. Under “Where it appears”, widen the area or reduce the soft edge.` };
    case 'OUT_OF_RANGE': return { tone, title: 'A value is outside its limits', body: sentence(d, layerName) };
    case 'NONFINITE': return { tone, title: 'The calculation failed', body: 'Some points came out without a position. Undo the last change; nothing was guessed in their place.' };
    case 'VERTEX_BUDGET': return { tone, title: 'The mesh reached its size limit', body: 'It stopped getting finer early, so the finest areas are coarser than intended.' };
    case 'CHECK_SKIPPED': return { tone, title: 'A check was not run', body: sentence(d, layerName) };
    case 'CORRESPONDENCE_REQUIRED': return { tone, title: 'Landmarks must be matched first', body: 'Say which landmark on this leaf matches which on the other one.' };
    case 'CORRESPONDENCE_NOT_MONOTONE': return { tone, title: 'Matched landmarks are out of order', body: 'Pairs must run in the same order from base to tip on both leaves.' };
    case 'AMBIGUOUS_REGION': return { tone, title: 'Part of the new leaf has no match', body: sentence(d, layerName) };
    case 'MOTIF_CLIPPED': return { tone, title: 'A vein or stroke meets the edge', body: sentence(d, layerName) };
    case 'NOT_USED': return { tone, title: 'A setting has no effect at the moment', body: sentence(d, layerName) };
    default: return { tone, title: humanise(d.code), body: sentence(d, layerName) };
  }
}

export const LAYER_WORDS = {
  veins: { name: 'Branching veins', strength: 'Relief height', direction: 'Turn branches' },
  undulation: { name: 'Broad undulation', strength: 'Height', direction: 'Direction' },
  grain: { name: 'Fine grain', strength: 'Height', direction: 'Direction' },
  strokes: { name: 'Painted strokes', strength: 'Overall strength', direction: 'Turn each stroke' },
};

/** "veins:L03" -> "Left vein 3" */
export function branchName(id) {
  const key = String(id).split(':').pop();
  if (/midrib/i.test(key)) return 'Midrib';
  const m = /^([LRS])0*(\d+)$/i.exec(key);
  if (m?.[1].toUpperCase() === 'S') return `Stroke ${m[2]}`;
  return m ? `${m[1].toUpperCase() === 'L' ? 'Left' : 'Right'} vein ${m[2]}` : key;
}
