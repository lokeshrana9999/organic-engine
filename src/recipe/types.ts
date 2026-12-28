// The recipe: the one source of truth for an asset (D14). Everything else is worked out from it.
//
// It is kept as the agent wrote it, without the fallbacks, so a later change of a default shows up as
// a difference between two engine versions and not as something the agent asked for.
import { CREATURE_CAPS, DEFAULT_CAPS, PLANT_CAPS, type Caps, type ContactDeclaration, type Issue, type Vec3 } from '../contract/types.ts';
import { FOLLOW } from '../carriers/index.ts';
import { networkIssues, networksField } from '../networks/spec.ts';
import { effectIssues, effectsField } from './effects.ts';
import { insideOf } from './faces.ts';
import { patchIssues, PATCH_FIELDS } from './patches-spec.ts';
import type { Spot } from './place.ts';
import { REPEAT, repeatIssues, type Repeat } from './repeat.ts';
import { NAME, isRecord, read, type Field, type Fields } from './schema.ts';
import { strokeFields, strokeIssues } from './strokes.ts';
import { softGroups, softIssues, SOFTNESS, yieldsTo } from './soft.ts';
import { MATERIAL, materialSpecIssues } from './material.ts';
import { RULE_FIELDS, ruleIssues, sealIssues, type RuleSpec, type SealSpec } from './rules.ts';
import { zoneIssues } from './zones.ts';
import { PLACE_FIELDS, touchIssues, type PlaceSpec, type TouchSpec } from './touch.ts';

export interface Recipe {
  format: 1;
  /** Older recipes name a kind of asset, which decides the vertices and limits they get when they name none. */
  kind?: 'plant' | 'creature';
  /** Drives every random choice. */
  seed: number;
  /** 0 stylised, 1 realistic, 0.5 in the middle (D7). */
  look: number;
  detail: { vertices?: number; edge?: number; error?: number; triangles?: number };
  /** When set, the limits of the finished asset are checked too. */
  finished: boolean;
  /** Those limits, as far as the recipe names its own. */
  limits?: Partial<Caps>;
  parts: Record<string, PartSpec>;
  /** Pairs that may rest on each other beyond those the parts themselves imply. */
  contacts: ContactDeclaration[];
  /** Pairs that have to stay at least this far apart. A wish of the design: it has no say in what is valid. */
  distances?: { a: string; b: string; least: number }[];
  /** Named places on the surface of a part. */
  places?: Record<string, PlaceSpec>;
  /** Pairs of places on one part that may rest on each other. */
  touches?: TouchSpec[];
  /** What two places, or whole parts, may, must and must not do. */
  rules?: RuleSpec[];
  /** Contacts that have to close a space off. */
  seals?: Record<string, SealSpec>;
  /** Controls published for the person (D34). They never change the design by themselves. */
  sliders?: SliderSpec[];
  /** Movements. Like sliders they only name values of the recipe, with the time in seconds as the position. */
  clips?: ClipSpec[];
  /** Abilities the recipe can't be built without, worked out by `needsOf` whenever it is stored. Missing when there are none. */
  needs?: string[];
}

/** How a slider changes one value of the recipe: `to` sets it, `times` and `plus` start from the design's own value. Between positions it runs straight. */
export type Drive = { path: string } & ({ to: [number, number][] } | { times: [number, number][] } | { plus: [number, number][] });
export interface SliderSpec { id: string; label: string; unit: string; group: string; min: number; max: number; start: number; step: number; drives: Drive[] }

/** `loop`: the end runs on into the start, so both must be the same. Between times the values run smoothly and never overshoot. */
export interface ClipSpec { id: string; label: string; seconds: number; loop: boolean; /** How every vertex goes from frame to frame: straight unless said. */ motion?: 'straight' | 'curve'; /** Parts that grow together follow the recipe instead of bones. Left out: when a rule, touch or seal names one. */ exact?: boolean; drives: Drive[] }

export type PartSpec = { type: PartType } & Record<string, unknown>;
export type PartType = 'stem' | 'leaf' | 'resting-leaf' | 'flower' | 'body' | 'sheet' | 'tube' | 'solid' | 'strip' | 'packed-rings' | 'hole' | 'band' | 'patches';
/** Length of a tube that is given none, mm. */
export const LENGTH = 60;
/** The general kinds, which the others are settings of. */
export const GENERAL: readonly PartType[] = ['sheet', 'tube', 'solid', 'strip', 'packed-rings', 'hole', 'band', 'patches'];

/** Kinds whose sheets lie against each other or against another part, which is worked out for them as they are. */
export const PACKED: readonly PartType[] = ['flower', 'resting-leaf', 'strip', 'packed-rings'];

/** The general kind that comes closest to a preset that is no setting of one. */
export const LIKE: Partial<Record<PartType, PartType>> = { flower: 'packed-rings', 'resting-leaf': 'strip' };

const n = (help: string, min: number, max: number, fallback: number | undefined, unit?: 'mm' | 'deg' | 'ratio' | 'count', whole?: true): Field =>
  ({ is: 'number', help, min, max, ...(fallback === undefined ? {} : { fallback }), ...(unit ? { unit } : {}), ...(whole ? { whole } : {}) });

/** A number that something else decides when it is left out. */
const free = (help: string, min: number, max: number, unit: 'mm' | 'deg' | 'ratio'): Field => ({ is: 'number', optional: true, help, min, max, unit });

const on = (help: string): Field => ({
  is: 'group', optional: true, help, fields: {
    part: { is: 'name', of: 'part', help: "The part it grows out of, of any kind. One of several pieces goes by its full name, such as 'row/3'." },
    at: n('Place along that part, 0 its start and 1 its tip, with its round ends counted in, which stations and effects leave out; measure answers with both as `at` and `station`. 1 grows straight out of the tip. On a sheet it counts over the length that shows.', 0, 1, 0.5, 'ratio'),
    around: n('Which way round that part it grows. On a tube 0 is its front and 90 its left, unless `seam` says otherwise. On an upright preset 0 is towards +X and 90 towards +Y. On the face of a sheet it is the way the part leans: 0 towards the tip, 90 to the left.', -3600, 3600, 0, 'deg'),
    aside: n('Shift of the root to the side, mm, seen the way it grows out: two parts stand side by side with the same around and opposite aside. Counts only between the ends of that part.', -2500, 2500, 0, 'mm'),
    face: { is: 'choice', optional: true, values: ['front', 'back', 'left', 'right', 'outer', 'inner'], help: 'On a part with `hollow`: outer or inner, the face of its wall. Left out: outer. An angle of 90 stands square to it, at its ends too. On a sheet: the face or the edge it grows out of. Left out: front. An angle of 90 stands square to the face, or goes on in the plane of the sheet from an edge, where a sheet lies flat with its front to the same side.' },
    across: { is: 'number', optional: true, min: -1, max: 1, unit: 'ratio', help: 'On the face of a sheet: how far beside its middle line, as a share of the widest half width, above 0 to the left. Left out: 0.' },
    patch: { is: 'name', optional: true, help: 'On a part made of patches: the patch, or a piece of one, that it grows out of. `at` is then the place along it and `across` the place from its left side, 1, to its right one, -1. `around` turns it: 0 leans towards higher `at`, 90 to the left.' },
    curve: { is: 'list', optional: true, least: 1, most: 40, of: { is: 'name', help: 'A curve or the line of a cut, with - in front to run through it backwards.' }, help: 'For a sheet on a part made of patches, instead of `patch`: curves, or the lines of cuts, in order one after the other, that its whole root follows, round corners too. The sheet is as wide there as the line, and its `width` stations go on from that. Seen along the way it sets off, the line has to be straight: with `angle` 90 any line that keeps to one plane square to the surface will do. `around` is 0 or 180, which turns the sheet over.' },
    loop: { is: 'list', optional: true, least: 1, most: 40, help: "For a tube on a part made of patches, instead of `patch`: a closed curve, or curves in order that close, such as ['ab', 'bc', '-ac']. The tube grows out of all of it, square to it, and keeps its shape; `over` lets it go over into a section of its own.", of: { is: 'name', of: 'side', help: 'A curve.' } },
    over: { is: 'number', optional: true, min: 0.02, max: 1, unit: 'ratio', help: 'With `loop`: share of the length in which the section turns from the shape of the loop into the one that `radius` and the fields beside it give. Left out: it keeps that of the loop, and those fields do nothing.' },
    blend: n('Width of the rounding where they meet, as a share of the widest allowed. Smaller is crisper.', 0.3, 1, 0.9, 'ratio'),
    passage: { is: 'number', optional: true, min: 0.05, max: 500, unit: 'mm', help: 'For a part with `hollow` and an open start, on a sheet or a hollow part: it leads through the wall there, and the hole runs smoothly into it, outside and inside. This is the radius of both roundings where they are tightest. Left out: as wide as `blend` says.' },
    join: { is: 'flag', fallback: true, help: 'true: it grows into the other part, and the two are one surface. false: it only rests on it, and the two may touch.' },
  },
});
/** A place just off another part, where an end of a band is held. */
const onPart: Fields = {
  part: { is: 'name', of: 'part', help: 'The part that holds the end, or one piece of it.' },
  at: n('Place along that part, 0 its start and 1 its tip.', 0, 1, 0.5, 'ratio'),
  around: n('Which way round that part, as in `on`.', -3600, 3600, 0, 'deg'),
  face: { is: 'choice', optional: true, values: ['front', 'back', 'left', 'right', 'outer', 'inner'], help: 'On a sheet or a hollow part: the face, as in `on`.' },
  across: { is: 'number', optional: true, min: -1, max: 1, unit: 'ratio', help: 'On the face of a sheet: how far beside its middle line, as in `on`.' },
  off: { is: 'number', optional: true, min: 0, max: 1000, unit: 'mm', help: 'How far the middle of the end lies off the surface. Left out: half the thickness and a hair, so that the end just does not touch however it is turned.' },
};
const base: Field = {
  is: 'group', optional: true, help: 'Where the part starts when it grows out of nothing.', fields: {
    position: { is: 'vector', help: 'Start, mm.', fallback: [0, 0, 0] },
    direction: { is: 'vector', help: 'Which way it sets off.', fallback: [0, 0, 1] },
  },
};
/** Where a general part starts. Together with `on` it is written in the frame of the place the part grows from. */
const start = (help: string): Field => ({
  is: 'group', optional: true, help, fields: {
    position: { is: 'vector', help: 'Start, mm.', fallback: [0, 0, 0] }, direction: { is: 'vector', help: 'Which way it sets off.', fallback: [0, 0, 1] },
    facing: { is: 'vector', help: 'What its front faces. [0, 0, 0]: on a parent the way that grows, and an upright part by itself faces -X.', fallback: [0, 0, 0] },
  },
});
const relief = (values: readonly string[], sided = false): Field => ({
  is: 'list', optional: true, most: 6, help: 'Older list of raised detail. `effects` with do: \'relief\' has more patterns and says where. It fades out by itself before joins and ends, and `look` scales it.', of: {
    is: 'group', help: 'One layer.', fields: {
      pattern: { is: 'choice', values, help: 'What it looks like.' },
      height: n('Height, mm; below 0 it is sunk in.', -5, 5, undefined, 'mm'),
      count: n(`How many: ${sided ? 'side lines per side for veins' : 'ribs around, rings along'}, or bumps per 100 mm.`, 1, 200, 8, 'count', true),
      ...(sided ? { side: { is: 'choice', values: ['lower', 'upper', 'both', 'back', 'front'], fallback: 'lower', help: 'Face it is on: lower is the back, upper the front.' } as Field } : {}),
    },
  },
});
const colour = (fallback: string, help = 'Colour in the viewer.'): Field => ({ is: 'colour', fallback, help });
const angle = n('Angle away from the direction the parent grows in. 0 goes on along it, 90 sticks straight out.', 0, 180, 45, 'deg');

