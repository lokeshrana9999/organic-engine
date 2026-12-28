// What `describe` answers. Fields come straight from the recipe's own description, so help and behaviour cannot drift apart.
import { LOSSES } from '../export/index.ts';
import { explain, PARTS, RECIPE, REPEAT } from '../recipe/index.ts';
import { GENERAL, PACKED } from '../recipe/types.ts';
import { EXAMPLES } from './examples.ts';

/** General kinds whose sheets are laid by a solver. */
const GENERAL_PACKED: readonly string[] = GENERAL.filter((t) => PACKED.includes(t));

const START = {
  what: 'You build a 3D object from named parts: thin sheets, tubes and rounded solids, joined into one surface where they grow out of each other. The recipe (parts and their numbers) is the only source; the mesh is worked out from it. Units are mm and degrees, +Z is up.',
  steps: [
    '1. open_project with an output folder (a full path outside the engine; ask the person where if they have not said) and a name for the asset. Keep the returned `asset` path and `head`.',
    "2. describe with a topic: 'parts' for the kinds of part, or one kind such as 'sheet' for its fields. sheet, tube and solid are general: with 'effects' they make any thin, long or rounded shape, with any pattern on it; with 'openings' they become hollow, and a hole goes through them or stops inside. A solid with `press` is squashed between two flat sheets. patches is one surface of several patches that share named curves, for shapes that no single sheet or tube makes: describe('panels'). Both patches and tubes can close on themselves, into a sleeve or a ring: describe('sleeves'). strip lies on another part and winds round it, a band is pulled tight over several, packed-rings are rings of overlapping sheets that open and close. The other kinds are presets, ready settings for one sort of object.",
    '3. apply_edit with baseRevision = head and a list of operations. All are carried out, or none. Send several together: one call is built and checked once.',
    '4. Read the answer: `validity` is the verdict of a separate checker and nothing else can set it. Rejected or invalid edits say which part, where and by how much. The last valid revision always stays.',
    '5. render to look at it, measure and section for numbers. Look at it before you call it finished: a valid shape can still look wrong.',
    '6. sliders publishes controls with which the person can try variations, clips publishes movements they can play. Do both last: a later change of shape has every clip checked again.',
  ],
  vertices: "You choose how fine the mesh is: { op: 'set', path: 'detail.vertices', value: 60000 }. More vertices look smoother and take longer; any speed is fine. Without it you get about 15,000, or more when the joins need them. A pattern finer than the mesh is lost: the answer says so under `notes`, with the count that would show it.",
  byError: "Or say how far the mesh may lie off the exact shape: { op: 'set', path: 'detail.error', value: 0.05 } in mm. Triangles are then small at tight curves, on raised patterns and round named places, and large where it is flat. detail.triangles limits their number; where they run out a note says too-coarse with the place and the error left. This takes longer than a vertex count.",
  limits: 'A recipe with `finished` set to true is also held to limits: 30,000 triangles (or 2.3 times detail.vertices when you set that), 75 bones and textures of 2048 pixels. Set `limits.triangles`, `limits.bones` or `limits.textureSize` for your own.',
  topics: ['start', 'parts', ...Object.keys(PARTS), 'effects', 'networks', 'places', 'openings', 'copies', 'touches', 'rules', 'material', 'soft', 'strokes', 'band-length', 'recipe', 'operations', 'scripts', 'sliders', 'clips', 'export', 'comparing', 'pictures', 'checks', 'examples', ...Object.keys(EXAMPLES)],
};

const OPERATIONS = {
  paths: "A path names one value: 'parts.fan.length', 'parts.fan.on.at', 'parts.fan.effects.tip.amount', 'parts.pipe.points[2]', 'detail.vertices', 'look', 'seed'.",
  operations: {
    add: "{ op: 'add', part: 'fan', spec: { type: 'sheet', on: { part: 'pipe', at: 0.4, around: 90 }, length: 45, width: [[0.1, 5], [0.8, 30]] } }",
    set: "{ op: 'set', path: 'parts.fan.length', value: 60 }; value null puts a field back to its default",
    remove: "{ op: 'remove', part: 'branch', withGrowth: true } also removes what grows on it. { op: 'remove', part: 'skin', patch: 'lid' } takes one patch away with the curves only it has, and { ..., curve: 'cut1' } the line of a cut. What is in use is refused with its users",
    rename: "{ op: 'rename', part: 'fan', to: 'lowFan' }. With patch, curve or point it renames that on a part made of patches: { op: 'rename', part: 'skin', patch: 'lid', to: 'top' }. Everything that names it follows",
    split: "{ op: 'split', part: 'skin', patch: 'lid', side: 'ab', at: 0.4, into: ['left', 'right'], line: 'cut1' } cuts a patch in two at a share of one of its sides, or with by: 'along' or 'across' instead of `side`. The surface stays exactly as it is. What lies on one half goes by the name of that half, what lies on both keeps the old name, which stands for both. A sheet can grow along the line: on: { part: 'skin', curve: ['cut1'] }",
    copy: "{ op: 'copy', part: 'fan', to: 'fan2', set: { 'on.at': 0.6, 'on.around': 210 } }",
    contact: "{ op: 'contact', a: 'fan', b: 'post', allow: true } lets two parts rest on each other; joined parts need none",
    close: "{ op: 'close', a: 'tip', b: 'root', path: 'parts.band.effects.fold.amount', from: 150, to: 200 } moves that number until two places of one part, or of a rule that says must, rest on each other, and writes down what it finds. With gap: 0.2 it stops with that much room left, with depth: 0.01 pressed in that deep. It comes last in its edit: describe('touches')",
    distances: "{ op: 'set', path: 'distances', value: [{ a: 'fan', b: 'post', least: 2 }] } asks for room between two parts. `distances` in the answer says what was measured, whatever the verdict",
  },
};

