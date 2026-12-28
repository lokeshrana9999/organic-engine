// Worked examples of different kinds of object. Words for real things belong here and in the presets, not in the general help.
export interface Example { tool: 'apply_edit'; note: string; ops: readonly Record<string, unknown>[]; more?: readonly string[] }

export const EXAMPLES: Readonly<Record<string, Example>> = {
  lamp: {
    tool: 'apply_edit', note: 'A wall lamp: a pipe between two fixed ends, flattened where it bends, a fan with uneven halves growing on it, and a ribbon twisted beside it.',
    ops: [
      { op: 'add', part: 'pipe', spec: { type: 'tube', to: { position: [70, 0, 70], direction: [1, 0, 0] }, length: 125, base: { facing: [1, 0, 0] }, radius: 6, section: 'rounded', keep: 'outline', oval: [[0, 1], [0.3, 1], [0.5, 2], [0.7, 1], [1, 1]] } },
      { op: 'add', part: 'fan', spec: { type: 'sheet', on: { part: 'pipe', at: 0.25, around: 180 }, angle: 70, length: 45, thickness: 1, width: { left: [[0.1, 2], [0.5, 12], [0.9, 22]], right: [[0.1, 2], [0.5, 8], [0.9, 14]] }, effects: { dish: { do: 'cup', amount: 30 }, tip: { do: 'bend', amount: -50, where: { along: [0.6, 1] } } } } },
      { op: 'add', part: 'ribbon', spec: { type: 'sheet', base: { position: [0, 60, 0], direction: [0, 0, 1], facing: [1, 0, 0] }, length: 100, width: [[0.05, 10], [0.95, 10]], effects: { turn: { do: 'twist', amount: 270 }, lean: { do: 'bend', amount: 50 } } } },
      { op: 'set', path: 'detail.vertices', value: 20000 },
    ],
  },
  vase: {
    tool: 'apply_edit', note: 'Patterns on three general parts: a jar with rings and a band of slanting ribs, a handle with streaks on its outer side, and a strip with ribs on one half of its back.',
    ops: [
      { op: 'add', part: 'jar', spec: { type: 'solid', length: 90, sections: [{ at: 0.15, width: 40, height: 40 }, { at: 0.45, width: 62, height: 62 }, { at: 0.85, width: 30, height: 30 }], effects: { rings: { do: 'relief', amount: 0.8, field: { make: 'rings', count: 24 }, where: { along: [0.15, 0.4] } }, slant: { do: 'relief', amount: -0.7, field: { make: 'ribs', count: 28, direction: 60 }, where: { along: [0.5, 0.75] } } } } },
      { op: 'add', part: 'handle', spec: { type: 'tube', base: { position: [55, 0, 20] }, length: 70, radius: 5, effects: { arch: { do: 'bend', amount: -120 }, bark: { do: 'relief', amount: 0.5, field: { make: 'noise', spacing: 4, stretch: 5 }, where: { along: [0.2, 0.8], around: [90, 270] } } } } },
      { op: 'add', part: 'strip', spec: { type: 'sheet', base: { position: [0, 60, 0] }, length: 90, thickness: 1.4, width: [[0.05, 22], [0.95, 22]], effects: { ribs: { do: 'relief', amount: 0.4, field: { make: 'ribs', count: 8 }, where: { face: 'back', side: 'left' } } } } },
      { op: 'set', path: 'detail.vertices', value: 40000 },
    ],
  },
  cushion: {
    tool: 'apply_edit', note: 'Networks of lines and stamps: a cushion with a groove as its seam and a row of dimples, a fan with ribs that spread out, and a pipe with a groove winding round it.',
    ops: [
      { op: 'add', part: 'cushion', spec: { type: 'solid', length: 100, base: { direction: [1, 0, 0], facing: [0, 0, 1] }, seam: [0, 1, 0], sections: [{ at: 0.12, width: 70, height: 22 }, { at: 0.5, width: 84, height: 34 }, { at: 0.88, width: 70, height: 22 }], networks: { seam: { make: 'lines', width: 4, lines: { left: { points: [[0, 0], [1, 0]] }, right: { points: [[0, 180], [1, 180]] } } }, dots: { make: 'stamps', points: [[0.2, 90], [0.8, 90]], count: 5, width: 9 } }, effects: { seam: { do: 'relief', amount: -1.5, field: { make: 'network', of: 'seam' } }, dots: { do: 'relief', amount: -1.5, field: { make: 'network', of: 'dots' } } } } },
      { op: 'add', part: 'fan', spec: { type: 'sheet', base: { position: [0, 90, 0] }, length: 80, width: [[0.1, 30], [0.5, 80], [0.85, 90]], thickness: 1.6, networks: { ribs: { make: 'branches', count: 5, starts: [0.02, 0.12], angle: [[0, 75], [1, 12]], curve: 0.1, reach: 0.95, width: 3, mainWidth: 3, taper: 0.3, height: 1 } }, effects: { ribs: { do: 'relief', amount: 0.8, field: { make: 'network', of: 'ribs' }, where: { face: 'front' } } } } },
      { op: 'add', part: 'pipe', spec: { type: 'tube', base: { position: [0, -80, 0] }, length: 100, radius: 8, networks: { wind: { make: 'lines', width: 3, lines: { one: { points: [[0.1, 0], [0.9, 1080]] } } } }, effects: { bend: { do: 'bend', amount: 60 }, wind: { do: 'relief', amount: -0.8, field: { make: 'network', of: 'wind' } } } } },
      { op: 'set', path: 'detail.vertices', value: 60000 },
    ],
  },
  rack: {
    tool: 'apply_edit', note: 'Parts on any surface and rows of copies: a curved fan with a row of short tubes on its face, a cushion with a ring of round studs, and a bent pipe with fins along one side that get shorter.',
    ops: [
      { op: 'add', part: 'fan', spec: { type: 'sheet', base: { position: [0, 90, 0] }, length: 60, width: [[0.1, 12], [0.5, 40], [0.9, 50]], thickness: 1.2, effects: { arch: { do: 'bend', amount: 50 }, dish: { do: 'cup', amount: 25 } } } },
      { op: 'add', part: 'pegs', spec: { type: 'tube', on: { part: 'fan' }, angle: 90, length: 8, radius: 1, repeat: { make: 'along', count: 5, between: [0.2, 0.8], each: { 2: { length: 12, colour: '#c0563f' } } } } },
      { op: 'add', part: 'cushion', spec: { type: 'solid', length: 40, sections: [{ at: 0.5, width: 60, height: 60 }] } },
      { op: 'add', part: 'studs', spec: { type: 'tube', on: { part: 'cushion', at: 0.5, blend: 0.6 }, angle: 90, length: 3, radius: 2.5, repeat: { make: 'around', count: 8 } } },
      { op: 'add', part: 'pipe', spec: { type: 'tube', base: { position: [0, -90, 0] }, length: 120, radius: 6, effects: { arch: { do: 'bend', amount: 80 } } } },
      { op: 'add', part: 'fins', spec: { type: 'sheet', on: { part: 'pipe', around: 180 }, angle: 90, roll: 90, length: 12, width: [[0.1, 7], [0.9, 5]], thickness: 1, repeat: { make: 'along', count: 5, between: [0.15, 0.85], change: [{ path: 'length', times: [[0, 1], [1, 0.5]] }] } } },
      { op: 'set', path: 'detail.vertices', value: 50000 },
    ],
  },
  shutter: {
    tool: 'apply_edit', note: 'Contact: a flattened pipe with a strap round it and a bandage that winds up it, and a cone of overlapping plates on a post that opens with `opening`. The distance between the two is measured with every build.',
    ops: [
      { op: 'add', part: 'pipe', spec: { type: 'tube', length: 160, radius: 8, oval: 1.6 } },
      { op: 'add', part: 'strap', spec: { type: 'strip', on: { part: 'pipe', at: 0.2 }, length: 100, width: [[0.1, 9], [0.9, 9]], wrap: 200, tipBend: -30, colour: '#a0522d' } },
      { op: 'add', part: 'bandage', spec: { type: 'strip', on: { part: 'pipe', at: 0.45 }, heading: 20, length: 215, width: [[0.1, 7], [0.9, 7]], wrap: 720, colour: '#e8e2d2' } },
      { op: 'add', part: 'post', spec: { type: 'tube', base: { position: [0, 90, 0] }, length: 50, radius: 3 } },
      { op: 'add', part: 'cone', spec: { type: 'packed-rings', on: { part: 'post', at: 1 }, opening: 0.5, rings: [{ count: 8, length: 40, width: [[0.02, 6], [0.98, 12]], open: { angle: 60, curve: 0, cup: 0 } }] } },
      { op: 'set', path: 'distances', value: [{ a: 'cone', b: 'pipe', least: 10 }] },
      { op: 'set', path: 'detail.vertices', value: 50000 },
    ],
  },
  pennant: {
    tool: 'apply_edit', note: 'Surfaces moved as a whole: a ribbon whose left edge is ruffled to 1.3 times its length, a fan with a dent in the middle, and a pipe whose free end is shifted and turned while the other end is held.',
    ops: [
      { op: 'add', part: 'ribbon', spec: { type: 'sheet', base: { position: [0, 0, 60], direction: [1, 0, 0], facing: [0, 0, 1] }, length: 120, width: [[0.05, 26], [0.95, 26]], effects: { bend: { do: 'bend', amount: 40 }, ruffle: { do: 'displace', longer: 1.3, field: { make: 'waves', count: 7 }, where: { side: 'left', along: [0.1, 0.9] } } } } },
      { op: 'add', part: 'fan', spec: { type: 'sheet', base: { position: [0, 90, 0] }, length: 80, width: [[0.1, 30], [0.5, 80], [0.85, 90]], thickness: 1.6, networks: { spot: { make: 'stamps', points: [[0.55, 0]], width: 36 } }, effects: { dent: { do: 'displace', amount: -6, field: { make: 'network', of: 'spot' } } } } },
      { op: 'add', part: 'pipe', spec: { type: 'tube', base: { position: [0, -80, 0] }, length: 120, radius: 8, effects: { bend: { do: 'bend', amount: 70 }, end: { do: 'move', shift: [6, 8, 0], turn: [25, 0, 20], where: { along: [0.5, 1], soft: 0.4 } } } } },
      { op: 'set', path: 'detail.vertices', value: 40000 },
    ],
  },
  clasp: {
    tool: 'apply_edit', note: 'A part that rests on itself: a band folded over until its end lies on its start, at a number that `close` finds.',
    ops: [
      { op: 'add', part: 'band', spec: { type: 'sheet', length: 100, width: [[0.05, 20], [0.95, 20]], thickness: 2, effects: { fold: { do: 'bend', amount: 150, where: { along: [0.4, 0.6] } } } } },
      { op: 'set', path: 'detail.vertices', value: 6000 },
      { op: 'set', path: 'places', value: { tip: { part: 'band', along: [0.8, 1] }, root: { part: 'band', along: [0, 0.25] } } },
      { op: 'set', path: 'touches', value: [{ a: 'tip', b: 'root' }] },
      { op: 'close', a: 'tip', b: 'root', path: 'parts.band.effects.fold.amount', from: 150, to: 200 },
    ],
    more: ["A clip opens and closes it: drive 'parts.band.effects.fold.amount' from 0 to the number under `closed` in the answer."],
  },
  ducts: {
    tool: 'apply_edit', note: 'Openings: a curved panel whose hole leads into a pipe, a bent open pipe that ends in a rounded rectangle, a bowl with ribs inside, and a plate with a row of holes.',
    ops: [
      { op: 'add', part: 'panel', spec: { type: 'sheet', length: 90, width: [[0.1, 60], [0.9, 60]], thickness: 3, bend: 60 } },
      { op: 'add', part: 'spout', spec: { type: 'tube', on: { part: 'panel', at: 0.5, passage: 2 }, angle: 90, length: 40, radius: 9, effects: { turn: { do: 'bend', amount: 40, where: { along: [0.4, 1] } } }, hollow: { wall: 2, open: 'both', colour: '#c96f4a' } } },
      { op: 'add', part: 'pipe', spec: { type: 'tube', base: { position: [0, 90, 10], direction: [0, 0, 1] }, radius: 9, to: { outline: { points: [[60, 110.0, 57.0], [60, 108.54, 60.54], [60, 105.0, 62.0], [60, 75.0, 62.0], [60, 71.46, 60.54], [60, 70.0, 57.0], [60, 70.0, 43.0], [60, 71.46, 39.46], [60, 75.0, 38.0], [60, 105.0, 38.0], [60, 108.54, 39.46], [60, 110.0, 43.0]] }, direction: [1, 0, 0] }, hollow: { wall: 1.5, open: 'both', colour: '#c96f4a' } } },
      { op: 'add', part: 'bowl', spec: { type: 'solid', base: { position: [0, 180, 0] }, length: 50, sections: [{ at: 0.5, width: 60, height: 60 }], hollow: { wall: 3, cut: 0.4, colour: '#c96f4a' }, effects: { ribs: { do: 'relief', amount: 0.6, field: { make: 'ribs', count: 16 }, where: { face: 'inner' } } } } },
      { op: 'add', part: 'plate', spec: { type: 'sheet', base: { position: [0, 260, 0] }, length: 90, width: [[0.1, 40], [0.9, 40]], thickness: 3 } },
      { op: 'add', part: 'holes', spec: { type: 'hole', on: { part: 'plate' }, radius: 6, repeat: { make: 'along', count: 4, between: [0.17, 0.83] } } },
      { op: 'set', path: 'detail.vertices', value: 50000 },
    ],
    more: ["Numbers: measure { questions: [{ ask: 'place', part: 'spout', station: 0.4 }, { ask: 'thickness', part: 'pipe' }, { ask: 'near', within: 20 }] } gives the place where the spout starts to turn, the wall of the pipe, and what stands close to what."],
  },
  sockets: {
    tool: 'apply_edit', note: 'Holes that stop inside: a round-ended socket and a row of shallow dimples in a thick plate, and a slot in the side of a full bar.',
    ops: [
      { op: 'add', part: 'plate', spec: { type: 'sheet', length: 100, width: [[0.1, 60], [0.9, 60]], thickness: 14 } },
      { op: 'add', part: 'socket', spec: { type: 'hole', on: { part: 'plate', at: 0.3 }, radius: 10, depth: 12, floor: 10, colour: '#c96f4a' } },
      { op: 'add', part: 'dimples', spec: { type: 'hole', on: { part: 'plate' }, radius: 5, depth: 2, repeat: { make: 'along', count: 3, between: [0.58, 0.88] } } },
      { op: 'add', part: 'bar', spec: { type: 'tube', base: { position: [0, 80, 0] }, length: 100, radius: 14 } },
      { op: 'add', part: 'slot', spec: { type: 'hole', on: { part: 'bar', at: 0.5 }, radius: 18, oval: 0.3, section: 'rounded', depth: 9, floor: 1.5, colour: '#c96f4a' } },
      { op: 'set', path: 'detail.vertices', value: 40000 },
    ],
  },
  funnels: {
    tool: 'apply_edit', note: 'Pockets with a shape of their own in a block: one with a mouth like a funnel, a wider middle and a pointed end, one that bends by 45 degrees and ends round, and a slot that turns on its way in.',
    ops: [
      { op: 'add', part: 'block', spec: { type: 'sheet', length: 120, width: [[0.05, 60], [0.95, 60]], thickness: 30 } },
      { op: 'add', part: 'socket', spec: { type: 'hole', on: { part: 'block', at: 0.22 }, radius: 6, depth: 22, mouth: { wider: 3, over: 5 }, sections: [{ at: 0.5, radius: 9 }, { at: 0.75, radius: 6 }], end: 'cone', least: 3, colour: '#c96f4a' } },
      { op: 'add', part: 'bent', spec: { type: 'hole', on: { part: 'block', at: 0.52 }, radius: 4, depth: 22, bend: 45, end: 'round', colour: '#4a8ac9' } },
      { op: 'add', part: 'slot', spec: { type: 'hole', on: { part: 'block', at: 0.8 }, radius: 8, oval: 0.5, section: 'rounded', depth: 16, sections: [{ at: 1, turn: 60 }], colour: '#7da05a' } },
      { op: 'set', path: 'detail.vertices', value: 30000 },
    ],
  },
  pressed: {
    tool: 'apply_edit', note: 'Contact: a soft solid pressed between two flat sheets by a quarter of its height. It lies flat against both and swells at the sides.',
    ops: [
      { op: 'add', part: 'table', spec: { type: 'sheet', base: { position: [-70, 0, 0], direction: [1, 0, 0], facing: [0, 0, 1] }, length: 140, width: [[0.05, 110], [0.95, 110]], thickness: 4 } },
      { op: 'add', part: 'plate', spec: { type: 'sheet', base: { position: [-70, 0, 34], direction: [1, 0, 0], facing: [0, 0, 1] }, length: 140, width: [[0.05, 110], [0.95, 110]], thickness: 4 } },
      { op: 'add', part: 'pad', spec: { type: 'solid', base: { position: [-35, 0, 17], direction: [1, 0, 0] }, length: 70, seam: [0, 1, 0], sections: [{ at: 0.3, width: 55, height: 40 }, { at: 0.7, width: 55, height: 40 }], press: { plate: 'plate', base: 'table' }, colour: '#c96f4a' } },
      { op: 'set', path: 'detail.vertices', value: 30000 },
    ],
    more: ["A clip presses it and lets go: drive 'parts.plate.base.position.2' from 45 to 34 and back."],
  },
  belt: {
    tool: 'apply_edit', note: 'Contact: a belt pulled tight over one roller, under the next and over a rounded block. Its length comes out and is in the notes.',
    ops: [
      { op: 'add', part: 'first', spec: { type: 'tube', base: { position: [0, -20, 5], direction: [0, 1, 0] }, length: 40, radius: 12 } },
      { op: 'add', part: 'second', spec: { type: 'tube', base: { position: [45, -20, 26], direction: [0, 1, 0] }, length: 40, radius: 9 } },
      { op: 'add', part: 'block', spec: { type: 'tube', base: { position: [95, -20, 5], direction: [0, 1, 0], facing: [0, 0, 1] }, length: 40, radius: 10, oval: 1.6, section: 'rounded', roundness: 0.5 } },
      { op: 'add', part: 'belt', spec: { type: 'band', from: [-50, 0, -5], to: [150, 0, -5], across: [0, 1, 0], width: 14, thickness: 1.5, over: [{ part: 'first', side: 'right' }, { part: 'second', side: 'left' }, { part: 'block', side: 'right' }], colour: '#a0522d' } },
      { op: 'set', path: 'detail.vertices', value: 30000 },
    ],
    more: ["A clip moves a roller and the belt follows: drive 'parts.second.base.position.2'."],
  },
  sculpt: {
    tool: 'apply_edit', note: 'Brush strokes: a groove and a raised corner drawn on a panel, in a layer of their own, and a smooth stroke over the groove in a layer above.',
    ops: [
      { op: 'add', part: 'panel', spec: {
        type: 'sheet', base: { position: [0, 0, 20], direction: [1, 0, 0], facing: [0, 0, 1] }, length: 100, width: [[0.05, 60], [0.95, 60]], baseRadius: 8, tipRadius: 8, thickness: 1.5,
        layers: { shape: { order: 1 }, finish: { order: 2, strength: 0.8 } },
        strokes: {
          groove: { brush: 'push', path: [[0.2, -15], [0.4, 10], [0.65, 10]], radius: 9, amount: 3, layer: 'shape' },
          corner: { brush: 'grab', path: [[0.9, -20]], radius: 22, shift: [0, 0, 8], layer: 'shape' },
          even: { brush: 'smooth', path: [[0.4, 10]], radius: 12, amount: 0.7, layer: 'finish' },
        },
        colour: '#7f9fb5',
      } },
      { op: 'set', path: 'detail.vertices', value: 6000 },
    ],
    more: ["{ op: 'set', path: 'parts.panel.layers.shape.on', value: false } shows the panel without them. 'parts.panel.strokes.groove.amount' can go on a slider or into a clip."],
  },
  brushes: {
    tool: 'apply_edit', note: 'The brushes that draw together, crease, flatten and turn: a pad with a crease on both sides of its middle, a drawn-in waist, a flat spot and a turned one; a knob with six creases around it.',
    ops: [
      { op: 'add', part: 'pad', spec: {
        type: 'sheet', base: { position: [0, 0, 20], direction: [1, 0, 0], facing: [0, 0, 1] }, length: 100, width: [[0.05, 60], [0.95, 60]], baseRadius: 8, tipRadius: 8, thickness: 1.5,
        effects: { arch: { do: 'cup', amount: 40 } },
        strokes: {
          edges: { brush: 'crease', path: [[0.25, 18], [0.75, 18]], radius: 8, amount: 1.5, mirror: 'across' },
          waist: { brush: 'pinch', path: [[0.5, -8], [0.5, 8]], radius: 9, amount: 1.5 },
          spot: { brush: 'flatten', path: [[0.8, 0]], radius: 10, amount: 1 },
          turned: { brush: 'twist', path: [[0.2, 0]], radius: 10, amount: 35 },
        },
        colour: '#7f9fb5',
      } },
      { op: 'add', part: 'knob', spec: {
        type: 'solid', base: { position: [50, 70, 0] }, length: 30, sections: [{ at: 0.15, width: 30, height: 30 }, { at: 0.8, width: 26, height: 26 }],
        strokes: { grip: { brush: 'crease', path: [[0.3, 0], [0.75, 0]], radius: 5, amount: -1, turns: 6 } },
        colour: '#c98f5a',
      } },
      { op: 'set', path: 'detail.vertices', value: 6000 },
    ],
    more: ["On patches a stroke names its patch: strokes: { swell: { brush: 'pull', patch: 'lid', path: [[0.5, 0]], radius: 8, amount: 2 } }."],
  },
  dent: {
    tool: 'apply_edit', note: 'Contact: a ball pressed 4 mm deep into a soft block on a table. The dent has the shape of the ball, the sides bulge and the volume stays.',
    ops: [
      { op: 'add', part: 'table', spec: { type: 'sheet', base: { position: [-50, 0, -2], direction: [1, 0, 0], facing: [0, 0, 1] }, length: 100, width: [[0.05, 80], [0.95, 80]], thickness: 4 } },
      { op: 'add', part: 'ball', spec: { type: 'solid', base: { position: [-15, 0, 31], direction: [1, 0, 0] }, length: 30, sections: [{ at: 0.5, width: 30, height: 30 }] } },
      { op: 'add', part: 'block', spec: { type: 'tube', base: { position: [-10, 0, 10], direction: [1, 0, 0], facing: [0, 1, 0] }, length: 20, radius: 20, oval: 0.5, section: 'rounded', roundness: 0.3, soft: { by: ['ball'], on: ['table'] }, material: { stretch: 0.4, squeeze: 0.4, keepVolume: 0.005 }, colour: '#c96f4a' } },
      { op: 'set', path: 'detail.vertices', value: 15000 },
    ],
    more: ["A clip presses it and lets go: drive 'parts.ball.base.position.2' from 36 to 31 and back. Each moment takes some seconds."],
  },
  wrinkled: {
    tool: 'apply_edit', note: 'Surface: a soft pad pressed between two plates, with irregular wrinkles in two layers on its sides. `clear` lets them fade out before the two places where the rules let it rest on the plates.',
    ops: [
      { op: 'add', part: 'table', spec: { type: 'sheet', base: { position: [-50, 0, -2], direction: [1, 0, 0], facing: [0, 0, 1] }, length: 100, width: [[0.05, 80], [0.95, 80]], thickness: 4 } },
      { op: 'add', part: 'lid', spec: { type: 'sheet', base: { position: [-50, 0, 18], direction: [1, 0, 0], facing: [0, 0, 1] }, length: 100, width: [[0.05, 80], [0.95, 80]], thickness: 4 } },
      { op: 'add', part: 'pad', spec: { type: 'tube', base: { position: [-10, 0, 10], direction: [1, 0, 0], facing: [0, 1, 0] }, length: 20, radius: 20, oval: 0.5, section: 'rounded', roundness: 0.3, soft: { by: ['lid'], on: ['table'] }, material: { keepVolume: 0.01 }, colour: '#c96f4a' } },
      { op: 'set', path: 'places', value: { top: { part: 'pad', around: [15, 165] }, low: { part: 'pad', around: [195, 345] } } },
      { op: 'set', path: 'rules', value: [{ name: 'upper', a: 'top', b: 'lid', is: 'must' }, { name: 'lower', a: 'low', b: 'table', is: 'must' }] },
      { op: 'set', path: 'parts.pad.effects', value: { wrinkles: { do: 'relief', amount: 0.5, clear: 2, field: { make: 'noise', spacing: 12, stretch: 2, layers: { count: 2 } } } } },
      { op: 'set', path: 'detail.vertices', value: 15000 },
    ],
    more: ["Without `clear` the wrinkles run into the plates, and validate says where.", "Give the field a `seed` of its own for other wrinkles; the old seed brings the old ones back."],
  },
  pads: {
    tool: 'apply_edit', note: 'Contact: two soft pads between two plates that leave 4 mm less than they need. The upper one is half as stiff and gives more; the note `gave-way` says by how much each.',
    ops: [
      { op: 'add', part: 'table', spec: { type: 'sheet', base: { position: [-50, 0, -2], direction: [1, 0, 0], facing: [0, 0, 1] }, length: 100, width: [[0.05, 80], [0.95, 80]], thickness: 4 } },
      { op: 'add', part: 'lid', spec: { type: 'sheet', base: { position: [-50, 0, 38], direction: [1, 0, 0], facing: [0, 0, 1] }, length: 100, width: [[0.05, 80], [0.95, 80]], thickness: 4 } },
      { op: 'add', part: 'lower', spec: { type: 'tube', base: { position: [-10, 0, 10], direction: [1, 0, 0], facing: [0, 1, 0] }, length: 20, radius: 20, oval: 0.5, section: 'rounded', roundness: 0.3, soft: { by: ['upper'], on: ['table'], stiffness: 2 }, material: { keepVolume: 0.01 }, colour: '#7f9fb5' } },
      { op: 'add', part: 'upper', spec: { type: 'tube', base: { position: [-10, 0, 30], direction: [1, 0, 0], facing: [0, 1, 0] }, length: 20, radius: 20, oval: 0.5, section: 'rounded', roundness: 0.3, soft: { by: ['lid', 'lower'], stiffness: 1 }, material: { keepVolume: 0.01 }, colour: '#c96f4a' } },
      { op: 'set', path: 'detail.vertices', value: 8000 },
    ],
    more: ["Swap the two stiffnesses and the two amounts change places."],
  },
  drive: {
    tool: 'apply_edit', note: 'Contact: a closed belt 188 mm long round two rollers. Its way is a little shorter, so the lower stretch hangs. It may stretch by 3%.',
    ops: [
      { op: 'add', part: 'first', spec: { type: 'tube', base: { position: [0, -12, 0], direction: [0, 1, 0] }, length: 24, radius: 10 } },
      { op: 'add', part: 'second', spec: { type: 'tube', base: { position: [60, -12, 0], direction: [0, 1, 0] }, length: 24, radius: 10 } },
      { op: 'add', part: 'belt', spec: { type: 'band', closed: true, across: [0, 1, 0], width: 12, thickness: 1.5, over: [{ part: 'first' }, { part: 'second' }], length: 188, slack: { span: 1, towards: [0, 0, -1] }, material: { stretch: 0.03, squeeze: 0.01 }, colour: '#a0522d' } },
      { op: 'set', path: 'detail.vertices', value: 12000 },
    ],
    more: ["Drive 'parts.second.base.position.0' in a clip from 60 to 57 and on to 62: the belt hangs lower, then goes taut and stretches. At 64 it is refused with band-too-short."],
  },
  tongue: {
    tool: 'apply_edit', note: 'Movement: a wide open pipe with a tongue that grows on its inner wall and is rolled up by half a turn.',
    ops: [
      { op: 'add', part: 'pipe', spec: { type: 'tube', length: 120, radius: 30, hollow: { wall: 2, open: 'both' } } },
      { op: 'add', part: 'tongue', spec: { type: 'sheet', on: { part: 'pipe', at: 0.5, face: 'inner' }, angle: 90, length: 40, width: [[0.05, 14], [0.95, 14]], thickness: 2, colour: '#c96f4a', effects: { roll: { do: 'bend', amount: 180, where: { along: [0.15, 1] } } } } },
      { op: 'contact', a: 'tongue', b: 'pipe', allow: true },
      { op: 'set', path: 'detail.vertices', value: 12000 },
    ],
    more: ["Then unroll it with the clip under `unrolling` in describe 'clips'."],
  },
  layers: {
    tool: 'apply_edit', note: 'Rules: three layers that have to lie on each other, a cover that must keep clear of them, and a strap that has to lie on its roller over a width of 10 mm.',
    ops: [
      { op: 'add', part: 'low', spec: { type: 'sheet', base: { position: [0, 0, 0], direction: [1, 0, 0], facing: [0, 0, 1] }, length: 60, width: [[0.05, 20], [0.95, 20]], thickness: 2, colour: '#7d8b96' } },
      { op: 'copy', part: 'low', to: 'middle', set: { 'base.position': [0, 0, 2], colour: '#c96f4a' } },
      { op: 'copy', part: 'low', to: 'high', set: { 'base.position': [0, 0, 4] } },
      { op: 'copy', part: 'low', to: 'cover', set: { 'base.position': [0, 0, 9], bend: 30, colour: '#d9c27a' } },
      { op: 'add', part: 'roller', spec: { type: 'tube', base: { position: [110, -15, 5], direction: [0, 1, 0] }, length: 30, radius: 12 } },
      { op: 'add', part: 'strap', spec: { type: 'band', from: [75, 0, -5], to: [145, 0, -5], across: [0, 1, 0], width: 14, thickness: 1.5, over: [{ part: 'roller', side: 'right' }], colour: '#a0522d' } },
      { op: 'set', path: 'places', value: { flat: { part: 'middle', face: 'front', along: [0.1, 0.9] }, seat: { part: 'strap', face: 'back', along: [0.45, 0.55] } } },
      { op: 'set', path: 'rules', value: [
        { name: 'bedded', a: 'low', b: 'middle', is: 'must', area: 1000 }, { name: 'stacked', a: 'flat', b: 'high', is: 'must', width: 20 },
        { name: 'clear', a: 'high', b: 'cover', is: 'never', gap: 1 }, { name: 'lies', a: 'seat', b: 'roller', is: 'must', width: 10 },
      ] },
      { op: 'contact', a: 'middle', b: 'high', allow: true },
      { op: 'set', path: 'detail.vertices', value: 20000 },
    ],
    more: ['validate gives under `rules` what each came to. Lift `parts.high.base.position.2` to 4.5 and the rule stacked fails, with the place and the 0.5 mm.'],
  },
  fin: {
    tool: 'apply_edit', note: 'A sheet that is thick in one place and thin in another: 3 mm at its foot and in the middle, 0.4 mm at the tip and thin along both sides, bent over.',
    ops: [
      { op: 'add', part: 'fin', spec: { type: 'sheet', length: 90, width: [[0.05, 34], [0.6, 30], [0.95, 14]], thickness: [[0, 3], [0.5, 2.2], [1, 0.8]], thicknessAcross: [[1, 0.5], [0.4, 1], [-0.4, 1], [-1, 0.5]], bend: [[0, 0], [1, 100]] } },
      { op: 'set', path: 'detail.vertices', value: 12000 },
    ],
    more: ["measure { questions: [{ ask: 'walls', part: 'fin' }] } gives its thickness in rows along the length, and the place of the least."],
  },
  duct: {
    tool: 'apply_edit', note: 'A bent duct whose inside has its own numbers: wide, narrow and wide again, flattened in the middle, with at least 1.5 mm of wall everywhere.',
    ops: [
      { op: 'add', part: 'duct', spec: {
        type: 'tube', length: 100, radius: [[0, 15], [0.5, 13], [1, 17]], effects: { turn: { do: 'bend', amount: 70, where: { along: [0.25, 0.75] } } },
        hollow: { open: 'both', least: 1.5, colour: '#c98f5a', inside: { radius: [[0, 12], [0.5, 7], [1, 14]], oval: [[0, 1], [0.5, 1.5], [1, 1]] } },
      } },
      { op: 'set', path: 'detail.vertices', value: 15000 },
    ],
    more: ["section { part: 'duct', station: 0.5 } gives the inner and the outer outline apart, each with its length around and its `face`.", "Lengths around that are asked for: inside: { section: 'rounded', keep: 'outline', radius: [[0, 6.366], [0.5, 5.57], [1, 6.366]] } is 40, 35 and 40 mm."],
  },
  panels: {
    tool: 'apply_edit', note: 'One surface of four patches that share named curves: a pillow with a crease all round, smooth across the middle of both faces, one patch with ribs, the whole bent by 40 degrees.',
    ops: [
      { op: 'add', part: 'pillow', spec: {
        type: 'patches', points: { a: [-40, -30, 0], b: [40, -30, 0], c: [40, 30, 0], d: [-40, 30, 0] },
        curves: {
          ab: { from: 'a', to: 'b', join: 'crease' }, bc: { from: 'b', to: 'c', join: 'crease' }, cd: { from: 'c', to: 'd', join: 'crease' }, da: { from: 'd', to: 'a', join: 'crease' },
          top: { from: 'a', to: 'c', through: [[0, 0, 14]] }, low: { from: 'b', to: 'd', through: [[0, 0, -14]] },
        },
        patches: { top1: { sides: ['ab', 'bc', '-top'] }, top2: { sides: ['cd', 'da', 'top'] }, low1: { sides: ['ab', 'low', 'da'] }, low2: { sides: ['bc', 'cd', '-low'] } },
        axis: { from: [-40, 0, 0], to: [40, 0, 0] }, effects: { arch: { do: 'bend', amount: 40 }, ribs: { do: 'relief', amount: 0.8, field: { make: 'ribs', count: 7 }, where: { patch: 'top1' } } },
      } },
      { op: 'set', path: 'detail.vertices', value: 15000 },
    ],
    more: ['With `thickness` the patches may leave openings: { type: \'patches\', thickness: 2, points: { a: [0, 0, 10], b: [40, 0, 0], c: [40, 30, 0], d: [0, 30, 10], ... }, ... } is a shell with rounded rims.', "One patch finer than the others: { op: 'set', path: 'parts.pillow.patches.top1.rows', value: 24 }."],
  },
  hem: {
    tool: 'apply_edit', note: 'A thick sheet whose end is rolled over until its lip rests on it, at a turn that `close` finds, with its wall measured everywhere; and one with a sharp crease.',
    ops: [
      { op: 'add', part: 'hem', spec: { type: 'sheet', length: 140, width: [[0.03, 60], [0.97, 60]], thickness: 3, keepWall: 0.9, leastRadius: 7, effects: { roll: { do: 'fold', at: 0.794, amount: 255, radius: 8 } } } },
      { op: 'add', part: 'flap', spec: { type: 'sheet', base: { position: [0, 90, 0] }, length: 100, width: [[0.03, 50], [0.97, 50]], thickness: 3, keepWall: 0.9, effects: { crease: { do: 'fold', at: 0.6, amount: 100, crease: true } } } },
      { op: 'set', path: 'detail.vertices', value: 12000 },
      { op: 'set', path: 'places', value: { lip: { part: 'hem', along: [0.94, 1] }, face: { part: 'hem', along: [0.3, 0.8] } } },
      { op: 'set', path: 'touches', value: [{ a: 'lip', b: 'face' }] },
      { op: 'close', a: 'lip', b: 'face', path: 'parts.hem.effects.roll.amount', from: 255, to: 276 },
    ],
  },
  lid: {
    tool: 'apply_edit', note: 'A seal: a flat lid that `close` brings down onto the round rim of a cup until it presses in by 0.01 mm, and the proof that nothing gets out.',
    ops: [
      { op: 'add', part: 'cup', spec: { type: 'tube', base: { direction: [0, 0, 1] }, length: 20, radius: 12, hollow: { wall: 2 }, colour: '#7d8b96' } },
      { op: 'add', part: 'lid', spec: { type: 'sheet', base: { position: [-15, 0, 23], direction: [1, 0, 0], facing: [0, 0, -1] }, length: 30, width: [[0.05, 30], [0.95, 30]], thickness: 2, colour: '#c96f4a' } },
      { op: 'set', path: 'places', value: { rim: { part: 'cup', along: [0.9, 1] }, under: { part: 'lid', face: 'front' } } },
      { op: 'set', path: 'rules', value: [{ name: 'on', a: 'rim', b: 'under', is: 'must', facing: 30 }] },
      { op: 'set', path: 'seals', value: { shut: { rule: 'on', from: [0, 0, 10], to: [0, 0, 40] } } },
      { op: 'set', path: 'detail.vertices', value: 6000 },
      { op: 'close', a: 'rim', b: 'under', path: 'parts.lid.base.position.2', from: 23, to: 21.5, depth: 0.01 },
    ],
    more: ['validate gives under `seals` that it is closed. Raise `parts.lid.base.position.2` to 22.004 and it leaks: the answer has the place, the room there and a line from the inside to the outside, which `render` draws in orange.'],
  },
  gathered: {
    tool: 'apply_edit', note: 'Material: a sheet 100 mm long gathered into five waves by bends, held to 2% of stretch and squeeze everywhere.',
    ops: [
      { op: 'add', part: 'cloth', spec: { type: 'sheet', base: { position: [0, 0, 0], direction: [1, 0, 0], facing: [0, 0, 1] }, length: 100, width: [[0.03, 60], [0.97, 60]], thickness: 1, colour: '#7a5c8e', material: { stretch: 0.02, squeeze: 0.02, keepArea: 0.03, keepVolume: 0.03 },
        effects: { w0: { do: 'bend', amount: 70, where: { along: [0, 0.05] } }, w1: { do: 'bend', amount: -140, where: { along: [0.05, 0.15] } }, w2: { do: 'bend', amount: 140, where: { along: [0.15, 0.25] } }, w3: { do: 'bend', amount: -140, where: { along: [0.25, 0.35] } }, w4: { do: 'bend', amount: 140, where: { along: [0.35, 0.45] } }, w5: { do: 'bend', amount: -140, where: { along: [0.45, 0.55] } }, w6: { do: 'bend', amount: 140, where: { along: [0.55, 0.65] } }, w7: { do: 'bend', amount: -140, where: { along: [0.65, 0.75] } }, w8: { do: 'bend', amount: 140, where: { along: [0.75, 0.85] } }, w9: { do: 'bend', amount: -140, where: { along: [0.85, 0.95] } }, w10: { do: 'bend', amount: 70, where: { along: [0.95, 1] } } } } },
      { op: 'set', path: 'detail.vertices', value: 12000 },
    ],
    more: ["measure { ask: 'material', part: 'cloth', box: { from: [0, -40, -20], to: [30, 40, 20] } } says how much length and area at rest lies in the first 30 mm.", "The same waves made by one displace, { do: 'displace', amount: 6, field: { make: 'waves', count: 5 } }, pull the sheet to twice its length in places, and validate says where."],
  },
  scroll: {
    tool: 'apply_edit', note: 'A strip rolled into three turns with thin, narrow ends, and a flat plate with one fold, meshed by the error that is allowed: small triangles in the curves and large ones where it is flat.',
    ops: [
      { op: 'add', part: 'strip', spec: { type: 'sheet', length: 235, width: [[0.02, 6], [0.5, 20], [0.98, 5]], thickness: [[0, 1], [0.15, 2], [0.85, 2], [1, 1]], effects: { roll: { do: 'bend', amount: 1080, profile: [[0, 1], [0.1, 0.632], [0.25, 0.458], [0.5, 0.343], [0.75, 0.287], [1, 0.25]] } } } },
      { op: 'add', part: 'plate', spec: { type: 'sheet', base: { position: [0, 90, 0] }, length: 120, width: [[0.03, 60], [0.97, 60]], thickness: 3, effects: { bend: { do: 'fold', at: 0.6, amount: 90, radius: 4 } } } },
      { op: 'set', path: 'detail.error', value: 0.3 },
      { op: 'set', path: 'detail.triangles', value: 60000 },
    ],
  },
  sleeves: {
    tool: 'apply_edit', note: 'A sleeve of one patch that closes on itself along a seam, and a closed ring with twelve waves round it lying inside.',
    ops: [
      { op: 'add', part: 'sleeve', spec: {
        type: 'patches', thickness: 2, points: { a: [30, 0, 0], b: [24, 0, 50] },
        curves: {
          low: { from: 'a', to: 'a', through: [45, 90, 135, 180, 225, 270, 315].map((d) => [+(30 * Math.cos((d * Math.PI) / 180)).toFixed(3), +(30 * Math.sin((d * Math.PI) / 180)).toFixed(3), 0]) },
          top: { from: 'b', to: 'b', through: [45, 90, 135, 180, 225, 270, 315].map((d) => [+(24 * Math.cos((d * Math.PI) / 180)).toFixed(3), +(24 * Math.sin((d * Math.PI) / 180)).toFixed(3), 50]) },
          seam: { from: 'a', to: 'b' },
        },
        patches: { wall: { sides: ['low', 'seam', '-top', '-seam'] } },
      } },
      { op: 'add', part: 'ring', spec: {
        type: 'tube', closed: true, points: [0, 45, 90, 135, 180, 225, 270, 315].map((d) => [+(18 * Math.cos((d * Math.PI) / 180)).toFixed(3), +(18 * Math.sin((d * Math.PI) / 180)).toFixed(3), 25]), radius: 4,
        effects: { waves: { do: 'displace', amount: 0.5, field: { make: 'waves', count: 12, direction: 0 } } },
      } },
      { op: 'set', path: 'detail.vertices', value: 12000 },
    ],
    more: ["A surface with three openings is several patches round a point they share, each reaching down one of the branches.", "Out of one plane a ring's section is turned back evenly so that it closes; `turn: [[0, 0], [1, 360]]` twists it once round."],
  },
  hatch: {
    tool: 'apply_edit', note: 'A flap that lies down on the plate it grows from: up from its root, over, back down and flat. The rule lets the two rest on each other in the places it names, clear of where they are joined.',
    ops: [
      { op: 'add', part: 'plate', spec: {
        type: 'patches', thickness: 2, points: { a: [-20, -10, 0], b: [24, -10, 0], c: [24, 10, 0], d: [-20, 10, 0] },
        curves: { ab: { from: 'a', to: 'b' }, bc: { from: 'b', to: 'c' }, cd: { from: 'c', to: 'd' }, da: { from: 'd', to: 'a' } }, patches: { base: { sides: ['ab', 'bc', 'cd', 'da'] } },
      } },
      { op: 'split', part: 'plate', patch: 'base', by: 'across', at: 0.2, into: ['front', 'rest'], line: 'line1' },
      { op: 'split', part: 'plate', patch: 'rest', by: 'across', at: 0.75, into: ['middle', 'rear'], line: 'line2' },
      { op: 'split', part: 'plate', patch: 'middle', by: 'along', at: 0.75, into: ['near', 'far'], line: 'root' },
      { op: 'add', part: 'flap', spec: {
        type: 'sheet', on: { part: 'plate', curve: ['root'] }, angle: 90, length: 27.7135, thickness: 2, outline: 'smooth', width: [[0.5, 10], [0.95, 10]], tipRadius: 1.5,
        effects: { over: { do: 'bend', amount: 140, where: { along: [0.1443, 0.3207], soft: 0.002 } }, back: { do: 'bend', amount: -50, where: { along: [0.4725, 0.567], soft: 0.002 } } },
      } },
      { op: 'set', path: 'places', value: { under: { part: 'plate' }, cover: { part: 'flap', along: [0.4, 1] } } },
      { op: 'set', path: 'rules', value: [{ name: 'shut', a: 'cover', b: 'under', is: 'must', area: 100 }] },
      { op: 'set', path: 'detail.vertices', value: 4000 },
    ],
    more: ['Its width counts without the round rims: 10 and a thickness of 2 go on as wide as a root line of 12.', 'What turns over and back by the same amount ends up flat again. Move the two amounts, or the stretch between them, until it lies 0.01 mm deep.', "A clip that lifts it moves `parts.flap.effects.over.amount`: ask for the rule only while it is shut, with `during`."],
  },
  ribbon: {
    tool: 'apply_edit', note: 'A ribbon threaded through three guides that point different ways: free lets its way leave the plane, and it turns about its middle from one guide to the next.',
    ops: [
      { op: 'add', part: 'one', spec: { type: 'tube', length: 40, radius: 6, base: { position: [50, -14.12, 3.04], direction: [0, 0.866, -0.5] } } },
      { op: 'add', part: 'two', spec: { type: 'tube', length: 40, radius: 6, base: { position: [100, -7.5, -9.75], direction: [0, 1, 0] } } },
      { op: 'add', part: 'three', spec: { type: 'tube', length: 40, radius: 6, base: { position: [150, 4.48, -23.66], direction: [0, 0.866, 0.5] } } },
      { op: 'add', part: 'ribbon', spec: { type: 'band', free: true, from: [0, 0, 0], to: [200, 25, -13.4], across: [0, 1, 0], width: 8, thickness: 0.8, length: 207, material: { stretch: 0.02 }, over: [{ part: 'one', side: 'left' }, { part: 'two', side: 'right' }, { part: 'three', side: 'left' }], colour: '#b5483a' } },
    ],
    more: ['Nothing holds it sideways: it takes the shortest way, so on a guide that stands at a slant to its pull it slides along until the pull is square to that guide, or off its end.', "over: [{ part: 'post', side: 'left', around: 400 }] winds it once round a post.", 'Left out, `length` is as long as its way. material.stretch limits its edges too, which get longer where it turns about its middle.'],
  },
  bracket: {
    tool: 'apply_edit', note: 'Parts that grow on patches: a bent plate of two patches, one of them cut up, a tab that stands on the line of a cut and a peg on the other patch.',
    ops: [
      { op: 'add', part: 'plate', spec: {
        type: 'patches', thickness: 2, points: { a: [0, 0, 0], b: [40, 0, 0], c: [40, 30, 0], d: [0, 30, 0], e: [-24, 0, 20], f: [-24, 30, 20] },
        curves: { mid: { from: 'a', to: 'd', join: 'smooth' }, ab: { from: 'a', to: 'b' }, bc: { from: 'b', to: 'c' }, cd: { from: 'c', to: 'd' }, ae: { from: 'a', to: 'e' }, ef: { from: 'e', to: 'f' }, fd: { from: 'f', to: 'd' } },
        patches: { floor: { sides: ['ab', 'bc', 'cd', '-mid'] }, slope: { sides: ['mid', '-fd', '-ef', '-ae'] } },
      } },
      { op: 'split', part: 'plate', patch: 'floor', by: 'across', at: 0.2, into: ['front', 'rest'], line: 'line1' },
      { op: 'split', part: 'plate', patch: 'rest', by: 'across', at: 0.75, into: ['middle', 'rear'], line: 'line2' },
      { op: 'split', part: 'plate', patch: 'middle', by: 'along', at: 0.4, into: ['near', 'far'], line: 'root' },
      { op: 'add', part: 'tab', spec: { type: 'sheet', on: { part: 'plate', curve: ['root'] }, angle: 90, length: 15, thickness: 3, width: [[0.6, 14]] } },
      { op: 'add', part: 'peg', spec: { type: 'tube', on: { part: 'plate', patch: 'slope', at: 0.5, across: 0 }, angle: 90, length: 16, radius: 3 } },
      { op: 'set', path: 'places', value: { pad: { part: 'plate', patch: 'far', face: 'back', along: [0.3, 0.8], across: [-0.5, 0.5] } } },
      { op: 'set', path: 'detail.vertices', value: 6000 },
    ],
    more: ["A tube on a closed line grows out of all of it: on: { part: 'skin', loop: ['ab', 'bc', '-ac'] }, where those three curves run round one patch.", "{ op: 'rename', part: 'plate', patch: 'slope', to: 'back' } takes the peg along, and { op: 'remove', part: 'plate', curve: 'root' } is refused as long as the tab stands on it."],
  },
  plant: {
    tool: 'apply_edit', note: 'A stem with a branch, a leaf with veins and a flower, all from presets.',
    ops: [
      { op: 'add', part: 'stem', spec: { type: 'stem', length: 120, radius: [[0, 3.4], [1, 2]] } },
      { op: 'add', part: 'branch', spec: { type: 'stem', on: { part: 'stem', at: 0.45, around: 120 }, angle: 40, length: 60, radius: [[0, 2], [1, 1.3]], bend: 20 } },
      { op: 'add', part: 'leaf1', spec: { type: 'leaf', on: { part: 'stem', at: 0.25 }, length: 45, width: 16, relief: [{ pattern: 'veins', height: 0.25, count: 6 }] } },
      { op: 'add', part: 'flower', spec: { type: 'flower', on: { part: 'stem', at: 1 }, size: 32, opening: 0.8 } },
      { op: 'set', path: 'detail.vertices', value: 40000 },
    ],
    more: ["A flower opens in a clip that drives 'parts.flower.opening' from 0 to 1."],
  },
  'limbed-body': {
    tool: 'apply_edit', note: 'A rounded body on four jointed legs as one closed surface: a stool, a toy or an animal, by its proportions.',
    ops: [
      { op: 'add', part: 'torso', spec: { type: 'body', base: { position: [0, 0, 45] }, length: 50, sections: [{ at: 0.5, width: 60, height: 60 }] } },
      ...[0, 90, 180, 270].map((around, i) => (
        { op: 'add', part: `leg${i + 1}`, spec: { type: 'stem', on: { part: 'torso', at: 0.5, around, blend: 0.5 }, angle: 90, length: 80, wander: 0, radius: [[0, 6], [1, 3.5]], joints: [{ at: 0.3, bend: -70, soft: 0.25 }, { at: 0.62, bend: -15, soft: 0.2 }] } })),
    ],
    more: [
      'Give joined parts room: neighbours stand at least about four times their radius apart, and nothing is joined where the body starts to close at its ends. If two joins are too close, the refusal says how far apart they have to be.',
      "A joint's `bend` swings what comes after it towards the way the body grows (above 0) or away from it, `sway` moves it sideways. A clip drives 'parts.leg1.joints.1.bend'.",
      'A walk is a loop in which every leg runs through the same rows, each a part of the time after the one before.',
    ],
  },
};