const turning = (help: string, most: number, stations: string): Field => ({ is: 'profile', min: -most, max: most, unit: 'deg', fallback: 0, help: `${help} One number is ${stations}` });
const TOTAL = 'the total turn, spread evenly; stations place it, in degrees per whole length.';

/** The turns that a strip can be given by hand. */
const turns = (when: string, cup: number): Fields => ({
  rootBend: n(`Turn near the start, above 0 towards its front. ${when}`, -180, 180, 0, 'deg'), middleBend: n('The same in the middle.', -270, 270, 0, 'deg'), tipBend: n('The same over the loose tip.', -270, 270, 0, 'deg'), roll: n('Twist along the length.', -180, 180, 0, 'deg'),
  cup: n('Sides turned towards the front.', -cup, cup, 0, 'deg'), curlLeft: n('Turn of the left edge by itself.', -150, 150, 0, 'deg'), curlRight: n('Turn of the right edge.', -150, 150, 0, 'deg'),
});

/** A wall of set thickness with an open end or two. Without it the part is solid through and through. */
const SIDES = ['front', 'left', 'back', 'right'];
/** For a wall between two faces that lie across from each other. */
const KEEP: Field = { is: 'number', min: 0.05, max: 1, unit: 'ratio', optional: true, help: 'Share of its thickness that has to be left everywhere on the finished mesh, such as 0.9. The checker measures it between places across from each other, up to the ends, and round the rims; less is not valid.' };
const hollow = (cut: boolean, /** Whether the inside can have a shape of its own. */ shaped = false): Field => ({
  is: 'group', optional: true, help: 'Makes it hollow: a wall of set thickness, measured inwards and square to the outside, with a rounded rim at each open end. Left out: solid all through.', fields: {
    wall: { is: 'profile', min: 0.02, max: 500, unit: 'mm', ...(shaped ? { optional: true } : {}), help: `Thickness of the wall, along the length. A wall that the outside bends too tightly for is refused, with the most that fits.${shaped ? ' Leave it out where `inside` gives the inside a shape of its own.' : ''}` },
    open: { is: 'choice', values: ['end', 'start', 'both'], fallback: 'end', help: 'Which ends are open. The other closes with a wall of its own. The round rim of an open end stands out beyond the length by half the wall. An open start on a hollow parent leads through its wall: see `on.passage`.' },
    least: { is: 'number', min: 0.02, max: 500, unit: 'mm', optional: true, help: 'Wall that has to be left everywhere, whatever relief and effects take away. It is measured on the finished surface from the inside to the outside in any direction, and less is not valid.' },
    keepWall: KEEP,
    check: { is: 'choice', values: ['passage'], optional: true, help: 'passage: the inside is judged as a way through: free along its middle, one outline all round it, and only the openings it is meant to have. A part with `inside` always is.' },
    ...(shaped ? {
      inside: {
        is: 'group', optional: true, help: 'The inside as a shape of its own along the same middle line, instead of a wall of set thickness. Each field works as on the tube itself, square to the middle line; what is left out is as outside.', fields: {
          radius: { is: 'profile', min: 0.05, max: 2500, unit: 'mm', help: 'From the middle to the front, along the length.' },
          oval: { is: 'profile', min: 0.1, max: 10, unit: 'ratio', optional: true, help: 'To the left, as a multiple of the radius.' },
          section: { is: 'choice', values: ['oval', 'rounded'], optional: true, help: 'oval or rounded.' },
          roundness: { is: 'profile', min: 0.05, max: 1, unit: 'ratio', optional: true, help: 'Corners of a rounded section.' },
          bulge: { is: 'group', optional: true, help: 'How far each side of a rounded section is pushed out, as a share of the radius; below 0 in.', fields: Object.fromEntries(SIDES.map((k) => [k, { is: 'profile', min: -0.9, max: 3, unit: 'ratio', fallback: 0, help: 'Along the length.' }])) },
          keep: { is: 'choice', values: ['none', 'outline', 'area'], optional: true, help: "Size a rounded section so that its outline length, or its area, is that of a circle of the radius. With 'outline' the length around is 2 pi times the radius." },
          turn: { is: 'profile', min: -3600, max: 3600, unit: 'deg', optional: true, help: 'Angle the section is turned to about the middle line.' },
          shift: { is: 'group', optional: true, help: 'How far the inside lies beside the middle line, which makes the wall thicker on one side.', fields: Object.fromEntries(['front', 'left'].map((k) => [k, { is: 'profile', min: -2500, max: 2500, unit: 'mm', fallback: 0, help: 'Along the length.' }])) },
        },
      } as Field,
    } : {}),
    ...(cut ? { cut: n('Share of its line that is cut off square at each open end.', 0.01, 0.9, 0.15, 'ratio') } : {}),
    colour: { is: 'colour', optional: true, help: 'Colour of the inner face. Left out: that of the part.' },
  },
});

