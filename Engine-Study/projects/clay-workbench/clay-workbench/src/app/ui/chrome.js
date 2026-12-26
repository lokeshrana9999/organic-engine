import { h, icon, segmented } from './dom.js';

export const TOOLS = [
  ['orbit', 'Orbit', 'O'], ['groove', 'Groove', 'G'], ['ridge', 'Ridge', 'R'], ['stamp', 'Stamp', 'S'], ['select', 'Select stroke', 'E'],
];
const KEYS = [
  ['O, G, R, S, E', 'Orbit, groove, ridge, stamp, select stroke'], ['Drag', 'Use the active tool'], ['Right-drag or Space', 'Orbit while a brush is active'],
  ['Shift-drag, middle', 'Pan'], ['Wheel', 'Zoom at the pointer'], ['W', 'Wire or clay, same framing'], ['A, B, X', 'Display A, display B, wipe'],
  ['H', 'Hold the measured camera'], ['1 to 6', 'Front, back, left, right, top, bottom'], ['P', 'Perspective or orthographic'], ['0', 'Reset view'],
  ['L', 'Grazing light'], ['C', 'Section'], ['D', 'Diagnostics'], ['[ and ]', 'Brush radius'], ['Delete', 'Remove the selected stroke'],
  ['Ctrl Z, Ctrl Shift Z', 'Undo, redo'], ['Esc', 'Deselect, close'],
];

export function popover(button, panel) {
  const close = () => { panel.hidden = true; button.setAttribute('aria-expanded', 'false'); };
  button.setAttribute('aria-expanded', 'false');
  button.addEventListener('click', () => {
    const open = panel.hidden;
    document.dispatchEvent(new CustomEvent('close-popovers'));
    if (!open) return;
    panel.hidden = false;
    button.setAttribute('aria-expanded', 'true');
    const r = button.getBoundingClientRect();
    panel.style.top = `${r.bottom + 6}px`;
    panel.style.left = `${Math.max(8, Math.min(r.left, innerWidth - panel.offsetWidth - 8))}px`;
    panel.querySelector('button,select,a')?.focus();
  });
  document.addEventListener('close-popovers', close);
  document.addEventListener('pointerdown', (e) => { if (!panel.hidden && !panel.contains(e.target) && !button.contains(e.target)) close(); });
  panel.addEventListener('keydown', (e) => { if (e.key === 'Escape') { close(); button.focus(); e.stopPropagation(); } });
  return close;
}

