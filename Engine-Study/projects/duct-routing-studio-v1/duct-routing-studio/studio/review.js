// Stepper for the short review sequence.
import { STEPS } from './steps.js';
import { h } from './dom.js';

export function createReview(app, host) {
  const items = STEPS.map((s, i) => h('button', { type: 'button', title: s.note, onclick: () => app.goToStep(i) }, h('span', { class: 'n' }, String(i + 1)), h('span', { class: 't' }, s.title)));
  host.append(h('ol', {}, items.map((b) => h('li', {}, b))));
  const update = () => items.forEach((b, i) => { if (i === app.origin.step) b.setAttribute('aria-current', 'step'); else b.removeAttribute('aria-current'); });
  app.subscribe(update);
  update();
}
