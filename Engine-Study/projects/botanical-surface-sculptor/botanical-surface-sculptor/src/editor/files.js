// Saving and opening: presets, recipes, snapshots and OBJ. Everything stays on this computer.
import { sentence } from './words.js';
import { applyRecipe, toOBJ, toRecipe, toSnapshot, validateRequest } from '../core/index.js';

export const PRESET_SCHEMA = 'bss/preset@1';
const STORE = 'bss.presets';

export function download(name, text, type = 'application/json') {
  const url = URL.createObjectURL(new Blob([text], { type }));
  const a = document.createElement('a');
  a.href = url; a.download = name;
  document.body.append(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 5000);
}

export const fileName = (title, suffix) => `${(title || 'leaf').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'leaf'}${suffix}`;

export const makePreset = (app, name) => ({ schema: PRESET_SCHEMA, name, request: app.request, fixture: app.fixture });

/** localStorage can be missing, full or forbidden (file://, private windows). */
export const presetStore = {
  list() { try { const v = JSON.parse(localStorage.getItem(STORE) ?? '[]'); return Array.isArray(v) ? v : []; } catch { return []; } },
  save(preset) {
    try { localStorage.setItem(STORE, JSON.stringify([preset, ...this.list().filter((p) => p.name !== preset.name)])); return true; } catch { return false; }
  },
  has(name) { return this.list().some((p) => p.name === name); },
  remove(name) { try { localStorage.setItem(STORE, JSON.stringify(this.list().filter((p) => p.name !== name))); return true; } catch { return false; } },
};

export const exportSnapshot = (app) => JSON.stringify(toSnapshot(app.result, app.goodRequest, app.goodFixture));
export const exportRecipe = (app) => JSON.stringify(toRecipe(app.request, app.fixture), null, 1);
export const exportOBJ = (app) => toOBJ(app.result.mesh);

/**
 * Work out what a JSON file is and turn it into something the editor can load.
 * A recipe from another leaf comes back with `match` instead: its landmarks have to be matched first.
 */
export async function readDocument(text, app, name) {
  let json;
  try { json = JSON.parse(text); } catch { throw new Error('This file is not readable JSON, so nothing was changed.'); }
  const schema = String(json?.schema ?? '');
  const title = json.name ?? name;
  if (schema.startsWith('bss/preset@') || (json.request && !schema.startsWith('bss/snapshot'))) return checked({ request: json.request, fixture: json.fixture ?? app.fixture, title, kind: 'preset' });
  if (schema.startsWith('bss/recipe@')) {
    let request;
    try { request = applyRecipe(app.request, json, app.fixture); } catch (err) {
      if (err.code === 'CORRESPONDENCE_REQUIRED') return { kind: 'recipe', match: json };
      throw new Error('This recipe is incomplete, so nothing was changed.');
    }
    return checked({ request, fixture: app.fixture, title: app.title, kind: 'recipe' });
  }
  if (schema.startsWith('bss/request@')) return checked({ request: json, fixture: app.fixture, title, kind: 'request' });
  if (schema.startsWith('bss/snapshot@')) {
    let snapshot;
    try { snapshot = await app.engine.call('openSnapshot', [text]); } catch (err) {
      throw new Error(`This snapshot is damaged or was changed, so it was not opened. ${sentence({ message: err.message.replace(/^Snapshot refused: /, '') })}`);
    }
    return { request: snapshot.request, fixture: snapshot.fixture, title, kind: 'snapshot', snapshot };
  }
  throw new Error('This file is not a leaf preset, recipe or snapshot, so nothing was changed.');
}

function checked(doc) {
  if (!doc.request || !Array.isArray(doc.request.layers)) throw new Error('This file has no layer stack, so nothing was changed.');
  const verdict = validateRequest(doc.request, doc.fixture);
  const bad = verdict.diagnostics.find((d) => d.code === 'BAD_SCHEMA' || d.code === 'CORRESPONDENCE_REQUIRED');
  if (bad?.code === 'BAD_SCHEMA') throw new Error(`This file cannot be used, so nothing was changed. ${sentence(bad, (id) => doc.request.layers.find((l) => l?.id === id)?.name ?? id)}`);
  if (bad) throw new Error('These layers were made on another leaf, which the file does not contain. Open that leaf and save its layers as a recipe to move them here.');
  return doc;
}
