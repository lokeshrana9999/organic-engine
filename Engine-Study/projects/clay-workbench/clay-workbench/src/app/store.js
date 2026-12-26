// Saved presets. Storage can be missing or throw (sandboxed frames, private modes), so every access is guarded and
// presets then live for the page only.
const KEY = 'clay-workbench/presets/1';
let memory = {};
export const storage = {
  persistent: true,
  all() {
    try { return JSON.parse(localStorage.getItem(KEY) ?? '{}'); } catch { this.persistent = false; return memory; }
  },
  save(name, preset) {
    const next = { ...this.all(), [name]: preset };
    memory = next;
    try { localStorage.setItem(KEY, JSON.stringify(next)); this.persistent = true; } catch { this.persistent = false; }
    return this.persistent;
  },
};

// Fixture files that ship with the project. The single-file build embeds them under the same ids.
export const fixtureFiles = [['transfer-sleeve', 'Transfer sleeve'], ['transfer-sleeve-ringloop', 'Transfer sleeve, ring loop']];
export async function loadFixture(name) {
  const inline = document.getElementById(`fixture-${name}`);
  if (inline) return JSON.parse(inline.textContent);
  const res = await fetch(new URL(`../../fixtures/${name}.json`, import.meta.url));
  if (!res.ok) throw new Error(`fixtures/${name}.json is not available (${res.status})`);
  return res.json();
}
