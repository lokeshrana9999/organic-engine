// A fixture: one case whose sizes, expected outcome, budgets and seed are fixed before anything is tuned to it.
import { check } from '../../src/check/index.ts';
import type { CheckReport, CheckSubject } from '../../src/contract/types.ts';
import { buildRecipe, type Recipe } from '../../src/recipe/index.ts';

/** How far a result may be off. Shares: 0.01 is 1%. */
export interface Budgets {
  /** Change of length of what does not stretch. */ length: number;
  /** Change of volume of what keeps it. */ volume: number;
  /** Least share of the thickness that stays in protected places. */ thickness: number;
  /** Width a seal needs, mm. */ sealWidth?: number;
  /** Least distance to keep, mm. */ clearance?: number;
  /** Largest change of a measurement from the middle mesh density to the fine one. */ convergence?: number;
}
/** What the owner's document starts from. A stricter mark that the engine already keeps, such as 0.001 of volume for `press`, is written into the fixture. */
export const BUDGETS: Budgets = Object.freeze({ length: 0.01, volume: 0.03, thickness: 0.9 });

/** 'refused': the engine built nothing and said why. The other three are what the checker says of what was built. */
export type Outcome = 'pass' | 'fail' | 'unresolved' | 'refused';

export interface Fixture {
  name: string;
  /** Every size the case was made with, in mm and degrees. */ sizes: Readonly<Record<string, number>>;
  seed: number;
  budgets: Budgets;
  /** A recipe for the engine, or a mesh made by hand. */ make(): { recipe: Recipe } | { subject: CheckSubject };
  expect: { outcome: Outcome; /** A code that must be among the reasons. */ code?: string };
}
/** Fixes a case for good. What is not said about budgets is as in `BUDGETS`. */
export function fixture(given: Omit<Fixture, 'budgets'> & { budgets?: Partial<Budgets> }): Readonly<Fixture> {
  return Object.freeze({ ...given, sizes: Object.freeze({ ...given.sizes }), expect: Object.freeze({ ...given.expect }), budgets: Object.freeze({ ...BUDGETS, ...given.budgets }) });
}

export const outcomeOf = (r: CheckReport): Outcome => (r.valid ? 'pass' : r.items.some((i) => i.outcome === 'fail') ? 'fail' : 'unresolved');

/** Prints the line that `record.ts` picks up. */
export const sayFailed = (name: string): void => { console.log(`failed ability: ${name}`); };

export interface Ran {
  name: string; outcome: Outcome; codes: string[]; met: boolean;
  /** The case is known to be possible and the engine did not manage it. That is a failure to record, never a test to skip. */ failedAbility: boolean;
  subject?: CheckSubject; report?: CheckReport;
}
export function runFixture(f: Fixture, say = sayFailed): Ran {
  const made = f.make(), built = 'subject' in made ? { ok: made, issues: [] } : buildRecipe(made.recipe), report = built.ok && check(built.ok.subject);
  const outcome = report ? outcomeOf(report) : 'refused', codes = [...new Set((report ? report.items.flatMap((i) => i.issues) : built.issues).map((i) => i.code))];
  const met = outcome === f.expect.outcome && (!f.expect.code || codes.includes(f.expect.code));
  const failedAbility = f.expect.outcome === 'pass' && outcome !== 'pass';
  if (failedAbility) say(f.name);
  return { name: f.name, outcome, codes, met, failedAbility, ...(built.ok && report ? { subject: built.ok.subject, report } : {}) };
}
