// Top bar: undo, redo, reset, presets and snapshots.
import { PRESET_SCHEMA, toSnapshot } from '../core/index.js';
import { button, h } from './dom.js';
import { BUILT_IN } from './steps.js';
import { chooseFile, download, fileName, readPreset, readSnapshot, savePreset, savedPresets, writePresets } from './storage.js';

export function createCommands(app, host) {
  const mac = /Mac/.test(navigator.platform), mod = mac ? '\u2318' : 'Ctrl+';
  const undo = button('Undo', () => app.undo(), { title: `${mod}Z` }), redo = button('Redo', () => app.redo(), { title: mac ? '\u21e7\u2318Z' : 'Ctrl+Shift+Z' });
  const available = () => { undo.disabled = !app.session.canUndo; redo.disabled = !app.session.canRedo; };
  app.subscribe(available); available();
  const reset = button('Reset', () => app.reset(), { title: 'Back to the straight coupon' });

  // Presets menu
  const list = h('ul', { class: 'preset-list' }), name = h('input', { type: 'text', 'aria-label': 'Preset name', placeholder: 'Name this design', maxlength: 60 });
  const menu = h('div', { class: 'menu', hidden: true }), opener = button('Presets', () => open(menu.hidden), { 'aria-expanded': 'false', 'aria-haspopup': 'true' });
  const open = (yes) => { menu.hidden = !yes; opener.setAttribute('aria-expanded', String(yes)); if (yes) { fill(); name.focus(); } };
  const load = (preset) => { app.settle(); app.run(() => app.session.loadPreset(preset), { fit: true, name: preset.name }); app.changed({ kind: 'step' }); app.say(`Loaded preset "${preset.name}".`); open(false); };
  const save = () => {
    const title = name.value.trim();
    if (!title) { app.say('Give the preset a name first.'); name.focus(); return; }
    const kept = savePreset(app.session.preset(title));
    app.say(kept ? `Saved preset "${title}".` : `Saved "${title}" until this page closes. The browser is not allowing storage here.`);
    name.value = ''; fill();
  };
  name.addEventListener('keydown', (e) => { if (e.key === 'Enter') save(); });
  const item = (p, own) => h('li', {}, button(p.name, () => load(p), { class: 'load' }), own && button('Delete', () => { writePresets(savedPresets().filter((q) => q.name !== p.name)); fill(); }, { 'aria-label': `Delete preset ${p.name}` }));
  function fill() {
    const own = savedPresets();
    list.replaceChildren(h('li', { class: 'head' }, 'Saved here'), ...(own.length ? own.map((p) => item(p, true)) : [h('li', { class: 'none' }, 'Nothing saved yet')]), h('li', { class: 'head' }, 'Supplied'), ...BUILT_IN.map((p) => item(p, false)));
  }
  const attempt = async (what, fn) => { try { await fn(); } catch (e) { app.say(`${what} was not loaded: ${e.message}`); } };
  const importPreset = () => attempt('The preset', async () => { const text = await chooseFile(); if (text !== null) load(readPreset(text)); });
  const exportPreset = () => { const title = name.value.trim() || 'Duct design'; download(fileName(title), app.session.preset(title)); app.say(`Exported "${title}" as ${PRESET_SCHEMA}.`); };
  menu.append(h('div', { class: 'save' }, name, button('Save', save)), list, h('div', { class: 'files' }, button('Import file', importPreset), button('Export file', exportPreset)));
  document.addEventListener('pointerdown', (e) => { if (!menu.hidden && !menu.parentElement.contains(e.target)) open(false); });
  menu.addEventListener('keydown', (e) => { if (e.key === 'Escape') { open(false); opener.focus(); } });

  // Snapshots
  const exportSnapshot = () => {
    const { result, fixture } = app.valid;
    download('duct-snapshot.json', toSnapshot(result, fixture, { source: 'duct-routing-studio' }));
    app.say(app.stale ? 'Exported the last valid result, not the refused request.' : 'Exported a snapshot of the duct on screen.');
  };
  const loadSnapshotFile = () => attempt('The snapshot', async () => {
    const text = await chooseFile();
    if (text === null) return;
    const { snapshot, design } = readSnapshot(text);
    app.load(design, { name: 'Snapshot' });
    app.changed({ kind: 'step' });
    const built = app.session.attempt.mesh?.positions, stored = snapshot.mesh.positions;
    const drift = built?.length === stored.length ? stored.reduce((m, v, i) => Math.max(m, Math.abs(v - built[i])), 0) : null;
    app.say(drift === null ? 'Snapshot loaded. Its stored mesh and the rebuilt one do not have the same vertices.' : drift === 0 ? 'Snapshot loaded. The rebuilt mesh equals the stored one exactly.' : `Snapshot loaded. The rebuilt mesh differs from the stored one by up to ${drift.toExponential(1)} du.`);
  });

  host.append(undo, redo, reset, h('span', { class: 'rule' }), h('div', { class: 'menu-host' }, opener, menu), h('span', { class: 'rule' }), button('Export snapshot', exportSnapshot), button('Load snapshot', loadSnapshotFile));

  document.addEventListener('keydown', (e) => {
    if (!(e.ctrlKey || e.metaKey) || e.altKey || !['z', 'y'].includes(e.key.toLowerCase())) return;
    const field = e.target.matches?.('input[type="text"]') ? e.target : null;
    // Half-typed text keeps the browser's own undo.
    if (field && field.dataset.shown !== undefined && field.value !== field.dataset.shown) return;
    e.preventDefault();
    if (e.key.toLowerCase() === 'y' || e.shiftKey) app.redo(); else app.undo();
  });
}