const EFFECTS = {
  what: 'An effect changes a part in a place. Each has a name of your own and three things: what it does, how much, and where. effects: { tip: { do: \'bend\', amount: 70, where: { along: [0.7, 1] } }, lines: { do: \'relief\', amount: 0.4, field: { make: \'ribs\', count: 12 }, where: { face: \'back\' } } }.',
  kinds: {
    bend: 'towards the front, along the length', sway: 'to the left side, along the length', twist: 'about the middle line; the front turns with it',
    cup: 'thin parts only: both sides up from the middle line, or one with where.side', curl: 'thin parts only: gathered at the edges, on one side with where.side',
    fold: 'general sheets only: bends it over at one place, `at`, round the inside radius `radius`, over as much of the length as that takes; crease: true instead is as tight as the material goes. It counts as a bend and adds to the others',
    relief: 'raises the finished surface, or sinks it below 0, by a pattern: `field`. It works on every kind of part.',
    displace: 'moves the surface itself along its normal by a pattern: waves, dents (network of stamps), lumps (bumps, noise). A sheet keeps its thickness, and what grows on the part follows.',
    move: 'takes one end as a whole: shift [x, y, z] mm, turn [x, y, z], one turn about that direction by its length in degrees, widen. It falls to nothing at the other limit of where.along, and nothing beyond that limit moves.',
  },
  amount: 'Degrees for what turns: for bend, sway and twist the whole turn over the stretch; for cup and curl the turn where it is at full strength. Millimetres for relief and displace. For a ruffle on a sheet give displace `longer` instead: 1.3 makes the edge 1.3 times as long, and the height of the waves is worked out. For move the share of it that is carried out, 1 when left out. `look` changes none of them.',
  field: "The pattern of a relief or a displace: make is even, ribs, rings, waves, bumps, noise or network. network takes the lines or stamps that the part has under `networks`, by `of`: describe('networks'). Give `count` or `spacing` in mm. `direction` slants ribs, rings and waves; `stretch` makes streaks of noise, `direction` lays them. A groove around a pipe: { do: 'relief', amount: -0.8, field: { make: 'rings', count: 1, share: 0.1 } }.",
  fieldFields: ((f) => (f as { each: { fields: { field: { fields: unknown } } } }).each.fields.field.fields)(explain(PARTS.sheet.fields.effects)),
  where: "along: [from, to] in shares of the length, soft: how much of the length it fades over. On a parent, places count from its surface. A bend in a short stretch is a joint; at the end of a sheet it curls the tip. Relief and displace also take on a sheet: side, across: [from, to] in shares of the half width, face: front or back (relief only); on other parts around: [from, to] in degrees; and on both fromEdge. All limits given hold together.",
  irregular: "Natural detail is never quite even. `uneven` (0 to 1) moves each rib, ring, wave or bump off its place without letting two pass; `layers: { count: 3 }` puts finer noise on noise; `direction` takes rows [place along, degrees], so lines turn along the part; a single line that winds round stays even. Each effect has a pattern of its own; a `seed` in `field` changes that one alone, and the old number brings the old pattern back.",
  masks: "where.place keeps a relief or displace to a place of `places` on this part, where.except: ['a', 'b'] off some. `clear: 2` lets it fade to nothing over 2 mm before every place where a rule, seal or touch lets the part rest on something, so that detail doesn't open a seal; a rule with a gap keeps it below that gap for another 2 mm. Without `clear` detail runs on into the contact, and the checker judges what comes of it. A soft part takes relief too, laid on after it was pressed: describe('wrinkled').",
  adding: 'Effects that turn in one way add up, whatever order they are written in. Displaces add up on top of the turns, then the moves come in order of their names, then relief. Relief is laid on by `order`, then by name: mode add, larger or replace. Limits go by the sum, and a refusal names the effect that adds most.',
  ruffle: "{ do: 'displace', longer: 1.3, field: { make: 'waves', count: 7 }, where: { side: 'left', along: [0.1, 0.9] } }. With fromEdge the waves grow from nothing at that distance to their full height at the edge.",
  folding: "{ do: 'fold', at: 0.79, amount: 265, radius: 8 } rolls the end of a sheet into a hem. Let `close` find the amount at which its lip rests on the sheet: describe('touches'). `leastRadius` on a sheet refuses whatever curves more tightly, and `keepWall`: 0.9 has the checker measure that nine tenths of the thickness are left everywhere.",
  moving: "{ do: 'move', shift: [6, 8, 0], turn: [25, 0, 20], where: { along: [0.5, 1], soft: 0.4 } }: from 0.9 on the end goes as one piece, up to 0.5 nothing moves. Directions are those of the world, or [out, sideways, along the parent] on a part that grows on another.",
  height: 'Relief sunk into a curve must be shallower than the radius of the curve, and into a sheet clearly less deep than its thickness. It fades out by itself before joins, and where it varies around a part also before the ends.',
  driving: "Sliders can move 'parts.a.effects.tip.amount' of any effect. Clips can move those that turn, displace and move, not relief. The amount has to be in the recipe, also for a move.",
  presets: 'inspect with expand: true gives a preset as the general part it stands for. That is a snapshot: it no longer follows its parent\'s size, `look` or the seed.',
};

/** The fields of a network, which are long and the same for all kinds of part but for what goes around. */
const NETWORK_FIELDS = (({ each }) => (each as { fields: unknown }).fields)(explain(PARTS.sheet.fields.networks) as { each: unknown });

const NETWORKS = {
  what: "A network is a set of lines or stamps on the surface of one part, each with a name that lasts. It is a field, from 0 beside a line to 1 on its middle, and shows once a relief effect uses it: networks: { ribs: { make: 'branches', count: 6, width: 2 } }, effects: { ribs: { do: 'relief', amount: 0.6, field: { make: 'network', of: 'ribs' } } }. An amount below 0 makes grooves and dimples.",
  kinds: {
    branches: 'A main line and side lines, generated. With starts close together, such as [0.02, 0.12], and an angle that falls from 75 to 12, they spread like a fan. curve turns them towards the end of the part.',
    lines: "Lines you draw: lines: { seam: { points: [[0.1, 0], [0.9, 0]] } }. Two points make a straight line. Around a tube degrees may run on: [[0.1, 0], [0.9, 1080]] winds round it three times. On a sheet `onward` takes a line over the edge to the back. Give lines that meet ends: 'full'.",
    stamps: "A dimple, a bump or a ring, once or in a row: { make: 'stamps', points: [[0.2, 90], [0.8, 90]], count: 5, width: 9 }.",
  },
  one: "One line alone: change: { L02: { angle: 70 }, R03: { hide: true } }, or set 'parts.a.networks.ribs.change.L02' to such an object. The others stay exactly where they are.",
  mesh: 'The mesh gets finer along the lines: `edges` is how many mesh edges lie across each. When the vertex count is too low for that, `notes` says how many there are, which line is the narrowest and what count to ask for.',
  driving: 'A slider can move numbers of a network. Clips cannot.',
  faces: 'On a sheet a line shows on both faces unless the effect has where.face. One with `onward` starts on the front and ends on the back.',
  fields: NETWORK_FIELDS,
  onTubesAndSolids: '`around` in degrees says where the main line runs (0 the front, 90 the left), and points are [along, degrees around].',
};

