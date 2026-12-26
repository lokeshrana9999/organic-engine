// Pointer and keyboard handling for draggable grips inside an SVG.
let gesture = 0;

/**
 * Elements with data-grip are looked up in `grips()` by key. Each grip has `begin()` returning
 * move(dx, dy) in pixels, and `nudge(dx, dy)` in keyboard steps; both edit through app.live.
 */
export function makeDraggable(app, svg, grips) {
  let active = null;
  const find = (el) => { const key = el.closest?.('[data-grip]')?.dataset.grip; return key && grips().find((g) => g.key === key); };
  svg.addEventListener('pointerdown', (e) => {
    const grip = e.button === 0 && find(e.target);
    if (!grip) return;
    e.preventDefault();
    svg.setPointerCapture(e.pointerId);
    e.target.closest('[data-grip]').focus();
    active = { x: e.clientX, y: e.clientY, move: grip.begin(), group: `drag${++gesture}` };
  });
  svg.addEventListener('pointermove', (e) => {
    if (active) app.live(active.move(e.clientX - active.x, e.clientY - active.y), active.group);
  });
  const stop = () => { if (active) { active = null; app.settle(); } };
  for (const name of ['pointerup', 'pointercancel', 'lostpointercapture']) svg.addEventListener(name, stop);
  svg.addEventListener('keydown', (e) => {
    const step = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, 1], ArrowDown: [0, -1] }[e.key], grip = step && find(e.target);
    if (!grip) return;
    e.preventDefault();
    const n = e.shiftKey ? 10 : 1;
    app.edit(grip.nudge(step[0] * n, step[1] * n));
  });
  return { get dragging() { return active !== null; } };
}
