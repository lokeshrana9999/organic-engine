// The review sequence. Every document comes from the generated example files.
import { normalizeRequest } from '../core/index.js';
import coupon from '../examples/01-straight-coupon.json' with { type: 'json' };
import bypass from '../examples/02-beam-bypass.json' with { type: 'json' };
import flat from '../examples/03-flat-section.json' with { type: 'json' };
import invalid from '../examples/04-invalid-length.json' with { type: 'json' };
import crossing from '../examples/05-remote-self-crossing.json' with { type: 'json' };
import cover from '../examples/06-inspection-cover.json' with { type: 'json' };
import awkward from '../examples/07-awkward-flanges.json' with { type: 'json' };
import uturn from '../examples/08-u-turn.json' with { type: 'json' };
import transfer from '../examples/transfer.json' with { type: 'json' };
import options from '../examples/options.json' with { type: 'json' };
import presetBypass from '../presets/beam-bypass.json' with { type: 'json' };
import presetFlat from '../presets/flat-under-beam.json' with { type: 'json' };

// The panels read every field, so omitted ones are filled in here.
const doc = ({ request, fixture }) => ({ request: normalizeRequest(request), fixture });

/** Direction from the scene to the eye in the perspective view. */
export const DEFAULT_LOOK = [-0.42, -1, 0.24];

/** `before` is a valid design loaded first, so a refused step always has a last valid result behind it. */
export const STEPS = [
  { title: 'Straight coupon', note: 'Flanges 10 du apart, perimeter 4 du. The beam cuts into the straight route.', doc: doc(coupon) },
  { title: 'Clear the beam', note: 'Both flanges stay put. The route drops under the beam at a held length of 10.6 du.', doc: doc(bypass) },
  { title: 'Flatten at .60', note: 'Aspect 2.4 at station .60. The area falls there while the perimeter stays at 4 du.', doc: doc(flat), station: 2 },
  { title: 'Fit the cover', note: 'A removable cover closes the outlet: tilted shoulder, offset and rounded closure.', doc: doc(cover), look: [0.75, -1, 0.4] },
  { title: 'Ask for the impossible', note: 'Length 8 du between flanges 10 du apart. The request is refused and the last valid duct stays.', before: doc(bypass), doc: doc(invalid) },
  { title: 'Self-crossing', note: 'A wide loop with gentle curvature everywhere, whose two ends pass through each other.', before: { request: coupon.request, fixture: crossing.fixture }, doc: doc(crossing) },
  { title: 'Three options', note: 'One length, one perimeter, three routes. Compare them and pick one.', doc: doc({ request: options.base, fixture: options.fixture }), compare: true },
];
export const OPTIONS = options;
export const BUILT_IN = [
  presetBypass, presetFlat,
  { schema: 'duct-preset/1', name: 'Awkward flanges', ...doc(awkward) },
  { schema: 'duct-preset/1', name: 'U-turn', ...doc(uturn) },
  { schema: 'duct-preset/1', name: 'Transfer S-bend', ...doc(transfer) },
];