const COPIES = {
  what: "One part repeated on another, as one part of the recipe: { type: 'tube', length: 14, radius: 2, on: { part: 'pipe' }, repeat: { make: 'along', count: 12, turn: 137.5, change: [{ path: 'length', times: [[0, 1], [1, 0.4]] }] } }. The part itself is the pattern, and `on` says what is the same for all.",
  kinds: {
    along: "From end to end, inside `between`. on.around, on.across and on.face stay as they are; on.at is not used. on.face: 'left' makes a row along an edge.",
    line: "Along points: [[0.2, -0.6], [0.8, 0.7]], or along a line of a network of the other part: network: 'ribs', line: 'L02'. On a sheet each copy leans the way the line runs, and on.around turns it from there.",
    around: "Rings about the middle line at on.at, turned by on.around. On the face of a sheet, circles of `radius` mm about the place on.at, on.across; there each copy leans outwards, and on.around turns it from there.",
  },
  names: "Copies are row/0, row/1, ... with the part's own name. Contacts, measure, section and on.part take these names. A contact with the row's name counts for every copy, and one of the row with itself for every pair. A copy made of several pieces has longer names, which the summary lists.",
  one: "One copy alone: { op: 'set', path: 'parts.row.repeat.each.3', value: { length: 20, colour: '#cc4444' } }. Take one out with without: [5]. No other copy moves.",
  irregular: "change: [{ path: 'on.around', plus: 0, vary: 6 }, { path: 'length', times: 1, vary: 0.1 }]: up to 6 degrees and 10% either way, seeded.",
  mesh: 'Every copy that grows into the other part has a join of its own, which needs a fine mesh: allow about 1,500 vertices for each. With on.join false they only rest on it, which takes far fewer.',
  driving: 'Sliders and clips can move the numbers of the part and of its repeat, but not how many copies there are while a clip runs.',
  fields: (explain(REPEAT) as { fields: unknown }).fields,
};

const PLACES = {
  what: '`on` puts a part on any other part: a tube, a solid, either face or edge of a sheet, or one piece such as row/3. It keeps its place and its angle to the surface when that part is bent, displaced or moved.',
  round: 'On tubes and solids: at (0 to 1 along) and around (degrees). At 1 it goes on from the tip. at counts the round ends in, and so does `at` in measure and section. Stations, where.along and `station` in measure and section leave them out: measure place gives both numbers for one place.',
  sheet: "On a sheet: face 'front' or 'back' with at and across, or face 'left' or 'right' for an edge. angle 90 stands square to the face. What grows out of an edge has to be thinner than the sheet there.",
  joined: 'join true: grown into one surface. join false: it only rests there, and the contact is allowed by itself. The first number of its base.position lifts it off by that many mm.',
  fields: (explain(PARTS.tube.fields.on) as { fields: unknown }).fields,
};

const OPENINGS = {
  what: 'Hollow parts, ends that meet an outline, holes, and holes that lead into a tube. What is hollow always has a wall: outside, inside and rims are one closed surface, and at least one end is open.',
  hollow: "hollow: { wall: 2, open: 'both' } on a tube, or { wall: 3, cut: 0.4 } on a solid for a bowl. The wall is measured square to the outside and may vary along: wall: [[0, 3], [1, 1.5]]. `colour` in it paints the inside.",
  inside: "The inside takes parts with on.face 'inner', and relief with where.face 'inner'. Bends, displace and move carry the whole wall along. Standing on a sheet or a hollow part with a closed start, it has a floor one wall above the surface; with `points` of its own, let the first lie behind the wall.",
  shaped: "hollow: { open: 'both', least: 1.5, inside: { radius: [[0, 8], [1, 5]] } } on a tube gives the inside its own numbers in place of `wall`: radius, oval, section, roundness, bulge, keep, turn and shift, each along the length and square to the middle line. What is left out is as outside. For a set length around, use section 'rounded' with keep 'outline': it is 2 pi times the radius. displace moves only the outside then.",
  least: "`least` is the wall that has to be left once relief and effects are done; the checker measures it on the finished surface and says wall-too-thin with the place. The item `passage` also judges every part with `inside`, or with check: 'passage': free along its middle, one outline all round it, only the openings it is meant to have. section gives `face` with each line, so inside and outside are read apart.",
  outline: "to: { outline: { points: [[x, y, z], ...] } } on a tube: its section turns into that flat closed outline and passes through every point. `mark` says which point its front meets.",
  hole: "{ type: 'hole', on: { part: 'panel', at: 0.5 }, radius: 6 } goes through a sheet, one wall of a hollow part, or right through a full tube or solid. `round` is the radius of its rims, `repeat` makes a row. Its wall is part of what it goes through; colours, measure and distances still know it by its own name. Nothing grows on it.",
  pocket: "With `depth` a hole stops inside: { type: 'hole', on: { part: 'block' }, radius: 6, depth: 5 } is a pocket with a flat floor. `floor` is the radius between its wall and its floor; as large as `radius` the end is round, as in a socket. It has one rim, and its floor goes by its name too.",
  shapedPocket: "A pocket may change on its way in: { radius: 6, depth: 20, mouth: { wider: 3, over: 5 }, sections: [{ at: 0.5, radius: 9 }, { at: 0.8, radius: 6 }], end: 'cone' } opens like a funnel, widens and ends in a point; bend: 45 turns it towards the way its parent runs, sway to the side. `at` and `depth` count along its middle. `least` is the wall that has to be left beside it and behind it; pocket-near-side says how much there would be and where. The item `passage` looks at every pocket: free down to its floor, and one lining.",
  passage: "A tube with `hollow` and an open start, on a sheet or a hollow part, opens into it by itself: on: { part: 'panel', at: 0.5, passage: 2 }, hollow: { wall: 2, open: 'both' }. Outside and inside run over smoothly, each with that radius in mm where it is tightest. No hole is needed.",
  fields: { hollow: (explain(PARTS.solid.fields.hollow) as { fields: unknown }).fields, cutOnly: 'cut is for solids, whose open end is a cut; a tube is open right at its end.', insideOnly: "inside is for tubes. Fields: describe('tube').", outline: (explain(PARTS.tube.fields.to) as { fields: { outline: unknown } }).fields.outline },
  notYet: 'Pockets from the inside of a hollow part, holes through a rim or an edge, and hollow parts with no open end are not made.',
};

