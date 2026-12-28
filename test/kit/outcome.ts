// What a test may ask of the checker about a damaged mesh.
import assert from 'node:assert/strict';
import { check } from '../../src/check/index.ts';
import type { CheckReport, CheckSubject, Issue, Vec3 } from '../../src/contract/types.ts';
import { len, sub } from '../support.ts';
import { corners, type Damaged } from './damage.ts';

/** The subject with its damaged mesh. The exact surface is left out: a moved vertex also strays from its address, and `address` would fail before the check that is meant. */
export const withDamage = ({ resolve: _, ...subject }: CheckSubject, { mesh }: Damaged): CheckSubject => ({ ...subject, mesh });

export interface Fault { /** Of the report, such as 'topology'. */ item: string; code: string; /** The damaged place, and how far from it a triangle that shows the fault may lie, mm. */ near: { at: Vec3; within: number }; /** The whole subject: the fault must be new. */ before?: CheckSubject }

/** Demands that the checker fails the item for that reason and shows a triangle at the damaged place. 'Unresolved' is not enough. */
export function expectFault(subject: CheckSubject, { item, code, near, before }: Fault): Issue {
  assert.doesNotMatch(code, /unresolved|undecided|untested|not-checked/, 'a check that could not decide has shown no fault');
  assert.ok(!before || !check(before).items.some((i) => i.name === item && i.issues.some((x) => x.code === code)), `'${code}' is there before the damage`);
  const report = check(subject), said = describe(report), found = report.items.find((i) => i.name === item);
  assert.equal(report.valid, false, 'the checker calls the damaged mesh valid');
  assert.equal(found?.outcome, 'fail', `'${item}' did not fail: ${said}`);
  const issues = found!.issues.filter((i) => i.code === code);
  assert.ok(issues.length, `'${item}' failed, but not with '${code}': ${said}`);
  const reach = (i: Issue): number => Math.min(Infinity, ...(i.witnesses ?? []).flatMap((t) => corners(subject.mesh, t).map((p) => len(sub(p, near.at)))));
  const best = issues.reduce((a, b) => (reach(b) < reach(a) ? b : a));
  assert.ok(reach(best) <= near.within, `no triangle shown for '${code}' lies within ${near.within} mm of the damage: the nearest is ${reach(best)} mm away`);
  return best;
}

/** Records a fault that today's checker lets through, and the issue that is to find it. Fails once it is found: then ask for the fault with `expectFault`. */
export function expectNotYetFound(subject: CheckSubject, issue: number): void {
  const report = check(subject);
  assert.ok(report.valid, `the checker now objects, so issue #${issue} may be done: use expectFault here. It says ${describe(report)}`);
}

const describe = (r: CheckReport): string => r.items.filter((i) => i.issues.length).map((i) => `${i.name} ${i.outcome} (${i.issues.map((x) => x.code).join(', ')})`).join('; ') || 'nothing';