const KINDS: Record<PartType, { help: string; fields: Fields }> = {
  sheet: {
    help: 'General thin sheet with a rounded rim: a ribbon, a fan, a panel, a blade. Any outline, bent and turned anywhere through `effects`.',
    fields: {
      on: on('What it grows out of. Without it the sheet stands at `base`.'), base: start('Where it starts. With `on` as well it is written as [out, sideways, along the parent] from the place it grows from, and `angle` and `roll` don\'t count.'), angle,
      roll: n('Turn of the whole sheet about the direction it sets off in.', -180, 180, 0, 'deg'),
      length: n('Length of the middle line, mm. On a parent it counts from the surface, and so does every place along the sheet.', 1, 5000, 60, 'mm'),
      width: { is: 'stations', min: 0.1, max: 5000, unit: 'mm', help: 'Full width along the length.', sides: { help: 'with half widths from the middle line, `left` on the side it sways to above 0', min: 0.05, max: 2500 } },
      slant: { is: 'stations', min: -5000, max: 5000, unit: 'mm', optional: true, help: 'How far the edge of each row is set back towards the base, so that an outline can reach behind it (below 0: forward, past the tip).', sides: { help: 'for each side', min: -5000, max: 5000 } },
      outline: { is: 'choice', values: ['smooth', 'loose'], fallback: 'loose', help: 'How the outline runs between the widths. smooth: evenly, and past the first and last one on the way it was going and then round. loose: an older curve that can swing in and out near the ends. A sheet you add gets smooth; one saved without this field, or written out from a preset, keeps loose and its shape.' },
      baseRadius: n('Roundness of the outline at its base, mm. 0 goes by the first width.', 0, 2500, 0, 'mm'), tipRadius: n('Roundness of the outline at its tip, mm. 0 goes by the last width.', 0, 2500, 0, 'mm'),
      thickness: { is: 'profile', min: 0.05, max: 200, unit: 'mm', fallback: 0.8, help: 'Thickness, mm. Rows along the length make it thick in one place and thin in another.' },
      thicknessAcross: { is: 'profile', min: 0.02, max: 50, unit: 'ratio', optional: true, across: true, help: 'Shares of that thickness across the sheet.' },
      bend: turning('Turn towards its front.', 1080, TOTAL), sway: turning('Turn sideways, towards the left side.', 1080, TOTAL), twist: turning('Turn about its middle line.', 1080, TOTAL),
      cup: turning('Sides turned up towards the front.', 150, 'the turn at the edge of the widest place, everywhere.'),
      leastRadius: { is: 'profile', min: 0, max: 2500, unit: 'mm', optional: true, help: 'Tightest curve the material takes, the radius on its inside, mm. A tighter one is refused, with the place and what fits.' },
      keepWall: KEEP, material: MATERIAL, effects: effectsField(['bend', 'sway', 'twist', 'cup', 'curl'], 'sheet', true), networks: networksField('sheet'), ...strokeFields('sheet'),
      bare: n('Share of the length at the base that `relief` keeps clear of.', 0, 0.9, 0, 'ratio'),
      relief: relief(['veins', 'bumps'], true), colour: colour('#8fa3b0'),
    },
  },
  tube: {
    help: 'General tube with rounded ends: a pipe, a horn, a handle, a cable. Its middle line goes straight on for `length` until `effects` turn it, or through `points`, or to a fixed far end `to`.',
    fields: {
      on: on('What it grows out of. Without it the tube starts at `base`.'), base: start('Where it starts. With `on` as well it is written as [out, sideways, along the parent] from the place it grows from, and `angle` and `roll` don\'t count.'), angle,
      roll: n('Turn of its front about the direction it sets off in.', -180, 180, 0, 'deg'),
      length: { is: 'number', min: 1, max: 5000, unit: 'mm', optional: true, help: `Length of the middle line, whatever turns it. Left out: ${LENGTH}, or with \`to\` whatever it takes. On a parent a straight start counts from the surface, and so does every place along; with \`to\` or \`points\` they count from the start.` },
      points: { is: 'list', optional: true, least: 2, most: 64, help: 'Free route: places in mm, or with `on` [out, sideways, along the parent] from the place it grows from. Leave out `length`; `base` then only gives `facing`.', of: { is: 'vector', help: 'A place.' } },
      closed: { is: 'flag', fallback: false, help: 'true: a ring. The line runs on from the last of its `points` into the first, without ends; it takes three or more, and the first is not repeated. Rows along it end with the value they start with, `turn` a multiple of 360 degrees from there, and patterns repeat a whole number of times. Its section is turned back evenly so that it closes. Parts can grow on it; it can\'t grow on another part or be `hollow`.' },
      to: {
        is: 'group', optional: true, help: 'A fixed far end, written like `base`. The tube keeps to both ends and their directions, so only twists can be added to it.', fields: {
          position: { is: 'vector', optional: true, help: 'Where it ends, mm. Only an `outline` can do without: then it ends in the middle of that.' }, direction: { is: 'vector', optional: true, help: 'Which way it runs there. Only an `outline` can do without: then straight through its plane, away from the start.' },
          follow: n('How far it follows that direction, as a share of the straight way between the ends.', 0.01, 3, FOLLOW, 'ratio'),
          outline: {
            is: 'group', optional: true, help: 'A flat closed outline that its section turns into on the way and meets at its end, such as the edge of an opening on something else. The outside passes through every point. Give the tube an open end with `hollow` for one that stops there; otherwise a rounded cap goes on past it.', fields: {
              points: { is: 'list', least: 6, most: 64, help: 'Places in order around it, either way, in the axes of `position`. They lie in one plane, square to the direction, and close up where it bends; a smooth line runs through them, so a straight side needs its ends given closely.', of: { is: 'vector', help: 'A place, mm.' } },
              over: n('Share of the length at the end over which the section turns into it.', 0.02, 1, 0.5, 'ratio'),
              mark: { is: 'number', optional: true, whole: true, min: 0, max: 63, unit: 'count', help: 'Number of the point, from 0, that the front leads to. Left out: the one that needs the least turning.' },
            },
          },
        },
      },
      follow: n('Only with `to`: how far it follows its direction at the start.', 0.01, 3, FOLLOW, 'ratio'),
      wander: {
        is: 'group', optional: true, help: 'Seeded irregularity of the middle line. Fixed ends and set lengths stay.', fields: {
          by: n('About how far it strays, mm.', 0, 1000, 0, 'mm'), spacing: { is: 'number', min: 0.5, max: 5000, unit: 'mm', optional: true, help: 'From one bend to the next. Left out: a third of the length.' },
        },
      },
      radius: { is: 'profile', min: 0.05, max: 2500, unit: 'mm', fallback: 4, help: 'From the middle to the front, along the length.' },
      oval: { is: 'profile', min: 0.1, max: 10, unit: 'ratio', fallback: 1, help: 'From the middle to the left, as a multiple of the radius: 1 as wide as deep, above 1 flattened from the front.' },
      section: { is: 'choice', values: ['oval', 'rounded'], fallback: 'oval', help: 'oval: an ellipse. rounded: a rectangle with rounded corners, which `roundness`, `bulge` and `keep` belong to.' },
      roundness: { is: 'profile', min: 0.05, max: 1, unit: 'ratio', fallback: 1, help: 'Corners: 1 makes the short sides half circles, near 0 they are sharp.' },
      bulge: { is: 'group', optional: true, help: 'How far each side is pushed out, as a share of the radius; below 0 in. The left is the side it sways to above 0.', fields: Object.fromEntries(SIDES.map((k) => [k, { is: 'profile', min: -0.9, max: 3, unit: 'ratio', fallback: 0, help: 'Along the length.' }])) },
      keep: { is: 'choice', values: ['none', 'outline', 'area'], fallback: 'none', help: 'Size the section so that its outline length, or its area, is that of a circle of the radius, whatever its shape.' },
      turn: { is: 'profile', min: -3600, max: 3600, unit: 'deg', fallback: 0, help: 'Angle the section is turned to about the middle line at each place. Bends go where they went; a twist among the `effects` turns them along.' },
      effects: effectsField(['bend', 'sway', 'twist'], 'closed'), networks: networksField('closed'), ...strokeFields('closed'),
      seam: { is: 'vector', fallback: [0, 0, 0], help: 'What the place 0 around it faces at the start, for parts that grow on it and for its section; [0, 0, 0]: its front.' },
      hollow: hollow(false, true), soft: SOFTNESS, material: MATERIAL, relief: relief(['ribs', 'rings', 'bumps']), colour: colour('#8f9aa3'),
    },
  },
  solid: {
    help: 'General rounded solid along a line: a ball, a bean, a handle, a hull. Sections give its size on the way, and it closes smoothly at both ends.',
    fields: {
      on: on('What it grows out of. Without it the solid starts at `base`.'), base: start('Where it starts. With `on` as well it is written as [out, sideways, along the parent] from the place it grows from, and `angle` doesn\'t count.'), angle,
      length: { is: 'number', min: 1, max: 5000, unit: 'mm', optional: true, help: `Length, whatever turns it. Left out: ${LENGTH}. On a parent it counts from the surface. Effects count from there too, and only the places of its sections from the start, also where that lies inside the parent.` },
      points: { is: 'list', optional: true, least: 2, most: 24, help: 'Free line: places in mm, or with `on` [out, sideways, along the parent] from the place it grows from. Leave out `length`; `base` then only gives `facing`.', of: { is: 'vector', help: 'A place.' } },
      sections: {
        is: 'list', least: 1, most: 16, help: 'Sizes along the line.', of: {
          is: 'group', help: 'One section.', fields: {
            at: n('Place along the line, ends excluded.', 0.01, 0.99, undefined, 'ratio'),
            width: n('Full width, mm.', 0.5, 5000, undefined, 'mm'), height: n('Full height, mm.', 0.5, 5000, undefined, 'mm'),
          },
        },
      },
      seam: { is: 'vector', fallback: [0, 0, 0], help: 'The way the width of its sections runs at the start, which is also where the place 0 around it lies; [0, 0, 0] picks one.' },
      effects: effectsField(['bend', 'sway', 'twist'], 'closed'), networks: networksField('closed'), ...strokeFields('closed'),
      hollow: hollow(true),
      press: { is: 'group', optional: true, help: 'Two flat `sheet` parts that press it between them. It flattens against both, swells at the sides and keeps its volume. How far follows from where they stand on their own `base`: move one, also by a slider or in a clip, and it is pressed more or less, up to 40% of its height. For a full solid with nothing on it, at a `base` of its own. Both contacts are declared by themselves.', fields: {
        plate: { is: 'name', of: 'part', help: 'The sheet on one side.' }, base: { is: 'name', of: 'part', help: 'The sheet on the other side.' },
      } },
      soft: SOFTNESS, material: MATERIAL, relief: relief(['ribs', 'rings', 'bumps']), colour: colour('#a39382'),
    },
  },
  hole: {
    help: 'General hole: through a sheet, through one wall of a part with `hollow`, or right through a tube or solid that is full. With `depth` it stops inside: a pocket, a socket, a dimple, which may widen, bend and end as you like. Its rims are rounded. To lead one into a tube, leave the hole out and give the tube `hollow` with an open start: see `on.passage`.',
    fields: {
      on: on('What it goes through, and where its middle is. Required.'),
      angle: n('Angle between its axis and the way the parent runs. 90 goes straight through.', 21, 159, 90, 'deg'),
      roll: n('Turn of its outline about its axis.', -180, 180, 0, 'deg'),
      radius: n('From its middle to its edge, the way the parent runs, mm.', 0.05, 2500, 4, 'mm'),
      oval: n('From its middle to the side, as a multiple of the radius.', 0.1, 10, 1, 'ratio'),
      section: { is: 'choice', values: ['oval', 'rounded'], fallback: 'oval', help: 'oval: an ellipse. rounded: a rectangle with rounded corners.' },
      roundness: n('Corners of a rounded one: 1 makes the short sides half circles, near 0 they are sharp.', 0.05, 1, 1, 'ratio'),
      outline: { is: 'list', optional: true, least: 6, most: 64, help: 'Instead of radius, oval and section: places around it in order, [to the left, the way the parent runs] in mm from its middle, as seen looking the way it grows out. A smooth curve passes through them.', of: { is: 'list', least: 2, most: 2, help: 'A place.', of: n('mm.', -2500, 2500, undefined, 'mm') } },
      round: { is: 'number', optional: true, min: 0.02, max: 500, unit: 'mm', help: 'Radius of the rounding of its rims where it is tightest. Left out: `on.blend` of what fits in the wall.' },
      depth: { is: 'number', optional: true, min: 0.05, max: 5000, unit: 'mm', help: 'Makes it a pocket: how deep it is along its axis, from the surface at its middle to the deepest place of its floor. A tenth of the thickness has to be left behind it. Left out: it goes through.' },
      floor: { is: 'number', optional: true, min: 0.02, max: 2500, unit: 'mm', help: 'With `depth`: radius of the rounding between its wall and its floor. The floor inside that is flat; as large as the least half width, the end is round. Left out: a quarter of the least half width, or half the depth if that is less.' },
      end: { is: 'choice', optional: true, values: ['flat', 'round', 'cone'], help: 'With `depth`: how it ends. flat: a flat floor with a rounding beside it. round: as round as it is wide there. cone: a point of 90 degrees, rounded by `floor`. Left out: flat.' },
      sections: { is: 'list', optional: true, least: 1, most: 16, help: 'With `depth`: other sizes on the way in, in order. The numbers of the hole itself hold at the mouth, and it runs smoothly from one to the next.', of: { is: 'group', help: 'One place.', fields: {
        at: n('Place on the way in along its middle: 0 the mouth, 1 the deepest place.', 0, 1, undefined, 'ratio'),
        radius: { is: 'number', optional: true, min: 0.05, max: 2500, unit: 'mm', help: 'Radius there, mm. With `outline`: how far its furthest place is from the middle. Left out: as at the place before.' },
        oval: { is: 'number', optional: true, min: 0.1, max: 10, unit: 'ratio', help: 'As for the hole itself. Left out: as at the place before.' },
        roundness: { is: 'number', optional: true, min: 0.05, max: 1, unit: 'ratio', help: 'As for the hole itself. Left out: as at the place before.' },
        turn: { is: 'number', optional: true, min: -360, max: 360, unit: 'deg', help: 'How far the section is turned about the middle there. Left out: as at the place before, 0 at the mouth.' },
      } } },
      mouth: { is: 'group', optional: true, help: 'With `depth`: a mouth that opens wider, like a funnel.', fields: { wider: n('How much larger its radius is at the surface, mm.', 0.02, 1000, undefined, 'mm'), over: n('How deep in that ends, mm.', 0.05, 5000, undefined, 'mm') } },
      bend: { is: 'number', optional: true, min: -170, max: 170, unit: 'deg', help: 'With `depth`: how far it turns on the way in, above 0 towards the way the parent runs. `depth` is then measured along its middle.' },
      sway: { is: 'number', optional: true, min: -170, max: 170, unit: 'deg', help: 'With `depth`: the same to the side, above 0 to the left of a bend above 0.' },
      least: { is: 'number', optional: true, min: 0.05, max: 1000, unit: 'mm', help: 'With `depth`: wall that has to be left between it and every other face of the part, beside it and behind it. Left out: 0.05, and a tenth of the thickness behind it.' },
      colour: colour('#8f9aa3', 'Colour of the wall and the floor of the hole.'),
    },
  },
  band: {
    help: 'General band pulled tight over several supports: a strap, a belt over rollers, a sling. It runs in one plane, in the order and on the sides that are listed, straight between supports and flat against each. It is as long as that takes, and a note says how long. With `length` it is a piece of material that is as long as you say, and gives or hangs when a support moves: describe(\'band-length\'). For something that winds round one part use `strip`.',
    fields: {
      from: { is: 'vector', optional: true, or: onPart, help: 'Where the middle of one end lies, mm. It is held there. Needed unless `closed`.' }, to: { is: 'vector', optional: true, or: onPart, help: 'Where the middle of the other end lies, mm, in the plane through `from` square to `across`. Needed unless `closed`.' },
      free: { is: 'flag', optional: true, help: 'true: its way may leave the plane, so that supports can stand at any angle or be round like a ball. It then takes the shortest way in space, turns about its middle between supports and lies on each along its middle. `across` is the way its width runs at the start.' },
      closed: { is: 'flag', optional: true, help: 'true: a belt without ends, once round its supports and back to the first. `from` and `to` are left out.' },
      through: { is: 'vector', optional: true, help: 'With `closed`: a place in the plane it runs in, mm. Left out: the middle of its first support.' },
      length: { is: 'number', optional: true, min: 0.5, max: 100000, unit: 'mm', help: 'How long its middle is at rest. Left out: as long as its way, with nothing to spare. If the way is longer it stretches evenly, as far as material.stretch allows; if it is shorter, `slack` takes what is left over.' },
      slack: { is: 'group', optional: true, help: 'With `length`: where it hangs when it is longer than its way.', fields: {
        span: { is: 'number', whole: true, min: 0, max: 16, fallback: 0, unit: 'count', help: 'Which free stretch hangs. 0 is the one from `from` to the first support, or on a closed band the one from the first support to the second, 1 the next, and so on.' },
        towards: { is: 'vector', fallback: [0, 0, -1], help: 'The way it hangs.' },
      } },
      material: MATERIAL,
      across: { is: 'vector', fallback: [0, 1, 0], help: 'The way its width runs. Every support has to run along it where the band lies on it, like a roller, and be wider than the band.' },
      over: { is: 'list', most: 16, help: 'What it lies on, in the order it gets there: at least one part, two if it is `closed`, and none only with a `length` of its own. Each has to be reached. The contacts are declared by themselves.', of: { is: 'group', help: 'One support.', fields: {
        part: { is: 'name', of: 'part', help: "A part, or one piece of it such as 'row/3'." },
        side: { is: 'choice', values: ['left', 'right'], fallback: 'right', help: 'On which side of the band it lies as the band runs. Left is (the way it runs) x `across`: with a band that runs to +X and across [0, 1, 0], left is up, so it runs over what lies on its right and under what lies on its left.' },
        around: { is: 'number', optional: true, min: 1, max: 3600, unit: 'deg', help: 'With `free`: about how far it goes round this one, to pick a way that winds round it once or more. Pulled tight it goes as far as the shortest such way does. Left out: the short way past it.' },
        past: { is: 'vector', optional: true, help: 'With `free`: the way out of this one where the band passes it, such as [0, 1, 0], for a long one that runs square to the width of the band as it comes there. Its left and right cannot be told then. `side` still says which face lies on it.' },
      } } },
      width: n('Width with its half round edges, mm.', 0.05, 5000, 6, 'mm'), thickness: n('Thickness, mm.', 0.005, 200, 0.8, 'mm'), keepWall: KEEP,
      colour: colour('#8a6f4d'),
    },
  },
  strip: {
    help: 'General strip that lies on another part and can wind round it, without growing into it: a strap, a bandage, a tendril, a label. It comes in from the side, rests wherever the part curves away from it, and goes on straight from there. A flat or hollow place cannot be rested on.',
    fields: {
      on: on('What it rests on, of any kind but `strip`. The strip first touches near this place. Required.'),
      heading: n('Direction it runs in: 0 square to the length of the other part, 90 along it, in between it climbs. On a sheet it has to run the way the sheet is bent.', -180, 180, 0, 'deg'),
      face: { is: 'choice', values: ['back', 'front'], fallback: 'back', help: 'The face that rests.' },
      wrap: n('How far it goes round. Several turns need a heading that climbs by more than its width each time.', 0, 3600, 90, 'deg'),
      length: n('Length, mm.', 1, 5000, 120, 'mm'), width: { is: 'stations', min: 0.05, max: 5000, unit: 'mm', help: 'Full width along the length. Before the first and after the last it stays the same, and both ends are cut straight. Two equal ones give parallel edges.' },
      thickness: n('Thickness, mm.', 0.005, 200, 0.6, 'mm'), approach: free('Length before it touches, mm. Left out: up to a quarter of the length.', 0.05, 5000, 'mm'),
      freeEnd: n('Least length that must be left over behind the contact, mm, besides `loose`.', 0, 5000, 0, 'mm'), loose: free('Length at the tip that stays off and that tipBend turns, mm. Left out: up to a fifth of the length.', 0, 5000, 'mm'),
      ...turns('Where it lies on the other part, that part alone sets its bend; a note says how much of these was left.', 90),
      release: { is: 'group', optional: true, help: 'Goes on by hand from the pose it was solved in. Its length stays exact all the way, and it may leave the other part.', fields: {
        by: n('How far on the way: 0 the solved pose, 1 the pose described here.', 0, 1, 1, 'ratio'), keep: n('Share of the solved bends that is left at 1. 1 only adds to them, 0 straightens the strip.', 0, 1, 1, 'ratio'), ...turns('Added on top.', 90),
      } },
      effects: effectsField([], 'sheet'), networks: networksField('sheet'), colour: colour('#8a7f6d'),
    },
  },
  'packed-rings': {
    help: 'General rings of thin sheets that overlap around one axis on a rounded core and never cross, at any opening: a cone of plates, a shutter, a cup of scales. Its sheets are parts called <name>/R0P0, ring then sheet. What is left out follows the longest sheet and the number of rings.',
    fields: {
      on: on('What its core grows out of. Without it the core stands at `base`.'), base,
      angle: n('Tilt of the axis away from the direction the parent grows in. On the face of a sheet or the side of a tube 90 sticks straight out. Counts only with `on`.', 0, 180, 0, 'deg'),
      opening: n('0 closed, 1 open.', 0, 1, 1, 'ratio'),
      rings: {
        is: 'list', least: 1, most: 6, help: 'Rings of sheets, outermost first.', of: {
          is: 'group', help: 'One ring.', fields: {
            count: n('Sheets.', 1, 16, 5, 'count', true),
            length: n('Length, mm. The longest sheet of all sets the sizes that the others and the core may have.', 1, 5000, undefined, 'mm'),
            width: { is: 'stations', min: 0.05, max: 5000, unit: 'mm', help: 'Full width along the length. Before the first and after the last it stays the same, and the end is cut straight there.' },
            thickness: free('Thickness, mm. Left out: a hundredth of the longest sheet.', 0.01, 200, 'mm'),
            radius: free('How far from the axis the sheets stand, mm.', 0.01, 2500, 'mm'), foot: free('Length at the base that is held fast, mm.', 0.01, 1000, 'mm'),
            lean: free('Tilt of the held base away from the axis.', -20, 80, 'deg'), turn: free('Turn of the ring about the axis.', -360, 360, 'deg'),
            over: { is: 'choice', values: ['next', 'previous', 'none'], fallback: 'next', help: 'Which neighbour each sheet lies over, all the way round. none: they may only meet edge to edge.' },
            closed: { is: 'group', optional: true, help: 'The shape at opening 0.', fields: {
              belly: free('Widest distance from the axis, mm.', 0.01, 2500, 'mm'), at: free('Where that is along the sheet.', 0.15, 0.6, 'ratio'),
              tip: free('Distance of the tips from the axis, mm. Left out in every ring: as little as lets them close.', 0.01, 2500, 'mm'),
              cup: n('Sides turned in.', -60, 60, 0, 'deg'), roll: n('Turn of the edges by themselves.', -60, 60, 0, 'deg'),
            } },
            open: { is: 'group', optional: true, help: 'The shape at opening 1.', fields: {
              angle: n('How far the sheets lean out.', -10, 110, 70, 'deg'), curve: n('Extra lean gained towards the tip.', -60, 90, 40, 'deg'), from: n('Where along the sheet that starts.', 0.1, 0.9, 0.45, 'ratio'),
              cup: n('Sides turned in.', -60, 60, 20, 'deg'), roll: n('Turn of the edges by themselves.', -60, 60, 0, 'deg'),
            } },
            start: free('The opening at which this ring starts to move.', 0, 0.95, 'ratio'), duration: free('How much of the opening it moves for. start + duration is at most 1.', 0.05, 1, 'ratio'),
            pace: { is: 'choice', values: ['linear', 'easeIn', 'easeOut', 'smooth'], fallback: 'smooth', help: 'How it moves in between.' }, colour: colour('#9fb0bd'),
          },
        },
      },
      core: { is: 'group', optional: true, help: 'What the sheets stand on, rounded.', fields: { width: free('Full width, mm.', 0.01, 5000, 'mm'), depth: free('Full width the other way, mm. Left out: as wide.', 0.01, 5000, 'mm'), height: free('Height, mm.', 0.01, 5000, 'mm') } },
      lean: { is: 'group', optional: true, help: 'Sideways shift of the closed tips, so that the gaps between them do not line up.', fields: { by: free('How far, mm.', 0, 2500, 'mm'), towards: n('Which way.', -360, 360, 0, 'deg') } },
      gap: free('Least distance between two sheets, mm.', 0, 100, 'mm'),
      single: { is: 'named', most: 96, help: 'Changes to single sheets by what they are called, such as R0P3. The others make room.', of: { is: 'group', help: 'One sheet.', fields: {
        length: n('Times the length of its ring.', 0.7, 1.3, 1, 'ratio'), width: n('Times the width of its ring.', 0.7, 1.3, 1, 'ratio'), thickness: free('Thickness, mm.', 0.01, 200, 'mm'),
        bias: n('Above 0 its left side is wider, below 0 its right.', -1, 1, 0, 'ratio'), cup: n('Added to the cup.', -35, 35, 0, 'deg'), roll: n('Added to the turn of its edges.', -45, 45, 0, 'deg'), curl: n('Turn of its tip, above 0 towards the axis. Between closed sheets there is room for part of it only; `notes` says how much came out.', -60, 60, 0, 'deg'),
        hold: n('How much of its own shape it keeps while closed. 0: it gives way. 1: the others go round it.', 0, 1, 0, 'ratio'), turn: n('Shift round the ring.', -60, 60, 0, 'deg'),
      } } },
      order: { is: 'list', optional: true, most: 24, help: 'Pairs of sheets that lie the other way round than their rings say.', of: { is: 'group', help: 'One pair.', fields: {
        above: { is: 'name', help: 'The sheet that lies outside, such as R0P1.' }, below: { is: 'name', help: 'The one under it.' }, from: n('From this share of the length', 0, 1, 0, 'ratio'), to: n('to this one.', 0, 1, 1, 'ratio'),
      } } },
      effects: effectsField([], 'sheet'), networks: networksField('sheet'), colour: colour('#7d8b96', 'Colour of the core. Sheets take the colour of their ring.'),
    },
  },
  stem: {
    help: 'Round or oval stem, branch, stalk or limb. Give length, bend and sway, or give points for a free route.',
    fields: {
      on: on('What it grows out of. Without it the stem stands at `base`.'), base, angle,
      length: n('Visible length, mm.', 1, 5000, 60, 'mm'),
      radius: { is: 'profile', min: 0.2, max: 500, unit: 'mm', fallback: 2, help: 'Radius along the length.' },
      bend: n('Total turn on the way, towards the direction the parent grows in; below 0 it droops. A stem that stands by itself leans towards -X above 0 and +X below.', -300, 300, 0, 'deg'),
      sway: n('Total turn sideways.', -300, 300, 0, 'deg'),
      joints: {
        is: 'list', optional: true, most: 6, help: 'Places where the stem turns more sharply, such as a knee. Clips move a limb through these.', of: {
          is: 'group', help: 'One joint.', fields: {
            at: n('Place along the visible length.', 0.02, 0.98, undefined, 'ratio'), bend: n('Turn there, counted like the bend of the stem.', -160, 160, 0, 'deg'), sway: n('Turn sideways there.', -160, 160, 0, 'deg'),
            soft: n('Share of the length the turn is spread over. Must be long enough for the thickness there.', 0.02, 1, 0.15, 'ratio'),
          },
        },
      },
      wander: n('Seeded irregularity of the route, as a share of the length.', 0, 0.2, 0.01, 'ratio'),
      points: { is: 'list', optional: true, least: 2, most: 24, help: 'Free route instead of length, angle, bend and sway: [out, sideways, along the parent] in mm from the start.', of: { is: 'vector', help: 'A point.' } },
      oval: { is: 'profile', min: 0.2, max: 5, unit: 'ratio', fallback: 1, help: 'Thickness across the other direction, as a multiple of the radius.' },
      effects: effectsField(['bend', 'sway', 'twist'], 'closed'), networks: networksField('closed'),
      hollow: hollow(false), relief: relief(['ribs', 'rings', 'bumps']), colour: colour('#6f9a4a'),
    },
  },
  leaf: {
    help: 'Thin leaf with a short stalk, grown into a stem or body.',
    fields: {
      on: on('What it grows out of. Required.'),
      angle: n('Angle away from the direction the parent grows in, 90 sticks straight out. Below about 35 the join is often too shallow to be judged; bend the leaf instead. At a tip (at: 1) small angles are fine.', 0, 180, 50, 'deg'),
      length: n('Visible length from the stem to the tip, mm.', 4, 600, 40, 'mm'),
      width: n('Width at the widest place, mm.', 1, 300, 14, 'mm'),
      widest: n('Where it is widest.', 0.25, 0.8, 0.45, 'ratio'),
      stalk: n('Share of the length that is stalk.', 0.02, 0.5, 0.12, 'ratio'),
      stalkWidth: n('Width of the stalk, mm. 0 picks one that suits the leaf.', 0, 60, 0, 'mm'),
      thickness: n('Thickness, mm.', 0.1, 10, 0.6, 'mm'),
      tip: n('Roundness of the tip: 0 pointed, 1 blunt.', 0, 1, 0.2, 'ratio'),
      droop: n('Total turn from base to tip, away from the upper face.', -300, 300, 35, 'deg'),
      sway: n('Total turn sideways.', -180, 180, 0, 'deg'),
      cup: n('Edges turned up towards the upper face.', -120, 120, 20, 'deg'),
      twist: n('Twist along the length.', -360, 360, 0, 'deg'),
      roll: n('Turn of the whole leaf about its stalk.', -180, 180, 0, 'deg'),
      effects: effectsField(['bend', 'sway', 'twist', 'cup', 'curl'], 'sheet'), networks: networksField('sheet'),
      relief: relief(['veins', 'bumps'], true), colour: colour('#4f8f3e'),
    },
  },
  'resting-leaf': {
    help: 'Long leaf that lies against a stem and wraps round it without growing into it. It comes in from the side.',
    fields: {
      on: on('The stem it rests on. Required.'),
      heading: n('Direction it crosses the stem in: 0 square to it, above 0 climbing.', -60, 60, 10, 'deg'),
      approach: n('Length of leaf before it reaches the stem, mm.', 15, 150, 30, 'mm'),
      wrap: n('How far it goes round.', 0, 250, 90, 'deg'),
      length: n('Length, mm.', 40, 400, 120, 'mm'), width: n('Width, mm.', 1, 60, 12, 'mm'), thickness: n('Thickness, mm.', 0.05, 3, 0.6, 'mm'),
      cup: n('Edges turned up.', -90, 90, 14, 'deg'), tipBend: n('Bend of the free end.', -270, 270, 0, 'deg'), effects: effectsField([], 'sheet'), networks: networksField('sheet'), colour: colour('#4f8f3e'),
    },
  },
  flower: {
    help: 'Flower or bud: rings of petals that overlap without crossing at any opening. Its petals are parts called <flower>/R0P0, ring then petal.',
    fields: {
      on: on('The stem it sits on, usually at 1. Required.'),
      angle: n('Tilt away from the direction the stem grows in. Bend the stem to tilt it further.', 0, 45, 0, 'deg'),
      size: n('Length of the outermost petals, mm.', 4, 400, 30, 'mm'),
      opening: n('0 closed bud, 1 open flower.', 0, 1, 1, 'ratio'),
      rings: {
        is: 'list', optional: true, least: 1, most: 6, help: 'Rings of petals, outermost first. Left out: a ring of 5 and a ring of 7.', of: {
          is: 'group', help: 'One ring. Lengths are shares of `size`.', fields: {
            count: n('Petals.', 1, 16, 5, 'count', true),
            length: n('Length.', 0.3, 1.2, 1, 'ratio'), width: n('Width.', 0.1, 1, 0.5, 'ratio'),
            spread: n('How far the petals lean out when open.', -10, 110, 70, 'deg'), recurve: n('Extra lean gained towards the tip.', -60, 90, 40, 'deg'),
            cup: n('Edges turned in when open.', -60, 60, 20, 'deg'), colour: colour('#e58aa6'),
          },
        },
      },
      effects: effectsField([], 'sheet'), networks: networksField('sheet'),
      veins: n('Height of the veins on the petals, mm. 0 for none.', 0, 2, 0, 'mm'),
      veinCount: n('Side veins on each side of a petal. For veins you can change one by one, use `networks`.', 1, 60, 6, 'count', true),
      veinFace: { is: 'choice', values: ['back', 'front', 'both'], fallback: 'back', help: 'The face of the petals with the veins: back is the outside of the bud, front the inside.' },
      colour: colour('#c9b458', 'Colour of the seat the petals stand on. Petals take the colour of their ring.'),
    },
  },
  patches: {
    help: 'One surface made of patches with three or four sides, each between curves that you name. Two patches meet because both name the same curve, smoothly or with a crease. With `thickness` it is a shell with rounded rims, without it a full solid that closes all round. A cushion of panels, a hull, a folded cover, a faceted or pillowed shape.',
    fields: { ...PATCH_FIELDS, effects: effectsField(['bend', 'sway', 'twist'], 'patches'), ...strokeFields('patches'), colour: colour('#7d8b96') },
  },
  body: {
    help: 'Rounded solid along a spine: a torso, a head, a bulb, a pod.',
    fields: {
      on: on('What it grows out of. Without it the body stands at `base`.'), base, angle,
      length: n('Length, mm.', 1, 5000, 40, 'mm'),
      points: { is: 'list', optional: true, least: 2, most: 24, help: 'Free spine instead of length and angle: [out, sideways, along the parent] in mm from the start.', of: { is: 'vector', help: 'A point.' } },
      sections: {
        is: 'list', least: 1, most: 16, help: 'Sizes along the spine.', of: {
          is: 'group', help: 'One section.', fields: {
            at: n('Place along the spine, ends excluded.', 0.01, 0.99, undefined, 'ratio'),
            width: n('Full width, mm.', 0.5, 5000, undefined, 'mm'), height: n('Full height, mm.', 0.5, 5000, undefined, 'mm'),
          },
        },
      },
      up: { is: 'vector', help: 'Direction the sections\' width runs in; [0, 0, 0] picks one.', fallback: [0, 0, 0] },
      effects: effectsField(['bend', 'sway', 'twist'], 'closed'), networks: networksField('closed'), ...strokeFields('closed'),
      hollow: hollow(true), relief: relief(['ribs', 'rings', 'bumps']), colour: colour('#b08d62'),
    },
  },
};