const TOUCHES = {
  what: 'A part may not touch itself, except in places you name. `places` names stretches of its surface, `touches` says which two of them may rest on each other, at most 0.02 mm deep and face to face. That holds for the still shape and for every moment of a clip.',
  example: "{ op: 'set', path: 'places', value: { tip: { part: 'band', along: [0.85, 1] }, root: { part: 'band', along: [0, 0.2] } } }, { op: 'set', path: 'touches', value: [{ a: 'tip', b: 'root' }] }, { op: 'close', a: 'tip', b: 'root', path: 'parts.band.effects.fold.amount', from: 150, to: 200 }",
  close: 'close moves one number of the recipe from `from` towards `to` and stops where the two places first meet. The answer has it under `closed`. At `from` they have to be apart. When they never meet, the refusal has the least gap found and where. After a later change of shape, run it again.',
  places: 'Make a place wider than the contact: a triangle that lies partly outside it has no permission. outside-place in the answer says which one to widen. Two places of a touch must not overlap.',
  rows: "A place on a row of copies stands for the same place on each of them, and its touch for each copy with itself. Name one copy, such as 'row/3', for that one alone.",
  clips: 'A clip that drives the same number from open to the one close found, and back, is certified like any other. It must not go past that number.',
  gap: "{ op: 'close', ..., gap: 0.2 } stops with that much room left, never less, and needs no entry in `touches`. measure { ask: 'distance', a: 'tip', b: 'root' } gives the distance of two places.",
  open: 'close stops at the first point that touches, which may be one corner. `closed` in its answer has the area of the first place that lies against the second, and `open`: the stretches along it that do not. To hold a place to more than that, write a rule.',
  twoParts: "For two different parts use the operation contact, or a rule: describe('rules'). close also takes the two places of a rule that says must, on two parts.",
  depth: "{ op: 'close', ..., depth: 0.01 } goes on until they press that deep into each other, at most 0.015 mm. A seal needs that: a contact all the way along.",
  fields: { places: (explain(RECIPE.places) as { each: { fields: unknown } }).each.fields },
};

const MATERIAL = {
  what: 'Compares the finished shape of a sheet, tube, solid or part of patches with its shape at rest, place by place, and holds it to limits. Something stretched in one place and swollen in another fails at both, whatever the totals say.',
  example: "{ op: 'set', path: 'parts.cloth.material', value: { stretch: 0.02, squeeze: 0.02 } }. The whole of it: describe('gathered').",
  rest: 'A sheet lies flat at rest. A tube or solid runs as it is drawn, bends and all, with no press, displace, move or strokes. Patches fill their curves with no effects. Relief is put on and is no stretch.',
  limits: 'stretch: the most any place gets longer or thicker, as a share. squeeze: the most it gets shorter or thinner. keepArea and keepVolume: how far the whole may drift, such as 0.03. Give at least one.',
  walls: 'A sheet or a hollow part is judged by the middle between its two faces, since a bend alone makes one longer and the other shorter. A full part is judged by its surface.',
  volume: 'The volume is that of the closed mesh. Where joins or holes take some of the surface away it is added up from the wall instead: then it says from: sections, and is an estimate without rims and joins. A mesh cuts the corners of tight curves, so give those enough vertices.',
  answer: "validate gives `material` for each part: longest and shortest, thickest and thinnest as shares of 1 with their places, and length, area and volume at rest and now. measure { ask: 'material', part, place or box } gives the same for a part of it: so much of it lies there.",
  bend: 'What only bends keeps its length. Gather cloth with bends that turn one way and back, not with displace, which pulls.',
  clips: 'In a clip it is judged at every frame, against the shape at rest of the design.',
};

const EXPORT = {
  what: 'export writes a revision as a file for other programs, into the folder `exports` of the asset. The person has a button for it in the viewer.',
  example: "export { asset, format: 'glb' }. With format: 'obj' in millimetres. describe('lamp') makes something to export.",
  valid: 'Only a revision that the checker of today passed is written, and only the very shape it passed. draft: true writes any other as a draft: its name ends in -draft and it says so inside. When it is refused or fails, no file is left, and an earlier one stays as it was.',
  parts: 'One node, or object, for each part by its name. Parts grown together are closed only together: weld points at the same place, as most programs offer.',
  lacks: LOSSES,
};

const BAND_LENGTH = {
  what: 'A `band` with a `length` is a piece of material. Its way is the shortest line over its supports. What the way has more than the length is taken by stretching, what it has less hangs, and what neither can take is refused with numbers.',
  report: 'The note band-length has under `numbers`: atRest, now, stretch as a share, and slack in mm. All are lengths of its middle. now = atRest x (1 + stretch), and its way = now - slack.',
  short: 'band-too-short: the way is longer than length x (1 + material.stretch). `needed` is the way and `reach` the most it can come to. Without `material` it does not stretch at all.',
  long: 'band-too-long: there is no `slack`, or what is left over does not fit where it should hang, because the bend gets too tight for its thickness or it meets something. `fits` is the greatest length that has room.',
  slack: "slack: { span: 1, towards: [0, 0, -1] } lets one free stretch hang in one smooth wave to that side. It sets off from both supports the way the band runs. This is a shape with the right length and not one that weight gives.",
  closed: "closed: true with two or more supports is a belt without ends. List the supports in the order it goes round, the outer ones on the same `side`. The free stretches count from the first support: 0 leads to the second.",
  ends: "from: { part: 'arm', at: 1 } holds an end just off that part, and it goes where the part goes. Both ends have to lie in the one plane that the band runs in.",
  material: "`material` as on a sheet: describe('material'). At rest it is the straight band of its `length`, so that stretch and squeeze are what was done to it.",
  free: "free: true lets the way leave the plane: guides at any angle, a ball, a winding round a post. The note then has edgesStretch, a share, and edgesOff, how far the edges stand off a support that curves away beside the middle, in mm. turns-too-suddenly says how long that free stretch would have to be (`numbers.needed`), and lies-at-a-slant which support to turn. slips-round: pulled tight it would leave the side you asked for, as a strap slides off a ball below its middle. side-unclear: the support runs square to the width of the band, so say with `past` where it is passed. winds-otherwise: it does not stay round it as often as `around` says. It has no `slack`, can't be closed and lies on each part once. Example: describe('ribbon').",
  clips: "Move a support in a clip and hanging, taut and stretched follow each other. The band slides over its supports freely: nothing says how it is driven. Example: describe('drive').",
};

