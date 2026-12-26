// Extras for the single-file build (scripts/build-single.js). The served editor does not load this.
const { bench } = window.__sd;

// Side panels leave too little room for the model in a narrow window, so start with them closed there.
if (innerWidth < 900) document.getElementById('toggle-right').click();
if (innerWidth < 640) {
  document.getElementById('toggle-left').click();
  document.getElementById('overlay-menu').open = false;
}
// The model was framed for the smaller view; frame it again once the layout has settled.
if (innerWidth < 900) requestAnimationFrame(() => requestAnimationFrame(() => document.getElementById('frame-part').click()));

// Where the hosting page can hand state over to a newer version of itself, keep the current edit.
const hot = window.claude?.hot;
hot?.snapshot?.(() => (bench.mode === 'edit' && bench.defaults ? { preset: bench.makePreset('current') } : {}));
hot?.ready?.(async ({ preset } = {}) => { if (preset) await bench.applyPreset(preset); });