export const PARTS = Object.fromEntries(Object.entries(KINDS).map(([type, { help, fields }]) => [type, { help, fields: { ...fields, repeat: REPEAT } }])) as unknown as typeof KINDS;

/** Colour of each mesh part, given which mesh parts each part of the recipe came to. */
export function coloursOf(recipe: FilledRecipe, owns: ReadonlyMap<string, readonly string[]>): Record<string, string> {
  const out: Record<string, string> = {};
  const paint = ({ f }: Filled, pieces: readonly string[]): void => {
    // The first piece is the part itself. Any others stand in rings, one after the other.
    const rings = (f.rings ?? RINGS) as readonly { count: number; colour: string }[], colours = rings.flatMap((r) => Array<string>(r.count).fill(r.colour));
    pieces.forEach((mesh, i) => { out[mesh] = i ? colours[i - 1] : f.colour; });
    if (f.hollow && pieces[0]) out[insideOf(pieces[0])] = f.hollow.colour ?? f.colour;
  };
  for (const p of recipe.parts) {
    const pieces = owns.get(p.name) ?? [];
    if (!p.repeat) { paint(p, pieces); continue; }
    const copies = new Map<string, string[]>();
    for (const mesh of pieces) { const number = mesh.split('/')[1]; copies.set(number, [...(copies.get(number) ?? []), mesh]); }
    for (const [number, own] of copies) paint(p.own?.get(Number(number)) ?? p, own);
  }
  return out;
}
/** Rings of a flower that names none. */
export const RINGS = [{ count: 5, length: 1, width: 0.5, spread: 74, recurve: 42, cup: 20, colour: '#e58aa6' }, { count: 7, length: 0.69, width: 0.39, spread: 50, recurve: 38, cup: 20, colour: '#f0b3c4' }] as const;