const SOFT = {
  what: 'A full solid or tube with `soft` gives way to other parts, of any shape and several at once: it is dented where they press, bulges where it can and keeps its volume. Those parts stay as they are, unless they are soft as well: then both give way. A tube closed into a ring can be soft too. For a solid between two flat sheets `press` is quicker.',
  how: "soft: { by: ['ball'], on: ['table'] }. `by` lists what presses it and `on` what it stands on or leans against. How deep it is pressed follows from where they stand: move them on their own base, also by a slider or in a clip. The contacts are declared by themselves.",
  stiffness: 'stiffness: [[0, 4], [0.5, 4], [0.51, 1], [1, 1]] makes the first half four times as stiff as the second. With `where: { around: [-45, 45] }` it holds in that part alone, all the way in, and elsewhere it is 1. Only the ratios matter, as nothing is said about force.',
  together: "When a part in `by` or `on` has `soft` itself, the two are solved together, and any number in a chain. It is enough that one of them names the other. Their `stiffness` counts between them as well: 3 against 1 gives less. How deep they press follows from what holds them, or from how far they overlap as drawn. Example: describe('pads').",
  rest: 'It takes on the shape that costs least change of shape and of volume. Along what it lies on it slides, held back a little. It springs back completely when nothing presses it.',
  report: 'The note `softened` gives the area on each part, how deep it is pressed and the greatest squeeze inside; `numbers` has pressed (mm), squeezed (share) and volume (share). Of soft parts that press each other, pressed is what all of them give together. `gave-way` says for each such pair how far either side gives (`first` and `second`, in the order of its parts), the area on which they lie within 0.02 mm of each other, and how much what pushes the two differs. With `material` the checker compares the surface with the shape at rest as well.',
  refused: 'pressed-too-far: the material would be squeezed by more than soft.limit; the answer has the depth that fits. soft-not-solved: it has no room to bulge, or something thin or sharp went in further than it can follow; the answer says what was left over, or that what pushes two soft parts did not balance within 1%. soft-not-alone: it carries another part, is hollow, or grows on something.',
  depth: 'soft.depth: 0.01 lets it overlap by that much with what it lies against, for a seal. The mesh is made finer there; raise detail.vertices when the checker still finds a gap.',
  time: 'Working it out takes some seconds, and in a clip that for every moment. Write the design as deep as the clip will press it: the mesh is made fine where the parts touch in the design, and a clip keeps that mesh.',
  fields: (explain(PARTS.tube.fields.soft) as { fields: unknown }).fields,
};

const STROKES = {
  what: 'Brush strokes shape a sheet, tube, solid or patches by hand, stroke by stroke. Each stays in the recipe under a name of yours, so it can be changed, moved to a slider or taken out later.',
  example: "{ op: 'set', path: 'parts.panel.strokes.groove', value: { brush: 'push', path: [[0.2, -15], [0.6, 10]], radius: 9, amount: 3 } }. The whole of it: describe('sculpt').",
  brushes: 'push presses in and pull draws out, all one way: the way the face looks at the path. inflate swells along the normal of every place. grab moves the spot by `shift`, mm. smooth takes the mean of what is around; its amount is a share up to 1, and it works on strokes and displaces, not on the shape itself. pinch draws the material towards the path, by `amount` mm where it does so most. crease raises a sharp line along the path, or presses one in with an amount below 0; on a sheet or a wall the line is as round as the wall needs. flatten brings what is under it to the plane that fits it best, amount 1 all the way. twist turns what is under it about one place, in degrees, to the left as seen from outside.',
  copies: "mirror: 'across' draws a stroke on both sides of the middle line or the front, 'along' at both ends. turns: 6 on a tube or solid draws it six times around. Both go by the places on the material. Where copies overlap they do not add up.",
  patches: "On patches a stroke names its patch: { brush: 'pull', patch: 'lid', path: [[0.5, 0], [0.9, 0.4]], radius: 8, amount: 2 }, with across from 1 to -1. It reaches over smooth edges as if they were not there and fades out before a crease; overCreases: true takes both sides of a crease along. A closed seam is no border either.",
  places: 'path: [[along, across], ...] on a sheet, across in mm to its left. [[along, around], ...] on tubes and solids, around in degrees, 90 its left. Along is a share of the length. One place makes a dab. To find the address of a place, ask measure for it.',
  reach: 'radius counts along the material as it lies at rest. What only lies close by, another part or a layer folded over, stays exactly as it was. The whole thickness of a sheet or of a hollow wall goes along.',
  layers: "layers: { finish: { order: 2, on: true, strength: 0.8 } } on the part, and layer: 'finish' in a stroke. Layers go on by order; in one layer strokes go on by name, those that smooth last. So put a smooth stroke that is to spare later strokes in a layer below them.",
  refused: 'stroke-penetrates: the design passes without the new strokes and not with them. The answer names the amount that the checker passes. keepInvalid: true keeps the stroke as it is. surface-fold: it would turn the surface over; the answer has the amount that fits. stroke-off-the-part and stroke-held: the path runs off the sheet or comes to where it is joined.',
  mesh: 'The mesh gets four edges across every falloff, and more beside the line of a crease, on top of the vertices you asked for: the note finer-for-strokes says how many. A small brush on a coarse mesh still shows.',
  time: 'A stroke takes a second or so. Several smooth strokes over each other take much longer, each about ten times.',
  fields: Object.fromEntries(['strokes', 'layers'].map((k) => [k, explain(PARTS.sheet.fields[k])])),
};

const SEALS = {
  what: 'A rule that says must is content with a gap of 0.02 mm. A seal asks for more: that no way through the air leads from one place to another, on the finished mesh.',
  example: "{ op: 'set', path: 'seals', value: { shut: { rule: 'on', from: [0, 0, 10], to: [0, 0, 40] } } }. The whole of it: describe('lid').",
  counts: 'The two have to touch or press into each other all the way round. Any gap is open, down to 0.000002 mm. More than 0.02 mm of overlap still fails as penetration.',
  how: "Let `close` with depth: 0.01 bring them together. A rounded rim touches along a narrow line: give its rule facing: 30, or a fine mesh there. Bands and strips keep a hair off what they lie on and cannot seal.",
  answer: 'validate gives `seals`: closed, leaks or unresolved, the covered area and least width of its rule, and for a leak the tightest place of a way through (`at`), the room there straight off the surface (`roomMm`) and the way itself (`line`), which the viewer and render draw.',
  moving: {
    what: "The lid of describe('lid') closes, is tight for a second and opens. First the edits, then the clip. The answer has `touching`: for each rule when the two come to lie on each other and when they part.",
    ops: [
      { op: 'set', path: 'parts.lid.base.position.2', value: 30 },
      { op: 'set', path: 'rules.0.during', value: { clip: 'shut', from: 1, to: 2 } },
    ],
    clip: { id: 'shut', label: 'Shut', seconds: 3, drives: [{ path: 'parts.lid.base.position.2', to: [[0, 30], [1, 21.99], [2, 21.99], [3, 30]] }] },
  },
};

