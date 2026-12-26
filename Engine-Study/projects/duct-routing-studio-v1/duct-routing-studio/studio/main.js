// Entry point: creates the studio state and mounts every panel.
import { createApp } from './app.js';
import { createCommands } from './commands.js';
import { createCompare } from './compare.js';
import { button } from './dom.js';
import { createElevation } from './elevation.js';
import { createInspector } from './inspector.js';
import { createResults } from './results.js';
import { createReview } from './review.js';
import { createStationPlot } from './station-plot.js';
import { createViewPanel } from './view-panel.js';

const at = (id) => document.getElementById(id);
const app = createApp(), notice = at('notice');
app.say = (text) => { notice.textContent = text; };

createReview(app, at('review'));
createCommands(app, at('commands'));
const view = createViewPanel(app, at('view'));
let inspector = null;
createResults(app, at('results'), { showLock: () => inspector.showLock() });
createElevation(app, at('elevation'));
createStationPlot(app, at('plot'));
inspector = createInspector(app, at('inspector'));
const compare = createCompare(app, at('compare'));
at('commands').prepend(button('Compare options', () => compare.open()));

// Read-only hooks for scripts/browser-check.mjs, plus the same camera commands the buttons use.
window.__studio = {
  session: app.session,
  undo: app.undo, redo: app.redo, reset: app.reset,
  stats: app.stats,
  state: () => {
    const { attempt } = app.session, { stale } = app, { request, fixture } = app.doc;
    return {
      status: attempt.status, stale, code: attempt.issues[0]?.code ?? null, goals: attempt.goals, request, fixture, step: app.origin.step, edited: app.edited, selected: app.selected,
      shown: { length: app.valid.result.achieved.length.smooth, vertices: app.valid.result.mesh.topology.vertexCount }, cut: view.cut, explanation: app.explanation, options: compare.rows?.map((r) => ({ name: r.name, goalsMet: r.goalsMet, cause: r.explanation.cause })) ?? null,
    };
  },
  displayedPositions: view.displayedPositions,
  camera: view.camera,
  setCamera: view.setView,
  edit: (fn) => app.edit(fn),
};