/** The recipe without what cannot change its mesh. */
export function shapeOnly({ sliders, clips, needs, parts, ...rest }: Recipe): Recipe {
  // Colours go by part, as a part may itself be called 'colour', and so may an effect, which has none.
  const bare = Object.entries(parts).map(([name, { effects, ...part }]) => [name, { ...JSON.parse(JSON.stringify(part, (key, value) => (key === 'colour' ? undefined : value))), ...(effects === undefined ? {} : { effects }) }]);
  return { ...rest, parts: Object.fromEntries(bare) } as Recipe;
}

/** Vertices to aim for when a recipe names none. */
export const DEFAULT_VERTICES = 15_000;
const OF_KIND = { plant: { vertices: 15_000, caps: PLANT_CAPS }, creature: { vertices: 25_000, caps: CREATURE_CAPS } } as const;
/** What a recipe asks for in detail: the vertices to aim for, and the limits it is held to when finished. An older recipe's kind only fills in what it leaves out. */
export function budgetOf({ kind, detail, limits = {} }: Pick<Recipe, 'kind' | 'detail' | 'limits'>): { vertices: number; limits: Caps } {
  const given = kind ? OF_KIND[kind] : { vertices: DEFAULT_VERTICES, caps: DEFAULT_CAPS }, { triangles, bones = given.caps.bones, textureSize = given.caps.textureSize } = limits;
  // A recipe that sets its own vertex count sets the limit too; a closed surface has about two triangles a vertex.
  return { vertices: detail.vertices || given.vertices, limits: { triangles: triangles ?? (detail.error ? detail.triangles ?? Infinity : detail.edge ? Infinity : detail.vertices ? Math.round(2.3 * detail.vertices) : given.caps.triangles), bones, textureSize } };
}