export function createChrome(app) {
  const c = app.commands;
  const btn = (name, label, fn, key, text) => h('button', { type: 'button', class: `btn ${text ? '' : 'square'}`, title: key ? `${label} (${key})` : label, 'aria-label': label, onclick: fn }, name ? icon(name) : null, text ?? null);

  // ---- top bar
  const picker = h('select', { 'aria-label': 'Open an example, preset or saved setup', onchange: () => c.openEntry(picker.value) });
  const fileButton = h('button', { type: 'button', class: 'btn' }, 'File', icon('down', 12));
  const fileInput = h('input', { type: 'file', accept: '.json,application/json', hidden: true, 'aria-label': 'Open a JSON file', onchange: () => { if (fileInput.files[0]) c.openFile(fileInput.files[0]); fileInput.value = ''; } });
  const nameInput = h('input', { type: 'text', 'aria-label': 'Name for the saved preset', placeholder: 'Preset name', maxlength: 40 });
  const item = (text, note, fn) => h('button', { type: 'button', class: 'menu-item', onclick: () => { document.dispatchEvent(new CustomEvent('close-popovers')); fn(); } }, h('span', { text }), h('small', { text: note }));
  const save = () => { document.dispatchEvent(new CustomEvent('close-popovers')); c.savePreset(nameInput.value.trim()); };
  const fileMenu = h('div', { class: 'popover menu', hidden: true, role: 'dialog', 'aria-label': 'File' },
    item('Open file\u2026', 'Fixture, preset or snapshot, JSON', () => fileInput.click()),
    h('form', { class: 'menu-save', onsubmit: (e) => { e.preventDefault(); save(); } }, nameInput, h('button', { class: 'btn', type: 'submit' }, 'Save')),
    item('Download preset', 'Strokes, settings and fixture', c.downloadPreset),
    item('Export snapshot', 'Versioned meshes with parentage', c.exportSnapshot));
  popover(fileButton, fileMenu);

  const undo = btn('undo', 'Undo', c.undo, 'Ctrl+Z'), redo = btn('redo', 'Redo', c.redo, 'Ctrl+Shift+Z'), reset = btn('reset', 'Reset to the opened state', c.reset);
  const view = segmented('Visible display', [['A', 'A', 'Display A (A)'], ['wipe', 'A | B', 'Wipe between A and B (X)'], ['B', 'B', 'Display B (B)']], c.setView, 'narrow');
  const shade = segmented('Shading', [['clay', 'Clay', 'Matte clay (W switches)'], ['wire', 'Wire', 'Triangle edges at the same framing (W)']], (v) => c.setWire(v === 'wire'));
  const light = btn('light', 'Grazing light', c.toggleLight, 'L', 'Grazing');
  const section = btn('section', 'Section', c.toggleSection, 'C', 'Section');
  const projection = segmented('Projection', [['persp', 'Persp', 'Perspective (P)'], ['ortho', 'Ortho', 'Orthographic (P)']], (v) => c.setOrtho(v === 'ortho'));
  const views = h('select', { 'aria-label': 'Orthographic view', onchange: () => { if (views.value) c.orthoView(views.value); } },
    h('option', { value: '', text: 'View' }), ['front', 'back', 'left', 'right', 'top', 'bottom'].map((v, i) => h('option', { value: v, text: `${v[0].toUpperCase()}${v.slice(1)}  ${i + 1}` })));
  const home = btn('home', 'Reset view', c.resetView, '0');
  const hold = btn('hold', 'Hold the measured camera', c.toggleHold, 'H', 'Hold');
  const helpButton = btn('help', 'Keyboard shortcuts', () => {}, '?');
  const help = h('div', { class: 'popover help', hidden: true, role: 'dialog', 'aria-label': 'Keyboard shortcuts' }, h('dl', {}, KEYS.map(([k, t]) => [h('dt', { text: k }), h('dd', { text: t })])));
  popover(helpButton, help);
  const review = h('button', { type: 'button', class: 'btn', onclick: c.startReview }, 'Review');
  const panelButton = btn('panel', 'Show or hide the inspector', c.toggleInspector, 'I');

  const top = h('header', { class: 'topbar' },
    h('h1', { text: 'Clay Workbench' }), picker, fileButton, fileInput,
    h('span', { class: 'group' }, undo, redo, reset), h('span', { class: 'grow' }),
    view, shade, h('span', { class: 'group' }, light, section), h('span', { class: 'grow' }),
    projection, views, h('span', { class: 'group' }, home, hold), h('span', { class: 'group' }, review, helpButton), h('span', { class: 'panel-toggle' }, panelButton));

  // ---- tool rail
  const tools = TOOLS.map(([id, label, key]) => h('button', { type: 'button', class: 'tool', 'data-tool': id, 'aria-pressed': 'false', title: `${label} (${key})`, 'aria-label': label, onclick: () => c.setTool(id) }, icon(id, 20), h('span', { text: id === 'select' ? 'Select' : label })));
  const rail = h('nav', { class: 'rail', 'aria-label': 'Tools' }, tools);

  // ---- status strip
  const mark = h('span', { class: 'mark' }), message = h('span', { class: 'message', role: 'status', 'aria-live': 'polite' });
  const counts = h('span', { class: 'counts' }), times = h('span', { class: 'times' });
  const dismiss = h('button', { type: 'button', class: 'btn small', hidden: true, 'aria-label': 'Return to the last valid request', title: 'Return to the last valid request', onclick: c.undo }, 'Undo');
  const raise = h('button', { type: 'button', class: 'btn small', hidden: true, onclick: () => c.raiseBudget() });
  const status = h('footer', { class: 'status' }, mark, message, raise, dismiss, h('span', { class: 'grow' }), counts, times);
  const progress = h('div', { class: 'progress', hidden: true, role: 'progressbar', 'aria-label': 'Refining' }, h('i'));

  return {
    top, rail, status, progress, popovers: [fileMenu, help], helpButton,
    setEntries(groups, current) {
      picker.replaceChildren(...groups.filter(([, items]) => items.length).map(([label, items]) => h('optgroup', { label }, items.map(([value, text]) => h('option', { value, text })))));
      picker.value = current;
      if (picker.selectedIndex < 0) { picker.prepend(h('option', { value: '', text: app.state.title ?? 'Imported' })); picker.selectedIndex = 0; }
    },
    update(s) {
      for (const t of tools) t.setAttribute('aria-pressed', String(t.dataset.tool === s.tool));
      undo.disabled = !s.canUndo; redo.disabled = !s.canRedo;
      view.setValue(s.view); shade.setValue(s.wire ? 'wire' : 'clay');
      projection.setValue(s.ortho ? 'ortho' : 'persp');
      projection.setEnabled(!s.held); views.disabled = s.held;
      views.value = s.orthoName ?? '';
      const press = (b, on) => b.setAttribute('aria-pressed', String(Boolean(on)));
      press(light, s.light === 'grazing'); press(section, s.section.on); press(hold, s.held); press(panelButton, s.inspector);
      mark.className = `mark ${s.statusKind}`;
      mark.replaceChildren(icon({ ok: 'ok', busy: 'unknown', unverified: 'unknown' }[s.statusKind] ?? 'bad', 12));
      if (message.textContent !== s.message) message.textContent = s.message;
      message.title = s.message;
      raise.hidden = !s.raiseTo || s.busy; raise.textContent = `Raise budget to ${Number(s.raiseTo).toLocaleString('en-US')}`;
      dismiss.hidden = !(s.stale && s.canUndo);
      counts.replaceChildren(...s.countsText.map(([k, v]) => h('span', {}, h('b', { text: k }), ` ${v}`)));
      times.textContent = s.timesText;
      progress.hidden = !s.busy;
    },
  };
}
