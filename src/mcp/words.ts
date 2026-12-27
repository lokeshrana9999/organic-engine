// What `describe` answers. Fields come straight from the recipe's own description, so help and behaviour cannot drift apart.
import { explain, PARTS, RECIPE } from '../recipe/index.ts';

const START = {
  what: 'You build a plant or creature from named parts. The recipe (parts and their numbers) is the only source; the mesh is worked out from it. Units are mm and degrees, +Z is up.',
  steps: [
    '1. open_project with an output folder (a full path outside the engine; ask the person where if they have not said) and a name for the asset. Keep the returned `asset` path and `head`.',
    "2. describe with a topic: 'parts' for the kinds of part, or one kind such as 'leaf' for its fields. sheet, tube and solid are general: with 'effects' they make any thin, long or rounded shape. stem, leaf and body are presets of them.",
    '3. apply_edit with baseRevision = head and a list of operations. All are carried out, or none. Send several together: one call is built and checked once.',
    '4. Read the answer: `validity` is the verdict of a separate checker and nothing else can set it. Rejected or invalid edits say which part, where and by how much. The last valid revision always stays.',
    '5. render to look at it, measure and section for numbers. Look at it before you call it finished: a valid plant can still look wrong.',
    '6. sliders publishes controls with which the person can try variations, clips publishes movements they can play. Do both last: a later change of shape has every clip checked again.',
  ],
  vertices: "You choose how fine the mesh is: { op: 'set', path: 'detail.vertices', value: 60000 }. More vertices look smoother and take longer; any speed is fine. Without it a plant gets about 15,000 and a creature 25,000, or more when its joins need them.",
  topics: ['start', 'parts', ...Object.keys(PARTS), 'effects', 'recipe', 'operations', 'scripts', 'sliders', 'clips', 'creature', 'checks', 'example', 'general-example'],
};

const OPERATIONS = {
  paths: "A path names one value: 'parts.leaf1.length', 'parts.leaf1.on.at', 'parts.stem.relief[0].height', 'detail.vertices', 'look', 'seed'.",
  operations: {
    add: "{ op: 'add', part: 'leaf1', spec: { type: 'leaf', on: { part: 'stem', at: 0.4, around: 90 }, length: 45 } }",
    set: "{ op: 'set', path: 'parts.leaf1.length', value: 60 }; value null puts a field back to its default",
    remove: "{ op: 'remove', part: 'branch', withGrowth: true } also removes what grows on it",
    rename: "{ op: 'rename', part: 'leaf1', to: 'lowLeaf' }",
    copy: "{ op: 'copy', part: 'leaf1', to: 'leaf2', set: { 'on.at': 0.6, 'on.around': 210 } }",
    contact: "{ op: 'contact', a: 'leaf1', b: 'stem2', allow: true } lets two parts rest on each other; joined parts and petals need none",
  },
};

const EFFECTS = {
  what: 'Effects change a sheet, tube or solid, or a stem, leaf or body, in a place. They sit in `effects` under names of your own, such as effects: { tip: { do: \'bend\', amount: 70, where: { along: [0.7, 1] } } }.',
  kinds: {
    bend: 'towards the front, along the length', sway: 'to the left side, along the length', twist: 'about the middle line; the front turns with it',
    cup: 'sheets and leaves only: both sides up from the middle line, or one with where.side', curl: 'sheets and leaves only: gathered at the edges, on one side with where.side',
  },
  amount: 'Degrees. For bend, sway and twist the whole turn over the stretch; for cup and curl the turn where it is at full strength.',
  where: "along: [from, to] in shares of the length, soft: how much of the length it fades over. On a parent, places count from its surface. A bend in a short stretch is a joint; at the end of a sheet it curls the tip.",
  adding: 'Effects of one kind add up, whatever order they are written in. Limits go by the sum, and a refusal names the effect that adds most.',
  driving: "Sliders and clips can move 'parts.a.effects.tip.amount'.",
  presets: 'inspect with expand: true gives a stem, leaf or body as the general part it stands for. That is a snapshot: it no longer follows its parent\'s size, `look` or the seed.',
};

const SCRIPTS = {
  what: 'run_script takes JavaScript (an ES module) for edits that need loops or arithmetic. It gives back edits, which are built, checked and undone like any other.',
  names: "recipe (a copy to read), add(part, spec), set(path, value), remove(part, withGrowth), rename(part, to), copy(part, to, { path: value }), contact(a, b, allow). Math.random is seeded by the recipe's seed. console.log comes back to you.",
  limits: "It runs in a separate process: it may write only in the asset's `files` folder, starts no other process, has no network, and is stopped after 5 minutes unless you give `seconds`.",
  example: "for (let i = 0; i < 6; i++) add(`leaf${i}`, { type: 'leaf', on: { part: 'stem', at: 0.2 + 0.1 * i, around: 137.5 * i }, length: 50 - 4 * i });",
};