export const RECIPE: Fields = {
  seed: n('Drives every random choice. The same recipe and seed give the same mesh.', 0, 4294967295, 1, 'count', true),
  look: n('How presets are made, each in its own way: 0 stylised (smooth, thick, regular) to 1 realistic (full relief, thin, irregular). It also scales the older `relief` lists. sheet, tube, solid and all `effects` take their numbers as they are and ignore it.', 0, 1, 0.5, 'ratio'),
  detail: {
    is: 'group', help: 'How fine the mesh is. More vertices look smoother and take longer. Give `vertices`, `edge` or `error`.', fields: {
      vertices: { is: 'number', help: 'Vertex count to aim for; the result lands near it. 0 aims for 15,000, or as many as the parts need.', min: 0, max: 2_000_000, unit: 'count', fallback: 0, whole: true },
      edge: { is: 'number', help: 'Or the edge length in mm directly. 0 goes by `vertices`.', min: 0, max: 1000, unit: 'mm', fallback: 0 },
      error: { is: 'number', optional: true, help: 'Or how far the mesh may lie off the exact shape, mm, such as 0.05. It gets small triangles where the shape curves, on raised patterns and round named places, and large ones elsewhere.', min: 0.0001, max: 100, unit: 'mm' },
      triangles: { is: 'number', optional: true, whole: true, help: 'Only with `error`: the most triangles. Where they do not suffice the answer says too-coarse with the error that is left, and what depends on such a place is not decided.', min: 100, max: 4_000_000, unit: 'count' },
    },
  },
  finished: { is: 'flag', fallback: false, help: 'Also check the limits of a finished asset.' },
  limits: {
    is: 'group', optional: true, help: 'What a finished asset is held to. Each one left out takes its default.', fields: {
      triangles: { is: 'number', optional: true, whole: true, min: 4, max: 10_000_000, unit: 'count', help: 'Most triangles. Left out: 2.3 times `detail.vertices` when you set that, no limit with `detail.edge`, `detail.triangles` with `detail.error`, and otherwise 30,000.' },
      bones: { is: 'number', optional: true, whole: true, min: 0, max: 10_000, unit: 'count', help: 'Most bones of a clip. Left out: 75.' },
      textureSize: { is: 'number', optional: true, whole: true, min: 1, max: 65_536, unit: 'count', help: 'Longest side of a texture, pixels. Left out: 2048.' },
    },
  },
  distances: {
    is: 'list', optional: true, most: 100, help: 'Pairs of parts that have to stay at least so far apart. Every build measures them on the mesh and says what it found. This is separate from the checks: a distance that is not met is reported, and the verdict stays as it is.', of: {
      is: 'group', help: 'One pair.', fields: { a: { is: 'name', of: 'part', help: "A part, with all its pieces. One piece goes by its full name, such as 'row/3'." }, b: { is: 'name', of: 'part', help: 'The other.' }, least: n('Least distance, mm.', 0, 5000, undefined, 'mm') },
    },
  },
  ...PLACE_FIELDS,
  ...RULE_FIELDS,
  kind: { is: 'choice', optional: true, values: ['plant', 'creature'], help: 'Only in older recipes: 15,000 or 25,000 vertices to aim for and 30,000 or 50,000 triangles when finished, where the recipe names none. New ones leave it out and use `detail` and `limits`.' },
};

/**
 * What a recipe may ask for that came after format 1 was fixed, each with the way to see that it does. An engine that doesn't know a
 * name in `needs` refuses the recipe, instead of leaving out what it can't read. What existed before this list isn't in it.
 */
export const ABILITIES: Readonly<Record<string, (recipe: Recipe) => boolean>> = {
  'uneven-detail': ({ parts }) => anySpec(parts, (s) => Object.values((s.effects ?? {}) as Record<string, Record<string, any>>).some((e) => e?.clear !== undefined || e?.where?.place !== undefined || e?.where?.except !== undefined || ['uneven', 'layers', 'seed'].some((k) => e?.field?.[k] !== undefined) || Array.isArray(e?.field?.direction))),
  'relief-on-soft': ({ parts }) => anySpec(parts, (s) => s.soft !== undefined && Object.values((s.effects ?? {}) as Record<string, { do?: string }>).some((e) => e?.do === 'relief')),
  'grown-on-patches': ({ parts, places }) => anySpec(parts, (s) => { const on = s.on as Record<string, unknown> | undefined; return !!on && ['patch', 'curve', 'loop'].some((k) => on[k] !== undefined) || s.cuts !== undefined && Object.keys(s.cuts as object).length > 0; }) || Object.values(places ?? {}).some((p) => p.patch !== undefined),
  'mesh-by-error': ({ detail }) => detail?.error !== undefined,
  folds: ({ parts }) => anySpec(parts, (s) => Object.values((s.effects ?? {}) as Record<string, { do?: string }>).some((e) => e?.do === 'fold')),
  'kept-walls': ({ parts }) => anySpec(parts, (s) => s.keepWall !== undefined || s.leastRadius !== undefined || (s.hollow as Record<string, unknown> | undefined)?.keepWall !== undefined),
  rings: ({ parts }) => anySpec(parts, (s) => s.closed === true && s.type !== 'band'),
  'more-brushes': ({ parts }) => anySpec(parts, (s) => Object.values((s.strokes ?? {}) as Record<string, Record<string, unknown>>).some((x) => ['pinch', 'crease', 'flatten', 'twist'].includes(x?.brush as string) || x?.mirror !== undefined || x?.turns !== undefined || x?.patch !== undefined)),
  strokes: ({ parts }) => anySpec(parts, (s) => s.strokes !== undefined || s.layers !== undefined),
  soft: ({ parts }) => anySpec(parts, (s) => s.soft !== undefined),
  'soft-together': ({ parts }) => anySpec(parts, (s) => s.soft !== undefined && (s.closed === true || yieldsTo(s as { soft?: unknown }).some((name) => parts[name.split('/')[0]]?.soft !== undefined))),
  'band-length': ({ parts }) => anySpec(parts, (s) => s.type === 'band' && (s.length !== undefined || s.closed === true || [s.from, s.to].some((x) => isRecord(x)))),
  'free-bands': ({ parts }) => anySpec(parts, (s) => s.type === 'band' && s.free === true),
  'closed-patches': ({ parts }) => anySpec(parts, (s) => s.type === 'patches' && closesOnItself(s)),
  rules: ({ rules }) => !!rules?.length,
  // Two places on parts of which one grows on the other.
  'rests-on-own': ({ rules, places = {}, parts }) => !!rules?.some((r) => { const [a, b] = [r.a, r.b].map((n) => (Object.hasOwn(places, n) ? places[n].part.split('/')[0] : undefined)); return r.is !== 'never' && a !== undefined && b !== undefined && [[a, b], [b, a]].some(([x, y]) => { const on = parts[x]?.on as { part?: string; join?: boolean } | undefined; return on?.part?.split('/')[0] === y && on.join !== false && parts[x].type !== 'hole'; }); }),
  'rules-in-time': ({ rules, seals }) => [...(rules ?? []), ...Object.values(seals ?? {})].some((r) => r.during !== undefined),
  material: ({ parts }) => anySpec(parts, (s) => s.material !== undefined),
  seals: ({ seals }) => !!seals && Object.keys(seals).length > 0,
  'shaped-pockets': ({ parts }) => anySpec(parts, (s) => s.type === 'hole' && SHAPED.some((k) => s[k] !== undefined)),
  'exact-clips': ({ clips }) => !!clips?.some((c) => c.exact !== undefined),
  'curved-motion': ({ clips }) => !!clips?.some((c) => c.motion === 'curve'),
  passages: ({ parts }) => anySpec(parts, (s) => { const h = s.hollow as Record<string, unknown> | undefined; return !!h && (h.inside !== undefined || h.least !== undefined || h.check !== undefined); }),
  patches: ({ parts }) => anySpec(parts, (s) => s.type === 'patches'),
  'changing-thickness': ({ parts }) => anySpec(parts, (s) => s.type === 'sheet' && (typeof s.thickness === 'object' || s.thicknessAcross !== undefined)),
};
/** Whether one of its curves ends where it starts, or a patch has one curve on two sides. */
const closesOnItself = ({ curves, patches: list }: Record<string, unknown>): boolean => Object.values((curves ?? {}) as Record<string, { from?: string; to?: string }>).some((c) => c?.from !== undefined && c.from === c.to)
  || Object.values((list ?? {}) as Record<string, { sides?: string[] }>).some((p) => Array.isArray(p?.sides) && new Set(p.sides.map((s) => String(s).replace(/^-/, ''))).size < p.sides.length);