const RULES = {
  what: 'A rule says what two places, or whole parts, never, may or must do. The checker judges each one and says which failed, where and by how much. `places` and `touches` are described under touches; here places may also lie on two different parts.',
  example: "{ op: 'set', path: 'places', value: { lying: { part: 'strap', face: 'back', along: [0.3, 0.4] } } }, { op: 'set', path: 'rules', value: [{ name: 'lies', a: 'lying', b: 'roller', is: 'must', width: 10 }, { name: 'free', a: 'roller', b: 'cover', is: 'never', gap: 1 }] }",
  never: 'They do not touch, and at least `gap` mm of room stays between them. On one part, places less than three walls apart along the surface do not count, and neither does the wall between its two faces.',
  may: "They may rest on each other, at most 0.02 mm deep and face to face. On two parts that no contact covers, only in these places. A part may rest on the one it grows from as well: name a place on each, clear of where they are joined. See describe('hatch').",
  must: '`b` rests on `a`. A point of `a` is covered when `b` lies square across from it within 0.02 mm, or within `gap`, facing it. `area` is the least covered area, `width` the least width of the covered strip everywhere along `a`. Without them one covered spot is enough. What must rest may rest, so it needs no contact or touch of its own.',
  answer: 'validate gives `rules`: for each its state, and for never `apartMm`, the least distance; for must `coveredMm2` out of `ofMm2`, `leastWidth` with its place, and `open`, the stretches along `a` left open, in shares of its length and in mm. rule-broken names the rule, the two sides, the place and the amount, and the part that covers `a` instead if there is one.',
  width: 'Let `a` reach no further than what has to be covered: a rounded end is narrow, and counts. `a` needs a length, which every part but one made of patches has.',
  disagree: 'rules-disagree is said before anything is built, when one rule keeps apart what another, a contact or a touch lets rest.',
  seals: SEALS,
  clips: 'In a clip never, must and seals hold at every moment, in the frames and all the way between them. What is lost between two frames is given with the seconds in which it is (`during`). What cannot be decided is said, and is not valid: leave a contact pressed in by 0.01 mm, or a gap or width a little to spare. Two places that slide far over each other take the most.',
  during: 'during: { clip, from, to } on a rule or a seal asks for it only in those seconds of that clip. At other times, and in the still design, a must counts as may and a never as nothing. So something can be open in the design, close, seal and open again: see `moving` under seals.',
  fields: (explain(RECIPE.rules) as { each: { fields: unknown } }).each.fields,
};

const SCRIPTS = {
  what: 'run_script takes JavaScript (an ES module) for edits that need loops or arithmetic. It gives back edits, which are built, checked and undone like any other.',
  names: "recipe (a copy to read), add(part, spec), set(path, value), remove(part, withGrowth), rename(part, to), split(part, patch, { by: 'along', at: 0.5, into: ['one', 'two'] }), copy(part, to, { path: value }), contact(a, b, allow). On a part made of patches remove(part, { patch: 'lid' }) and rename(part, to, { patch: 'lid' }) go for that alone. Math.random is seeded by the recipe's seed. console.log comes back to you.",
  limits: "It runs in a separate process: it may write only in the asset's `files` folder, starts no other process, has no network, and is stopped after 5 minutes unless you give `seconds`.",
  example: "for (let i = 0; i < 6; i++) add(`arm${i}`, { type: 'tube', on: { part: 'post', at: 0.2 + 0.1 * i, around: 137.5 * i }, angle: 70, length: 50 - 4 * i, radius: 2 });",
};

const PICTURES = {
  what: 'render shows a revision, or moments of a clip, from any side. Three settings draw numbers and findings over it. The person has the same in the viewer: Show, At rest and the list Findings.',
  map: "map: 'gap' colours every place by the distance to the nearest surface it isn't grown together with, 'contact' does so up to 0.1 mm only, 'thickness' by the way straight through to the other side, 'strain' by how much longer or shorter it is than at rest. Lines of equal value carry their numbers, and the answer gives the least and the greatest with place and address. `isolate` keeps to some parts, each still measured to everything; `range` sets the ends of the scale, which two pictures that are to be compared need.",
  strain: 'Sheets, tubes, solids and patches have a shape at rest, with or without `material`. A sheet lies flat there. The limits of `material` stand in the scale as red marks.',
  fault: 'fault: 2 shows the second finding of validate: its triangles in red, seen from in front of them, with part, chart, u and v, amount and limit. A finding without triangles is shown at its place, and one about a movement on the still shape.',
  rest: "rest: 'over' draws the outline of the shape at rest over the finished one, 'beside' puts a picture of it next to each.",
  example: { tool: 'render', arguments: { asset: '...', map: 'gap', isolate: ['low'], range: [0, 2], views: [{ name: 'top' }, { name: 'bottom' }] } },
};

const SLIDERS = {
  what: 'A slider lets the person try variations in the viewer. It never changes your design; they can reset it or save a variation under a name, which you can open.',
  slider: "{ id, label, unit, group, min, max, start, step, drives: [...] }. `start` is the position at which the design is unchanged.",
  drives: {
    to: "{ path: 'parts.fan.effects.dish.amount', to: [[0, 0], [100, 60]] } sets the value: [slider position, value], straight between",
    times: "{ path: 'parts.fan.length', times: [[50, 0.5], [100, 1], [150, 1.5]] } multiplies the design's value; also works on a whole profile such as 'parts.pipe.radius'",
    plus: "{ path: 'parts.fan.bend', plus: [[-30, -30], [30, 30]] } adds to it",
  },
  rules: ['The mapping must cover min to max.', 'At start it must give the design: `to` its value, `times` 1, `plus` 0.', 'Two sliders may share a value only with times or plus.', "Use plain labels such as 'Arm length' and units such as '%' or 'degrees'.", 'Publishing again with the same id replaces a slider. After changing the shape, publish again so the ranges are tested on the new design.'],
};

