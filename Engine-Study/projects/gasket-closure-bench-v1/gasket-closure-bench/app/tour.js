// Short review sequence. Each step sets mesh, view and magnifier, then says what to look for.
import { el } from './format.js';

export const STEPS = [
  { title: 'A closed strip', text: 'The magnifier shows A and B meeting on one line with no opening, and the coverage bar has no break.',
    go: (s) => s.generator({ approach: 0.7 }, 'flat', { focus: 'middle', view: 'start' }) },
  { title: 'The same picture, but open', text: 'The 3D view still looks shut. The section at the cursor shows an opening of about two millionths of a unit, and the verdict is open.',
    go: (s) => s.generator({ approach: 0.49995 }, 'flat', { focus: 'middle', view: 'start' }) },
  { title: 'A leak at one end', text: 'Find the flag above the map: contact stops just before the seam end, and the route passes there from inside to outside.',
    go: (s) => s.fixture('endpoint-leak-thin', { focus: 'break', view: 'top', half: 'B', overlays: { contact: true } }) },
  { title: 'A false bridge', text: 'A foreign patch fills the notch, so the strip looks complete. Its colour and the event list show a pair that must not touch.',
    go: (s) => s.fixture('false-bridge', { focus: 'break', view: 'angled', paint: 'material' }) },
  { title: 'A crossing', text: 'The crosshatched cells mark where A cuts into B. The section at the cursor measures the overlap, which a picture of touching surfaces would hide.',
    go: (s) => s.fixture('penetration', { focus: { s: 0.5, t: 0, zoom: 3 }, view: 'front', section: { on: true, axis: 't', value: 0 }, overlays: { route: false } }) },
  { title: 'A mesh from elsewhere', text: 'This curved gasket was not made by the generator. The narrow corner defect shows up in the same places: flag, coverage bar, route.',
    go: (s) => s.transfer({ focus: 'break', view: 'angled' }) },
];

export class Tour {
  constructor(host, stage, { onEnd } = {}) { this.host = host; this.stage = stage; this.onEnd = onEnd; this.index = -1; }
  get open() { return this.index >= 0; }
  async show(i) {
    this.index = i;
    const step = STEPS[i], last = i === STEPS.length - 1;
    this.host.hidden = false;
    this.host.replaceChildren(el('div', {}, el('strong', {}, `${i + 1} of ${STEPS.length}. ${step.title}`), step.text),
      el('div', { class: 'group' }, el('button', { type: 'button', disabled: i === 0, onclick: () => this.show(i - 1) }, 'Back'), el('button', { type: 'button', class: 'primary', onclick: () => (last ? this.end() : this.show(i + 1)) }, last ? 'Finish' : 'Next'), last ? null : el('button', { type: 'button', onclick: () => this.end() }, 'End tour')));
    this.host.querySelector('.primary').focus({ preventScroll: true });
    await step.go(this.stage);
  }
  end() { this.index = -1; this.host.hidden = true; this.host.replaceChildren(); this.onEnd?.(); }
}