/** Whether a part, or what a row sets on its copies, is written in a certain way. */
function anySpec(parts: Recipe['parts'], is: (spec: PartSpec) => boolean): boolean {
  return Object.values(parts).some((s) => is(s) || Object.values(((s.repeat as { each?: Record<string, object> } | undefined)?.each) ?? {}).some((own) => is({ ...s, ...own, type: s.type })));
}
export const needsOf = (recipe: Recipe, known = ABILITIES): string[] => Object.keys(known).filter((name) => known[name](recipe)).sort();

export const emptyRecipe = (kind?: Recipe['kind']): Recipe =>
  ({ format: 1, ...(kind ? { kind } : {}), seed: 1, look: 0.5, detail: {}, finished: false, parts: {}, contacts: [] });

/** What a stem, leaf and so on look like once every field has a value. */
export interface Attach extends Spot { part: string; blend: number; passage?: number; join: boolean }
export interface ReliefSpec { pattern: string; height: number; count: number; side?: string }
export interface Filled {
  name: string;
  type: PartType;
  on?: Attach;
  base?: { position: Vec3; direction: Vec3 };
  relief?: ReliefSpec[];
  /** The other fields of this type, all present. */
  f: Record<string, any>;
  /** A part that stands for a row of copies. What the recipe says about it, and the copies with changes of their own. */
  repeat?: Repeat;
  spec?: PartSpec;
  own?: ReadonlyMap<number, Filled>;
  /** On a copy: the part it is a copy of. */
  copyOf?: string;
}

export interface FilledRecipe extends Omit<Recipe, 'parts' | 'detail' | 'sliders' | 'clips'> {
  detail: { vertices: number; edge: number; error?: number; triangles?: number };
  /** Parents before children, otherwise in the recipe's order. */
  parts: Filled[];
}

/** One part with every fallback filled in, or nothing and the reasons. */
export function readPart(name: string, spec: PartSpec, issues: Issue[]): Filled | undefined {
  const { type, ...fields } = spec, before = issues.length;
  const f = read({ is: 'group', help: '', fields: PARTS[type].fields }, fields, `parts.${name}`, [name], issues) as Record<string, any>;
  if (issues.length > before) return undefined;
  issues.push(...effectIssues(name, f.effects, { packed: PACKED.includes(type), on: !!f.on }), ...networkIssues(name, f.networks, fields.networks as Record<string, unknown> | undefined, f.effects));
  issues.push(...materialSpecIssues(name, f));
  if (f.strokes) issues.push(...strokeIssues(name, type, f, f.soft ? 'is `soft`' : f.press ? 'has `press`' : undefined));
  if (type === 'patches') issues.push(...patchIssues(name, f));
  if (type === 'band') issues.push(...bandIssues(name, f));
  const { on: grows, base: stands, relief: layers, repeat, ...others } = f;
  if (grows && stands && (!GENERAL.includes(type) || type === 'packed-rings')) issues.push({ code: 'two-places', message: `'${name}' has both 'on' and 'base'; a part starts in one place.`, parts: [name] });
  if (type === 'tube' && others.hollow) {
    const { wall, inside } = others.hollow;
    if (wall === undefined && !inside) issues.push({ code: 'missing', message: `parts.${name}.hollow.wall is missing: how thick the wall is, or \`inside\` for an inside with a shape of its own.`, parts: [name] });
    if (inside && others.hollow.keepWall !== undefined) issues.push({ code: 'unused-field', message: `'${name}' has hollow.keepWall and an inside of its own, whose wall has no one thickness to keep a share of.`, parts: [name], hint: 'Set hollow.least: the wall that has to be left, in mm.' });
    if (wall !== undefined && inside) issues.push({ code: 'unused-field', message: `'${name}' has both hollow.wall and hollow.inside, and each says how thick its wall is.`, parts: [name], hint: 'Leave out hollow.wall. hollow.least sets the wall that has to be left.' });
  }
  if (!grows && type !== 'band' && type !== 'patches' && !Object.hasOwn(PARTS[type].fields, 'base')) issues.push({ code: 'missing', message: `'${name}' is a ${type} and needs 'on': the part it belongs to.`, parts: [name] });
  if ((type === 'body' || type === 'solid') && !(others.sections as unknown[]).length) issues.push({ code: 'missing', message: `'${name}' needs at least one section { at, width, height }.`, parts: [name] });
  if ((type === 'flower' || type === 'packed-rings') && grows?.join === false) issues.push({ code: 'unused-field', message: `'${name}' is a ${type}, which always grows into its parent.`, parts: [name], hint: 'Leave out on.join.' });
  if (type === 'hole' && grows?.join === false) issues.push({ code: 'unused-field', message: `'${name}' is a hole, which is always one with what it goes through.`, parts: [name], hint: 'Leave out on.join.' });
  if (type === 'hole') issues.push(...pocketFields(name, others));
  if (type === 'hole' && others.floor !== undefined && others.depth === undefined) issues.push({ code: 'unused-field', message: `'${name}' has a floor and no depth, so it goes through and has no floor.`, parts: [name], hint: 'Give `depth` as well, or leave out `floor`.' });
  if (grows?.passage !== undefined && !(others.hollow && others.hollow.open !== 'end' && grows.join)) issues.push({ code: 'unused-field', message: `'${name}' has on.passage, which is for a part with \`hollow\` and an open start that grows into another.`, parts: [name], hint: "Set hollow.open to 'both' or 'start', or leave out on.passage." });
  const part: Filled = { name, type, on: grows, base: stands ?? (grows ? undefined : { position: [0, 0, 0], direction: [0, 0, 1] }), relief: layers, f: others };
  if (!repeat) return part;
  if (!grows) issues.push({ code: 'missing', message: `'${name}' is repeated and needs 'on': the part its copies stand on.`, parts: [name] });
  issues.push(...repeatIssues(name, repeat, fields.repeat as Record<string, unknown>));
  if (issues.length > before) return part;
  const { repeat: _, ...once } = spec, own = new Map<number, Filled>();
  // Read here already, so that a fault in one of them is found before any shape is tried.
  for (const [number, change] of Object.entries((repeat as Repeat).each)) { const copy = readPart(`${name}/${number}`, merged(once, change) as PartSpec, issues); if (copy) own.set(Number(number), copy); }
  return { ...part, repeat, spec: once as PartSpec, own };
}

/** What does not go together on a band. */
function bandIssues(name: string, f: Record<string, any>): Issue[] {
  const issues: Issue[] = [], say = (code: string, message: string, hint?: string): void => { issues.push({ code, message, parts: [name], ...(hint ? { hint } : {}) }); }, count = f.over.length, least = f.closed ? 2 : f.length === undefined ? 1 : 0, spans = f.closed ? count : count + 1;
  for (const key of ['from', 'to'] as const) {
    if (f.closed && f[key] !== undefined) say('unused-field', `'${name}' is closed and has no ends, so \`${key}\` says nothing.`, `Leave out \`${key}\`, or closed.`);
    if (!f.closed && f[key] === undefined) say('missing', `parts.${name}.${key} is missing: where that end is held, as [x, y, z] or { part, at, around }.`, 'For a belt without ends set closed: true.');
  }
  if (!f.closed && f.through !== undefined) say('unused-field', `'${name}' has \`through\` and is not closed. The plane it runs in goes through \`from\`.`, 'Leave it out.');
  if (count < least) say('out-of-range', `'${name}' lies over ${count} parts and needs ${least}${f.closed ? ' to be closed' : ' or a `length`'}.`);
  if (f.free) for (const key of ['closed', 'slack'] as const) if (f[key]) say('unused-field', `'${name}' is free and has \`${key}\`, which is only for a band in one plane.`, `Leave out one of the two.`);
  if (!f.free) f.over.forEach((o: { around?: number; past?: unknown }, i: number) => { for (const key of ['around', 'past'] as const) if (o[key] !== undefined) say('unused-field', `over[${i}] of '${name}' has \`${key}\`, which is only for a band with free: true.`, 'Leave it out, or set free.'); });
  if (f.length === undefined) for (const key of ['slack', 'material'] as const) if (f[key] && !(f.free && key === 'material')) say('missing', `'${name}' has \`${key}\` and no \`length\`: it is as long as its way, so nothing gives and nothing is left over.`, 'Give `length`: how long it is at rest.');
  if (f.slack && f.slack.span >= spans) say('out-of-range', `slack.span of '${name}' is ${f.slack.span}, and its free stretches go from 0 to ${spans - 1}.`);
  return issues;
}

/** What only a pocket can have, and what does not go together there. */
function pocketFields(name: string, f: Record<string, any>): Issue[] {
  const issues: Issue[] = [], say = (code: string, message: string, hint: string): void => { issues.push({ code, message, parts: [name], hint }); }, rows = (f.sections ?? []) as { at: number; oval?: number; roundness?: number }[];
  if (f.depth === undefined) { for (const key of SHAPED) if (f[key] !== undefined) say('unused-field', `'${name}' has \`${key}\` and no depth, so it goes straight through.`, `Give \`depth\` as well, or leave out \`${key}\`.`); return issues; }
  if (f.end === 'round' && f.floor !== undefined) say('unused-field', `'${name}' ends round, as wide as it is there, and has a \`floor\` as well.`, "Leave out one of the two, or use end: 'cone'.");
  rows.forEach((r, i) => { if (i && !(r.at > rows[i - 1].at)) say('stations-order', `The sections of '${name}' have to go from the mouth inwards: ${r.at} comes after ${rows[i - 1].at}.`, 'List them by `at`, each place once.'); });
  if (f.outline && rows.some((r) => r.oval !== undefined || r.roundness !== undefined)) say('unused-field', `'${name}' has an outline, and its sections set \`oval\` or \`roundness\`.`, 'With an outline a section can set `radius` and `turn`.');
  else if (f.section !== 'rounded' && rows.some((r) => r.roundness !== undefined)) say('unused-field', `The sections of '${name}' set \`roundness\`, and it is an oval.`, "Set section to 'rounded'.");
  if (f.mouth && !(f.mouth.over < f.depth)) say('out-of-range', `The mouth of '${name}' would open over ${f.mouth.over} mm, and it is ${f.depth} mm deep.`, 'Lower mouth.over, or make it deeper.');
  return issues;
}
/** Fields with which a pocket is more than a straight one with a flat floor. */
const SHAPED = ['end', 'sections', 'mouth', 'bend', 'sway', 'least'] as const;