const CLIPS = {
  what: 'A clip moves recipe values over time. The still design is untouched, and between the rows the value runs on smoothly without going past them.',
  clip: '{ id, label, seconds, loop, drives: [...] }. Each drive is { path, to }, { path, times } or { path, plus } as for sliders, with the second in place of the slider position: rows from exactly 0 to exactly `seconds`.',
  example: "{ id: 'unroll', label: 'Unroll', seconds: 4, drives: [{ path: 'parts.ribbon.effects.roll.amount', to: [[0, 300], [4, 0]] }] }",
  curve: "{ id: 'swing', label: 'Swing', seconds: 2, loop: true, motion: 'curve', drives: [{ path: 'parts.arm.effects.lean.amount', to: [[0, 0], [0.5, 40], [1.5, -40], [2, 0]] }] }",
  joints: "A part that bends in a few places gets one bend effect per joint, each with its own short `where.along`; drive their amounts. With loop, the last row repeats the first value.",
  motion: "The movement is worked out as frames, and between them every vertex goes straight. With motion: 'curve' it follows a smooth curve through the frames, without a jerk at each. Use it for fast or wide turns. The checker judges that same curve at every instant. What rests on something else and moves with it is certified too, as long as the two shift little against each other.",
  exact: "Parts that grow together follow bones, which may stray from the recipe by up to 1% of the part's length. With exact: true they follow the recipe itself, and only the rounding between them, and the wall of an opening, go along with what is next to them. It is chosen by itself when a rule, touch or seal names a joined part. What a part grows on, and where, stays the same in such a clip.",
  unrolling: "{ id: 'open', label: 'Open', seconds: 2, exact: true, drives: [{ path: 'parts.tongue.effects.roll.amount', to: [[0, 180], [2, 0]] }] }",
  touching: 'Where the recipe has rules that say may or must, the answer lists when their two sides come to lie on each other, within 0.02 mm, and when they part.',
  undecided: 'An answer lists under `during` the stretches of seconds in which a pair crosses or could not be decided. Undecided is not valid.',
  rules: ['Only numbers and profiles of parts can move, not holes, on.passage, counts, relief (also as an effect), networks or on.part.', 'Everything grown on a moving part goes with it.', 'Nothing may touch or cross at any moment, except declared contacts and parts made to touch. A refusal names the parts and the second.'],
  look: "render with clip and times shows moments of it, such as times: [0, 0.5, 1].",
};

const COMPARING = {
  what: 'Two states of an asset laid over each other or seen from one camera: two revisions, or two moments of a clip.',
  section: "section { part: 'pipe', at: 0.5, compare: 'r12', picture: true } cuts both revisions with one plane, lists the lengths of both outlines (`cuts` and `other`) and draws both over the picture. For a movement give clip: 'open', time: 0, otherTime: 1.",
  lengths: 'section { ..., lengths: [[[0, 0, 10], [0, 60, 10]]] } measures the straight way between two places and draws it with its length.',
  render: "render { compare: 'r12', cut: { point: [0, 0, 10], normal: [0, 0, 1] } } shows both side by side from the same place, each with both outlines. render { clip: 'open', times: [0, 1] } does so with two moments.",
  numbers: "measure and section take `clip` and `time`: everything they give is then of that moment, as the clip is played.",
  person: 'In the viewer Compare puts another version, or another moment of a movement, beside the one that is shown. One camera moves both, and Cut draws both outlines with their lengths.',
};

const CHECKS = {
  verdicts: { valid: 'every check passed', invalid: 'a check failed', unresolved: 'a check could not decide; this never counts as valid', unchecked: 'not looked at yet, or only by an earlier version of the checker, whose verdict is then given as `earlierVerdict`: use validate' },
  checks: {
    topology: 'closed, consistent surfaces', 'self-crossing': 'no part runs through itself, or touches itself outside the places named in `touches`', fold: 'no turned-over triangles, no relief taller than its bend allows',
    penetration: 'parts that are not joined stay apart; allowed contacts rest at most 0.02 mm deep', join: 'joined parts are one surface with no crease over 5 degrees, and the rims of holes have none either', address: 'the mesh lies on the exact shapes', caps: 'limits of a finished asset, only when `finished` is true',
    walls: 'parts with `keepWall` have at least that share of their wall everywhere, measured between places across from each other and round the rims; the ends are also given by themselves',
    fineness: 'only when a mesh made by detail.error ran out of triangles: no contact, rule, wall or passage that depends on a place left too coarse counts as decided',
    rules: 'what the recipe says two places may, must and must not do, only when it has `rules`', seals: 'whether what has to be closed off is, only when it has `seals`', material: 'no place of a part with `material` is stretched, squeezed, thickened or thinned beyond its limits', patches: 'patches that name one curve share its points, and run on smoothly there where that was asked', interval: 'the whole motion of a clip is certified clear, not only its frames', 'between-frames': 'rules, seals and walls hold between the frames of a clip as well, named only when they do not', 'bone-motion': 'parts moved by bones stay within 1% of their length of the exact motion',
  },
  common: [
    'penetration between two parts on one parent: turn one with on.around, move it with on.at, or change its angle or bend.',
    "rule-broken: a rule of the recipe does not hold. It names the two sides, the place and the amount: describe('rules').",
    "seal-leaks: there is a way through a contact that has to seal. seal-unresolved: one of its two places is not in the air, or the shapes could not be told apart there. See `seals` in describe('rules').",
    "stretched, squeezed, swollen, thinned, area-drifted or volume-drifted: a part gave more than its `material` allows. Turn it with bends instead of displace, or allow more: describe('material').",
    "outside-place: a part touches itself beside a named place. Widen that place, or see describe('touches').",
    'thicker-than-the-edge: only something thinner than a sheet can grow out of its edge. Use a face, or make its start thinner.',
    'joins-too-close: copies in a row need room for their rounding. Use fewer, make them thinner, or lower on.blend.',
    'join unresolved or failed: the angle is too shallow or the child too thick for its parent. Use an angle of 40 to 90 and a child at most about two thirds as thick as the parent.',
    'too-thick-for-bend: make it thinner or bend it less.',
    'fold-too-tight: a sheet curves more tightly than its leastRadius. The answer says where, and the radius or the turn that fits.',
    'fold-past-the-end or fold-in-the-join: a fold needs more length than there is there. The answer says the nearest place that has it.',
    'wall-thin or rim-crushed: less of a wall is left than `keepWall` asks for. Relief sunk into it, or a displace on patches, takes it away; raise the thickness or lower the amount.',
    'wall-too-thick: the inside would fold in a bend or close up. The answer says where and the most that fits.',
    'rounding-too-wide: a hole or passage has no room for that radius. The answer says what fits.',
    'pocket-too-deep or pocket-too-shallow: a tenth of the thickness has to stay behind the floor, and both roundings have to fit in the depth. The answer says the depth that works.',
    'pressed-too-far, plate-too-small, press-not-flat or press-not-alone: a solid with `press` needs two flat, parallel sheets that reach past it on every side, and may lose 40% of its height. The answer says the distance or the size that works.',
    'support-not-reached, support-not-square or route-blocked: a band touches everything it lists, on the side asked for. Its supports run along `across` where it lies on them, unless it is `free`.',
    "band-too-short or band-too-long: the way of a band with a `length` asks for more stretch than it has, or has more left over than can hang. The answer has the numbers: describe('band-length').",
    "pressed-too-far, soft-not-solved or soft-not-alone, on a part with `soft`: press it less, leave it a side to bulge to, or take off what is on it: describe('soft').",
    "stroke-penetrates, stroke-held, stroke-off-the-part or stroke-too-long: a brush stroke that cannot stay as it is. The answer has the amount or the place that fits: describe('strokes').",
    'crosses-again: a part runs into its parent a second time further on. The answer says where; make it shorter or turn it.',
    'relief-through: less than a tenth of a sheet or of a hollow wall is left behind a groove. Lower its amount or make the wall thicker.',
    'many-vertices, curl-held-back or pressed-from-one-side under notes: what costs the most vertices, how much of a curl found room, and which plate of a press misses the solid and by how much.',
    "nothing-left, on an effect with `clear`: a rule names the whole part, so detail has nowhere to be. Name a place in it. bad-direction: around a closed shape lines can't turn to run right around it, and nowhere may they turn so fast that they crowd.",
    'surface-fold: a displace or move is too steep for its waves or stretch. Lower its amount, use fewer waves, or give it more room.',
    'relief-folds: relief is taller than the curve it goes into allows. Lower its amount or keep it off that place with where.',
    'ring-does-not-close or no-ends: a tube with `closed` has no start and end. Rows along it end as they start, and patterns repeat a whole number of times.',
    'patch-folds, corner-too-flat or no-common-plane: a part of `patches` where a smooth join asks too much. Make that curve a crease, lead it another way with `through`, `start` or `end`, or cut the patch up with another curve.',
    'too-coarse, as a note or under fineness: the mesh lies further off the shape there than detail.error allows. Raise detail.triangles, or allow a larger error.',
    'pattern-too-fine or lines-too-fine under notes: the mesh is too coarse to show a pattern or the lines of a network. Raise detail.vertices or make them wider.',
  ],
};

