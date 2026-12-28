// What a recipe says about a part made of patches, and what of it can be told to be wrong before any shape is tried.
import type { Issue } from '../contract/types.ts';
import { inOrder, type CutSpec } from '../carriers/index.ts';
import { MATERIAL } from './material.ts';
import type { Fields } from './schema.ts';

export const PATCH_FIELDS: Fields = {
  points: { is: 'named', most: 400, help: "Places where curves meet, mm, each under a name: { a: [0, 0, 0], b: [40, 0, 0] }.", of: { is: 'vector', help: 'A place, mm.' } },
  curves: {
    is: 'named', most: 800, help: 'The lines between the patches and round the outside. Each belongs to one or two patches.', of: {
      is: 'group', help: 'One curve, from one point to another, or round and back to the same point: then it is a closed ring, and `through` gives at least two places to say which way round.', fields: {
        from: { is: 'name', help: 'The point it starts at.' }, to: { is: 'name', help: 'The point it ends at.' },
        through: { is: 'list', optional: true, least: 1, most: 40, help: 'Places it passes through on the way. Left out, it is straight, or curves only as smooth neighbours need it to.', of: { is: 'vector', help: 'A place, mm.' } },
        start: { is: 'vector', optional: true, help: 'Which way it sets off. Left out, the shape decides.' }, end: { is: 'vector', optional: true, help: 'Which way it runs where it arrives.' },
        join: { is: 'choice', values: ['smooth', 'crease'], fallback: 'smooth', help: 'How the two patches meet along it. smooth: with no edge to see. crease: each keeps its own slope. On an outline, smooth lets it bend a little where the surface could not be smooth otherwise.' },
      },
    },
  },
  patches: {
    is: 'named', most: 400, help: 'The patches. Each fills the curves round it smoothly.', of: {
      is: 'group', help: 'One patch.', fields: {
        sides: { is: 'list', least: 3, most: 4, help: "Three or four curves in order round it, each from where the last one ended: ['ab', 'bc', '-ac'], with - in front of one that is run through backwards. One curve may be two sides across from each other: ['low', 'seam', '-top', '-seam'] closes the patch into a sleeve. Any number of patches from three on may meet at a point, so a surface can branch.", of: { is: 'name', of: 'side', help: 'A curve.' } },
        rows: { is: 'number', optional: true, whole: true, min: 2, max: 500, unit: 'count', help: 'Divisions of the mesh along each of its sides. Neighbours take them over on the curve they share. Left out: as many as `detail` comes to.' },
      },
    },
  },
  cuts: {
    is: 'named', most: 200, help: "Patches cut in two, mostly made by the operation `split`. The surface stays exactly as it is; each half has a name for `on.patch` and places, and the name of the cut is a line that `on.curve` can follow. A half can be cut again. Effects go on by the name of the whole patch.", of: {
      is: 'group', help: 'One cut.', fields: {
        patch: { is: 'name', help: 'The patch, or a piece of one, that is cut.' },
        by: { is: 'choice', values: ['along', 'across'], help: 'along: the line lies at one place along it, from one long side to the other. across: it runs along it.' },
        at: { is: 'number', min: 0.001, max: 0.999, unit: 'ratio', help: 'Where, as a share of the piece: for along from its start, for across from its left side.' },
        into: { is: 'list', least: 2, most: 2, help: 'Names of the two halves, the one before the line first.', of: { is: 'name', help: 'A name no patch or piece has yet.' } },
      },
    },
  },
  thickness: { is: 'number', optional: true, min: 0.05, max: 200, unit: 'mm', help: 'Makes a shell of an open surface, half of it to each side. Left out: every curve needs two patches, and what they enclose is full.' },
  keepWall: { is: 'number', min: 0.05, max: 1, unit: 'ratio', optional: true, help: 'With `thickness`: share of it that has to be left everywhere on the finished mesh, such as 0.9. The checker measures it between places across from each other, and round the rims; less is not valid.' },
  material: MATERIAL,
  axis: {
    is: 'group', optional: true, help: 'The line that bend, sway and twist turn the whole about. Their `where.along` counts along it.', fields: {
      from: { is: 'vector', help: 'Its start, mm.' }, to: { is: 'vector', help: 'Its end, mm.' },
      facing: { is: 'vector', optional: true, help: 'The way a bend above 0 goes. Left out: up, or -X for a line that stands upright.' },
    },
  },
};

/** What effects of patches need, besides what holds for all effects. */
export function patchIssues(part: string, f: Record<string, any>): Issue[] {
  const issues: Issue[] = [], names = Object.keys(f.patches ?? {}), taken = new Set(names), cuts = Object.entries((f.cuts ?? {}) as Record<string, CutSpec>), done = new Set(inOrder(f.cuts ?? {}, names));
  for (const [name, c] of cuts) {
    const say = (code: string, message: string, hint: string): void => { issues.push({ code, message: `parts.${part}.cuts.${name}: ${message}`, parts: [part], hint }); };
    if (Object.hasOwn(f.curves ?? {}, name)) say('exists', `'${name}' is already the name of a curve.`, 'Give the cut another name.');
    for (const half of c.into) { if (taken.has(half)) say('exists', `there is already a patch or a piece '${half}'.`, 'Give each half a name of its own.'); taken.add(half); }
    if (!done.has(c)) say('unknown-patch', `'${part}' has no patch or uncut piece '${c.patch}'.`, `Its patches: ${names.slice(0, 40).join(', ')}.`);
  }
  if (f.keepWall !== undefined && !f.thickness) issues.push({ code: 'unused-field', message: `'${part}' has keepWall and no thickness, so it is full and has no wall.`, parts: [part], hint: 'Give `thickness` as well, or leave out `keepWall`.' });
  for (const [name, e] of Object.entries((f.effects ?? {}) as Record<string, any>)) {
    const say = (code: string, message: string, hint: string): void => { issues.push({ code, message: `parts.${part}.effects.${name}: ${message}`, parts: [part], hint }); }, on = e.where?.patch, known = `Its patches: ${names.slice(0, 40).join(', ')}.`;
    if (e.do !== 'relief' && e.do !== 'displace') {
      if (on !== undefined) say('wrong-setting', `where.patch is for relief and displace, and a ${e.do} turns the whole part.`, 'Leave it out.');
      if (!f.axis) say('missing', `a ${e.do} needs \`axis\`: the line it turns the part about.`, 'Such as axis: { from: [0, 0, 0], to: [100, 0, 0] }.');
    } else if (on === undefined) say('missing', `where.patch is missing. A ${e.do} works on one patch and fades out before its edges.`, known);
    else if (!names.includes(on)) say('unknown-patch', taken.has(on) ? `'${on}' is a piece of a patch, and a ${e.do} works on the whole one.` : `'${part}' has no patch '${on}'.`, known);
    if (e.do === 'relief' && !f.thickness && e.where?.face) say('wrong-setting', `where.face is for a part with \`thickness\`. '${part}' is full and has only its outside.`, 'Leave it out.');
    if (e.field?.make === 'network') say('wrong-setting', 'patches have no networks.', 'Use another pattern.');
  }
  return issues;
}
