// Built-in setups and saved ones. A built-in with `before` is loaded in two
// steps, so the last working pose stays on screen next to the rejected request.
export const PRESETS = [
  { id: 'default', name: 'Default leaf', about: '160 mm leaf over a 14 mm branch, 120° wrap', request: {}, fixture: {} },
  { id: 'strip', name: 'Measured strip', about: 'Narrow flat strip, 90° wrap on a round branch', request: { controls: { cup: 0, looseTip: 20 }, route: { wrap: 90 } }, fixture: { name: 'measured-strip', blade: { profile: 'strip', length: 160, maxWidth: 6, rootWidth: 6, tipWidth: 6 } } },
  { id: 'half-turn', name: 'Half turn', about: '180° wrap with a 25 mm free tip', view: [0.2, 0.32, 0.93], request: { controls: { looseTip: 25 }, route: { wrap: 180 } }, fixture: {} },
  { id: 'too-short', name: 'Too short', about: 'A 24 mm branch asks for more leaf than there is', view: [0.62, -0.3, 0.7], before: { request: { route: { wrap: 150 } } }, request: { route: { wrap: 210 } }, fixture: { name: 'thick-branch', branch: { radius: 24, center: [64, -24.3, 0], length: 80 } } },
  { id: 'edge-clip', name: 'Curled edge clips', about: 'The spine clears, the left edge cuts the branch', before: { request: { controls: { curlLeft: 0 } } }, view: [-0.6, 0.35, -0.75], request: { mode: 'free', controls: { cup: 0, curlLeft: -90 } }, fixture: { branch: { center: [60, -15, 0] } } },
  { id: 'transfer', name: 'Curved oval branch', about: 'Tapered, bent and turned, 150° wrap', request: { route: { wrap: 150 } }, fixture: { name: 'curved-oval-branch', branch: { yaw: 10, tilt: 8, center: [60, -20, 4], oval: 0.7, ovalAngle: 30, taper: 0.05, bend: 0.005 } } },
  { id: 'from-below', name: 'From below', about: 'Rolls under the branch, front face touching', request: { base: { pitch: -10 }, controls: { looseTip: 25 }, route: { face: 'front', wrap: 150 } }, fixture: { branch: { center: [60, 14.3, 0] } } },
  { id: 'curled-tip', name: 'Curled tip', about: 'Quarter turn, then the free tip curls back', request: { controls: { tipBend: -180, looseTip: 50 }, route: { wrap: 100 } }, fixture: {} },
  { id: 'hanging', name: 'Hanging loose', about: 'Free pose, beside the branch', request: { mode: 'free', base: { pitch: 40 }, controls: { rootBend: -50, middleBend: -90, tipBend: 40, roll: 15, cup: 24 } }, fixture: { branch: { center: [20, -45, 0] } } },
];

export const PRESET_FORMAT = 'leaf-curling-studio/preset';
const KEY = 'leaf-curling-studio/presets/v1', isObj = (v) => v && typeof v === 'object' && !Array.isArray(v);
let memory = [], persistent = null;
const read = () => {
  if (persistent === false) return memory;
  try { const raw = localStorage.getItem(KEY), list = raw ? JSON.parse(raw) : []; persistent = true; return Array.isArray(list) ? list.filter((p) => p?.name && isObj(p.request) && isObj(p.fixture)) : []; } catch { persistent = false; return memory; }
};
const write = (list) => { memory = list; try { localStorage.setItem(KEY, JSON.stringify(list)); persistent = true; } catch { persistent = false; } return persistent; };

export const savedPresets = () => read();
/** Returns false when the browser will not keep it after this tab closes. */
export const savePreset = (name, request, fixture) => write([...read().filter((p) => p.name !== name), { name, request: structuredClone(request), fixture: structuredClone(fixture) }]);
export const deletePreset = (name) => write(read().filter((p) => p.name !== name));
export const presetJSON = (name, request, fixture) => ({ format: PRESET_FORMAT, version: 1, name, request, fixture });
export function parsePreset(o) {
  if (o?.format !== PRESET_FORMAT) throw new Error('This is not a preset file from Leaf Curling Studio.');
  if (o.version !== 1) throw new Error(`Preset version ${o.version} is not supported; this editor reads version 1.`);
  if (!isObj(o.request) || !isObj(o.fixture)) throw new Error('The preset has no request or fixture in it.');
  return { name: String(o.name || 'Imported preset').slice(0, 60), request: o.request, fixture: o.fixture };
}