const SLIDERS = {
  what: 'A slider lets the person try variations in the viewer. It never changes your design; they can reset it or save a variation under a name, which you can open.',
  slider: "{ id, label, unit, group, min, max, start, step, drives: [...] }. `start` is the position at which the design is unchanged.",
  drives: {
    to: "{ path: 'parts.flower.opening', to: [[0, 0], [100, 1]] } sets the value: [slider position, value], straight between",
    times: "{ path: 'parts.leaf1.length', times: [[50, 0.5], [100, 1], [150, 1.5]] } multiplies the design's value; also works on a whole profile such as 'parts.stem.radius'",
    plus: "{ path: 'parts.leaf1.droop', plus: [[-30, -30], [30, 30]] } adds to it",
  },
  rules: ['The mapping must cover min to max.', 'At start it must give the design: `to` its value, `times` 1, `plus` 0.', 'Two sliders may share a value only with times or plus.', "Use plain labels such as 'Leaf length' and units such as '%' or 'degrees'.", 'Publishing again with the same id replaces a slider. After changing the shape, publish again so the ranges are tested on the new design.'],
};

const CLIPS = {
  what: 'A clip moves recipe values over time. The still design is untouched, and between the rows the value runs on smoothly without going past them.',
  clip: '{ id, label, seconds, loop, drives: [...] }. Each drive is { path, to }, { path, times } or { path, plus } as for sliders, with the second in place of the slider position: rows from exactly 0 to exactly `seconds`.',
  opening: "{ id: 'open', label: 'Open', seconds: 4, drives: [{ path: 'parts.flower.opening', to: [[0, 0], [4, 1]] }] }",
  limbs: "Give a stem `joints` in the recipe first, such as joints: [{ at: 0.15 }, { at: 0.5 }]; then drive 'parts.leg.joints.1.bend' or '.sway' in degrees. With loop, the last row repeats the first value.",
  rules: ['Only numbers and profiles of parts can move, not counts, relief or on.part.', 'Everything grown on a moving part goes with it.', 'Nothing may touch or cross at any moment, except petals and declared contacts. A refusal names the parts and the second.'],
  look: "render with clip and times shows moments of it, such as times: [0, 0.5, 1].",
};

const ANIMAL = {
  what: 'How to build a four-legged creature as one closed surface. Set the kind to creature in open_project.',
  order: [
    "Torso: a 'body' lying along +X, such as { type: 'body', base: { position: [-60, 0, 80], direction: [1, 0, 0] }, length: 120, sections: [{ at: 0.12, width: 52, height: 40 }, { at: 0.8, width: 48, height: 46 }] }. Sections shape chest, waist and hips.",
    "Legs: 'stem' parts on the torso with around: -90 (straight down) and `aside` plus or minus 13 to stand them side by side, angle 90, blend about 0.4, a radius profile such as [[0, 7.5], [0.55, 5], [1, 4.2]], wander 0, and joints for hip, knee and ankle: [{ at: 0.18, soft: 0.3 }, { at: 0.5, soft: 0.22 }, { at: 0.84, soft: 0.14 }]. Joints may bend in the still pose too.",
    "Neck: a stem on top (around: 90) near the front, with a bend; tail: a stem near the back. Head: a 'body' on the end of the neck (on: { part: 'neck', at: 1 }). Feet: a 'body' on the end of each leg.",
    'Ears, a muzzle or horns are more bodies, stems or leaves on the head.',
  ],
  joins: 'Give every joined limb room: hips about 26 mm apart for a leg of 7.5 mm radius, and nothing joined where a body starts to close at its ends. If two joins are too close, the refusal says how far apart they have to be.',
  directions: "On a leg that hangs from the torso, a joint's `bend` swings it forward (above 0) or back, `sway` moves it sideways.",
  walk: "A loop in which each leg runs through the same rows a quarter of the time after the one before, in the order left hind, left front, right hind, right front: hip bend between 16 and -16, knee bend back to about -26 while that leg swings forward and near 0 while it stands. See 'clips'.",
};

