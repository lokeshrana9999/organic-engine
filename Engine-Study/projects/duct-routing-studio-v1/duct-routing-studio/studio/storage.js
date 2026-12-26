// Saved presets, JSON files in and out, and the checks a loaded file has to pass.
import { PRESET_SCHEMA, loadSnapshot, normalizeRequest } from '../core/index.js';
import { h } from './dom.js';

const KEY = 'duct-routing-studio/presets';
let memory = [], persistent = true;

export function savedPresets() {
  try { return JSON.parse(localStorage.getItem(KEY)) ?? []; } catch { persistent = false; return memory; }
}
/** Returns true when the browser really kept it, false when it only lives until the page closes. */
export function writePresets(list) {
  memory = list;
  try { localStorage.setItem(KEY, JSON.stringify(list)); persistent = true; } catch { persistent = false; }
  return persistent;
}
export function savePreset(preset) { return writePresets([...savedPresets().filter((p) => p.name !== preset.name), preset]); }

export function download(name, value) {
  const url = URL.createObjectURL(new Blob([`${JSON.stringify(value)}\n`], { type: 'application/json' })), a = h('a', { href: url, download: name });
  document.body.append(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
export const fileName = (name) => `${name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'design'}.json`;

/** Opens a file chooser and resolves with the text, or null when the user backs out. */
export function chooseFile() {
  return new Promise((resolve) => {
    const input = h('input', { type: 'file', accept: '.json,application/json', class: 'filepick', 'aria-label': 'Choose a JSON file' });
    input.addEventListener('change', async () => { const file = input.files[0]; input.remove(); resolve(file ? file.text() : null); });
    input.addEventListener('cancel', () => { input.remove(); resolve(null); });
    document.body.append(input); input.click();
  });
}

const vec = (v) => Array.isArray(v) && v.length === 3 && v.every(Number.isFinite);
/** Fills omitted request fields with defaults and refuses a file the editor could not show. */
function readDesign({ request, fixture }) {
  for (const side of ['inlet', 'outlet']) {
    const f = fixture?.flanges?.[side];
    if (!vec(f?.origin) || !vec(f?.tangent) || !Array.isArray(f?.loop) || !f.loop.every(vec)) throw new Error(`the ${side} flange needs an origin, a tangent and a loop of xyz points`);
  }
  const o = fixture.obstacle ?? null;
  if (o && !(vec(o.center) && vec(o.size))) throw new Error('the beam needs a centre and a size');
  return { request: normalizeRequest(request), fixture: { ...fixture, obstacle: o && { yawDeg: 0, ...o, name: String(o.name ?? 'beam') } } };
}
export function readPreset(text) {
  const p = JSON.parse(text);
  if (p?.schema !== PRESET_SCHEMA) throw new Error(`expected ${PRESET_SCHEMA}, got ${p?.schema ?? 'no schema'}`);
  return { ...p, name: String(p.name ?? 'Imported'), ...readDesign(p) };
}
export function readSnapshot(text) {
  const snapshot = loadSnapshot(text);
  return { snapshot, design: readDesign(snapshot) };
}