/** One object laid over another: fields by name, everything else as a whole. null takes a field out. */
export function merged(under: Record<string, unknown>, over: Record<string, unknown>): Record<string, unknown> {
  const out = { ...under };
  for (const [key, value] of Object.entries(over)) { if (value === null) delete out[key]; else out[key] = isRecord(value) && isRecord(out[key]) ? merged(out[key], value) : value; }
  return out;
}

/** Parts that a part names besides the one it grows on, and that are made before it: what it gives way to, or what it lies over. */
export function leansOn(p: { type: string; f?: Record<string, any>; over?: unknown; press?: unknown }): string[] {
  const over = p.f?.over ?? p.over;
  return p.type === 'band' ? [...(Array.isArray(over) ? over : []), ...endsOf(p)].map((o) => o?.part).filter((name) => typeof name === 'string') : [...pressersOf(p), ...yieldsTo(p)];
}

/** The ends of a band that are held on a part, `from` first. */
export const endsOf = (p: { type?: string; f?: Record<string, any>; from?: unknown; to?: unknown }): { part: string }[] => [p.f?.from ?? p.from, p.f?.to ?? p.to].filter((x): x is { part: string } => isRecord(x));

/** The two parts that press a part, if any do. */
export const pressersOf = (p: { type: string; f?: Record<string, any>; press?: unknown }): string[] => { const by = (p.f?.press ?? p.press) as { plate?: string; base?: string } | undefined; return p.type === 'solid' && by ? [by.plate, by.base].filter((name) => typeof name === 'string') : []; };

/** What keeps a part from being pressed, or another from pressing it. */
function pressIssues(p: Filled, all: ReadonlyMap<string, Filled>, given: Record<string, unknown>): Issue[] {
  const by = pressersOf(p), out: Issue[] = [], say = (code: string, message: string, parts: string[], hint: string): void => { out.push({ code, message, parts, hint }); };
  if (!by.length) return out;
  const raises = (q: Filled): boolean => !!q.relief?.length || Object.values((q.f.effects ?? {}) as Record<string, { do: string }>).some((e) => e.do === 'relief'), grown = [...all.values()].filter((q) => q.on?.part.split('/')[0] === p.name).map((q) => q.name);
  const why = p.on ? 'grows on another part' : p.f.hollow ? 'is hollow' : raises(p) ? 'has relief on it' : grown.length ? `carries ${grown.join(', ')}` : undefined;
  if (why) say('press-not-alone', `'${p.name}' is pressed and ${why}. Only a full, plain solid at a base of its own can be pressed.`, [p.name, ...grown], 'Leave that out, or leave out `press`.');
  if (by[0] === by[1]) say('press-not-flat', `'${p.name}' names '${by[0]}' on both sides, and takes two sheets.`, [p.name, by[0]], 'Name another sheet as `base`.');
  for (const name of new Set(by)) {
    const q = all.get(name);
    if (!q) { if (!Object.hasOwn(given, name)) say('unknown-part', `'${p.name}' is pressed by '${name}', which is not in the recipe.`, [p.name, name], `Parts: ${Object.keys(given).slice(0, 30).join(', ')}.`); continue; }
    const wrong = q.type !== 'sheet' ? `is a ${q.type}` : q.on ? 'grows on another part' : raises(q) ? 'has relief on it' : [...all.values()].some((h) => h.type === 'hole' && h.on?.part === name) ? 'has a hole' : undefined;
    if (wrong) say('press-not-flat', `'${p.name}' is pressed by '${name}', which ${wrong}. Only a plain, flat sheet at a base of its own presses.`, [p.name, name], 'Use a `sheet` without `on`, holes or relief.');
  }
  return out;
}

/** Fills in every fallback and orders the parts, or lists everything that is wrong. */
export function readRecipe(recipe: unknown): { ok: FilledRecipe; issues: [] } | { ok?: undefined; issues: Issue[] } {
  const issues: Issue[] = [];
  if (!isRecord(recipe) || recipe.format !== 1) return { issues: [{ code: 'not-a-recipe', message: 'This is not a recipe of format 1.', parts: [] }] };
  const { format: _, parts: given, contacts, sliders: __, clips: ___, needs, ...rest } = recipe, foreign = (Array.isArray(needs) ? needs : needs === undefined ? [] : [needs]).filter((x) => !Object.hasOwn(ABILITIES, String(x)));
  if (foreign.length) return { issues: [{ code: 'unknown-ability', message: `This recipe needs ${foreign.map((x) => `'${String(x)}'`).join(', ')}, which this version of the engine doesn't know.`, parts: [], hint: 'Open it with the newer engine it was made with.' }] };
  const top = read({ is: 'group', help: '', fields: RECIPE }, rest, 'recipe', [], issues) as FilledRecipe;
  if (top?.detail?.error !== undefined && (top.detail.vertices || top.detail.edge)) issues.push({ code: 'two-ways', message: 'recipe.detail has `error` as well as `vertices` or `edge`, and each says how fine the mesh is.', parts: [], hint: 'Leave out the others.' });
  if (top?.detail?.triangles !== undefined && top.detail.error === undefined) issues.push({ code: 'unused-field', message: 'recipe.detail.triangles goes with `error` alone.', parts: [], hint: 'Use detail.vertices for a count to aim for, or limits.triangles for the most a finished asset may have.' });
  if (!isRecord(given)) return { issues: [...issues, { code: 'not-an-object', message: 'recipe.parts must be an object of named parts.', parts: [] }] };
  const filled = new Map<string, Filled>();
  for (const [name, spec] of Object.entries(given)) {
    if (!NAME.test(name)) { issues.push({ code: 'bad-name', message: `'${name}' is no name for a part: a letter, then up to 39 letters, digits, - or _.`, parts: [name] }); continue; }
    if (!isRecord(spec) || !Object.hasOwn(PARTS, String(spec.type))) { issues.push({ code: 'unknown-type', message: `'${name}' needs a type: ${Object.keys(PARTS).join(', ')}.`, parts: [name] }); continue; }
    const part = readPart(name, spec as PartSpec, issues);
    if (part) filled.set(name, part);
  }
  const pairs = Array.isArray(contacts) ? contacts : [];
  if (contacts !== undefined && !Array.isArray(contacts)) issues.push({ code: 'not-a-list', message: 'recipe.contacts must be a list.', parts: [] });
  for (const c of pairs) if (!isRecord(c) || typeof c.a !== 'string' || typeof c.b !== 'string' || (c.a === c.b && !filled.get(c.a)?.repeat)) issues.push({ code: 'bad-contact', message: 'A contact names two different parts: { a, b }.', parts: [] });
    else for (const q of [c.a, c.b]) if (filled.get(q.split('/')[0])?.type === 'hole') issues.push({ code: 'bad-contact', message: `A contact names '${q}', which is a hole. Its wall belongs to what it goes through: name '${filled.get(q.split('/')[0])!.on?.part}'.`, parts: [q] });

  for (const { a, b } of top?.distances ?? []) {
    for (const q of [a, b]) if (!filled.has(q.split('/')[0]) && !Object.hasOwn(given, q.split('/')[0])) issues.push({ code: 'unknown-part', message: `A distance names '${q}', which is not in the recipe.`, parts: [q] });
    if (a === b) issues.push({ code: 'bad-distance', message: `A distance names two different parts, not '${a}' twice.`, parts: [a] });
  }
  if (!issues.length) issues.push(...touchIssues(top.places ?? {}, top.touches ?? [], (name) => filled.get(name)?.type));
  if (!issues.length && top.rules) issues.push(...ruleIssues({ ...top, contacts: pairs as ContactDeclaration[] }, (name) => filled.get(name)));
  if (!issues.length && top.seals) issues.push(...sealIssues(top, (name) => filled.get(name)));

  if (!issues.length) for (const p of filled.values()) issues.push(...zoneIssues(p, top));
  for (const p of filled.values()) issues.push(...pressIssues(p, filled, given), ...softIssues(p, filled, given));

  const order: Filled[] = [], state = new Map<string, 'open' | 'done'>(), groups = new Map(softGroups([...filled.values()]).flatMap((g) => g.map((p) => [p.name, g] as const)));
  const visit = (p: Filled): void => {
    if (state.get(p.name) === 'done') return;
    const group = groups.get(p.name);
    if (group && state.get(p.name) !== 'open') {
      // Soft parts that press each other come one after the other, behind everything rigid that any of them names.
      for (const q of group) state.set(q.name, 'open');
      for (const q of group) for (const name of yieldsTo(q)) { const by = filled.get(name.split('/')[0]); if (by && (by === q || !group.includes(by))) visit(by); }
      for (const q of group) { state.set(q.name, 'done'); order.push(q); }
      return;
    }
    if (state.get(p.name) === 'open') { issues.push({ code: 'grows-in-a-circle', message: `'${p.name}' grows out of itself or rests on itself, by way of the parts it names.`, parts: [p.name] }); return; }
    state.set(p.name, 'open');
    for (const full of leansOn(p)) {
      const [name, piece] = full.split('/'), by = filled.get(name);
      if (by) visit(by);
      if (p.type !== 'band') continue;
      if (!by) { if (!Object.hasOwn(given, name)) issues.push({ code: 'unknown-part', message: `'${p.name}' lies over '${full}', which is not in the recipe.`, parts: [p.name, full], hint: `Parts: ${Object.keys(given).slice(0, 30).join(', ')}.` }); }
      else if (by.type === 'hole') issues.push({ code: 'cannot-rest-here', message: `'${p.name}' cannot lie over '${name}', which is a hole.`, parts: [p.name, name], hint: 'Name the part the hole is in.' });
      else if (by.repeat && !piece) issues.push({ code: 'which-copy', message: `'${p.name}' lies over '${name}', which stands for a row of copies.`, parts: [p.name, name], hint: `Name one of them, such as '${name}/0'.` });
    }
    if (p.on) {
      const [name, piece] = p.on.part.split('/'), parent = filled.get(name);
      if (!parent) { if (!Object.hasOwn(given, name)) issues.push({ code: 'unknown-part', message: `'${p.name}' grows on '${p.on.part}', which is not in the recipe.`, parts: [p.name, p.on.part], hint: `Parts: ${Object.keys(given).slice(0, 30).join(', ')}.` }); }
      else if (parent.repeat && !piece) issues.push({ code: 'which-copy', message: `'${p.name}' grows on '${name}', which stands for a row of copies.`, parts: [p.name, name], hint: `Name one of them, such as '${name}/0'. A row on every copy of another row is not made yet.` });
      else visit(parent);
    }
    state.set(p.name, 'done');
    order.push(p);
  };
  for (const p of filled.values()) visit(p);
  if (issues.length) return { issues };
  return { ok: { ...top, format: 1, contacts: pairs as ContactDeclaration[], parts: order }, issues: [] };
}