/** The effects of a part, with the settings of their patterns explained once for all kinds of part. */
function withoutPattern(f: Parameters<typeof explain>[0]): unknown {
  const { help, each } = explain(f) as { help: string; each: { help: string; fields: { field: { help: string } } } };
  return { help, each: { ...each, fields: { ...each.fields, field: `${each.fields.field.help} Fields: describe('effects').` } } };
}

/** A far end, with its outline explained among the openings. */
function toOutline(f: Parameters<typeof explain>[0]): unknown {
  const { help, fields } = explain(f) as { help: string; fields: Record<string, unknown> };
  return { help, fields: fields.outline ? { ...fields, outline: "optional. A flat closed outline that its section turns into on the way and meets at its end. Fields: describe('openings')." } : fields };
}

export function describe(topic = 'start'): unknown {
  if (Object.hasOwn(EXAMPLES, topic)) return EXAMPLES[topic];
  if (Object.hasOwn(PARTS, topic)) { const { help, fields } = PARTS[topic as keyof typeof PARTS]; return { type: topic, help, fields: Object.fromEntries(Object.entries(fields).map(([k, f]) => [k, k === 'networks' ? `optional. ${f.help} Fields: describe('networks').` : k === 'repeat' ? `optional. ${f.help} Fields: describe('copies').` : k === 'hollow' ? `optional. ${f.help} Fields: describe('openings').` : k === 'soft' || k === 'strokes' ? `optional. ${f.help}` : k === 'layers' ? `optional. ${f.help} Fields: describe('strokes').` : k === 'on' ? `optional. ${f.help} Fields: describe('places').` : k === 'effects' && GENERAL_PACKED.includes(topic) ? "optional. Only `relief`: the sheets lie against something as they are, so nothing may move them afterwards. Written as on a sheet: describe('sheet') and describe('effects')." : k === 'effects' ? withoutPattern(f) : k === 'to' && f.is === 'group' ? toOutline(f) : explain(f)])) }; }
  switch (topic) {
    case 'start': return START;
    case 'parts': return { parts: Object.fromEntries(Object.entries(PARTS).map(([k, { help, fields }]) => [k, { help, fields: Object.keys(fields).join(', ') }])), more: "describe with one of these names lists every field with its range and default. A profile needs rows at exactly 0 and 1. The rows of stations lie between them, never at 0 or 1." };
    case 'recipe': return { recipe: Object.fromEntries(Object.entries(RECIPE).map(([k, f]) => [k, explain(f)])), parts: "an object of named parts; see 'parts'", needs: 'written by the engine: abilities a recipe uses that older versions of the engine lack. One that is unknown here is refused with unknown-ability' };
    case 'effects': return EFFECTS;
    case 'networks': return NETWORKS;
    case 'copies': return COPIES;
    case 'places': return PLACES;
    case 'openings': return OPENINGS;
    case 'touches': return TOUCHES;
    case 'rules': return RULES;
    case 'material': return MATERIAL;
    case 'band-length': return BAND_LENGTH;
    case 'soft': return SOFT;
    case 'strokes': return STROKES;
    case 'export': return EXPORT;
    case 'operations': return OPERATIONS;
    case 'scripts': return SCRIPTS;
    case 'sliders': return SLIDERS;
    case 'clips': return CLIPS;
    case 'comparing': return COMPARING;
    case 'pictures': return PICTURES;
    case 'checks': return CHECKS;
    case 'examples': return { what: 'Objects of different kinds, each as one call of apply_edit. describe with a name gives its operations.', examples: Object.fromEntries(Object.entries(EXAMPLES).map(([k, { note }]) => [k, note])) };
    default: return { error: `There is no topic '${topic}'.`, topics: START.topics };
  }
}

export const INSTRUCTIONS = 'Builds 3D objects as clean meshes from named parts of any shape: thin sheets, tubes and rounded solids, bent, twisted, patterned and joined, with a separate checker and full undo. Call describe first. All work is kept in an output folder you name, outside the engine; if the person has not said where, ask them. Give the person the viewer address that open_project returns, so they can watch.';