const CHECKS = {
  verdicts: { valid: 'every check passed', invalid: 'a check failed', unresolved: 'a check could not decide; this never counts as valid', unchecked: 'not looked at yet: use validate' },
  checks: {
    topology: 'closed, consistent surfaces', 'self-crossing': 'no part runs through itself', fold: 'no turned-over triangles, no relief taller than its bend allows',
    penetration: 'parts that are not joined stay apart; allowed contacts rest at most 0.02 mm deep', join: 'joined parts are one surface with no crease over 5 degrees', address: 'the mesh lies on the exact shapes', caps: 'limits of a finished asset, only when `finished` is true',
    interval: 'the whole motion of a clip is certified clear, not only its frames', 'bone-motion': 'parts moved by bones stay within 1% of their length of the exact motion',
  },
  common: [
    'penetration between leaves or petals and a stem: turn one with on.around, move it with on.at, or change its angle or droop.',
    'join unresolved or failed: the angle is too shallow or the child too thick for its parent. Use an angle of 40 to 90 and a child at most about two thirds as thick as the parent.',
    'too-thick-for-bend: make it thinner or bend it less.',
  ],
};

const EXAMPLE = {
  ops: [
    { op: 'add', part: 'stem', spec: { type: 'stem', length: 120, radius: [[0, 3.4], [1, 2]] } },
    { op: 'add', part: 'branch', spec: { type: 'stem', on: { part: 'stem', at: 0.45, around: 120 }, angle: 40, length: 60, radius: [[0, 2], [1, 1.3]], bend: 20 } },
    { op: 'add', part: 'leaf1', spec: { type: 'leaf', on: { part: 'stem', at: 0.25 }, length: 45, width: 16, relief: [{ pattern: 'veins', height: 0.25, count: 6 }] } },
    { op: 'add', part: 'flower', spec: { type: 'flower', on: { part: 'stem', at: 1 }, size: 32, opening: 0.8 } },
    { op: 'set', path: 'detail.vertices', value: 40000 },
  ],
};

/** Only general parts: a sheet and a tube with effects, and one part growing on another. */
const GENERAL_EXAMPLE = {
  tool: 'apply_edit', note: 'A wall lamp: a pipe between two fixed ends, flattened where it bends, a fan with uneven halves growing on it, and a ribbon twisted beside it.',
  ops: [
    { op: 'add', part: 'pipe', spec: { type: 'tube', to: { position: [70, 0, 70], direction: [1, 0, 0] }, length: 125, base: { facing: [1, 0, 0] }, radius: 6, section: 'rounded', keep: 'outline', oval: [[0, 1], [0.3, 1], [0.5, 2], [0.7, 1], [1, 1]] } },
    { op: 'add', part: 'fan', spec: { type: 'sheet', on: { part: 'pipe', at: 0.25, around: 180 }, angle: 70, length: 45, thickness: 1, width: { left: [[0.1, 2], [0.5, 12], [0.9, 22]], right: [[0.1, 2], [0.5, 8], [0.9, 14]] }, effects: { dish: { do: 'cup', amount: 30 }, tip: { do: 'bend', amount: -50, where: { along: [0.6, 1] } } } } },
    { op: 'add', part: 'ribbon', spec: { type: 'sheet', base: { position: [0, 60, 0], direction: [0, 0, 1], facing: [1, 0, 0] }, length: 100, width: [[0.05, 10], [0.95, 10]], effects: { turn: { do: 'twist', amount: 270 }, lean: { do: 'bend', amount: 50 } } } },
    { op: 'set', path: 'detail.vertices', value: 20000 },
  ],
};

export function describe(topic = 'start'): unknown {
  if (Object.hasOwn(PARTS, topic)) { const { help, fields } = PARTS[topic as keyof typeof PARTS]; return { type: topic, help, fields: Object.fromEntries(Object.entries(fields).map(([k, f]) => [k, explain(f)])) }; }
  switch (topic) {
    case 'start': return START;
    case 'parts': return { parts: Object.fromEntries(Object.entries(PARTS).map(([k, { help, fields }]) => [k, { help, fields: Object.keys(fields).join(', ') }])), more: "describe with one of these names lists every field with its range and default." };
    case 'recipe': return { recipe: Object.fromEntries(Object.entries(RECIPE).map(([k, f]) => [k, explain(f)])), parts: "an object of named parts; see 'parts'" };
    case 'effects': return EFFECTS;
    case 'operations': return OPERATIONS;
    case 'scripts': return SCRIPTS;
    case 'sliders': return SLIDERS;
    case 'clips': return CLIPS;
    case 'creature': return ANIMAL;
    case 'checks': return CHECKS;
    case 'example': return EXAMPLE;
    case 'general-example': return GENERAL_EXAMPLE;
    default: return { error: `There is no topic '${topic}'.`, topics: START.topics };
  }
}

export const INSTRUCTIONS = 'Builds plants and creatures as 3D meshes from named parts, with a separate checker and full undo. Call describe first. All work is kept in an output folder you name, outside the engine; if the person has not said where, ask them. Give the person the viewer address that open_project returns, so they can watch.';
