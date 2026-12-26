/**
 * Outcome vocabulary. A build never throws for a design problem; it returns one of:
 *   ok                 geometry was constructed and every validity check passed
 *   infeasible         the request contradicts itself, a lock, or valid geometry
 *   numerical-failure  a solver or fit did not reach its tolerance; says nothing about feasibility
 *   unverified         geometry exists but a validity check could not reach a verdict
 *   unsupported        the input is outside the declared domain or needs an explicit adapter
 */
export const STATUS = Object.freeze({
  OK: 'ok',
  INFEASIBLE: 'infeasible',
  NUMERICAL: 'numerical-failure',
  UNVERIFIED: 'unverified',
  UNSUPPORTED: 'unsupported',
});

/** Carries a structured diagnosis out of the solver. Caught by build(). */
export class DuctIssue extends Error {
  constructor(status, code, message, details = {}) {
    super(message);
    this.name = 'DuctIssue';
    this.status = status;
    this.code = code;
    this.locks = details.locks ?? [];
    this.requested = details.requested ?? null;
    this.achieved = details.achieved ?? null;
    this.unit = details.unit ?? null;
    this.witness = details.witness ?? null;
    this.stage = details.stage ?? 'request';
    this.suggest = details.suggest ?? null;
  }
  toJSON() {
    const { status, code, message, stage, locks, requested, achieved, unit, witness, suggest } = this;
    return { status, code, message, stage, locks, requested, achieved, unit, witness, suggest };
  }
}
