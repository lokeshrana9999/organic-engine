// Presets in localStorage with an in-memory fallback, plus file helpers.
const KEY = 'gasket-closure-bench.presets.v1';

export class PresetStore {
  constructor(builtin = []) {
    this.builtin = new Map(builtin.map((p) => [p.name, p]));
    this.saved = new Map();
    this.persistent = true;
    try { for (const p of JSON.parse(localStorage.getItem(KEY) ?? '[]')) if (p?.name) this.saved.set(p.name, p); } catch { this.persistent = false; }
  }
  get(name) { return this.saved.get(name) ?? this.builtin.get(name); }
  set(preset) { this.saved.set(preset.name, preset); return this.#write(); }
  remove(name) { this.saved.delete(name); return this.#write(); }
  /** False when the browser refused to store: the presets then live until the tab closes. */
  #write() {
    try { localStorage.setItem(KEY, JSON.stringify([...this.saved.values()])); this.persistent = true; } catch { this.persistent = false; }
    return this.persistent;
  }
}

/** Offers a file. On a hosted page the browser blocks plain downloads, so the host's own save is used there. */
export async function download(name, text) {
  if (window.claude?.use) {
    const host = await window.claude.use('downloads');
    try { await host?.save({ filename: name, data: new Blob([text], { type: 'application/json' }) }); } catch { /* declined by the viewer */ }
    return;
  }
  const url = URL.createObjectURL(new Blob([text], { type: 'application/json' }));
  const a = document.createElement('a');
  a.href = url; a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 10000);
}
export const fileName = (text, suffix) => `${text.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'mesh'}.${suffix}.json`;
